package com.cherry.project.dto;

import com.cherry.attachment.dto.AttachmentResponse;

import java.time.LocalDateTime;
import java.util.List;

// 구간 문서 화면 한 번에 필요한 것: 어느 프로젝트의 어느 구간인지, 문서 본문(마크다운), 첨부 파일
public record MilestonePageResponse(
        Long projectId,
        String projectName,
        Long milestoneId,
        String title,
        boolean completed,
        String body,
        LocalDateTime updatedAt,
        List<AttachmentResponse> attachments
) {
}
