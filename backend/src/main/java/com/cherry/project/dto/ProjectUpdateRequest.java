package com.cherry.project.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

// 프로젝트 수정: 이름 + 다 끝냈을 때 한마디. 한마디를 비우면 기본 문구("다 마셨어요")로 돌아간다.
// 회차 수·시험일은 구간(마일스톤)을 다시 만들어야 해서 여기서 바꾸지 않는다.
public record ProjectUpdateRequest(
        @NotBlank(message = "프로젝트 이름을 입력해주세요") @Size(max = 100, message = "프로젝트 이름은 100자까지 쓸 수 있어요") String name,
        @Size(max = 40, message = "다 끝냈을 때 한마디는 40자까지 쓸 수 있어요") String completionMessage
) {
}
