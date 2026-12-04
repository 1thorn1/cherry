package com.cherry.attachment.dto;

import com.cherry.attachment.Attachment;

import java.time.LocalDateTime;

// url은 로그인한 주인만 열 수 있는 주소 (AttachmentController가 권한을 확인하고 내려준다)
public record AttachmentResponse(
        Long id,
        String name,
        String contentType,
        long size,
        String url,
        boolean image,
        LocalDateTime createdAt
) {
    public static AttachmentResponse from(Attachment a) {
        return new AttachmentResponse(a.getId(), a.getOriginalName(), a.getContentType(), a.getSizeBytes(),
                "/api/attachments/" + a.getId(), a.getContentType().startsWith("image/"), a.getCreatedAt());
    }
}
