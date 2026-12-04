package com.cherry.attachment;

import com.cherry.attachment.dto.AttachmentResponse;
import com.cherry.common.AttachmentNotFoundException;
import com.cherry.common.InvalidFileException;
import com.cherry.common.MilestoneNotFoundException;
import com.cherry.common.ProjectNotFoundException;
import com.cherry.project.MilestoneRepository;
import com.cherry.project.ProjectRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

// 구간 문서 첨부 파일. 저장 위치는 app.attachment-dir — 프로필 사진의 uploads 폴더는 /api/uploads/**로
// 누구나 열 수 있게 공개돼 있어서, 첨부 파일은 따로 두고 주인 확인 후에만 내려준다.
@Service
@RequiredArgsConstructor
public class AttachmentService {

    public static final long MAX_SIZE = 20L * 1024 * 1024; // 20MB

    private final AttachmentRepository attachmentRepository;
    private final ProjectRepository projectRepository;
    private final MilestoneRepository milestoneRepository;

    @Value("${app.attachment-dir:attachments}")
    private String attachmentDir;

    @Transactional
    public AttachmentResponse upload(Long userId, Long projectId, Long milestoneId, MultipartFile file) {
        projectRepository.findByIdAndUserIdAndDeletedAtIsNull(projectId, userId).orElseThrow(ProjectNotFoundException::new);
        milestoneRepository.findByIdAndProjectId(milestoneId, projectId).orElseThrow(MilestoneNotFoundException::new);
        if (file == null || file.isEmpty()) throw new InvalidFileException("파일을 선택해주세요");
        if (file.getSize() > MAX_SIZE) throw new InvalidFileException("파일은 20MB까지 올릴 수 있어요");

        // 디스크엔 무작위 이름으로만 둔다 — 사용자가 준 이름을 경로에 쓰면 ../ 같은 걸로 다른 곳에 쓸 수 있다
        String storedName = UUID.randomUUID().toString();
        String contentType = file.getContentType() == null || file.getContentType().isBlank()
                ? "application/octet-stream" : truncate(file.getContentType(), 120);
        try {
            Path dir = Path.of(attachmentDir);
            Files.createDirectories(dir);
            file.transferTo(dir.resolve(storedName).toAbsolutePath());
        } catch (IOException e) {
            throw new UncheckedIOException("파일을 저장하지 못했습니다", e);
        }
        Attachment saved = attachmentRepository.save(Attachment.create(userId, projectId, milestoneId,
                displayName(file.getOriginalFilename()), storedName, contentType, file.getSize()));
        return AttachmentResponse.from(saved);
    }

    @Transactional(readOnly = true)
    public List<AttachmentResponse> list(Long userId, Long milestoneId) {
        return attachmentRepository.findByMilestoneIdAndUserIdAndDeletedAtIsNullOrderByCreatedAtAsc(milestoneId, userId)
                .stream().map(AttachmentResponse::from).toList();
    }

    @Transactional(readOnly = true)
    public Attachment find(Long userId, Long attachmentId) {
        return attachmentRepository.findByIdAndUserIdAndDeletedAtIsNull(attachmentId, userId)
                .orElseThrow(AttachmentNotFoundException::new);
    }

    public Path pathOf(Attachment attachment) {
        return Path.of(attachmentDir).resolve(attachment.getStoredName()).toAbsolutePath();
    }

    @Transactional
    public void delete(Long userId, Long attachmentId) {
        Attachment attachment = find(userId, attachmentId);
        attachment.delete();
        try {
            Files.deleteIfExists(pathOf(attachment));
        } catch (IOException ignored) {
            // 파일 삭제 실패는 무시 — 기록은 지워졌으니 화면에서 사라지고, 디스크 공간만 남는다
        }
    }

    // 브라우저가 주는 파일 이름에서 경로를 떼고 길이를 자른다 (화면 표시·내려받기 이름용)
    static String displayName(String original) {
        if (original == null || original.isBlank()) return "파일";
        String name = original.replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1).strip();
        return name.isEmpty() ? "파일" : truncate(name, 255);
    }

    private static String truncate(String value, int max) {
        return value.length() <= max ? value : value.substring(0, max);
    }
}
