package com.cherry.attachment;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

// 구간 문서에 붙인 파일 한 개의 정보. 파일 내용은 디스크에 storedName(무작위)으로 따로 있다.
@Entity
@Table(name = "attachment")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class Attachment {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "project_id", nullable = false)
    private Long projectId;

    @Column(name = "milestone_id")
    private Long milestoneId;

    @Column(name = "original_name", nullable = false)
    private String originalName;

    @Column(name = "stored_name", nullable = false, length = 80)
    private String storedName;

    @Column(name = "content_type", nullable = false, length = 120)
    private String contentType;

    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;

    private LocalDateTime deletedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    public static Attachment create(Long userId, Long projectId, Long milestoneId, String originalName,
                                    String storedName, String contentType, long sizeBytes) {
        Attachment a = new Attachment();
        a.userId = userId;
        a.projectId = projectId;
        a.milestoneId = milestoneId;
        a.originalName = originalName;
        a.storedName = storedName;
        a.contentType = contentType;
        a.sizeBytes = sizeBytes;
        a.createdAt = LocalDateTime.now();
        return a;
    }

    public void delete() {
        this.deletedAt = LocalDateTime.now();
    }
}
