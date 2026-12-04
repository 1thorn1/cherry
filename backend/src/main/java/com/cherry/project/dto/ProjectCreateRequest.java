package com.cherry.project.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.List;

public record ProjectCreateRequest(
        @NotBlank(message = "프로젝트 이름을 입력해주세요") String name,
        String type,
        Integer totalUnits,
        LocalDate examDate,
        List<String> milestoneTitles,
        // 다 끝냈을 때 한마디 (선택)
        @Size(max = 40, message = "다 끝냈을 때 한마디는 40자까지 쓸 수 있어요") String completionMessage
) {
}
