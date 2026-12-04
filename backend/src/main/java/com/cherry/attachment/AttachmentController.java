package com.cherry.attachment;

import com.cherry.attachment.dto.AttachmentResponse;
import com.cherry.auth.CurrentUserId;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;
import java.util.concurrent.TimeUnit;

@RestController
@RequiredArgsConstructor
public class AttachmentController {

    // 브라우저 안에서 바로 열어도 안전한 종류만 inline으로 보여준다. 나머지(html·svg 등)는 같은 주소에서
    // 열리면 스크립트가 실행될 수 있어서 무조건 "내려받기"로 보낸다.
    private static final Set<String> INLINE_TYPES = Set.of("image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf");

    private final AttachmentService attachmentService;

    @PostMapping("/api/projects/{projectId}/milestones/{milestoneId}/attachments")
    public ResponseEntity<AttachmentResponse> upload(@CurrentUserId Long userId, @PathVariable Long projectId,
                                                     @PathVariable Long milestoneId, @RequestParam("file") MultipartFile file) {
        return ResponseEntity.status(HttpStatus.CREATED).body(attachmentService.upload(userId, projectId, milestoneId, file));
    }

    @GetMapping("/api/attachments/{id}")
    public ResponseEntity<Resource> download(@CurrentUserId Long userId, @PathVariable Long id) {
        Attachment attachment = attachmentService.find(userId, id);
        Path path = attachmentService.pathOf(attachment);
        if (!Files.exists(path)) return ResponseEntity.notFound().build();
        boolean inline = INLINE_TYPES.contains(attachment.getContentType());
        ContentDisposition disposition = (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
                .filename(attachment.getOriginalName(), StandardCharsets.UTF_8).build();
        return ResponseEntity.ok()
                .contentType(inline ? MediaType.parseMediaType(attachment.getContentType()) : MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(CacheControl.maxAge(1, TimeUnit.HOURS).cachePrivate())
                .body(new FileSystemResource(path));
    }

    @DeleteMapping("/api/attachments/{id}")
    public ResponseEntity<Void> delete(@CurrentUserId Long userId, @PathVariable Long id) {
        attachmentService.delete(userId, id);
        return ResponseEntity.noContent().build();
    }
}
