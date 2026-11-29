package com.cherry.park;

import com.cherry.user.User;
import com.cherry.user.UserRepository;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class ParkServiceTest {
    @Test
    void completionUpdatesEarnedPointsIndependentlyOfVisitors() {
        var ledger = mock(PointLedgerRepository.class);
        var slots = mock(ParkSlotRepository.class);
        var stats = mock(DailyStatRepository.class);
        var users = mock(UserRepository.class);
        var user = mock(User.class);
        var stat = DailyStat.create(1L, LocalDate.now());
        when(users.findById(1L)).thenReturn(Optional.of(user));
        when(stats.findByUserIdAndStatDate(1L, LocalDate.now())).thenReturn(Optional.of(stat));
        when(slots.findByUserIdOrderBySlotIndexAsc(1L)).thenReturn(List.of());
        var service = new ParkService(ledger, slots, stats, mock(ParkVisitRepository.class), users);

        service.awardForTaskCompletion(1L, 10L, LocalDate.now(), false, 1.0);
        var status = service.getStatus(1L);
        assertEquals(2, status.todayPointsEarned());
        assertEquals(0, status.todayVisitors());
        verify(user).earnPoints(2);

        service.awardForTaskCompletion(1L, 11L, LocalDate.now(), true, 1.0);
        assertEquals(3, service.getStatus(1L).todayPointsEarned());

        when(ledger.existsByUserIdAndRefTypeAndRefId(1L, "TASK", 10L)).thenReturn(true);
        service.awardForTaskCompletion(1L, 10L, LocalDate.now(), false, 1.0);
        assertEquals(3, service.getStatus(1L).todayPointsEarned());
    }

    @Test
    void freshTasksAndLaterCompletionsAddLess() {
        var stats = mock(DailyStatRepository.class);
        var users = mock(UserRepository.class);
        var stat = DailyStat.create(1L, LocalDate.now());
        when(users.findById(1L)).thenReturn(Optional.of(mock(User.class)));
        when(stats.findByUserIdAndStatDate(1L, LocalDate.now())).thenReturn(Optional.of(stat));
        var service = new ParkService(mock(PointLedgerRepository.class), mock(ParkSlotRepository.class), stats,
                mock(ParkVisitRepository.class), users);

        // 방금 적은 할 일(숙성 0.25) = 0.5점 → 아직 0점, 둘째(정상 2점)까지 2.5점 → 2점
        service.awardForTaskCompletion(1L, 1L, LocalDate.now(), false, 0.25);
        assertEquals(0, stat.getPointsEarned());
        service.awardForTaskCompletion(1L, 2L, LocalDate.now(), false, 1.0);
        assertEquals(2, stat.getPointsEarned());
        // 셋째는 2점, 넷째부터는 절반(1점): 0.5 + 2 + 2 + 1 = 5.5 → 5
        service.awardForTaskCompletion(1L, 3L, LocalDate.now(), false, 1.0);
        service.awardForTaskCompletion(1L, 4L, LocalDate.now(), false, 1.0);
        assertEquals(5, stat.getPointsEarned());
    }

    @Test
    void statusWithoutDailyActivityHasNoEarnedPoints() {
        var users = mock(UserRepository.class);
        var stats = mock(DailyStatRepository.class);
        var slots = mock(ParkSlotRepository.class);
        when(users.findById(1L)).thenReturn(Optional.of(mock(User.class)));
        when(stats.findByUserIdAndStatDate(1L, LocalDate.now())).thenReturn(Optional.empty());
        when(slots.findByUserIdOrderBySlotIndexAsc(1L)).thenReturn(List.of());
        var service = new ParkService(mock(PointLedgerRepository.class), slots, stats,
                mock(ParkVisitRepository.class), users);
        assertEquals(0, service.getStatus(1L).todayPointsEarned());
    }
}
