package com.cherry.park;

import java.time.Duration;
import java.time.LocalDateTime;

// 할 일 보상 규칙 (스펙 A-8 "할 일 보상 — 숙성과 줄어드는 곡선").
// DB·스프링과 무관한 순수 계산이라 따로 떼어 단위 테스트로 숫자를 확인한다.
// 프론트 frontend/src/lib/reward.ts가 같은 규칙으로 "+N" 예상치를 계산한다 — 숫자를 바꾸면 둘 다 바꿀 것.
public final class RewardRules {

    // 기준값은 0.1점 단위로 센다 (배율 0.25·0.6을 정수로 누적하려고). 일반 2점 = 20, 반복 1점 = 10.
    public static final int UNIT = 10;
    public static final int BASE_TASK = 2 * UNIT;
    public static final int BASE_ROUTINE = 1 * UNIT;

    static final Duration FRESH = Duration.ofMinutes(30);
    static final Duration YOUNG = Duration.ofHours(3);

    private RewardRules() {
    }

    // 숙성 배율: 적어 둔 지 오래된 할 일일수록 제대로 자란다.
    // 반복 일정·마일스톤은 이미 계획된 일이라 늘 1.0. createdAt이 없으면(같은 트랜잭션에서 막 만든
    // 기록용 태스크 — 마일스톤 바로 완료 경로뿐) 깎지 않는다.
    public static double ripeness(LocalDateTime createdAt, LocalDateTime completedAt, boolean routine, boolean milestone) {
        if (routine || milestone || createdAt == null || completedAt == null) return 1.0;
        if (createdAt.toLocalDate().isBefore(completedAt.toLocalDate())) return 1.0; // 전날 이전에 적어 둠
        Duration age = Duration.between(createdAt, completedAt);
        if (age.compareTo(FRESH) < 0) return 0.25;
        if (age.compareTo(YOUNG) < 0) return 0.6;
        return 1.0;
    }

    // 줄어드는 곡선: 그날 n번째(1부터) 적립의 배율.
    public static double orderRate(int n) {
        if (n <= 3) return 1.0;
        if (n <= 6) return 0.5;
        return 0.1;
    }

    // 이번 완료로 늘어나는 기준값(0.1점 단위). 반올림해서 0.25 × 0.1 같은 작은 값도 0이 되지 않게 최소 1.
    public static int basisFor(boolean routine, double ripeness, int order) {
        int base = routine ? BASE_ROUTINE : BASE_TASK;
        return Math.max(1, (int) Math.round(base * ripeness * orderRate(order)));
    }

    // 하루 기준값 합계 → 그날 적립 포인트 (인구 보정, 상한 전)
    public static int pointsFor(int basis, double populationBonus) {
        return (int) Math.floor(basis / (double) UNIT * (1 + populationBonus));
    }
}
