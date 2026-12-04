package com.cherry.park;

import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;

class RewardRulesTest {
    private static final LocalDateTime NOON = LocalDateTime.of(2026, 11, 29, 12, 0);

    @Test
    void 바로_만들고_바로_체크하면_조금만_자란다() {
        assertEquals(0.25, RewardRules.ripeness(NOON.minusMinutes(5), NOON, false, false));
        assertEquals(0.6, RewardRules.ripeness(NOON.minusMinutes(30), NOON, false, false));
        assertEquals(1.0, RewardRules.ripeness(NOON.minusHours(3), NOON, false, false));
    }

    @Test
    void 전날_미리_적어둔_일은_자정_직후에_끝내도_다_자란다() {
        LocalDateTime lastNight = LocalDateTime.of(2026, 11, 28, 23, 50);
        assertEquals(1.0, RewardRules.ripeness(lastNight, lastNight.plusMinutes(20), false, false));
    }

    @Test
    void 반복_일정과_마일스톤은_숙성을_따지지_않는다() {
        assertEquals(1.0, RewardRules.ripeness(NOON.minusMinutes(1), NOON, true, false));
        assertEquals(1.0, RewardRules.ripeness(NOON.minusMinutes(1), NOON, false, true));
        assertEquals(1.0, RewardRules.ripeness(null, NOON, false, false));
    }

    @Test
    void 곡선은_1에서3번째_다_4에서6번째_절반_그다음_10퍼센트() {
        assertEquals(20, RewardRules.basisFor(false, 1.0, 3));
        assertEquals(10, RewardRules.basisFor(false, 1.0, 4));
        assertEquals(2, RewardRules.basisFor(false, 1.0, 7));
        assertEquals(5, RewardRules.basisFor(false, 0.25, 1)); // 바로 체크한 첫 할 일 = 0.5점
        assertEquals(1, RewardRules.basisFor(true, 0.25, 9)); // 아무리 작아도 0은 아니다
    }

    @Test
    void 할일_50개를_바로_만들어_체크해도_정직한_5개보다_적다() {
        int farmed = 0;
        for (int n = 1; n <= 50; n++) farmed += RewardRules.basisFor(false, 0.25, n);
        int honest = 0;
        for (int n = 1; n <= 5; n++) honest += RewardRules.basisFor(false, 1.0, n);
        assertEquals(80, honest); // 2+2+2+1+1 = 8점
        assertEquals(true, farmed < honest, "어뷰징 " + farmed + " vs 정직 " + honest);
    }
}
