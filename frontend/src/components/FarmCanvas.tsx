import { Application, extend, useApplication, useTick } from '@pixi/react'
import { Assets, Container, Graphics, Polygon, Sprite, type Texture, type Ticker } from 'pixi.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Season } from '../types/farm'

// @pixi/react는 쓸 클래스만 등록해서 번들을 작게 유지한다 (<pixiSprite> 등으로 쓰게 된다).
extend({ Container, Graphics, Sprite })

// Kenney Isometric Miniature Farm (CC0) — public/farm/kenney/License.txt.
// 원본 256×512를 절반으로 줄여 넣었다. 바닥 마름모 윗면 중심이 이미지의 (64, 219) —
// 모든 타일을 이 점(anchor)으로 칸 중심에 맞추면 블록끼리 이음새 없이 붙는다.
const TILE_W = 64 // 마름모 가로 절반
const TILE_H = 32 // 마름모 세로 절반 (2:1 아이소메트릭)
const ANCHOR = { x: 0.5, y: 438 / 512 }
const WALL_HEIGHT = 78 // 벽 한 층 높이. 지붕을 이만큼 올려서 얹는다
const TEXTURES = [
  'dirt_N', 'dirtFarmland_N', 'cornYoung_N', 'cornYoungDouble_N', 'corn_N', 'cornDouble_N',
  'hayBales_N', 'hayBalesStacked_N', 'sacksCrate_N',
  'fenceLow_N', 'fenceLow_W', 'fenceLow_E', 'fenceLow_S', 'planks_N',
  'woodWall_E', 'woodWall_S', 'woodWall_W', 'woodWallDoorClosed_N', 'woodWallWindow_W',
  'roofSingle_N', 'roofSingleWall_N', 'chimneyBase_N',
] as const
type TextureName = typeof TEXTURES[number]

// 깃허브 잔디처럼 그날 완료한 개수만큼 작물이 자란다. 고정 기준이라 같은 노력이면
// 어느 달이든 같은 모습이다 (0 = 갈아만 둔 밭).
const CROP_STAGES: { min: number; texture: TextureName | null; label: string }[] = [
  { min: 0, texture: null, label: '0개' },
  { min: 1, texture: 'cornYoung_N', label: '1개' },
  { min: 2, texture: 'cornYoungDouble_N', label: '2~3개' },
  { min: 4, texture: 'corn_N', label: '4~5개' },
  { min: 6, texture: 'cornDouble_N', label: '6개 이상' },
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

// 갈아둔 밭(지나간 날)은 바깥 흙보다 진하게 — 31칸이 한눈에 칸으로 읽히게 한다.
const TILLED_TINT = 0xb08560

const SEASON_TINT: Record<Season, number> = {
  SPRING: 0xffffff,
  SUMMER: 0xfff6dc,
  FALL: 0xf6d9b0,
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

function layoutMonth(days: FarmDay[], today: string) {
  if (!days.length) return { cells: [] as DayCell[], weeks: 4 }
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

const FIELD_X = 1 // 둘레 울타리 자리를 위해 한 칸씩 띄운다
const FIELD_Y = 1

interface Props {
  days: FarmDay[]
  today: string
  season?: Season
  producing?: boolean
  selected?: string | null
  onSelect?: (date: string) => void
}

export default function FarmCanvas({ days, today, season = 'SPRING', producing = false, selected = null, onSelect }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [textures, setTextures] = useState<Record<TextureName, Texture> | null>(null)

  // Resources.Load와 비슷한 역할. 비동기라 다 받기 전까지는 캔버스를 비워둔다.
  useEffect(() => {
    let alive = true
    const urls = TEXTURES.map((name) => ({ alias: name, src: `/farm/kenney/${name}.png` }))
    Assets.load(urls).then((loaded) => { if (alive) setTextures(loaded as Record<TextureName, Texture>) })
    return () => { alive = false }
  }, [])

  const grown = days.filter((day) => day.count > 0).length
  return (
    <div ref={wrapRef} className="relative aspect-[16/10] w-full overflow-hidden [&>canvas]:absolute [&>canvas]:inset-0" role="img"
      aria-label={`이번 달 농장. ${days.length}일 중 ${grown}일에 작물이 자랐어요.`}>
      {textures && (
        <Application resizeTo={wrapRef} backgroundAlpha={0} antialias autoDensity resolution={window.devicePixelRatio || 1}>
          <FarmWorld textures={textures} days={days} today={today} season={season} producing={producing}
            selected={selected} onSelect={onSelect} />
        </Application>
      )}
    </div>
  )
}

function FarmWorld({ textures, days, today, season, producing, selected, onSelect }:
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
  const field = { x: FIELD_X, y: FIELD_Y, w: 7, h: weeks }
  const barn = { x: field.x + field.w + 1, y: 0 } // 1×2, 밭 오른쪽 뒤
  const ground = { w: barn.x + 2, h: field.y + field.h + 1 }

  // 바닥 마름모가 화면에 꽉 차게 배율·위치를 잡는다 — 카메라 역할. getLocalBounds()는 이미지 위쪽의
  // 투명 여백까지 범위로 쳐서 위가 텅 빈다. 가장 높은 헛간 용마루도 바닥 맨 위 꼭짓점보다 아래라
  // 바닥 외곽만 맞추면 된다 (울타리 기둥 몫으로 위쪽만 조금 띄움).
  const bounds = {
    x: toScreen(0, ground.h - 1).x - TILE_W,
    y: toScreen(0, 0).y - TILE_H - 16,
    w: toScreen(ground.w - 1, 0).x - toScreen(0, ground.h - 1).x + TILE_W * 2,
    h: toScreen(ground.w - 1, ground.h - 1).y - toScreen(0, 0).y + TILE_H * 2 + 24, // +8: 흙 두께
  }
  const PAD = 4
  const scale = Math.max(0, Math.min((size.w - PAD * 2) / bounds.w, (size.h - PAD * 2) / bounds.h))
  const offsetX = (size.w - bounds.w * scale) / 2 - bounds.x * scale
  const offsetY = (size.h - bounds.h * scale) / 2 - bounds.y * scale

  const groundTiles = []
  for (let gy = 0; gy < ground.h; gy++) {
    for (let gx = 0; gx < ground.w; gx++) {
      const inBarn = gx === barn.x && gy >= barn.y && gy < barn.y + 2
      groundTiles.push(<Tile key={`g${gx},${gy}`} gx={gx} gy={gy} texture={textures[inBarn ? 'planks_N' : 'dirt_N']} />)
    }
  }

  // 앞쪽 모서리(N·W) 울타리는 같은 칸의 작물보다 앞, 뒤쪽(E·S)은 뒤에 그려야 한다.
  const fences = []
  for (let i = 0; i < field.w; i++) {
    fences.push(<Tile key={`fs${i}`} gx={field.x + i} gy={field.y} layer={1} texture={textures.fenceLow_S} />)
    // 앞쪽 울타리 가운데는 비워서 드나드는 길처럼 보이게 한다
    if (i !== 3) fences.push(<Tile key={`fn${i}`} gx={field.x + i} gy={field.y + field.h - 1} layer={4} texture={textures.fenceLow_N} />)
  }
  for (let j = 0; j < field.h; j++) {
    fences.push(<Tile key={`fe${j}`} gx={field.x} gy={field.y + j} layer={1} texture={textures.fenceLow_E} />)
    fences.push(<Tile key={`fw${j}`} gx={field.x + field.w - 1} gy={field.y + j} layer={4} texture={textures.fenceLow_W} />)
  }

  return (
    <pixiContainer x={offsetX} y={offsetY} scale={scale}>
      {/* 바닥과 밭은 레이어(컨테이너)를 나눈다. 한 컨테이너에 같이 두면 데이터가 늦게 와서
          바닥 타일이 나중에 추가될 때 밭 위로 덮인다 — 형제 순서에 기대지 않는다. */}
      <pixiContainer tint={SEASON_TINT[season]}>
        <pixiContainer>{groundTiles}</pixiContainer>
        <pixiContainer>
          {cells.map((cell) => <pixiSprite key={`f${cell.date}`} texture={textures.dirtFarmland_N} anchor={ANCHOR}
            x={toScreen(cell.gx, cell.gy).x} y={toScreen(cell.gx, cell.gy).y} alpha={cell.future ? 0.6 : 1} tint={cell.future ? 0xffffff : TILLED_TINT} />)}
        </pixiContainer>
      </pixiContainer>
      <pixiContainer sortableChildren>
        {fences}
        {cells.map((cell) => <DayPlot key={cell.date} cell={cell} textures={textures}
          isToday={cell.date === today} isSelected={cell.date === selected} onSelect={onSelect} />)}
        <Barn x={barn.x} y={barn.y} textures={textures} producing={producing} />
        <Tile gx={barn.x} gy={3} layer={2} texture={textures.hayBalesStacked_N} />
        <Tile gx={barn.x + 1} gy={4} layer={2} texture={textures.hayBales_N} />
        <Tile gx={barn.x - 1} gy={0} layer={2} texture={textures.sacksCrate_N} />
      </pixiContainer>
    </pixiContainer>
  )
}

function Tile({ gx, gy, texture, layer = 0, lift = 0 }: { gx: number; gy: number; texture: Texture; layer?: number; lift?: number }) {
  const { x, y } = toScreen(gx, gy)
  return <pixiSprite texture={texture} anchor={ANCHOR} x={x} y={y - lift} zIndex={depth(gx, gy, layer)} />
}

// 1×2칸 헛간. 지붕 용마루가 gy 방향(왼쪽 아래↔오른쪽 위)으로 지나가고, 앞쪽 박공은
// 삼각 벽으로 막힌 조각(roofSingleWall_N)을 쓴다. 벽은 네 면 다 세워야 안이 비쳐 보이지 않는다.
function Barn({ x: bx, y: by, textures, producing }: { x: number; y: number; textures: Record<TextureName, Texture>; producing: boolean }) {
  const front = { gx: bx, gy: by + 1 }
  const back = { gx: bx, gy: by }
  const roofDepth = depth(front.gx, front.gy, 8)
  const chimney = toScreen(bx + 1, by)
  return <>
    <Tile gx={back.gx} gy={back.gy} layer={1} texture={textures.woodWall_E} />
    <Tile gx={back.gx} gy={back.gy} layer={1} texture={textures.woodWall_S} />
    <Tile gx={front.gx} gy={front.gy} layer={1} texture={textures.woodWall_E} />
    <Tile gx={back.gx} gy={back.gy} layer={3} texture={textures.woodWallWindow_W} />
    <Tile gx={front.gx} gy={front.gy} layer={3} texture={textures.woodWall_W} />
    <Tile gx={front.gx} gy={front.gy} layer={4} texture={textures.woodWallDoorClosed_N} />
    <Tile gx={back.gx} gy={back.gy} layer={8} lift={WALL_HEIGHT} texture={textures.roofSingle_N} />
    <pixiSprite texture={textures.roofSingleWall_N} anchor={ANCHOR}
      x={toScreen(front.gx, front.gy).x} y={toScreen(front.gx, front.gy).y - WALL_HEIGHT} zIndex={roofDepth} />
    <Tile gx={bx + 1} gy={by} layer={2} texture={textures.chimneyBase_N} />
    {producing && <Smoke x={chimney.x} y={chimney.y - 92} zIndex={depth(bx + 1, by, 9)} />}
  </>
}

// 가공 중일 때 굴뚝 연기 — 원 세 개가 시차를 두고 올라가며 흐려진다.
function Smoke({ x, y, zIndex }: { x: number; y: number; zIndex: number }) {
  const puffs = useRef<(Graphics | null)[]>([])
  const time = useRef(0)
  useTick(useCallback((ticker: Ticker) => {
    time.current += ticker.deltaMS / 1000
    puffs.current.forEach((puff, i) => {
      if (!puff) return
      const t = (time.current / 3 + i / 3) % 1
      puff.y = -t * 50
      puff.x = Math.sin(t * Math.PI * 2) * 4
      puff.alpha = (1 - t) * 0.7
      puff.scale.set(0.6 + t)
    })
  }, []))
  const draw = useCallback((g: Graphics) => { g.clear(); g.circle(0, 0, 7).fill({ color: 0xfaf6ee }) }, [])
  return <pixiContainer x={x} y={y} zIndex={zIndex}>
    {[0, 1, 2].map((i) => <pixiGraphics key={i} ref={(g) => { puffs.current[i] = g }} draw={draw} />)}
  </pixiContainer>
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
