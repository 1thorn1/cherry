// 농장 하늘 — 지금 시각(0~24시, 소수)에 맞는 하늘색·조명·해/달 위치를 계산한다.
// 유니티의 Gradient.Evaluate(t)처럼 몇 개의 기준 시각(키프레임) 사이를 선형으로 섞는다.
// 화면(PixiJS)과 떼어둔 순수 함수라서 테스트로 시간대별 값을 확인할 수 있다.

interface Keyframe {
  hour: number
  top: number // 하늘 위쪽 색
  bottom: number // 지평선 쪽 색
  light: number // 농장 전체에 곱하는 조명색 (흰색 = 그대로)
  night: number // 0 낮 ~ 1 밤. 창문 불빛·별의 밝기
  cloud: number // 구름에 곱하는 색 (구름 그림은 흰색으로 구워 둠)
}

const NIGHT = { top: 0x0f1536, bottom: 0x2b3566, light: 0x6f7bab, night: 1, cloud: 0x4a5482 }
const DAY = { top: 0x69bdee, bottom: 0xcdeefb, light: 0xffffff, night: 0, cloud: 0xffffff }

const KEYFRAMES: Keyframe[] = [
  { hour: 0, ...NIGHT },
  { hour: 4.5, ...NIGHT },
  { hour: 6, top: 0x4c62a3, bottom: 0xf5b48f, light: 0xdcbcb4, night: 0.45, cloud: 0xffcfc0 }, // 새벽
  { hour: 7.5, ...DAY },
  { hour: 16.5, ...DAY },
  { hour: 18, top: 0x5373b4, bottom: 0xffa66c, light: 0xffc8a0, night: 0.1, cloud: 0xffc199 }, // 노을
  { hour: 19.3, top: 0x272a5c, bottom: 0xb3647c, light: 0x9a8db2, night: 0.7, cloud: 0x9e7f9e }, // 해 진 직후
  { hour: 20.5, ...NIGHT },
  { hour: 24, ...NIGHT },
]

export type SkyPhase = '새벽' | '낮' | '노을' | '밤'

export interface Sky {
  phase: SkyPhase
  top: number
  bottom: number
  light: number
  night: number
  cloud: number
  // 하늘을 가로지르는 진행도(0 왼쪽 지평선 → 1 오른쪽 지평선)와 보이는 정도(0~1)
  sun: { t: number; alpha: number }
  moon: { t: number; alpha: number }
}

export function mixColor(from: number, to: number, t: number) {
  const channel = (shift: number) => {
    const a = (from >> shift) & 0xff
    const b = (to >> shift) & 0xff
    return Math.round(a + (b - a) * t) << shift
  }
  return channel(16) | channel(8) | channel(0)
}

// 해·달이 지평선 근처에서 서서히 나타나고 사라지게 — 시작과 끝 fade 시간만큼만 투명도를 깎는다.
function arc(hour: number, rise: number, set: number, fade = 0.6) {
  const length = (set - rise + 24) % 24
  const elapsed = (hour - rise + 24) % 24
  if (elapsed > length) return { t: 0, alpha: 0 }
  const alpha = Math.min(1, elapsed / fade, (length - elapsed) / fade)
  return { t: elapsed / length, alpha }
}

export function skyAt(hour: number): Sky {
  const h = ((hour % 24) + 24) % 24
  const next = KEYFRAMES.findIndex((frame) => frame.hour > h)
  const to = KEYFRAMES[next]
  const from = KEYFRAMES[next - 1]
  const t = (h - from.hour) / (to.hour - from.hour)
  const phase: SkyPhase = h >= 4.5 && h < 7.5 ? '새벽' : h >= 7.5 && h < 16.5 ? '낮' : h >= 16.5 && h < 20.5 ? '노을' : '밤'
  return {
    phase,
    top: mixColor(from.top, to.top, t),
    bottom: mixColor(from.bottom, to.bottom, t),
    light: mixColor(from.light, to.light, t),
    night: from.night + (to.night - from.night) * t,
    cloud: mixColor(from.cloud, to.cloud, t),
    sun: arc(h, 5.5, 19.5),
    moon: arc(h, 18, 6),
  }
}

export function currentHour(date = new Date()) {
  return date.getHours() + date.getMinutes() / 60
}
