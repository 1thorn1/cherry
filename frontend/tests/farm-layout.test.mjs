import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fenceAround, layoutMonth } from '../src/lib/farmLayout.ts'

function month(year, month) {
  const last = new Date(year, month, 0).getDate()
  return Array.from({ length: last }, (_, i) => ({ date: `${year}-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`, count: 0 }))
}

test('2026년 10월은 31칸, 1일이 목요일이라 넷째 칸부터, 5주', () => {
  const { cells, weeks } = layoutMonth(month(2026, 10), '2026-10-15')
  assert.equal(cells.length, 31)
  assert.equal(weeks, 5)
  assert.deepEqual([cells[0].gx, cells[0].gy], [3, 0]) // 목요일, 첫 주
  assert.deepEqual([cells[30].gx, cells[30].gy], [5, 4]) // 31일 = 토요일, 다섯째 주
})

test('칸이 겹치지 않는다 — 모든 날짜가 서로 다른 자리', () => {
  for (const [y, m] of [[2026, 2], [2026, 3], [2026, 10], [2027, 2]]) {
    const { cells } = layoutMonth(month(y, m), '2026-10-15')
    const spots = new Set(cells.map((c) => `${c.gx},${c.gy}`))
    assert.equal(spots.size, cells.length, `${y}-${m}`)
    assert.equal(cells.length, new Date(y, m, 0).getDate())
  }
})

test('6주에 걸치는 달도 있다 (2026년 8월: 토요일 시작, 31일)', () => {
  const { weeks } = layoutMonth(month(2026, 8), '2026-10-15')
  assert.equal(weeks, 6)
})

test('오늘 이후는 아직 오지 않은 날', () => {
  const { cells } = layoutMonth(month(2026, 10), '2026-10-15')
  assert.equal(cells.filter((c) => c.future).length, 16)
})

test('울타리는 밭 세 변을 빈틈없이 두르고, 뒤쪽(앞마당 쪽)은 비운다', () => {
  const pieces = fenceAround({ x: 1, y: 3, weeks: 5 })
  const sides = pieces.filter((p) => p.name === 'fence_z')
  const front = pieces.filter((p) => p.name === 'fence_x')
  assert.equal(sides.length, 10) // 왼쪽 5 + 오른쪽 5
  assert.equal(front.length, 7)
  assert.ok(pieces.every((p) => p.gy > 2.5)) // 밭 뒤 변(gy 2.5)에는 없다
  // 앞쪽 울타리는 마지막 주 바로 앞 경계선에
  assert.ok(front.every((p) => p.gy === 7.5))
  // 오른쪽 앞 모서리에 끝 말뚝
  assert.deepEqual(pieces.filter((p) => p.name === 'fence_post').map((p) => [p.gx, p.gy]), [[7.5, 7.5]])
})

test('앞쪽 울타리는 바로 뒤 작물보다 나중에 그린다 (작물이 울타리 위로 올라오지 않게)', () => {
  const pieces = fenceAround({ x: 1, y: 3, weeks: 5 })
  const cropZ = (gx, gy) => (gx + gy) * 10 + 2
  for (const p of pieces.filter((p) => p.name === 'fence_x')) {
    assert.ok(p.z > cropZ(p.gx, 7))
    assert.ok(p.z > cropZ(p.gx + 1, 7)) // 오른쪽 이웃 칸 작물도 울타리 끝을 덮지 않게
  }
})

test('문을 내면 그 칸 울타리만 빠지고 양옆 말뚝은 남는다', () => {
  const pieces = fenceAround({ x: 1, y: 3, weeks: 5, gate: 4 })
  const front = pieces.filter((p) => p.gy === 7.5)
  assert.ok(!front.some((p) => p.name === 'fence_x' && p.gx === 4))
  assert.equal(front.filter((p) => p.name === 'fence_x').length, 6)
  assert.ok(front.some((p) => p.name === 'fence_post' && p.gx === 3.5)) // 왼쪽 말뚝
  assert.ok(front.some((p) => p.name === 'fence_x' && p.gx === 5)) // 오른쪽 말뚝은 다음 토막(4.5)에
})
