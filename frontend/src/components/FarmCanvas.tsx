import { Application, extend, useApplication, useTick } from '@pixi/react'
import { Assets, BlurFilter, Container, FillGradient, Graphics, Polygon, Sprite, type Texture, type Ticker } from 'pixi.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { currentHour, mixColor, skyAt, type Sky } from '../lib/farmSky'
import type { Season } from '../types/farm'

// @pixi/react는 쓸 클래스만 등록해서 번들을 작게 유지한다 (<pixiSprite> 등으로 쓰게 된다).
extend({ Container, Graphics, Sprite })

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
  'tile_grass', 'tile_soil', 'tile_tilled',
  ...WEEK_CROPS.flatMap((crop) => [1, 2, 3, 4].map((stage) => `${crop}_${stage}`)),
  ...TREE_KINDS.flatMap((kind) => (['green', 'autumn', 'snow'] as TreeSeason[]).map((season) => `tree_${kind}_${season}`)),
  'barn', 'barn_glow', 'house', 'house_glow', 'cloud_1', 'cloud_2', 'cloud_3',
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

const SEASON_TINT: Record<Season, number> = {
  SPRING: 0xffffff,
  SUMMER: 0xfff6dc,
  FALL: 0xf6dcb8,
  WINTER: 0xe4ebf2,
}

export interface FarmDay {
  date: string // yyyy-MM-dd
  count: number
}

// 달력처럼 월~일 7열 × 주. 1일이 수요일이면 셋째 칸부터 시작한다.
interface DayCell extends FarmDay {
  gx: number
  gy: number
  future: boolean
}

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
const TREE_TOP = 150 // 나무 꼭대기가 기준점에서 위로 몇 px인지 (카메라 범위 계산용)
const FIELD_X = 1
const FIELD_Y = 3

function layoutMonth(days: FarmDay[], today: string) {
  if (!days.length) return { cells: [] as DayCell[], weeks: 5 }
  const first = new Date(`${days[0].date}T00:00:00`)
  const offset = (first.getDay() + 6) % 7 // 월=0 … 일=6
  const cells = days.map((day, i) => ({
    ...day,
    gx: FIELD_X + (offset + i) % 7,
    gy: FIELD_Y + Math.floor((offset + i) / 7),
    future: day.date > today,
  }))
  return { cells, weeks: Math.ceil((offset + days.length) / 7) }
}

interface Props {
  days: FarmDay[]
  today: string
  season?: Season
  selected?: string | null
  onSelect?: (date: string) => void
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

  const { cells, weeks } = useMemo(() => layoutMonth(days, today), [days, today])
  const ground = { w: FIELD_X + 7 + 1, h: FIELD_Y + weeks + 1 }

  // 건물은 2×2칸이라 네 칸이 만나는 꼭짓점(칸 중심에서 반 칸씩)이 그림의 기준점이다.
  const buildings = BUILDINGS.map((b) => ({ ...b, ...toScreen(b.gx + 0.5, b.gy + 0.5), zIndex: depth(b.gx + 1, b.gy + 1, 2) }))
  const treeSeason = TREE_SEASON[season]

  // 바닥 마름모가 화면에 꽉 차게 배율·위치를 잡는다 — 카메라 역할. getLocalBounds()는 이미지 위쪽의
  // 투명 여백까지 범위로 쳐서 위가 텅 빈다. 바닥 외곽 + 맨 뒤 나무·건물 지붕 높이만큼만 맞춘다.
  const top = Math.min(...TREES.map((t) => toScreen(t.gx, t.gy).y - TREE_TOP), ...buildings.map((b) => b.y - 130))
  const bottom = toScreen(ground.w - 1, ground.h - 1).y + TILE_H + 12 // +12: 흙 두께
  const bounds = {
    x: toScreen(0, ground.h - 1).x - TILE_W,
    y: top,
    w: toScreen(ground.w - 1, 0).x - toScreen(0, ground.h - 1).x + TILE_W * 2,
    h: bottom - top,
  }
  const PAD = 4
  const scale = Math.max(0, Math.min((size.w - PAD * 2) / bounds.w, (size.h - PAD * 2) / bounds.h))
  const offsetX = (size.w - bounds.w * scale) / 2 - bounds.x * scale
  const offsetY = (size.h - bounds.h * scale) / 2 - bounds.y * scale

  // 칸마다 바닥 하나: 지나간 날은 갈아둔 밭, 아직 안 온 날은 맨흙, 나머지는 잔디.
  const cellAt = new Map(cells.map((cell) => [`${cell.gx},${cell.gy}`, cell]))
  const groundTiles = []
  for (let gy = 0; gy < ground.h; gy++) {
    for (let gx = 0; gx < ground.w; gx++) {
      const cell = cellAt.get(`${gx},${gy}`)
      const name = !cell ? 'tile_grass' : cell.future ? 'tile_soil' : 'tile_tilled'
      groundTiles.push(<Tile key={`g${gx},${gy}`} gx={gx} gy={gy} texture={textures[name]} />)
    }
  }

  return (
    <>
      <SkyBackdrop sky={sky} w={size.w} h={size.h} textures={textures} />
      <pixiContainer x={offsetX} y={offsetY} scale={scale}>
        {/* 시간대 조명은 농장 전체에 색을 곱한다(밤이면 푸르스름하게 어둡게). 컨테이너의 tint는
            자식에게 곱해져 내려간다 — 바닥의 계절 색조와 겹쳐서 적용된다. */}
        <pixiContainer tint={sky.light}>
          {/* 바닥은 두께가 있어서 뒤 칸 옆면이 앞 칸을 덮으면 안 된다. 데이터가 늦게 와서 칸이 나중에
              추가돼도 순서가 꼬이지 않게 형제 순서 대신 zIndex로 정렬한다. */}
          <pixiContainer sortableChildren tint={SEASON_TINT[season]}>{groundTiles}</pixiContainer>
          <pixiContainer sortableChildren>
            {buildings.map((b) => <pixiSprite key={b.name} texture={textures[b.name]} anchor={ANCHOR} x={b.x} y={b.y} zIndex={b.zIndex} />)}
            {TREES.map((t) => <Sway key={`${t.gx},${t.gy}`} {...toScreen(t.gx, t.gy)} zIndex={depth(t.gx, t.gy, 2)} seed={t.gx * 3 + t.gy}>
              <pixiSprite texture={textures[`tree_${t.kind}_${treeSeason}`]} anchor={ANCHOR} />
            </Sway>)}
            {cells.map((cell) => <DayPlot key={cell.date} cell={cell} textures={textures}
              isToday={cell.date === today} isSelected={cell.date === selected} onSelect={onSelect} />)}
          </pixiContainer>
        </pixiContainer>
        {/* 창문 불빛은 조명 바깥에 둬야 밤에 같이 어두워지지 않는다. 빛 번짐(흐린 사본) + 또렷한 창 */}
        {buildings.map((b) => <WindowGlow key={b.name} texture={textures[`${b.name}_glow`]} x={b.x} y={b.y} night={sky.night} />)}
      </pixiContainer>
    </>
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

// 별 자리는 고정 — 새로고침할 때마다 바뀌면 어색하다. 간단한 난수 생성기(LCG)로 매번 같은 배치를 만든다.
const STARS = (() => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  return Array.from({ length: 46 }, () => ({ x: random(), y: random() * 0.55, r: 0.6 + random() * 1.1, group: Math.floor(random() * 3) }))
})()

// 구름: 높이·크기·속도를 조금씩 달리해서 겹쳐 흘러가지 않게 한다. x는 시작 위치(화면 폭 비율).
const CLOUDS = [
  { texture: 'cloud_1', x: 0.05, y: 0.08, scale: 1.0, speed: 9 },
  { texture: 'cloud_2', x: 0.55, y: 0.16, scale: 0.75, speed: 6 },
  { texture: 'cloud_3', x: 0.82, y: 0.04, scale: 0.9, speed: 11 },
  { texture: 'cloud_1', x: 0.3, y: 0.26, scale: 0.6, speed: 5 },
]

// 하늘 배경: 위→지평선 그라데이션, 별(밤), 해·달, 구름, 별똥별. 화면 좌표(카메라 밖)에 그린다.
// 움직임은 전부 useTick(매 프레임 Update)에서 위치·투명도만 바꾼다 — React를 다시 그리지 않아 가볍다.
function SkyBackdrop({ sky, w, h, textures }: { sky: Sky; w: number; h: number; textures: Textures }) {
  const stars = useRef<(Graphics | null)[]>([])
  const sunHalo = useRef<Graphics | null>(null)
  const moonBody = useRef<Container | null>(null)
  const clouds = useRef<(Sprite | null)[]>([])
  const shooting = useRef<Graphics | null>(null)
  const meteor = useRef({ wait: 4, t: -1, x: 0, y: 0 }) // t < 0 이면 쉬는 중
  const time = useRef(0)

  // 해·달은 왼쪽에서 떠서 포물선을 그리며 오른쪽으로 진다. 화면 가운데는 섬이 가리므로 하늘이
  // 보이는 위쪽 띠 안에서만 움직인다.
  const orbit = (t: number) => ({ x: w * (0.06 + t * 0.88), y: h * 0.36 - Math.sin(t * Math.PI) * h * 0.26 })
  const radius = Math.max(10, Math.min(w, h) * 0.045)
  const cloudScale = Math.max(0.5, Math.min(w, h) / 420)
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
      sprite.y = cloud.y * h + Math.sin(t * 0.5 + i) * 2
    })
    // 별똥별: 밤에만, 몇 초에 한 번 왼쪽 위에서 오른쪽 아래로 그어진다
    const m = meteor.current
    const g = shooting.current
    if (!g) return
    if (m.t < 0) {
      m.wait -= dt
      if (m.wait <= 0 && sky.night > 0.6) Object.assign(m, { t: 0, x: w * (0.1 + Math.random() * 0.6), y: h * (0.03 + Math.random() * 0.15) })
      return
    }
    m.t += dt / 0.9
    g.clear()
    if (m.t >= 1) { Object.assign(m, { t: -1, wait: 6 + Math.random() * 10 }); return }
    const len = Math.min(w, h) * 0.22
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
    for (const star of STARS) if (star.group === group) g.circle(star.x * w, star.y * h, star.r).fill(0xffffff)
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

  const drawMoon = useCallback((g: Graphics) => {
    g.clear()
    for (const [scale, alpha] of [[2.4, 0.06], [1.6, 0.12]]) g.circle(0, 0, radius * scale).fill({ color: 0xdfe6ff, alpha })
    // 초승달: 둥근 달에서 살짝 비킨 원을 오려낸다
    g.circle(0, 0, radius).fill(0xf6f1d8)
    g.circle(radius * 0.45, -radius * 0.25, radius * 0.88).cut()
  }, [radius])

  const sun = orbit(sky.sun.t)
  return (
    <pixiContainer>
      <pixiGraphics draw={drawSky} />
      {[0, 1, 2].map((group) => <pixiGraphics key={group} ref={(g) => { stars.current[group] = g }} draw={drawStars(group)} alpha={sky.night} />)}
      <pixiGraphics ref={shooting} draw={() => {}} />
      {sky.moon.alpha > 0 && (
        <pixiContainer ref={moonBody} x={moon.x} y={moon.y} alpha={sky.moon.alpha}>
          <pixiGraphics draw={drawMoon} />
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
        anchor={0.5} scale={cloud.scale * cloudScale} tint={sky.cloud} alpha={1 - sky.night * 0.35} />)}
    </pixiContainer>
  )
}


function Tile({ gx, gy, texture, layer = 0 }: { gx: number; gy: number; texture: Texture; layer?: number }) {
  const { x, y } = toScreen(gx, gy)
  return <pixiSprite texture={texture} anchor={ANCHOR} x={x} y={y} zIndex={depth(gx, gy, layer)} />
}

// Pixi는 이미지의 투명 부분도 사각형 범위 안이면 "눌렸다"고 본다. 작물 그림은 위쪽 여백이
// 커서, 그냥 두면 빈 땅을 눌러도 옆 칸이 반응한다. 칸 마름모 + 작물 높이만큼만 누를 수 있게 한다.
const DAY_HIT = new Polygon([-TILE_W, 0, -TILE_W * 0.5, -72, TILE_W * 0.5, -72, TILE_W, 0, 0, TILE_H])
const DIAMOND = [0, -TILE_H, TILE_W, 0, 0, TILE_H, -TILE_W, 0]

// 하루 한 칸. 누르면 위아래로 눌렸다 튀어오른다 (useTick = 매 프레임 Update).
function DayPlot({ cell, textures, isToday, isSelected, onSelect }:
  { cell: DayCell; textures: Textures; isToday: boolean; isSelected: boolean; onSelect?: (date: string) => void }) {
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
      hitArea={DAY_HIT} onPointerTap={() => { bounce.current = 0; onSelect?.(cell.date) }}>
      <pixiGraphics ref={outline} draw={drawOutline} />
      <pixiContainer ref={crop}>
        {stage > 0 && !cell.future && <pixiSprite texture={textures[`${cropName}_${stage}`]} anchor={ANCHOR} />}
      </pixiContainer>
    </pixiContainer>
  )
}
