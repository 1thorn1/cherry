-- 할 일 보상에 숙성(0.25·0.6)·곡선(0.5·0.1) 배율이 붙으면서 point_basis를 0.1점 단위로 센다 (RewardRules.UNIT = 10).
-- 이미 쌓인 행을 그대로 두면 오늘 완료가 있던 사람은 다음 완료 때 기준값이 1/10로 읽혀 포인트가 갑자기 깎인다
-- (V13 → V14와 같은 함정). 기존 값을 같은 뜻의 0.1점 단위로 바꿔 둔다.
UPDATE daily_stat SET point_basis = point_basis * 10;
