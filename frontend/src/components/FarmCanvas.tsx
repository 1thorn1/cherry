import { Application, extend, useApplication, useTick } from '@pixi/react'
import { Assets, BlurFilter, CanvasTextMetrics, Container, FillGradient, Graphics, Polygon, Sprite, Text, TextStyle, type Texture, type Ticker } from 'pixi.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fenceAround, layoutMonth, type DayCell, type FarmDay } from '../lib/farmLayout'
import { currentHour, mixColor, skyAt, type Sky } from '../lib/farmSky'
import type { Season } from '../types/farm'

// @pixi/react는 쓸 클래스만 등록해서 번들을 작게 유지한다 (<pixiSprite> 등으로 쓰게 된다).
extend({ Container, Graphics, Sprite, Text })

// Quaternius 로우폴리 모델(CC0)을 scripts/farm-render로 구운 PNG (public/farm/q).
// 128×192 한 장에 바닥 마름모 윗면 중심이 (64, 150) — 모든 스프라이트를 이 점(anchor)으로
// 칸 중심에 맞추면 블록끼리 이음새 없이 붙는다.
const TILE_W = 64 // 마름모 가로 절반
const TILE_H = 32 // 마름모 세로 절반 (2:1 아이소메트릭)
const ANCHOR = { x: 0.5, y: 150 / 192 }
// 주마다 다른 작물을 심는다 — 밭이 한 줄씩 다른 색으로 보여서 실제 농장처럼 보인다.
// scripts/farm-render/render.mjs의 CROPS와 같은 목록.
const WEEK_CROPS = ['bushberries', 'corn', 'tomato', 'beet', 'pumpkin', 'apple'] as const
type TreeSeason = 'green' | 'autumn' | 'snow'
const TREE_KINDS = ['common1', 'common2', 'pine1', 'pine2'] as const
const TEXTURES = [
  'tile_grass', 'tile_soil', ...[0, 1, 2, 3, 4].map((stage) => `tile_tilled_${stage}`), 'moon', 'sign',
  ...WEEK_CROPS.flatMap((crop) => [1, 2, 3, 4].map((stage) => `${crop}_${stage}`)),
  ...TREE_KINDS.flatMap((kind) => (['green', 'autumn', 'snow'] as TreeSeason[]).map((season) => `tree_${kind}_${season}`)),
  'barn', 'barn_glow', 'house', 'house_glow', 'cloud_1', 'cloud_2', 'cloud_3',
  ...['grass1', 'grass2', 'plant1', 'plant2'].map((name) => `deco_${name}_green`),
  ...['bush1', 'bush2', 'rock1', 'rock2', 'log', 'stump'].flatMap((name) => [`deco_${name}_green`, `deco_${name}_snow`]),
  'deco_flower_red', 'deco_flower_yellow', 'deco_flower_purple',
  ...['hay', 'package_1', 'package_2', 'barrel', 'crate', 'cart', 'bench_1', 'bags'].map((name) => `prop_${name}`),
  // 직접 깎은 모델 (scripts/farm-render/models.js)
  'fence_x', 'fence_z', 'fence_post', 'pond_green', 'pond_snow', 'well',
  ...['white', 'brown'].flatMap((variant) => [0, 1, 2, 3].map((frame) => `chicken_${variant}_${frame}`)),
]
type Textures = Record<string, Texture>

// 깃허브 잔디처럼 그날 완료한 개수만큼 작물이 자란다. 고정 기준이라 같은 노력이면
// 어느 달이든 같은 모습이다 (0 = 갈아만 둔 밭, 1~4 = 작물 단계). ParkPage의 범례와 같은 기준.
const STAGE_MIN = [0, 1, 2, 4, 6]
function stageOf(count: number) {
  return STAGE_MIN.findLastIndex((min) => count >= min)
}

const TREE_SEASON: Record<Season, TreeSeason> = { SPRING: 'green', SUMMER: 'green', FALL: 'autumn', WINTER: 'snow' }

// 격자 → 화면 좌표. gx가 늘면 오른쪽 아래, gy가 늘면 왼쪽 아래로 간다.
function toScreen(gx: number, gy: number) {
  return { x: (gx - gy) * TILE_W, y: (gx + gy) * TILE_H }
}

// 앞쪽 칸이 나중에 그려져야 뒤쪽을 가린다. 같은 칸 안에서는 layer로 순서를 정한다.
function depth(gx: number, gy: number, layer = 0) {
  return (gx + gy) * 10 + layer
}

const GRASS_TOP = 0x8aba56 // tile_grass 윗면 색 (같은 조명으로 구운 값을 그대로 뽑음)

const SEASON_TINT: Record<Season, number> = {
  SPRING: 0xffffff,
  SUMMER: 0xfff6dc,
  FALL: 0xf6dcb8,
  WINTER: 0xe4ebf2,
}

export type { FarmDay }

// 뒷줄(gy 1~2)은 헛간·집 자리, 그 앞부터 밭. 밭 둘레에는 잔디 한 칸씩.
// 건물은 2×2칸, 좌표는 맨 뒤 칸. 그림자가 오른쪽 위로 지므로 뒤에 잔디 한 줄을 둔다.
const BUILDINGS = [
  { name: 'barn', gx: 1, gy: 1 },
  { name: 'house', gx: 5, gy: 1 },
] as const
// 나무는 섬의 뒤쪽 가장자리(위쪽 두 변)에만 — 앞쪽에 두면 밭을 가린다.
const TREES: { kind: typeof TREE_KINDS[number]; gx: number; gy: number }[] = [
  { kind: 'pine1', gx: 0, gy: 0 }, { kind: 'common1', gx: 3, gy: 0 }, { kind: 'common2', gx: 4, gy: 2 },
  { kind: 'pine2', gx: 7, gy: 0 }, { kind: 'common2', gx: 8, gy: 1 }, { kind: 'pine2', gx: 0, gy: 3 },
  { kind: 'common1', gx: 0, gy: 5 }, { kind: 'pine1', gx: 0, gy: 7 },
]
// 빈 들판의 큰 덩어리 몇 개. 여기저기 흩뿌리지 않고 자리를 정해 하나씩만 둔다.
// 연못: 왼쪽 들판 (3×3칸 그림, 바닥에 깔리는 납작한 것이라 땅 층에 그린다). 반지름은 그림(models.js pond)과 같게.
const POND = { gx: -2.6, gy: 4.4, rx: 1.3 * 1.2 * 1.2, ry: 1.3 * 1.2 }
// 우물과 닭 세 마리: 밭 오른쪽 울타리 밖. 닭은 집(우물) 둘레를 조금씩 돌아다닌다.
const WELL = { gx: 9.4, gy: 4.4 }
const CHICKENS = [
  { gx: 8.5, gy: 5.7, variant: 'white' },
  { gx: 9.8, gy: 5.9, variant: 'brown' },
  { gx: 9.0, gy: 6.7, variant: 'white' },
] as const
const TREE_TOP = 150 // 나무 꼭대기가 기준점에서 위로 몇 px인지 (카메라 범위 계산용)
// 지평선: 농장 맨 뒤 꼭짓점(0,0)보다 잔디 두 줄쯤 먼 곳. 그 위로 하늘을 이만큼 보여준다.
const HORIZON_Y = toScreen(0, 0).y - TILE_H * 3
const SKY_HEIGHT = 110

// 들판 장식 종류: 크기, 겨울 버전 유무. 풀·꽃은 겨울엔 숨긴다. (weight는 예전 흩뿌리기용 — 지금은 무리에서 이름으로 고른다)
const DECOR_KINDS = [
  { name: 'grass1', weight: 10, size: 0.5, snow: false, sway: true },
  { name: 'grass2', weight: 6, size: 0.45, snow: false, sway: true },
  { name: 'flower_red', weight: 3, size: 0.42, snow: false, sway: true, plain: true },
  { name: 'flower_yellow', weight: 3, size: 0.42, snow: false, sway: true, plain: true },
  { name: 'flower_purple', weight: 2, size: 0.42, snow: false, sway: true, plain: true },
  { name: 'plant1', weight: 2, size: 0.5, snow: false, sway: true },
  { name: 'plant2', weight: 2, size: 0.5, snow: false, sway: true },
  { name: 'bush1', weight: 2, size: 0.62, snow: true, sway: false },
  { name: 'bush2', weight: 2, size: 0.62, snow: true, sway: false },
  { name: 'rock1', weight: 1, size: 0.5, snow: true, sway: false },
  { name: 'rock2', weight: 0.5, size: 0.45, snow: true, sway: false },
  { name: 'log', weight: 0.5, size: 0.6, snow: true, sway: false },
  { name: 'stump', weight: 0.5, size: 0.55, snow: true, sway: false },
]

// 건물·나무는 키가 커서, 바로 옆(같은 깊이 줄)에 놓인 장식이 지붕·나뭇잎 위에 그려질 수 있다.
// 그래서 칸 자리뿐 아니라 화면에서 그 그림이 덮는 영역(기준점 위쪽 사각형)에도 놓지 않는다.
function hiddenBehindTall(gx: number, gy: number) {
  const p = toScreen(gx, gy)
  const covers = (at: { x: number; y: number }, halfWidth: number, height: number) =>
    Math.abs(p.x - at.x) < halfWidth && p.y < at.y + TILE_H * 1.2 && p.y > at.y - height
  return BUILDINGS.some((b) => covers(toScreen(b.gx + 0.5, b.gy + 0.5), TILE_W * 1.7, 150)) ||
    TREES.some((t) => covers(toScreen(t.gx, t.gy), TILE_W * 0.75, TREE_TOP))
}

// 장식은 들판 전체에 흩뿌리지 않고 몇 군데에만 무리 지어 둔다 — 넓은 잔디에 하나씩 떨어진 풀·꽃은
// 장식이 아니라 얼룩처럼 보였다. 무리 사이 빈 잔디는 일부러 비워 둔다(눈이 쉬는 자리).
// 무리: 가운데(격자), 퍼짐 반지름(칸), 개수, 쓸 장식 이름
// 화면 가장자리에 걸리면 잘린 조각처럼 보여서, 무리는 모두 화면 안쪽에 둔다.
const DECOR_CLUSTERS = [
  { gx: -1.0, gy: 5.8, r: 0.6, count: 5, kinds: ['grass1', 'grass2', 'flower_yellow', 'flower_purple'] }, // 연못 앞 물가
  { gx: 2.3, gy: 10.3, r: 0.6, count: 5, kinds: ['bush2', 'grass1', 'flower_red', 'grass2', 'flower_yellow'] }, // 흙길 왼쪽
  { gx: 10.2, gy: 3.5, r: 0.45, count: 3, kinds: ['grass1', 'flower_yellow', 'grass2'] }, // 우물 옆
]
// 들판에서 밭 앞문으로 들어오는 흙길: 화면 아래 끝에서 문(GATE)까지 살짝 굽어 들어온다.
const GATE = 4
const PATH = [[3.2, 15], [3.5, 13], [3.9, 11.2], [4.0, 9.6]] as const

function clusterDecor(ground: { w: number; h: number }) {
  const random = seededRandom(23)
  // 농장 구역(밭·건물·앞마당)과 연못·우물·닭 자리는 피한다
  const blocked = (gx: number, gy: number) =>
    (gx > -0.6 && gx < ground.w - 0.4 && gy > -0.6 && gy < ground.h + 0.4) || hiddenBehindTall(gx, gy) ||
    ((gx - POND.gx) / (POND.rx + 0.2)) ** 2 + ((gy - POND.gy) / (POND.ry + 0.2)) ** 2 < 1 ||
    Math.hypot(gx - WELL.gx, gy - WELL.gy) < 0.7 || (gx > 7.8 && gx < 10.8 && gy > 5 && gy < 7.6) || // 닭 마당
    (Math.abs(gx - 3.8) < 0.55 && gy > 8) // 흙길
  return DECOR_CLUSTERS.flatMap((cluster, c) => {
    const items: { key: string; gx: number; gy: number; kind: typeof DECOR_KINDS[number]; flip: boolean; size: number }[] = []
    for (let i = 0; i < 40 && items.length < cluster.count; i++) {
      const angle = random() * Math.PI * 2
      const r = Math.sqrt(random()) * cluster.r
      const gx = cluster.gx + Math.cos(angle) * r
      const gy = cluster.gy + Math.sin(angle) * r
      const name = cluster.kinds[items.length % cluster.kinds.length]
      const kind = DECOR_KINDS.find((k) => k.name === name) ?? DECOR_KINDS[0]
      const flip = random() < 0.5
      if (blocked(gx, gy)) continue
      items.push({ key: `${c}-${items.length}`, gx, gy, kind, flip, size: kind.size * (0.85 + random() * 0.3) })
    }
    return items
  })
}

// 앞마당 소품 묶음. 한 칸에 한 묶음, 칸 안에서 조금씩 비껴 놓아 자연스럽게. 앞 묶음부터 건물에 가까운 칸에 놓인다.
// [그림, 칸 안 위치(gx, gy 오프셋), 크기]
type PropPiece = [name: string, dx: number, dy: number, size: number]
// 여섯 묶음이 여기저기 흩어져 어수선해서 세 묶음으로 줄였다.
const YARD_SETS: PropPiece[][] = [
  [['package_2', -0.15, -0.1, 0.66], ['package_1', 0.22, 0.18, 0.55]], // 건초 더미
  [['barrel', -0.2, 0, 0.4], ['barrel', 0.06, -0.22, 0.4], ['crate', 0.22, 0.2, 0.4]],
  [['cart', 0, 0, 0.75], ['bags', 0.3, 0.25, 0.4]],
]

// 농장 안 빈 칸(밭·건물·나무가 아닌 잔디 칸)을 건물 앞에서 가까운 순으로 골라 소품 묶음을 놓는다.
// 달마다 1일의 요일이 달라 밭 모양이 바뀌므로 매번 계산한다.
function placeYard(ground: { w: number; h: number }) {
  // 울타리 안(밭 직사각형)은 날짜가 없는 빈 칸이어도 쓰지 않는다 — 밭 안에 상자가 놓이면 어수선하다
  const taken = (gx: number, gy: number) =>
    (gx >= FIELD_X && gx <= FIELD_X + 6 && gy >= FIELD_Y && gy < ground.h - 1) ||
    BUILDINGS.some((b) => gx >= b.gx && gx <= b.gx + 1 && gy >= b.gy && gy <= b.gy + 1) ||
    TREES.some((t) => t.gx === gx && t.gy === gy)
  // 건물 정면(문이 있는 쪽, gy가 커지는 방향)과 옆면 바로 앞
  const fronts = BUILDINGS.flatMap((b) => [{ gx: b.gx + 0.5, gy: b.gy + 2.2 }, { gx: b.gx + 2.2, gy: b.gy + 0.5 }])
  const free = []
  for (let gy = 0; gy < ground.h; gy++) {
    for (let gx = 0; gx < ground.w; gx++) {
      if (taken(gx, gy) || hiddenBehindTall(gx, gy)) continue // 건물·나무 뒤에 가려지는 칸은 빼고
      const distance = Math.min(...fronts.map((p) => Math.hypot(p.gx - gx, p.gy - gy)))
      if (distance < 3) free.push({ gx, gy, distance })
    }
  }
  free.sort((a, b) => a.distance - b.distance)
  return free.slice(0, YARD_SETS.length).flatMap((spot, i) =>
    YARD_SETS[i].map(([name, dx, dy, size], j) => ({ key: `${i}-${j}`, name, gx: spot.gx + dx, gy: spot.gy + dy, size })))
}

// 잔디 면에 옅은 얼룩(밝은 풀·짙은 풀)을 깔아 단색이 밋밋하지 않게 한다. 아이소 비율(2:1) 타원.
const MEADOW_PATCHES = (() => {
  const random = seededRandom(5)
  return Array.from({ length: 36 }, () => ({
    gx: -10 + random() * 30, gy: -4 + random() * 24, r: (1.2 + random() * 2.4) * TILE_W, light: random() < 0.5,
  }))
})()
const FIELD_X = 1
const FIELD_Y = 3


interface Props {
  days: FarmDay[]
  today: string
  season?: Season
  selected?: string | null
  onSelect?: (date: string | null) => void // null = 선택 해제 (빈 들판을 누름)
}

// 지금 시각(시 단위 소수). 1분마다 다시 읽는다. 주소에 ?hour=19.5 를 붙이면 그 시각으로 고정 —
// 밤·노을 화면을 낮에도 확인해 보려는 용도.
function useHour() {
  const fixed = useMemo(() => {
    const value = Number(new URLSearchParams(window.location.search).get('hour') ?? NaN)
    return Number.isFinite(value) ? value : null
  }, [])
  const [hour, setHour] = useState(() => currentHour())
  useEffect(() => {
    if (fixed !== null) return
    const id = window.setInterval(() => setHour(currentHour()), 60_000)
    return () => window.clearInterval(id)
  }, [fixed])
  return fixed ?? hour
}

export default function FarmCanvas({ days, today, season = 'SPRING', selected = null, onSelect }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [textures, setTextures] = useState<Textures | null>(null)
  const sky = skyAt(useHour())

  // Resources.Load와 비슷한 역할. 비동기라 다 받기 전까지는 캔버스를 비워둔다.
  useEffect(() => {
    let alive = true
    const urls = TEXTURES.map((name) => ({ alias: name, src: `/farm/q/${name}.png` }))
    Assets.load(urls).then((loaded) => { if (alive) setTextures(loaded as Textures) })
    return () => { alive = false }
  }, [])

  const grown = days.filter((day) => day.count > 0).length
  return (
    // 그림을 받기 전에도 하늘색은 먼저 깔아둬서 빈 칸이 번쩍이지 않게 한다
    <div ref={wrapRef} className="relative aspect-[16/10] w-full overflow-hidden [&>canvas]:absolute [&>canvas]:inset-0" role="img"
      style={{ background: `linear-gradient(${hex(sky.top)}, ${hex(sky.bottom)})` }}
      aria-label={`이번 달 농장, 지금은 ${sky.phase}. ${days.length}일 중 ${grown}일에 작물이 자랐어요.`}>
      {textures && (
        <Application resizeTo={wrapRef} backgroundAlpha={0} antialias autoDensity resolution={window.devicePixelRatio || 1}>
          <FarmWorld textures={textures} days={days} today={today} season={season} selected={selected} onSelect={onSelect} sky={sky} />
        </Application>
      )}
    </div>
  )
}

function hex(color: number) {
  return `#${color.toString(16).padStart(6, '0')}`
}

function FarmWorld({ textures, days, today, season, selected, onSelect, sky }:
  Required<Omit<Props, 'onSelect'>> & Pick<Props, 'onSelect'> & { textures: Textures; sky: Sky }) {
  // 첫 렌더 때는 Pixi 초기화(렌더러 생성)가 아직 안 끝나서 app.screen을 읽으면 터진다.
  const { app, isInitialised } = useApplication()
  const [size, setSize] = useState({ w: 0, h: 0 })

  // 컨테이너 크기가 바뀌면(화면 회전, 창 크기) 다시 맞춘다.
  useEffect(() => {
    if (!isInitialised) return
    const onResize = () => setSize({ w: app.screen.width, h: app.screen.height })
    app.renderer.on('resize', onResize)
    onResize()
    return () => { app.renderer.off('resize', onResize) }
  }, [app, isInitialised])

  const { cells, weeks } = useMemo(() => layoutMonth(days, today, { x: FIELD_X, y: FIELD_Y }), [days, today])
  const ground = { w: FIELD_X + 7 + 1, h: FIELD_Y + weeks + 1 }

  // 건물은 2×2칸이라 네 칸이 만나는 꼭짓점(칸 중심에서 반 칸씩)이 그림의 기준점이다.
  const buildings = BUILDINGS.map((b) => ({ ...b, ...toScreen(b.gx + 0.5, b.gy + 0.5), zIndex: depth(b.gx + 1, b.gy + 1, 2) }))
  const treeSeason = TREE_SEASON[season]

  // 바닥 마름모가 화면에 꽉 차게 배율·위치를 잡는다 — 카메라 역할. getLocalBounds()는 이미지 위쪽의
  // 투명 여백까지 범위로 쳐서 위가 텅 빈다. 주인공인 밭과 건물만 맞추고(가장자리 나무는 잘려도 된다 —
  // 들판은 화면 밖으로 이어지니까), 위로는 지평선 너머 하늘 한 뼘을 더 넣는다.
  const fieldLeft = toScreen(FIELD_X - 0.5, FIELD_Y + weeks - 0.5)
  const fieldRight = toScreen(FIELD_X + 6.5, FIELD_Y - 0.5)
  const fieldBottom = toScreen(FIELD_X + 6.5, FIELD_Y + weeks - 0.5)
  const left = Math.min(fieldLeft.x, ...buildings.map((b) => b.x - TILE_W * 1.6)) - TILE_W * 0.5
  const right = Math.max(fieldRight.x, ...buildings.map((b) => b.x + TILE_W * 1.6)) + TILE_W * 0.5
  const top = Math.min(...buildings.map((b) => b.y - 140), HORIZON_Y - SKY_HEIGHT)
  const bottom = fieldBottom.y + TILE_H
  const bounds = { x: left, y: top, w: right - left, h: bottom - top }
  const PAD = 4
  const scale = Math.max(0, Math.min((size.w - PAD * 2) / bounds.w, (size.h - PAD * 2) / bounds.h))
  const offsetX = (size.w - bounds.w * scale) / 2 - bounds.x * scale
  const offsetY = (size.h - bounds.h * scale) / 2 - bounds.y * scale

  // 지평선 위는 하늘, 아래는 끝없이 이어지는 땅이다.
  const horizon = offsetY + HORIZON_Y * scale

  // 땅: 지평선 아래를 잔디 한 장으로 끝까지 채운다 — 섬처럼 떠 보이지 않게. 잔디를 칸(타일)으로 깔면
  // 타일 경계가 격자무늬로 보여서, 잔디는 이음새 없는 면 하나로 칠하고 밭 칸만 타일로 올린다
  // (밭 흙 두께가 살짝 보여서 두둑이 올라온 것처럼 보인다). 색은 잔디 타일 윗면과 같은 색.
  const weeksRef = weeks
  const world = { x: -offsetX / scale, y: (horizon - offsetY) / scale, w: size.w / scale, h: (size.h - horizon) / scale }
  const drawMeadow = useCallback((g: Graphics) => {
    g.clear()
    if (!(world.w > 0 && world.h > 0)) return
    g.rect(world.x, world.y, world.w, world.h + 2).fill(GRASS_TOP)
    for (const patch of MEADOW_PATCHES) {
      const { x, y } = toScreen(patch.gx, patch.gy)
      if (y < world.y) continue
      // 겹친 타원 세 겹으로 가장자리를 부드럽게
      for (const k of [1, 0.75, 0.5]) g.ellipse(x, y, patch.r * k, (patch.r * k) / 2).fill({ color: patch.light ? 0xa2cc68 : 0x76a443, alpha: 0.1 })
    }
    // 흙길: 길을 따라 작은 아이소 타원을 촘촘히 찍어 가장자리가 고르지 않은 밟힌 흙을 만든다.
    // 바깥은 옅게(풀이 섞인 가장자리), 안쪽은 진하게. 문 앞 마지막 구간은 밭 앞줄까지 이어 붙인다.
    const front = FIELD_Y + weeksRef - 0.5
    const points = [...PATH.map(([gx, gy]) => [gx, gy]), [GATE, front - 1]] // 밭 칸 아래로 들어가는 끝은 칸에 가려진다
    const wobble = seededRandom(17)
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, ay] = points[i], [bx, by] = points[i + 1]
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 6)
      for (let k = 0; k < steps; k++) {
        const t = k / steps
        const { x, y } = toScreen(ax + (bx - ax) * t + (wobble() - 0.5) * 0.08, ay + (by - ay) * t)
        if (y < world.y) continue
        const r = TILE_W * (0.36 + wobble() * 0.06)
        g.ellipse(x, y, r, r / 2).fill({ color: 0xc8a477, alpha: 0.35 })
        g.ellipse(x, y, r * 0.7, r * 0.35).fill({ color: 0xb48c5e, alpha: 0.55 })
      }
    }
  }, [world.x, world.y, world.w, world.h, weeksRef])
  const decor = useMemo(() => clusterDecor({ w: ground.w, h: ground.h }), [ground.w, ground.h])
  const yard = useMemo(() => placeYard({ w: ground.w, h: ground.h }), [ground.w, ground.h])
  const winter = season === 'WINTER'
  // 지금 들여다보는 칸: 마우스를 올린 칸(데스크톱)이 먼저, 없으면 누른 칸(모바일·클릭).
  // 그 칸만 또렷하고 나머지 밭은 흐려진다.
  const [hovered, setHovered] = useState<string | null>(null)
  const focus = hovered ?? selected
  const focusCell = cells.find((cell) => cell.date === focus) ?? null
  // 흙 색 = 그날 완료 단계 (깃허브 잔디처럼 많이 한 날일수록 짙은 흙). 아직 안 온 날은 맨흙.
  const fieldTiles = cells.map((cell) => <Tile key={cell.date} gx={cell.gx} gy={cell.gy} dim={!!focus && focus !== cell.date}
    texture={textures[cell.future ? 'tile_soil' : `tile_tilled_${stageOf(cell.count)}`]} />)
  const fence = useMemo(() => fenceAround({ x: FIELD_X, y: FIELD_Y, weeks, gate: GATE }), [weeks])
  const pond = toScreen(POND.gx, POND.gy)

  // 같은 카메라(위치·배율)·같은 조명을 쓰는 두 층: 땅(하늘보다 뒤) / 농장 물건(하늘보다 앞)
  const camera = { x: offsetX, y: offsetY, scale }
  return (
    <>
      {/* 시간대 조명은 색을 곱한다(밤이면 푸르스름하게 어둡게). 컨테이너의 tint는 자식에게 곱해져
          내려간다 — 바닥의 계절 색조와 겹쳐서 적용된다. */}
      <pixiContainer {...camera} tint={sky.light}>
        {/* 바닥은 두께가 있어서 뒤 칸 옆면이 앞 칸을 덮으면 안 된다. 데이터가 늦게 와서 칸이 나중에
            추가돼도 순서가 꼬이지 않게 형제 순서 대신 zIndex로 정렬한다. */}
        <pixiContainer tint={SEASON_TINT[season]}>
          {/* 빈 들판을 누르면 선택 해제 */}
          <pixiGraphics draw={drawMeadow} eventMode="static" onPointerTap={() => onSelect?.(null)} />
          <pixiSprite texture={textures[winter ? 'pond_snow' : 'pond_green']} anchor={ANCHOR} x={pond.x} y={pond.y} />
          {!winter && <PondGlints x={pond.x} y={pond.y} night={sky.night} />}
          <pixiContainer sortableChildren>{fieldTiles}</pixiContainer>
        </pixiContainer>
      </pixiContainer>
      <SkyBackdrop sky={sky} w={size.w} horizon={horizon} textures={textures} />
      <Horizon w={size.w} y={horizon} scale={scale} sky={sky} textures={textures} treeSeason={treeSeason} />
      <pixiContainer {...camera}>
        <pixiContainer sortableChildren tint={sky.light}>
          {decor.map((d) => {
            if (winter && !d.kind.snow) return null
            const name = d.kind.plain ? `deco_${d.kind.name}` : `deco_${d.kind.name}_${winter ? 'snow' : 'green'}`
            const sprite = <pixiSprite texture={textures[name]} anchor={ANCHOR} scale={{ x: d.flip ? -d.size : d.size, y: d.size }} />
            const at = { ...toScreen(d.gx, d.gy), zIndex: depth(d.gx, d.gy, 1) }
            return d.kind.sway
              ? <Sway key={d.key} {...at} seed={d.gx + d.gy}>{sprite}</Sway>
              : <pixiContainer key={d.key} {...at}>{sprite}</pixiContainer>
          })}
          {yard.map((p) => <pixiSprite key={p.key} texture={textures[`prop_${p.name}`]} anchor={ANCHOR}
            {...toScreen(p.gx, p.gy)} scale={p.size} zIndex={depth(p.gx, p.gy, 1)} />)}
          {buildings.map((b) => <pixiSprite key={b.name} texture={textures[b.name]} anchor={ANCHOR} x={b.x} y={b.y} zIndex={b.zIndex} />)}
          {fence.map((f) => <pixiSprite key={`${f.name}${f.gx},${f.gy}`} texture={textures[f.name]} anchor={ANCHOR} {...toScreen(f.gx, f.gy)} zIndex={f.z} />)}
          <pixiSprite texture={textures.well} anchor={ANCHOR} {...toScreen(WELL.gx, WELL.gy)} zIndex={depth(WELL.gx, WELL.gy, 2)} />
          {sky.night < 0.5 && CHICKENS.map((c, i) => <Chicken key={i} home={c} frames={[0, 1, 2, 3].map((k) => textures[`chicken_${c.variant}_${k}`])} seed={i + 1} />)}
          {TREES.map((t) => <Sway key={`${t.gx},${t.gy}`} {...toScreen(t.gx, t.gy)} zIndex={depth(t.gx, t.gy, 2)} seed={t.gx * 3 + t.gy}>
            <pixiSprite texture={textures[`tree_${t.kind}_${treeSeason}`]} anchor={ANCHOR} />
          </Sway>)}
          <WeekdaySigns texture={textures.sign} front={FIELD_Y + weeks - 0.5} focusCol={focusCell ? focusCell.gx - FIELD_X : null} />
          {cells.map((cell) => <DayPlot key={cell.date} cell={cell} textures={textures} dim={!!focus && focus !== cell.date}
            isToday={cell.date === today} isSelected={cell.date === selected} onSelect={onSelect}
            onHover={(on) => setHovered((current) => (on ? cell.date : current === cell.date ? null : current))} />)}
        </pixiContainer>
        {/* 말풍선은 조명 바깥에 — 밤에도 글자가 어두워지지 않게 */}
        {focusCell && <FocusLabel cell={focusCell} scale={scale} />}
        {/* 창문 불빛은 조명 바깥에 둬야 밤에 같이 어두워지지 않는다. 빛 번짐(흐린 사본) + 또렷한 창 */}
        {buildings.map((b) => <WindowGlow key={b.name} texture={textures[`${b.name}_glow`]} x={b.x} y={b.y} night={sky.night} />)}
      </pixiContainer>
    </>
  )
}

// 지평선에 늘어선 먼 숲 + 땅 위로 옅게 깔린 안개. 멀리 있는 것일수록 하늘색에 묻히게(공기 원근법)
// 작고 푸르스름하게 그린다. 나무 배치는 고정 난수라 새로고침해도 같다.
function Horizon({ w, y, scale, sky, textures, treeSeason }:
  { w: number; y: number; scale: number; sky: Sky; textures: Textures; treeSeason: TreeSeason }) {
  const step = TILE_W * scale * 0.42
  const trees = useMemo(() => {
    const random = seededRandom(11)
    const row = (far: boolean) => {
      const gap = step * (far ? 0.7 : 1)
      return Array.from({ length: Math.ceil(w / Math.max(gap, 1)) + 2 }, (_, i) => ({
        x: (i - 0.5) * gap + random() * gap * 0.8,
        y: (far ? -3 : 2) * scale + random() * 4 * scale,
        kind: TREE_KINDS[Math.floor(random() * TREE_KINDS.length)],
        size: far ? 0.2 + random() * 0.1 : 0.3 + random() * 0.24,
        flip: random() < 0.5,
      })).filter(() => far || random() < 0.75) // 앞줄은 듬성듬성
    }
    return { far: row(true), near: row(false) }
  }, [w, step, scale])

  const drawHaze = useCallback((g: Graphics) => {
    g.clear()
    if (!w) return
    const r = (sky.bottom >> 16) & 0xff, gr = (sky.bottom >> 8) & 0xff, b = sky.bottom & 0xff
    const haze = new FillGradient({
      type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local',
      colorStops: [{ offset: 0, color: `rgba(${r},${gr},${b},0.75)` }, { offset: 1, color: `rgba(${r},${gr},${b},0)` }],
    })
    g.rect(0, y - 2, w, 46 * scale + 2).fill(haze)
  }, [w, y, scale, sky.bottom])

  return (
    <pixiContainer>
      {([['far', 0.6], ['near', 0.35]] as const).map(([rowName, haze]) => (
        <pixiContainer key={rowName} tint={mixColor(sky.light, 0x9db3c9, haze)} alpha={0.95}>
          {trees[rowName].map((t, i) => <pixiSprite key={i} texture={textures[`tree_${t.kind}_${treeSeason}`]} anchor={ANCHOR}
            x={t.x} y={y + t.y + 6 * scale} scale={{ x: (t.flip ? -1 : 1) * t.size * scale, y: t.size * scale }} />)}
        </pixiContainer>
      ))}
      <pixiGraphics draw={drawHaze} />
    </pixiContainer>
  )
}

// 나무가 바람에 천천히 흔들린다 (작물보다 느리고 작게)
function Sway({ x, y, zIndex, seed, children }: { x: number; y: number; zIndex: number; seed: number; children: React.ReactNode }) {
  const node = useRef<Container | null>(null)
  const time = useRef(seed * 1.3)
  useTick(useCallback((ticker: Ticker) => {
    time.current += ticker.deltaMS / 1000
    if (node.current) node.current.skew.x = Math.sin(time.current * 0.8) * 0.02
  }, []))
  return <pixiContainer ref={node} x={x} y={y} zIndex={zIndex}>{children}</pixiContainer>
}

// 연못 물결 반짝임: 물 위 아무 데나 짧은 빛줄기가 생겼다 사라진다. 밤엔 달빛처럼 푸르고 약하게.
// 위치는 물 안쪽(가장자리 60%) 타원에서 고른다 — 아이소 화면에선 원이 가로 2 : 세로 1 타원이 된다.
function PondGlints({ x, y, night }: { x: number; y: number; night: number }) {
  const g = useRef<Graphics | null>(null)
  const glints = useRef(Array.from({ length: 6 }, (_, i) => ({ t: i / 6, x: 0, y: 0, len: 0 })))
  const random = useMemo(() => seededRandom(31), [])
  useTick(useCallback((ticker: Ticker) => {
    const graphics = g.current
    if (!graphics) return
    graphics.clear()
    for (const glint of glints.current) {
      glint.t += ticker.deltaMS / 2600
      if (glint.t >= 1 || glint.len === 0) {
        glint.t %= 1
        const angle = random() * Math.PI * 2
        const r = Math.sqrt(random()) * 0.6
        const dx = Math.cos(angle) * r * POND.rx * 0.8
        const dy = Math.sin(angle) * r * POND.ry * 0.8
        Object.assign(glint, { x: (dx - dy) * TILE_W, y: (dx + dy) * TILE_H - 2, len: 3 + random() * 5 })
      }
      const alpha = Math.sin(glint.t * Math.PI) * (night > 0.5 ? 0.3 : 0.6)
      graphics.moveTo(glint.x - glint.len, glint.y).lineTo(glint.x + glint.len, glint.y)
        .stroke({ width: 1.5, color: night > 0.5 ? 0xcfe0ff : 0xffffff, alpha, cap: 'round' })
    }
  }, [night, random]))
  return <pixiGraphics ref={g} x={x} y={y} draw={() => {}} />
}

// 닭: 뼈대(리깅)로 자세를 잡아 구운 네 장면을 갈아 끼워 움직인다 — 0 서 있기, 1 반쯤 숙임, 2 쪼기, 3 갸웃.
// 가만히 있다가 → 모이를 몇 번 쪼거나 / 고개를 갸웃하거나 / 집(home) 둘레 가까운 곳으로 종종걸음.
// React 상태 대신 매 프레임(useTick) 그림·위치만 바꾼다.
const PECK = [1, 2, 1, 2, 1, 0]
const CHICKEN_SIZE = 1.25 // 실제 비율이면 너무 작아 점처럼 보여서 조금 과장한다
function Chicken({ home, frames, seed }: { home: { gx: number; gy: number }; frames: Texture[]; seed: number }) {
  const node = useRef<Container | null>(null)
  const sprite = useRef<Sprite | null>(null)
  const random = useMemo(() => seededRandom(seed * 97), [seed])
  const state = useRef({ mode: 'idle' as 'idle' | 'peck' | 'look' | 'walk', wait: 1 + seed, step: 0, gx: home.gx, gy: home.gy, tx: home.gx, ty: home.gy, face: 1, t: 0 })
  useTick(useCallback((ticker: Ticker) => {
    const s = state.current
    const dt = ticker.deltaMS / 1000
    s.t += dt
    s.wait -= dt
    let frame = 0
    let hop = 0
    if (s.mode === 'peck') {
      frame = PECK[Math.min(PECK.length - 1, Math.floor(s.step))]
      s.step += dt / 0.13
      if (s.step >= PECK.length) s.mode = 'idle'
    } else if (s.mode === 'look') {
      frame = 3
      if (s.wait <= 0) s.mode = 'idle'
    } else if (s.mode === 'walk') {
      const dx = s.tx - s.gx, dy = s.ty - s.gy
      const dist = Math.hypot(dx, dy)
      const speed = 0.35 * dt
      if (dist <= speed) { s.gx = s.tx; s.gy = s.ty; s.mode = 'idle' } else { s.gx += (dx / dist) * speed; s.gy += (dy / dist) * speed }
      hop = Math.abs(Math.sin(s.t * 14)) * 1.6 // 종종걸음
    }
    if (s.mode === 'idle' && s.wait <= 0) {
      const pick = random()
      const rest = 1.2 + random() * 2.5 // 다음 행동까지 쉬는 시간
      if (pick < 0.45) Object.assign(s, { mode: 'peck', step: 0, wait: rest })
      else if (pick < 0.65) Object.assign(s, { mode: 'look', wait: 0.8 + random() })
      else {
        const angle = random() * Math.PI * 2
        const r = 0.15 + random() * 0.35
        s.tx = home.gx + Math.cos(angle) * r
        s.ty = home.gy + Math.sin(angle) * r
        // 화면 가로 이동 방향으로 몸을 돌린다 (그림은 오른쪽을 본다)
        const screenDx = (s.tx - s.gx) - (s.ty - s.gy)
        if (Math.abs(screenDx) > 0.02) s.face = screenDx > 0 ? 1 : -1
        Object.assign(s, { mode: 'walk', wait: rest })
      }
    }
    const n = node.current
    const sp = sprite.current
    if (!n || !sp) return
    const p = toScreen(s.gx, s.gy)
    n.position.set(p.x, p.y - hop)
    n.zIndex = depth(s.gx, s.gy, 2)
    sp.texture = frames[frame]
    sp.scale.x = s.face * CHICKEN_SIZE
  }, [frames, home.gx, home.gy, random]))
  return (
    <pixiContainer ref={node} {...toScreen(home.gx, home.gy)} zIndex={depth(home.gx, home.gy, 2)}>
      <pixiSprite ref={sprite} texture={frames[0]} anchor={ANCHOR} scale={CHICKEN_SIZE} />
    </pixiContainer>
  )
}

// 창문 불빛은 촛불처럼 아주 조금씩 일렁인다 (박자가 다른 사인파 두 개를 섞어 불규칙하게)
function WindowGlow({ texture, x, y, night }: { texture: Texture; x: number; y: number; night: number }) {
  const blur = useMemo(() => new BlurFilter({ strength: 6, quality: 3 }), [])
  const node = useRef<Container | null>(null)
  const time = useRef(x * 0.01)
  useTick(useCallback((ticker: Ticker) => {
    const t = (time.current += ticker.deltaMS / 1000)
    if (node.current) node.current.alpha = 0.9 + Math.sin(t * 6.3) * 0.05 + Math.sin(t * 13.7) * 0.04
  }, []))
  if (night < 0.05) return null
  return (
    <pixiContainer ref={node} x={x} y={y}>
      <pixiSprite texture={texture} anchor={ANCHOR} alpha={night * 0.9} filters={[blur]} blendMode="add" />
      <pixiSprite texture={texture} anchor={ANCHOR} alpha={night} />
    </pixiContainer>
  )
}

// 별·먼 숲 배치는 고정 — 새로고침할 때마다 바뀌면 어색하다. 간단한 난수 생성기(LCG)로 매번 같은 배치를 만든다.
function seededRandom(start: number) {
  let seed = start
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}
const STARS = (() => {
  const random = seededRandom(7)
  return Array.from({ length: 46 }, () => ({ x: random(), y: random() * 0.55, r: 0.6 + random() * 1.1, group: Math.floor(random() * 3) }))
})()

// moon.png 안에서 달 가운데 자리(기준점 위 0.45칸)와 달 지름(픽셀)
const MOON_ANCHOR = { x: 0.5, y: 115 / 192 }
const MOON_PX = 76

// 구름: 높이·크기·속도를 조금씩 달리해서 겹쳐 흘러가지 않게 한다. x는 시작 위치(화면 폭 비율).
const CLOUDS = [
  { texture: 'cloud_1', x: 0.05, y: 0.08, scale: 1.0, speed: 9 },
  { texture: 'cloud_2', x: 0.55, y: 0.16, scale: 0.75, speed: 6 },
  { texture: 'cloud_3', x: 0.82, y: 0.04, scale: 0.9, speed: 11 },
  { texture: 'cloud_1', x: 0.3, y: 0.26, scale: 0.6, speed: 5 },
]

// 하늘: 화면 위 ~ 지평선(horizon)까지. 그라데이션, 별(밤), 해·달, 구름, 별똥별. 화면 좌표(카메라 밖)에 그린다.
// 움직임은 전부 useTick(매 프레임 Update)에서 위치·투명도만 바꾼다 — React를 다시 그리지 않아 가볍다.
function SkyBackdrop({ sky, w, horizon: h, textures }: { sky: Sky; w: number; horizon: number; textures: Textures }) {
  const stars = useRef<(Graphics | null)[]>([])
  const sunHalo = useRef<Graphics | null>(null)
  const moonBody = useRef<Container | null>(null)
  const clouds = useRef<(Sprite | null)[]>([])
  const shooting = useRef<Graphics | null>(null)
  const meteor = useRef({ wait: 4, t: -1, x: 0, y: 0 }) // t < 0 이면 쉬는 중
  const time = useRef(0)

  // 해·달은 왼쪽 지평선에서 떠서 포물선을 그리며 오른쪽 지평선으로 진다.
  const radius = Math.max(9, Math.min(w * 0.03, h * 0.12))
  const orbit = (t: number) => ({ x: w * (0.06 + t * 0.88), y: h - Math.sin(t * Math.PI) * (h - radius * 2) })
  const cloudScale = Math.max(0.25, Math.min(w / 900, h / 220))
  const moon = orbit(sky.moon.t)

  useTick(useCallback((ticker: Ticker) => {
    const dt = ticker.deltaMS / 1000
    const t = (time.current += dt)
    // 별 세 무리가 서로 다른 박자로 반짝인다
    stars.current.forEach((g, i) => { if (g) g.alpha = sky.night * (0.65 + Math.sin(t * (1.1 + i * 0.4) + i * 2) * 0.35) })
    // 햇무리가 천천히 숨 쉬듯 커졌다 작아진다
    if (sunHalo.current) sunHalo.current.scale.set(1 + Math.sin(t * 1.2) * 0.07)
    // 달은 둥실둥실 위아래로
    if (moonBody.current) moonBody.current.y = moon.y + Math.sin(t * 0.7) * radius * 0.12
    // 구름은 오른쪽으로 흘러가다 화면 밖으로 나가면 왼쪽에서 다시 들어온다
    const span = w + 260 * cloudScale
    clouds.current.forEach((sprite, i) => {
      if (!sprite) return
      const cloud = CLOUDS[i]
      sprite.x = ((cloud.x * w + t * cloud.speed * cloudScale) % span) - 130 * cloudScale
      sprite.y = (0.12 + cloud.y * 1.9) * h + Math.sin(t * 0.5 + i) * 2
    })
    // 별똥별: 밤에만, 몇 초에 한 번 왼쪽 위에서 오른쪽 아래로 그어진다
    const m = meteor.current
    const g = shooting.current
    if (!g) return
    if (m.t < 0) {
      m.wait -= dt
      if (m.wait <= 0 && sky.night > 0.6) Object.assign(m, { t: 0, x: w * (0.1 + Math.random() * 0.6), y: h * (0.05 + Math.random() * 0.3) })
      return
    }
    m.t += dt / 0.9
    g.clear()
    if (m.t >= 1) { Object.assign(m, { t: -1, wait: 6 + Math.random() * 10 }); return }
    const len = Math.min(w * 0.22, h * 0.6)
    const head = { x: m.x + len * m.t, y: m.y + len * 0.45 * m.t }
    const fade = Math.sin(m.t * Math.PI) // 나타났다가 사라진다
    const tail = { x: head.x - len * 0.6, y: head.y - len * 0.27 }
    g.moveTo(tail.x, tail.y).lineTo(head.x, head.y).stroke({ width: 7, color: 0xcfe0ff, alpha: fade * 0.18 }) // 번짐
    g.moveTo(tail.x, tail.y).lineTo(head.x, head.y).stroke({ width: 2.5, color: 0xffffff, alpha: fade * 0.9 })
    g.circle(head.x, head.y, 3).fill({ color: 0xffffff, alpha: fade })
  }, [sky.night, w, h, moon.y, radius, cloudScale]))

  const drawSky = useCallback((g: Graphics) => {
    g.clear()
    if (!w || !h) return
    const gradient = new FillGradient({
      type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local',
      colorStops: [{ offset: 0, color: sky.top }, { offset: 1, color: sky.bottom }],
    })
    g.rect(0, 0, w, h).fill(gradient)
  }, [sky.top, sky.bottom, w, h])

  const drawStars = useCallback((group: number) => (g: Graphics) => {
    g.clear()
    for (const star of STARS) if (star.group === group) g.circle(star.x * w, (star.y / 0.55) * h * 0.92, star.r).fill(0xffffff)
  }, [w, h])

  // 낮에는 노란 해, 지평선 가까이 가면 주황으로
  const sunColor = mixColor(0xffb15c, 0xfff2a8, Math.sin(sky.sun.t * Math.PI))
  const drawSunHalo = useCallback((g: Graphics) => {
    g.clear()
    for (const [scale, alpha] of [[2.6, 0.08], [1.8, 0.16], [1.3, 0.3]]) g.circle(0, 0, radius * scale).fill({ color: sunColor, alpha })
  }, [radius, sunColor])
  const drawSun = useCallback((g: Graphics) => {
    g.clear()
    g.circle(0, 0, radius).fill(sunColor)
  }, [radius, sunColor])

  // 달무리만 그린다. 달 자체는 농장과 같은 조명으로 구운 로우폴리 그림(moon.png).
  // (예전엔 같은 그림 안에서 원을 오려 초승달을 만들었는데, 오린 자리에 달무리가 비쳐 원 두 개가 겹친 것처럼 보였다)
  const drawMoonHalo = useCallback((g: Graphics) => {
    g.clear()
    for (const [scale, alpha] of [[2.6, 0.05], [1.8, 0.09], [1.3, 0.12]]) g.circle(0, 0, radius * scale).fill({ color: 0xdfe6ff, alpha })
  }, [radius])

  const sun = orbit(sky.sun.t)
  return (
    <pixiContainer>
      <pixiGraphics draw={drawSky} />
      {[0, 1, 2].map((group) => <pixiGraphics key={group} ref={(g) => { stars.current[group] = g }} draw={drawStars(group)} alpha={sky.night} />)}
      <pixiGraphics ref={shooting} draw={() => {}} />
      {sky.moon.alpha > 0 && (
        <pixiContainer ref={moonBody} x={moon.x} y={moon.y} alpha={sky.moon.alpha}>
          <pixiGraphics draw={drawMoonHalo} />
          <pixiSprite texture={textures.moon} anchor={MOON_ANCHOR} scale={(radius * 2.2) / MOON_PX} />
        </pixiContainer>
      )}
      {sky.sun.alpha > 0 && (
        <pixiContainer x={sun.x} y={sun.y} alpha={sky.sun.alpha}>
          <pixiGraphics ref={sunHalo} draw={drawSunHalo} />
          <pixiGraphics draw={drawSun} />
        </pixiContainer>
      )}
      {/* 구름은 해·달 앞을 지나간다. 밤엔 어둡고 조금 투명하게 */}
      {CLOUDS.map((cloud, i) => <pixiSprite key={i} ref={(s) => { clouds.current[i] = s }} texture={textures[cloud.texture]}
        anchor={0.5} scale={cloud.scale * cloudScale} tint={sky.cloud} alpha={1 - sky.night * 0.55} />)}
    </pixiContainer>
  )
}


function Tile({ gx, gy, texture, layer = 0, dim = false }: { gx: number; gy: number; texture: Texture; layer?: number; dim?: boolean }) {
  const { x, y } = toScreen(gx, gy)
  return <pixiSprite texture={texture} anchor={ANCHOR} x={x} y={y} zIndex={depth(gx, gy, layer)} tint={dim ? DIM_TINT : 0xffffff} />
}

const DIM_TINT = 0x9a9a9a // 들여다보는 칸 말고 나머지 밭을 어둡게 (색을 곱한다)

// 들여다보는 칸 위 말풍선 "11월 14일 (토) · 5개" + 그 줄 끝(왼쪽 울타리 밖)에 주차.
// 요일은 앞 울타리 팻말이 늘 보여주니, 주차만 볼 때 띄운다.
// 세계 좌표(카메라 배율이 곱해짐) 안에 두되, 글자 크기는 화면에서 늘 같게 1/scale로 되돌린다.
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']
const LABEL_FONT = '"IBM Plex Sans KR", system-ui, sans-serif'
function FocusLabel({ cell, scale }: { cell: DayCell; scale: number }) {
  if (!(scale > 0)) return null
  const [, month, day] = cell.date.split('-').map(Number)
  const weekday = WEEKDAYS[cell.gx - FIELD_X]
  const week = cell.gy - FIELD_Y + 1
  const main = `${month}월 ${day}일 (${weekday}) · ${cell.future ? '아직 오지 않은 날' : `${cell.count}개`}`
  const above = toScreen(cell.gx, cell.gy)
  return (
    <>
      {/* 높이는 농장 좌표(작물 키만큼 위)로 잡아야 화면이 작아져도 칸에서 멀어지지 않는다. dy는 화면 픽셀 */}
      <Chip text={main} x={above.x} y={above.y - 62} dy={-12} scale={scale} strong />
      <Chip text={`${week}주차`} {...toScreen(FIELD_X - 1.05, cell.gy)} dy={0} scale={scale} />
    </>
  )
}

// 요일 팻말: 앞 울타리 바깥, 열마다 하나. 깃허브 잔디의 요일 줄처럼 "이 열은 금요일"을 늘 알려준다.
// 글자는 팻말 판 면(아이소 x축)을 따라 기울여 얹는다 — skew.y = atan(32/64)이면 글자 가로줄이 판의 가로선과 같은 기울기.
// 문(GATE) 열은 흙길 한가운데라 팻말을 문 왼쪽 기둥 옆으로 비켜 세운다. 들여다보는 열의 팻말은 붉은 글씨로 살짝 커진다.
const SIGN_FACE = { x: -2.8, y: -18.2 } // sign.png 판 가운데가 기준점에서 떨어진 거리 (models.js sign과 짝)
const SIGN_SKEW = Math.atan(TILE_H / TILE_W)
const SIGN_STYLE = new TextStyle({ fontFamily: LABEL_FONT, fontSize: 16, fontWeight: '700', fill: 0x5e3b22 })
const SIGN_STYLE_ON = new TextStyle({ fontFamily: LABEL_FONT, fontSize: 16, fontWeight: '700', fill: 0xa84632 })
function WeekdaySigns({ texture, front, focusCol }: { texture: Texture; front: number; focusCol: number | null }) {
  return (
    <>
      {WEEKDAYS.map((day, col) => {
        const gx = FIELD_X + col - (FIELD_X + col === GATE ? 0.42 : 0)
        const gy = front + 0.3
        const on = focusCol === col
        return (
          // 팻말은 울타리보다 카메라 쪽 — 같은 열·오른쪽 이웃 울타리 토막(앞 끝 기준 z)보다 나중에 그린다
          <pixiContainer key={day} {...toScreen(gx, gy)} zIndex={(gx + front + 1.6) * 10} scale={on ? 1.15 : 1} alpha={focusCol !== null && !on ? 0.6 : 1}>
            <pixiSprite texture={texture} anchor={ANCHOR} />
            <pixiText text={day} style={on ? SIGN_STYLE_ON : SIGN_STYLE} anchor={0.5} x={SIGN_FACE.x} y={SIGN_FACE.y} skew={{ x: 0, y: SIGN_SKEW }} />
          </pixiContainer>
        )
      })}
    </>
  )
}

// 칩: --surface 바탕 + --line 테두리 + 8px 모서리 + --ink 글자 (디자인 시스템 '칩')
function Chip({ text, x, y, dy, scale, strong = false }: { text: string; x: number; y: number; dy: number; scale: number; strong?: boolean }) {
  const style = useMemo(() => new TextStyle({ fontFamily: LABEL_FONT, fontSize: strong ? 13 : 12, fontWeight: strong ? '600' : '500', fill: strong ? 0x33271b : 0x6e5c47 }), [strong])
  const size = CanvasTextMetrics.measureText(text, style)
  const pad = { x: 8, y: 4 }
  const w = size.width + pad.x * 2
  const h = size.height + pad.y * 2
  const draw = useCallback((g: Graphics) => {
    g.clear()
    g.roundRect(-w / 2, -h / 2, w, h, 8).fill(0xfffcf6).stroke({ width: 1, color: 0xe6dccb })
  }, [w, h])
  return (
    <pixiContainer x={x} y={y} scale={1 / scale}>
      <pixiContainer y={dy}>
        <pixiGraphics draw={draw} />
        <pixiText text={text} style={style} anchor={0.5} />
      </pixiContainer>
    </pixiContainer>
  )
}

// Pixi는 이미지의 투명 부분도 사각형 범위 안이면 "눌렸다"고 본다. 작물 그림은 위쪽 여백이
// 커서, 그냥 두면 빈 땅을 눌러도 옆 칸이 반응한다. 칸 마름모 + 작물 높이만큼만 누를 수 있게 한다.
const DAY_HIT = new Polygon([-TILE_W, 0, -TILE_W * 0.5, -72, TILE_W * 0.5, -72, TILE_W, 0, 0, TILE_H])
const DIAMOND = [0, -TILE_H, TILE_W, 0, 0, TILE_H, -TILE_W, 0]

// 하루 한 칸. 누르면 위아래로 눌렸다 튀어오른다 (useTick = 매 프레임 Update).
function DayPlot({ cell, textures, isToday, isSelected, dim, onSelect, onHover }:
  { cell: DayCell; textures: Textures; isToday: boolean; isSelected: boolean; dim: boolean; onSelect?: (date: string) => void; onHover: (on: boolean) => void }) {
  const { x, y } = toScreen(cell.gx, cell.gy)
  const crop = useRef<Container | null>(null)
  const outline = useRef<Graphics | null>(null)
  const bounce = useRef(1) // 0→1로 진행, 1이면 정지
  const time = useRef(cell.gx * 0.9 + cell.gy * 1.7) // 칸마다 흔들리는 박자를 다르게

  useTick(useCallback((ticker: Ticker) => {
    time.current += ticker.deltaMS / 1000
    const node = crop.current
    if (node) {
      node.skew.x = Math.sin(time.current * 1.3) * 0.03 // 바람에 살랑
      if (bounce.current < 1) {
        bounce.current = Math.min(1, bounce.current + ticker.deltaMS / 450)
        const t = bounce.current
        const squash = Math.sin(t * Math.PI * 3) * (1 - t) * 0.25
        node.scale.set(1 + squash * 0.6, 1 - squash)
      }
    }
    // 오늘 칸 테두리는 천천히 숨 쉬듯 밝아졌다 어두워진다
    if (outline.current && isToday && !isSelected) outline.current.alpha = 0.55 + Math.sin(time.current * 2.4) * 0.35
  }, [isToday, isSelected]))

  const drawOutline = useCallback((g: Graphics) => {
    g.clear()
    if (!isToday && !isSelected) return
    g.poly(DIAMOND).stroke({ width: isSelected ? 4 : 3, color: isSelected ? 0xffffff : 0xffe7a3, alpha: 1 })
  }, [isToday, isSelected])

  const stage = stageOf(cell.count)
  const cropName = WEEK_CROPS[(cell.gy - FIELD_Y) % WEEK_CROPS.length]
  return (
    <pixiContainer x={x} y={y} zIndex={depth(cell.gx, cell.gy, 2)} eventMode="static" cursor="pointer"
      hitArea={DAY_HIT} onPointerTap={() => { bounce.current = 0; onSelect?.(cell.date) }}
      onPointerOver={() => onHover(true)} onPointerOut={() => onHover(false)}>
      <pixiGraphics ref={outline} draw={drawOutline} />
      <pixiContainer ref={crop} alpha={dim ? 0.35 : 1}>
        {stage > 0 && !cell.future && <pixiSprite texture={textures[`${cropName}_${stage}`]} anchor={ANCHOR} />}
      </pixiContainer>
    </pixiContainer>
  )
}
