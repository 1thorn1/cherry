package com.cherry.project;

import com.cherry.attachment.AttachmentService;
import com.cherry.common.MilestoneNotFoundException;
import com.cherry.common.ProjectNotFoundException;
import com.cherry.project.dto.MilestonePageResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

// 구간(마일스톤) 문서. 메모(project_note)처럼 프로젝트 주인만 읽고 쓴다.
@Service
@RequiredArgsConstructor
public class MilestonePageService {

    private final ProjectRepository projectRepository;
    private final MilestoneRepository milestoneRepository;
    private final MilestonePageRepository pageRepository;
    private final AttachmentService attachmentService;

    @Transactional(readOnly = true)
    public MilestonePageResponse get(Long userId, Long projectId, Long milestoneId) {
        Project project = owned(userId, projectId);
        Milestone milestone = milestoneRepository.findByIdAndProjectId(milestoneId, projectId)
                .orElseThrow(MilestoneNotFoundException::new);
        MilestonePage page = pageRepository.findById(milestoneId).orElse(null);
        return new MilestonePageResponse(projectId, project.getName(), milestoneId, milestone.getTitle(),
                milestone.getCompletedAt() != null,
                page == null ? null : page.getBody(), page == null ? null : page.getUpdatedAt(),
                attachmentService.list(userId, milestoneId));
    }

    @Transactional
    public MilestonePageResponse save(Long userId, Long projectId, Long milestoneId, String body) {
        owned(userId, projectId);
        milestoneRepository.findByIdAndProjectId(milestoneId, projectId).orElseThrow(MilestoneNotFoundException::new);
        MilestonePage page = pageRepository.findById(milestoneId)
                .orElseGet(() -> pageRepository.save(MilestonePage.create(milestoneId, userId)));
        page.write(body == null || body.isBlank() ? null : body);
        return get(userId, projectId, milestoneId);
    }

    private Project owned(Long userId, Long projectId) {
        return projectRepository.findByIdAndUserIdAndDeletedAtIsNull(projectId, userId)
                .orElseThrow(ProjectNotFoundException::new);
    }
}
