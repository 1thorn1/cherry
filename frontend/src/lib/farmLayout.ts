// 이번 달 날짜를 농장 밭 칸(격자 좌표)에 배치한다 — 달력처럼 월~일 7열 × 주.
// 1일이 목요일이면 넷째 칸부터 시작한다. 화면(PixiJS)과 떼어둔 순수 함수라 테스트로 확인할 수 있다.

export interface FarmDay {
  date: string // yyyy-MM-dd
  count: number
}

export interface DayCell extends FarmDay {
  gx: number
  gy: number
  future: boolean
}

export function layoutMonth(days: FarmDay[], today: string, origin = { x: 0, y: 0 }) {
  if (!days.length) return { cells: [] as DayCell[], weeks: 5 }
  const first = new Date(`${days[0].date}T00:00:00`)
  const offset = (first.getDay() + 6) % 7 // 월=0 … 일=6
  const cells: DayCell[] = days.map((day, i) => ({
    ...day,
    gx: origin.x + (offset + i) % 7,
    gy: origin.y + Math.floor((offset + i) / 7),
    future: day.date > today,
  }))
  return { cells, weeks: Math.ceil((offset + days.length) / 7) }
}
