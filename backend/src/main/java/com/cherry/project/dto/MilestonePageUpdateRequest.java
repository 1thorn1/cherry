package com.cherry.project.dto;

import jakarta.validation.constraints.Size;

// 자동 저장으로 통째로 덮어쓴다. 20만 자(원고지 천 장)면 한 구간 문서로 충분하다.
public record MilestonePageUpdateRequest(
        @Size(max = 200_000, message = "문서가 너무 길어요 (20만 자까지)") String body
) {
}
