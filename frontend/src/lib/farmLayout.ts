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

export interface FencePiece {
  name: 'fence_x' | 'fence_z' | 'fence_post'
  gx: number
  gy: number
  z: number // 그리는 순서 (FarmCanvas의 depth와 같은 눈금: (gx+gy)*10 + 층)
}

// 밭(7열 × weeks주) 둘레에 울타리를 친다 — 왼쪽·앞쪽·오른쪽 세 변. 뒤쪽은 헛간·집 앞마당과 이어지게 비운다.
// 울타리 한 토막 = 칸 한 변 길이, 토막 그림에는 시작점(-0.5 쪽) 말뚝만 있어서 오른쪽 변 끝에만 말뚝 하나를 더 꽂는다.
// 그리는 순서: 앞·오른쪽 변은 밭보다 카메라에 가까워 작물보다 나중에(토막의 앞 끝 기준),
// 왼쪽 변은 밭 뒤에 있어 그 줄 작물보다 먼저(토막 가운데 기준) 그린다.
// gate: 앞 울타리에서 비워 둘 칸(gx) — 들판 쪽 흙길이 이 문으로 들어온다. 문 양옆엔 말뚝을 세운다.
export function fenceAround(field: { x: number; y: number; weeks: number; gate?: number }): FencePiece[] {
  const x0 = field.x - 0.5
  const x1 = field.x + 6.5
  const front = field.y + field.weeks - 0.5
  const pieces: FencePiece[] = []
  for (let gy = field.y; gy < field.y + field.weeks; gy++) {
    pieces.push({ name: 'fence_z', gx: x0, gy, z: (x0 + gy) * 10 + 1 })
    pieces.push({ name: 'fence_z', gx: x1, gy, z: (x1 + gy + 0.5) * 10 + 3 })
  }
  for (let gx = field.x; gx <= field.x + 6; gx++) {
    if (gx === field.gate) {
      // 문 자리: 토막은 빼고, 이 토막이 세워 주던 왼쪽 말뚝만 남긴다 (오른쪽 말뚝은 다음 토막에 있다)
      pieces.push({ name: 'fence_post', gx: gx - 0.5, gy: front, z: (gx + front) * 10 + 3 })
      continue
    }
    pieces.push({ name: 'fence_x', gx, gy: front, z: (gx + front + 0.5) * 10 + 3 })
  }
  pieces.push({ name: 'fence_post', gx: x1, gy: front, z: (x1 + front) * 10 + 3 })
  return pieces
}
