import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layoutMonth } from '../src/lib/farmLayout.ts'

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
