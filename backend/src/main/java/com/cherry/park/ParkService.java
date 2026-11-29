package com.cherry.park;

import com.cherry.common.ParkNotSharedException;
import com.cherry.park.dto.FriendParkResponse;
import com.cherry.park.dto.ParkResponse;
import com.cherry.park.dto.ParkSlotResponse;
import com.cherry.user.User;
import com.cherry.user.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;

@Service
@RequiredArgsConstructor
public class ParkService {

    // 할 일 1건 기본값(일반 2 · 반복 1)과 숙성·곡선 배율은 RewardRules에 있다 (스펙 A-8).
    private static final double POPULATION_BONUS_RATE = 0.01; // 인구 100당 +100%
    private static final int DAILY_POINT_CAP = 100;
    private static final int MILESTONE_BONUS = 50;
    private static final int DAILY_VISIT_CAP = 3; // 방문 보너스는 하루 3명까지

    private final PointLedgerRepository pointLedgerRepository;
    private final ParkSlotRepository parkSlotRepository;
    private final DailyStatRepository dailyStatRepository;
    private final ParkVisitRepository parkVisitRepository;
    private final UserRepository userRepository;

    @Transactional
    // ripeness: 숙성 배율 (RewardRules.ripeness). 몇 번째 적립인지는 그날 통계(completedCount)로 센다.
    public void awardForTaskCompletion(Long userId, Long taskId, LocalDate date, boolean isRoutine, double ripeness) {
        if (pointLedgerRepository.existsByUserIdAndRefTypeAndRefId(userId, "TASK", taskId)) return;

        DailyStat stat = dailyStatRepository.findByUserIdAndStatDate(userId, date)
                .orElseGet(() -> dailyStatRepository.save(DailyStat.create(userId, date)));
        User user = userRepository.findById(userId).orElseThrow();

        int newCompletedCount = stat.getCompletedCount() + 1;
        int newPointBasis = stat.getPointBasis() + RewardRules.basisFor(isRoutine, ripeness, newCompletedCount);
        double populationBonus = user.getPopulation() * POPULATION_BONUS_RATE;
        int rawPoints = RewardRules.pointsFor(newPointBasis, populationBonus);
        int newPoints = Math.min(rawPoints, DAILY_POINT_CAP);

        int delta = newPoints - stat.getPointsEarned();
        stat.update(newCompletedCount, newPointBasis, stat.getVisitors(), newPoints);

        pointLedgerRepository.save(PointLedger.create(userId, date, delta, "TASK_COMPLETE", "TASK", taskId));
        user.earnPoints(delta);
    }

    @Transactional
    public void awardForMilestoneCompletion(Long userId, Long milestoneId) {
        awardForMilestoneCompletion(userId, milestoneId, LocalDate.now());
    }

    @Transactional
    public void awardForMilestoneCompletion(Long userId, Long milestoneId, LocalDate date) {
        if (pointLedgerRepository.existsByUserIdAndRefTypeAndRefId(userId, "MILESTONE", milestoneId)) return;

        // count+1은 과거에 슬롯이 지워져 번호에 구멍이 생기면(예: 1,2,3,6,7,8) uk_slot(user_id, slot_index)
        // 유니크 제약과 충돌해 완료 트랜잭션 전체가 롤백된다 — 실제 최댓값 기준으로 다음 번호를 잡는다.
        int nextIndex = parkSlotRepository.findTopByUserIdOrderBySlotIndexDesc(userId)
                .map(slot -> slot.getSlotIndex() + 1)
                .orElse(1);
        parkSlotRepository.save(ParkSlot.create(userId, nextIndex, "BASIC", false, milestoneId));

        User user = userRepository.findById(userId).orElseThrow();
        user.earnPoints(MILESTONE_BONUS);
        user.growPopulation(1);

        pointLedgerRepository.save(PointLedger.create(
                userId, date, MILESTONE_BONUS, "MILESTONE_COMPLETE", "MILESTONE", milestoneId));
    }

    @Transactional(readOnly = true)
    public ParkResponse getStatus(Long userId) {
        User user = userRepository.findById(userId).orElseThrow();
        var todayStat = dailyStatRepository.findByUserIdAndStatDate(userId, LocalDate.now());
        int todayVisitors = todayStat.map(DailyStat::getVisitors).orElse(0);
        int todayPointsEarned = todayStat.map(DailyStat::getPointsEarned).orElse(0);
        var slots = parkSlotRepository.findByUserIdOrderBySlotIndexAsc(userId)
                .stream().map(ParkSlotResponse::from).toList();

        return new ParkResponse(user.getPopulation(), user.getPointBalance(), todayVisitors, todayPointsEarned, slots);
    }

    @Transactional(readOnly = true)
    public FriendParkResponse getFriendView(Long hostId) {
        User host = userRepository.findById(hostId).orElseThrow();
        if (!host.isSharePark()) {
            throw new ParkNotSharedException();
        }
        var slots = parkSlotRepository.findByUserIdOrderBySlotIndexAsc(hostId)
                .stream().map(ParkSlotResponse::from).toList();

        return new FriendParkResponse(host.getPopulation(), slots);
    }

    @Transactional
    public void visit(Long visitorId, Long hostId) {
        User host = userRepository.findById(hostId).orElseThrow();
        if (!host.isSharePark()) {
            throw new ParkNotSharedException();
        }

        LocalDate today = LocalDate.now();
        if (parkVisitRepository.existsByVisitorIdAndHostIdAndVisitedOn(visitorId, hostId, today)) {
            return; // 오늘 이미 다녀감 — 조용히 무시
        }
        parkVisitRepository.save(ParkVisit.create(visitorId, hostId, today));

        DailyStat stat = dailyStatRepository.findByUserIdAndStatDate(hostId, today)
                .orElseGet(() -> dailyStatRepository.save(DailyStat.create(hostId, today)));
        if (stat.getVisitors() < DAILY_VISIT_CAP) {
            stat.update(stat.getCompletedCount(), stat.getPointBasis(), stat.getVisitors() + 1, stat.getPointsEarned());
        }
    }
}
