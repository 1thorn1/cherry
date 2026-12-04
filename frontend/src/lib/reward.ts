import type { Task } from '../types/task'

// 보상 칩(+N)에 보여줄 "대략 이만큼 받아요" 값. 실제 적립은 서버(ParkService + RewardRules)가 정하고,
// 여기 숫자는 그 규칙을 그대로 따라 계산한 예상치다. 서버 값이 바뀌면 같이 바꿔야 한다 (스펙 A-8).
//   기본값: 일반 할 일 2 · 반복 1
//   숙성:   전날 이전에 적음·반복·마일스톤 1.0 / 같은 날 3시간+ 1.0 / 30분~3시간 0.6 / 30분 안 0.25
//   곡선:   그날 1~3번째 1.0 / 4~6번째 0.5 / 7번째~ 0.1
//   그날 적립 = min(floor(기준값 합계 × (1 + 농장 규모 × 0.01)), 100)
//   마일스톤 완료 50 (고정)
// 서버는 그날 전체 완료 순서로 세는데, 여기선 이 화면의 완료 목록만 보고 센다 — 다른 날짜 할 일을
// 오늘 끝냈다면 조금 어긋날 수 있다(예상치라 괜찮다).
const UNIT = 10 // 기준값은 0.1점 단위 (서버 RewardRules.UNIT)
const BASE_PER_TASK = 2 * UNIT
const BASE_PER_ROUTINE = 1 * UNIT
const POPULATION_BONUS_RATE = 0.01
const FRESH_MS = 30 * 60_000
const YOUNG_MS = 3 * 60 * 60_000
export const DAILY_POINT_CAP = 100
export const MILESTONE_REWARD = 50

type RewardTask = Pick<Task, 'id' | 'routine_id' | 'milestone_id' | 'created_at' | 'completed_at'>

function localDate(time: Date) {
  return `${time.getFullYear()}-${time.getMonth() + 1}-${time.getDate()}`
}

// 숙성 배율: 적어 둔 지 오래된 할 일일수록 제대로 자란다 (서버 RewardRules.ripeness)
export function ripeness(task: RewardTask, completedAt: Date) {
  if (task.routine_id !== null || task.milestone_id !== null) return 1
  const created = task.created_at ? new Date(task.created_at) : completedAt // 없으면 방금 적은 것
  if (localDate(created) !== localDate(completedAt) && created < completedAt) return 1 // 전날 이전에 적어 둠
  const age = completedAt.getTime() - created.getTime()
  if (age < FRESH_MS) return 0.25
  if (age < YOUNG_MS) return 0.6
  return 1
}

// 줄어드는 곡선: 그날 n번째(1부터) 적립의 배율 (서버 RewardRules.orderRate)
export function orderRate(n: number) {
  return n <= 3 ? 1 : n <= 6 ? 0.5 : 0.1
}

function basisFor(task: RewardTask, rate: number, order: number) {
  const base = task.routine_id !== null ? BASE_PER_ROUTINE : BASE_PER_TASK
  return Math.max(1, Math.round(base * rate * orderRate(order)))
}

function pointsFor(basis: number, population: number) {
  return Math.min(Math.floor((basis / UNIT) * (1 + population * POPULATION_BONUS_RATE)), DAILY_POINT_CAP)
}

// 하루를 서버처럼 순서대로 흉내 낸다: 끝낸 것은 완료 시각 순, 남은 것은 "지금 이 순서대로 끝낸다면".
// 할 일마다 그날 적립이 얼마나 늘었는지(+N)와, 받은 합계·다 끝내면 받을 합계를 돌려준다.
// 서버도 그날 누적 합계에서 내림하므로, 할 일 하나씩 따로 계산해 더하면 숫자가 어긋난다.
export function dayRewards(done: RewardTask[], todo: RewardTask[], population: number, now = new Date()) {
  const byId = new Map<number, number>()
  let basis = 0
  let points = 0
  const add = (task: RewardTask, order: number, at: Date) => {
    basis += basisFor(task, ripeness(task, at), order)
    const next = pointsFor(basis, population)
    byId.set(task.id, next - points)
    points = next
  }
  const finished = [...done].sort((a, b) => (a.completed_at ?? '').localeCompare(b.completed_at ?? ''))
  finished.forEach((task, i) => add(task, i + 1, task.completed_at ? new Date(task.completed_at) : now))
  const earned = points
  todo.forEach((task, i) => add(task, finished.length + i + 1, now))
  return { byId, earned, possible: points }
}
