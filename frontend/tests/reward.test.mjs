import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dayRewards, ripeness } from '../src/lib/reward.ts'

// 서버 RewardRulesTest·ParkServiceTest와 같은 숫자가 나와야 한다 (스펙 A-8)
const at = (hhmm, day = 29) => `2026-11-${day}T${hhmm}:00`
const task = (id, created, completed = null, extra = {}) =>
  ({ id, routine_id: null, milestone_id: null, created_at: created, completed_at: completed, ...extra })

test('숙성: 30분 안 0.25, 3시간 안 0.6, 그 이상·전날 적음·반복·마일스톤 1', () => {
  const noon = new Date(at('12:00'))
  assert.equal(ripeness(task(1, at('11:55')), noon), 0.25)
  assert.equal(ripeness(task(1, at('11:30')), noon), 0.6)
  assert.equal(ripeness(task(1, at('09:00')), noon), 1)
  assert.equal(ripeness(task(1, at('23:50', 28)), new Date(at('00:10'))), 1)
  assert.equal(ripeness(task(1, at('11:59'), null, { routine_id: 3 }), noon), 1)
  assert.equal(ripeness(task(1, at('11:59'), null, { milestone_id: 3 }), noon), 1)
  assert.equal(ripeness(task(1, null), noon), 0.25) // 생성 시각이 없으면 방금 적은 것
})

test('서버와 같은 누적: 바로 적은 것 0.5 + 2 + 2 + 넷째 절반 1 = 5.5 → 5', () => {
  const done = [
    task(1, at('11:55'), at('12:00')),
    task(2, at('08:00'), at('12:10')),
    task(3, at('08:00'), at('12:20')),
    task(4, at('08:00'), at('12:30')),
  ]
  const { byId, earned } = dayRewards(done, [], 0)
  assert.deepEqual([1, 2, 3, 4].map((id) => byId.get(id)), [0, 2, 2, 1])
  assert.equal(earned, 5)
})

test('50개를 바로 만들어 체크해도 미리 적은 5개보다 적게 받는다', () => {
  const now = new Date(at('20:00'))
  const farmed = Array.from({ length: 50 }, (_, i) => task(i + 1, at('19:59')))
  const honest = Array.from({ length: 5 }, (_, i) => task(i + 1, at('08:00', 28)))
  assert.ok(dayRewards([], farmed, 0, now).possible < dayRewards([], honest, 0, now).possible)
  assert.equal(dayRewards([], honest, 0, now).possible, 8)
})

test('끝낸 것은 완료 시각 순서로 센다 (목록 순서와 무관)', () => {
  const yesterday = at('20:00', 28) // 전날 적어 둔 것만 써서 숙성은 모두 1
  const done = [task(2, yesterday, at('15:00')), task(1, yesterday, at('10:00'))]
  const later = Array.from({ length: 3 }, (_, i) => task(10 + i, yesterday, at(`16:0${i}`)))
  const { byId } = dayRewards([...done, ...later], [], 0)
  assert.equal(byId.get(1), 2) // 10시 = 첫째
  assert.equal(byId.get(12), 1) // 16:02 = 다섯째 → 절반
})
