package com.cherry.project;

import com.cherry.common.InvalidNoteException;
import com.cherry.common.InvalidProjectException;
import com.cherry.common.MilestoneNotFoundException;
import com.cherry.common.NoteNotFoundException;
import com.cherry.common.ProjectNotFoundException;
import com.cherry.farm.FarmService;
import com.cherry.park.ParkService;
import com.cherry.project.dto.MilestoneCreateRequest;
import com.cherry.project.dto.MilestoneResponse;
import com.cherry.project.dto.NoteCreateRequest;
import com.cherry.project.dto.NoteResponse;
import com.cherry.project.dto.OtherProjectResponse;
import com.cherry.project.dto.ProjectCreateRequest;
import com.cherry.project.dto.ProjectDetailResponse;
import com.cherry.project.dto.ProjectOverviewResponse;
import com.cherry.project.dto.ProjectResponse;
import com.cherry.project.dto.ProjectSharedRequest;
import com.cherry.project.dto.ProjectUpdateRequest;
import com.cherry.project.dto.ProjectStarredRequest;
import com.cherry.project.dto.ProjectWorkDaysRequest;
import com.cherry.project.dto.NoteUpdateRequest;
import com.cherry.project.dto.TimelineEntryResponse;
import com.cherry.task.Task;
import com.cherry.task.TaskRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@Service
@RequiredArgsConstructor
public class ProjectService {

    private static final int MAX_EXAM_DAYS = 180;

    private final ProjectRepository projectRepository;
    private final MilestoneRepository milestoneRepository;
    private final TaskRepository taskRepository;
    private final ProjectNoteRepository projectNoteRepository;
    private final ParkService parkService;
    private final FarmService farmService;

    @Transactional
    public ProjectResponse create(Long userId, ProjectCreateRequest request) {
        Project project = createProject(userId, request.name().trim(), request.type(),
                request.totalUnits(), request.examDate(), request.milestoneTitles());
        project.changeCompletionMessage(request.completionMessage());
        return ProjectResponse.from(project);
    }

    @Transactional
    public Project createProject(Long userId, String name, String type, Integer totalUnits,
                                  LocalDate examDate, List<String> milestoneTitles) {
        validateTypeFields(type, totalUnits, examDate);
        Project project = Project.create(userId, name, type, totalUnits, examDate);
        projectRepository.save(project);

        List<Milestone> milestones = switch (project.getType()) {
            case "PROGRESS" -> generateProgressMilestones(project);
            case "EXAM" -> generateExamMilestones(project);
            default -> generateFreeMilestones(project, milestoneTitles);
        };
        milestoneRepository.saveAll(milestones);
        farmService.plantForProject(userId, project.getId(), project.getType());

        return project;
    }

    @Transactional(readOnly = true)
    public List<ProjectResponse> list(Long userId) {
        return projectRepository.findByUserIdAndDeletedAtIsNullOrderByCreatedAtDesc(userId)
                .stream().map(ProjectResponse::from).toList();
    }

    @Transactional(readOnly = true)
    public ProjectOverviewResponse getOverview(Long userId) {
        List<Project> projects = projectRepository.findByUserIdAndDeletedAtIsNullOrderByCreatedAtDesc(userId);

        // 즐겨찾기(별표) 프로젝트를 위로 — A-6-3의 "최근 7일 완료가 가장 많은 프로젝트를
        // 자동 선정"하던 방식은 왜 그 프로젝트가 뽑혔는지 알기 어려워서, 사용자가 직접
        // 고르는 별표로 대체했다.
        List<OtherProjectResponse> others = projects.stream()
                .sorted(Comparator.comparing(Project::isStarred).reversed())
                .map(this::buildOther)
                .toList();

        return new ProjectOverviewResponse(buildOverlapWarning(projects), others);
    }

    private String buildOverlapWarning(List<Project> projects) {
        Map<String, List<Project>> byWeek = projects.stream()
                .filter(p -> "EXAM".equals(p.getType()) && p.getExamDate() != null)
                .collect(Collectors.groupingBy(p -> weekLabel(p.getExamDate())));

        return byWeek.entrySet().stream()
                .filter(e -> e.getValue().size() >= 2)
                .min(Comparator.comparing(e -> e.getValue().get(0).getExamDate()))
                .map(e -> String.format("%s에 %d개가 같이 끝나요. 하나를 당기거나 미루는 게 좋아요",
                        e.getKey(), e.getValue().size()))
                .orElse(null);
    }

    private String weekLabel(LocalDate date) {
        int weekOfMonth = (int) Math.ceil(date.getDayOfMonth() / 7.0);
        return date.getMonthValue() + "월 " + weekOfMonth + "주";
    }

    private OtherProjectResponse buildOther(Project project) {
        List<Milestone> milestones = milestoneRepository.findByProjectIdOrderBySeqAsc(project.getId());
        int total = milestones.size();
        int completed = (int) milestones.stream().filter(m -> m.getCompletedAt() != null).count();
        String keyMetric = "EXAM".equals(project.getType()) && project.getExamDate() != null
                ? "D" + formatDday(project.getExamDate())
                : completed + "/" + total;
        return new OtherProjectResponse(project.getId(), project.getName(), project.getType(), project.getColor(),
                completed, total, keyMetric, project.isStarred());
    }

    private String formatDday(LocalDate examDate) {
        long days = ChronoUnit.DAYS.between(LocalDate.now(), examDate);
        return days >= 0 ? "-" + days : "+" + Math.abs(days);
    }

    @Transactional(readOnly = true)
    public ProjectDetailResponse detail(Long userId, Long projectId) {
        Project project = findOwned(userId, projectId);
        Set<Long> scheduledTodayMilestoneIds = taskRepository
                .findByProjectIdAndUserIdAndTaskDateAndCompletedAtIsNullAndDeletedAtIsNull(
                        projectId, userId, LocalDate.now())
                .stream().map(Task::getMilestoneId).filter(Objects::nonNull).collect(Collectors.toSet());
        List<MilestoneResponse> milestones = milestoneRepository
                .findByProjectIdOrderBySeqAsc(projectId)
                .stream()
                .map(m -> MilestoneResponse.from(m, scheduledTodayMilestoneIds.contains(m.getId())))
                .toList();
        return new ProjectDetailResponse(ProjectResponse.from(project), milestones);
    }

    @Transactional(readOnly = true)
    public List<TimelineEntryResponse> timeline(Long userId, Long projectId) {
        findOwned(userId, projectId);

        List<Task> completedTasks = taskRepository
                .findByProjectIdAndCompletedAtIsNotNullAndDeletedAtIsNullOrderByCompletedAtDesc(projectId);

        // 반복 항목은 매일 완료 로그가 쌓여 타임라인을 오염시키므로 반복별로 접어서 한 줄로 보여준다
        // ("약 먹기 × 24", A-6-7/A-6-4 부작용 방어). 반복이 아닌 일반 완료는 그대로 개별 표시한다.
        Map<Long, List<Task>> byRoutine = completedTasks.stream()
                .filter(t -> t.getRoutineId() != null)
                .collect(Collectors.groupingBy(Task::getRoutineId));

        Stream<TimelineEntryResponse> routineLogs = byRoutine.values().stream()
                .map(tasks -> TimelineEntryResponse.fromRoutineGroup(
                        tasks.get(0).getRoutineId(),
                        tasks.get(0).getTitle(),
                        tasks.size(),
                        tasks.get(0).getMilestoneId(),
                        tasks.get(0).getCompletedAt()));

        Stream<TimelineEntryResponse> oneOffLogs = completedTasks.stream()
                .filter(t -> t.getRoutineId() == null)
                .map(TimelineEntryResponse::fromTask);

        Stream<TimelineEntryResponse> notes = projectNoteRepository
                .findByProjectIdAndDeletedAtIsNullOrderByCreatedAtDesc(projectId)
                .stream().map(TimelineEntryResponse::fromNote);

        return Stream.concat(Stream.concat(routineLogs, oneOffLogs), notes)
                .sorted(Comparator.comparing(TimelineEntryResponse::at).reversed())
                .toList();
    }

    @Transactional
    public NoteResponse addNote(Long userId, Long projectId, NoteCreateRequest request) {
        Project project = findOwned(userId, projectId);
        validateNote(request);

        Long milestoneId = request.milestoneId() != null
                ? resolveOwnedMilestone(project.getId(), request.milestoneId())
                : milestoneRepository
                        .findFirstByProjectIdAndCompletedAtIsNullOrderBySeqAsc(projectId)
                        .map(Milestone::getId)
                        .orElse(null);

        ProjectNote note = ProjectNote.create(userId, project.getId(), milestoneId, request.noteDate(),
                request.kind(), request.body(), request.url());
        projectNoteRepository.save(note);
        return NoteResponse.from(note);
    }

    // 마일스톤 칩을 눌러 기록을 남길 때는 "현재 진행 중인 마일스톤"이 아니라 사용자가 고른
    // 마일스톤에 정확히 붙여야 해서, 다른 프로젝트 마일스톤을 끌어오지 못하게 소유권을 확인한다.
    private Long resolveOwnedMilestone(Long projectId, Long milestoneId) {
        Milestone milestone = milestoneRepository.findById(milestoneId)
                .orElseThrow(() -> new InvalidNoteException("존재하지 않는 마일스톤입니다"));
        if (!milestone.getProjectId().equals(projectId)) {
            throw new InvalidNoteException("다른 프로젝트의 마일스톤입니다");
        }
        return milestone.getId();
    }

    private void validateNote(NoteCreateRequest request) {
        validateNoteContent(request.kind(), request.body(), request.url());
    }

    private void validateNoteContent(String kind, String body, String url) {
        switch (kind) {
            case "LINK" -> {
                if (url == null || url.isBlank()) {
                    throw new InvalidNoteException("링크는 URL을 입력해주세요");
                }
            }
            case "NOTE", "RETRO" -> {
                if (body == null || body.isBlank()) {
                    throw new InvalidNoteException("내용을 입력해주세요");
                }
            }
            default -> throw new InvalidNoteException("알 수 없는 기록 종류입니다");
        }
    }

    @Transactional
    public NoteResponse updateNote(Long userId, Long projectId, Long noteId, NoteUpdateRequest request) {
        ProjectNote note = findOwnedNote(userId, projectId, noteId);
        validateNoteContent(note.getKind(), request.body(), request.url());
        note.updateContent(request.body(), request.url());
        return NoteResponse.from(note);
    }

    @Transactional
    public void deleteNote(Long userId, Long projectId, Long noteId) {
        ProjectNote note = findOwnedNote(userId, projectId, noteId);
        note.delete();
    }

    private ProjectNote findOwnedNote(Long userId, Long projectId, Long noteId) {
        return projectNoteRepository.findByIdAndUserIdAndProjectIdAndDeletedAtIsNull(noteId, userId, projectId)
                .orElseThrow(NoteNotFoundException::new);
    }

    @Transactional
    public ProjectResponse update(Long userId, Long projectId, ProjectUpdateRequest request) {
        Project project = findOwned(userId, projectId);
        project.rename(request.name().strip());
        project.changeCompletionMessage(request.completionMessage());
        return ProjectResponse.from(project);
    }

    @Transactional
    public ProjectResponse updateShared(Long userId, Long projectId, ProjectSharedRequest request) {
        Project project = findOwned(userId, projectId);
        project.updateShared(request.shared());
        return ProjectResponse.from(project);
    }

    @Transactional
    public ProjectResponse updateStarred(Long userId, Long projectId, ProjectStarredRequest request) {
        Project project = findOwned(userId, projectId);
        project.updateStarred(request.starred());
        return ProjectResponse.from(project);
    }

    // 소프트 삭제만 한다. 마일스톤·태스크·기록은 그대로 둔다 — 완료 기록은 통계·공원 보상의
    // 근거라 프로젝트를 지웠다고 같이 사라지면 안 된다. 목록·개요 조회는 deletedAtIsNull로
    // 이미 걸러지므로 삭제된 프로젝트는 자연히 안 보인다.
    @Transactional
    public void deleteProject(Long userId, Long projectId) {
        Project project = findOwned(userId, projectId);
        project.delete();
        farmService.removePlot(userId, projectId);
    }

    @Transactional
    public ProjectResponse updateWorkDays(Long userId, Long projectId, ProjectWorkDaysRequest request) {
        Project project = findOwned(userId, projectId);
        project.updateWorkDays(request.workDays());
        return ProjectResponse.from(project);
    }

    // A-7: 자유형은 마일스톤을 손으로 만든다. 진도형·시험형은 생성 시 자동 생성되므로 임의 추가를 막는다.
    @Transactional
    public MilestoneResponse addMilestone(Long userId, Long projectId, MilestoneCreateRequest request) {
        Project project = findOwned(userId, projectId);
        if (!"FREE".equals(project.getType())) {
            throw new InvalidProjectException("자유형 프로젝트에만 마일스톤을 직접 추가할 수 있습니다");
        }
        List<Milestone> existing = milestoneRepository.findByProjectIdOrderBySeqAsc(projectId);
        int nextSeq = existing.isEmpty() ? 1 : existing.get(existing.size() - 1).getSeq() + 1;
        Milestone milestone = Milestone.create(projectId, nextSeq, request.title().trim(), null);
        milestoneRepository.save(milestone);
        return MilestoneResponse.from(milestone);
    }

    // 회차별·시험형은 "1강"/"1단원"처럼 제목이 자동 생성되는데, 실제로 그 회차에서 뭘
    // 다루는지 적을 자유가 없었다. 자유형 추가와 달리 타입 제한 없이 전부 이름을 바꿀 수
    // 있게 한다 — "1강 - 미분 기초"처럼 이어 쓰면 된다.
    @Transactional
    public MilestoneResponse renameMilestone(Long userId, Long projectId, Long milestoneId, MilestoneCreateRequest request) {
        findOwned(userId, projectId);
        Milestone milestone = milestoneRepository.findById(milestoneId)
                .orElseThrow(MilestoneNotFoundException::new);
        if (!milestone.getProjectId().equals(projectId)) {
            throw new InvalidProjectException("다른 프로젝트의 마일스톤입니다");
        }
        milestone.updateTitle(request.title().trim());
        return MilestoneResponse.from(milestone);
    }

    @Transactional
    public MilestoneResponse updateMilestoneProgress(Long userId, Long projectId, Long milestoneId, boolean inProgress) {
        Project project = findOwned(userId, projectId);
        if (!"FREE".equals(project.getType())) {
            throw new InvalidProjectException("자유형 프로젝트에서만 진행 상태를 변경할 수 있습니다");
        }
        Milestone milestone = milestoneRepository.findById(milestoneId)
                .orElseThrow(MilestoneNotFoundException::new);
        if (!milestone.getProjectId().equals(projectId)) {
            throw new InvalidProjectException("다른 프로젝트의 마일스톤입니다");
        }
        if (milestone.getCompletedAt() != null) {
            throw new InvalidProjectException("완료를 취소한 뒤 진행 상태를 변경해주세요");
        }
        milestone.setInProgress(inProgress, LocalDateTime.now());
        return MilestoneResponse.from(milestone);
    }

    // B-11 (2026-09-22): total_units 없이 EXAM/PROGRESS 프로젝트를 만들면 마일스톤 생성 시 NPE로 500이 나던 버그.
    // 타입별 필수값을 요청 단계에서 막는다.
    private void validateTypeFields(String type, Integer totalUnits, LocalDate examDate) {
        if ("PROGRESS".equals(type) && (totalUnits == null || totalUnits <= 0)) {
            throw new InvalidProjectException("총 회차 수를 입력해주세요");
        }
        if ("EXAM".equals(type) && examDate == null) {
            throw new InvalidProjectException("시험일을 입력해주세요");
        }
        // 시험형은 하루에 마일스톤 하나라, 시험일이 멀면 수백 개가 생기고 나무 승격도 사실상 불가능해진다.
        if ("EXAM".equals(type) && examDate.isAfter(LocalDate.now().plusDays(MAX_EXAM_DAYS))) {
            throw new InvalidProjectException("시험일은 오늘부터 " + MAX_EXAM_DAYS + "일 이내로 정해주세요");
        }
    }

    private List<Milestone> generateFreeMilestones(Project project, List<String> titles) {
        List<Milestone> milestones = new ArrayList<>();
        if (titles == null) return milestones;
        int seq = 1;
        for (String title : titles) {
            milestones.add(Milestone.create(project.getId(), seq++, title, null));
        }
        return milestones;
    }

    private List<Milestone> generateProgressMilestones(Project project) {
        List<Milestone> milestones = new ArrayList<>();
        int totalUnits = project.getTotalUnits();
        for (int n = 1; n <= totalUnits; n++) {
            milestones.add(Milestone.create(project.getId(), n, n + "강", null));
        }
        return milestones;
    }

    // 단원 수 없이, 오늘부터 시험일까지 날짜 하나하나를 마일스톤으로 만든다("1주차
    // 화요일 (9/29)" 식, 날짜까지 제목에 포함). 예전엔 한 주 전체를 마일스톤
    // 하나로 묶었는데(2026-09-25), 그러면 "오늘 일정에 추가"를 눌렀을 때 그 주
    // 전체가 통째로 오늘 할 일 하나로 들어가 버렸다 — 진도형(PROGRESS)은 이미
    // 회차마다 나뉘어 있는데 시험형만 이 문제가 있다는 리포트로 재조정(2026-09-29).
    // 프론트(MilestoneChipGrid)에서 제목의 "N주차" 접두어로 다시 주 단위 아코디언
    // 그룹을 만들어서 보여준다 — 28개가 한 번에 평평하게 나오면 보기 힘들다는
    // 후속 피드백으로 추가(같은 날). target_week는 일부러 안 채운다: 이제 마일스톤
    // 자체가 하루 단위라 옛 WeekDayAccordion(마일스톤 하나 안에서 요일별로 메모하던
    // 용도)과는 다른, 새 주간 그룹 아코디언을 쓴다.
    private List<Milestone> generateExamMilestones(Project project) {
        List<Milestone> milestones = new ArrayList<>();

        // 주차 번호는 이번 주 월요일 기준이지만, 이미 지난 요일엔 마일스톤을 만들지 않는다.
        LocalDate today = LocalDate.now();
        LocalDate todayWeekStart = today.with(DayOfWeek.MONDAY);
        LocalDate examDate = project.getExamDate();
        LocalDate end = examDate.isBefore(today) ? today : examDate;

        int seq = 1;
        LocalDate cursor = today;
        while (!cursor.isAfter(end)) {
            int weekNum = (int) (ChronoUnit.DAYS.between(todayWeekStart, cursor) / 7) + 1;
            String title = weekNum + "주차 " + weekdayLabel(cursor) + "요일 (" + formatMonthDay(cursor) + ")";
            milestones.add(Milestone.create(project.getId(), seq++, title, null));
            cursor = cursor.plusDays(1);
        }
        return milestones;
    }

    private String formatMonthDay(LocalDate date) {
        return date.getMonthValue() + "/" + date.getDayOfMonth();
    }

    private String weekdayLabel(LocalDate date) {
        return switch (date.getDayOfWeek()) {
            case MONDAY -> "월";
            case TUESDAY -> "화";
            case WEDNESDAY -> "수";
            case THURSDAY -> "목";
            case FRIDAY -> "금";
            case SATURDAY -> "토";
            case SUNDAY -> "일";
        };
    }

    private Project findOwned(Long userId, Long projectId) {
        return projectRepository.findByIdAndUserIdAndDeletedAtIsNull(projectId, userId)
                .orElseThrow(ProjectNotFoundException::new);
    }
}
