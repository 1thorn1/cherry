package com.cherry.project;

import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

// 구간(마일스톤) 문서 한 장. 구간당 한 행이라 milestone_id가 곧 기본키다.
@Entity
@Table(name = "milestone_page")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class MilestonePage {

    @Id
    @Column(name = "milestone_id")
    private Long milestoneId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(columnDefinition = "MEDIUMTEXT")
    private String body;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    public static MilestonePage create(Long milestoneId, Long userId) {
        MilestonePage page = new MilestonePage();
        page.milestoneId = milestoneId;
        page.userId = userId;
        page.updatedAt = LocalDateTime.now();
        return page;
    }

    public void write(String body) {
        this.body = body;
        this.updatedAt = LocalDateTime.now();
    }
}
