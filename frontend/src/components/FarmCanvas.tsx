import { Application, extend, useApplication, useTick } from '@pixi/react'
import { Assets, Container, Graphics, Polygon, Sprite, type Texture, type Ticker } from 'pixi.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Season } from '../types/farm'

// @pixi/react는 쓸 클래스만 등록해서 번들을 작게 유지한다 (<pixiSprite> 등으로 쓰게 된다).
extend({ Container, Graphics, Sprite })

// Quaternius 로우폴리 모델(CC0)을 scripts/farm-render로 구운 PNG (public/farm/q).
// 128×192 한 장에 바닥 마름모 윗면 중심이 (64, 150) — 모든 스프라이트를 이 점(anchor)으로
// 칸 중심에 맞추면 블록끼리 이음새 없이 붙는다.
const TILE_W = 64 // 마름모 가로 절반
const TILE_H = 32 // 마름모 세로 절반 (2:1 아이소메트릭)
const ANCHOR = { x: 0.5, y: 150 / 192 }
const TEXTURES = [
  'tile_grass', 'tile_soil', 'tile_tilled',
  'bushberries_1', 'bushberries_2', 'bushberries_3', 'bushberries_4',
] as const
type TextureName = typeof TEXTURES[number]

// 깃허브 잔디처럼 그날 완료한 개수만큼 작물이 자란다. 고정 기준이라 같은 노력이면
// 어느 달이든 같은 모습이다 (0 = 갈아만 둔 밭). ParkPage의 범례와 같은 순서.
const CROP_STAGES: { min: number; texture: TextureName | null }[] = [
  { min: 0, texture: null },
  { min: 1, texture: 'bushberries_1' },
  { min: 2, texture: 'bushberries_2' },
  { min: 4, texture: 'bushberries_3' },
  { min: 6, texture: 'bushberries_4' },
]
function stageOf(count: number) {
  return CROP_STAGES.findLastIndex((stage) => count >= stage.min)
}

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

const FIELD_X = 1 // 밭 둘레에 잔디 한 칸씩
const FIELD_Y = 1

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

export default function FarmCanvas({ days, today, season = 'SPRING', selected = null, onSelect }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [textures, setTextures] = useState<Record<TextureName, Texture> | null>(null)

  // Resources.Load와 비슷한 역할. 비동기라 다 받기 전까지는 캔버스를 비워둔다.
  useEffect(() => {
    let alive = true
    const urls = TEXTURES.map((name) => ({ alias: name, src: `/farm/q/${name}.png` }))
    Assets.load(urls).then((loaded) => { if (alive) setTextures(loaded as Record<TextureName, Texture>) })
    return () => { alive = false }
  }, [])

  const grown = days.filter((day) => day.count > 0).length
  return (
    <div ref={wrapRef} className="relative aspect-[16/10] w-full overflow-hidden [&>canvas]:absolute [&>canvas]:inset-0" role="img"
      aria-label={`이번 달 농장. ${days.length}일 중 ${grown}일에 작물이 자랐어요.`}>
      {textures && (
        <Application resizeTo={wrapRef} backgroundAlpha={0} antialias autoDensity resolution={window.devicePixelRatio || 1}>
          <FarmWorld textures={textures} days={days} today={today} season={season} selected={selected} onSelect={onSelect} />
        </Application>
      )}
    </div>
  )
}

function FarmWorld({ textures, days, today, season, selected, onSelect }:
  Required<Omit<Props, 'onSelect'>> & Pick<Props, 'onSelect'> & { textures: Record<TextureName, Texture> }) {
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

  // 바닥 마름모가 화면에 꽉 차게 배율·위치를 잡는다 — 카메라 역할. getLocalBounds()는 이미지 위쪽의
  // 투명 여백까지 범위로 쳐서 위가 텅 빈다. 바닥 외곽 + 맨 뒷줄 작물 키만큼만 맞춘다.
  const bounds = {
    x: toScreen(0, ground.h - 1).x - TILE_W,
    y: toScreen(0, 0).y - TILE_H - 40,
    w: toScreen(ground.w - 1, 0).x - toScreen(0, ground.h - 1).x + TILE_W * 2,
    h: toScreen(ground.w - 1, ground.h - 1).y - toScreen(0, 0).y + TILE_H * 2 + 52, // +12: 흙 두께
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
      const name: TextureName = !cell ? 'tile_grass' : cell.future ? 'tile_soil' : 'tile_tilled'
      groundTiles.push(<Tile key={`g${gx},${gy}`} gx={gx} gy={gy} texture={textures[name]} />)
    }
  }

  return (
    <pixiContainer x={offsetX} y={offsetY} scale={scale}>
      {/* 바닥은 두께가 있어서 뒤 칸 옆면이 앞 칸을 덮으면 안 된다. 데이터가 늦게 와서 칸이 나중에
          추가돼도 순서가 꼬이지 않게 형제 순서 대신 zIndex로 정렬한다. */}
      <pixiContainer sortableChildren tint={SEASON_TINT[season]}>{groundTiles}</pixiContainer>
      <pixiContainer sortableChildren>
        {cells.map((cell) => <DayPlot key={cell.date} cell={cell} textures={textures}
          isToday={cell.date === today} isSelected={cell.date === selected} onSelect={onSelect} />)}
      </pixiContainer>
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
  { cell: DayCell; textures: Record<TextureName, Texture>; isToday: boolean; isSelected: boolean; onSelect?: (date: string) => void }) {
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

  const stage = CROP_STAGES[stageOf(cell.count)]
  return (
    <pixiContainer x={x} y={y} zIndex={depth(cell.gx, cell.gy, 2)} eventMode="static" cursor="pointer"
      hitArea={DAY_HIT} onPointerTap={() => { bounce.current = 0; onSelect?.(cell.date) }}>
      <pixiGraphics ref={outline} draw={drawOutline} />
      <pixiContainer ref={crop}>
        {stage.texture && !cell.future && <pixiSprite texture={textures[stage.texture]} anchor={ANCHOR} />}
      </pixiContainer>
    </pixiContainer>
  )
}
