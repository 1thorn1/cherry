import { Application, extend, useApplication, useTick } from '@pixi/react'
import { Assets, Container, Graphics, Rectangle, Sprite, type Texture, type Ticker } from 'pixi.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FarmPlot, Season } from '../types/farm'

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
  'dirt_N', 'dirtFarmland_N', 'cornYoungDouble_N', 'corn_N', 'hayBales_N', 'hayBalesStacked_N', 'sacksCrate_N',
  'fenceLow_N', 'fenceLow_W', 'fenceLow_E', 'fenceLow_S', 'planks_N',
  'woodWall_E', 'woodWall_S', 'woodWall_W', 'woodWallDoorClosed_N', 'woodWallWindow_W',
  'roofSingle_N', 'roofSingleWall_N', 'chimneyBase_N',
] as const
type TextureName = typeof TEXTURES[number]

// 백엔드 밭 좌표(4×5)를 월드 격자의 어디에 둘지. 둘레 울타리 자리를 위해 한 칸씩 띄운다.
const FIELD = { x: 1, y: 1, w: 4, h: 5 }
const BARN = { x: 6, y: 0 } // 1×2 (gy 방향으로 길다)
const GROUND = { w: 8, h: 7 }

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
  FALL: 0xf6d9b0,
  WINTER: 0xe4ebf2,
}

interface Props {
  plots: FarmPlot[]
  season?: Season
  producing?: boolean
}

export default function FarmCanvas({ plots, season = 'SPRING', producing = false }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [textures, setTextures] = useState<Record<TextureName, Texture> | null>(null)

  // Resources.Load와 비슷한 역할. 비동기라 다 받기 전까지는 캔버스를 비워둔다.
  useEffect(() => {
    let alive = true
    const urls = TEXTURES.map((name) => ({ alias: name, src: `/farm/kenney/${name}.png` }))
    Assets.load(urls).then((loaded) => { if (alive) setTextures(loaded as Record<TextureName, Texture>) })
    return () => { alive = false }
  }, [])

  return (
    <div ref={wrapRef} className="relative aspect-[16/10] w-full overflow-hidden [&>canvas]:absolute [&>canvas]:inset-0" role="img"
      aria-label={`나의 농장. 작물 ${plots.length}개가 자라고 있어요.`}>
      {textures && (
        <Application resizeTo={wrapRef} backgroundAlpha={0} antialias autoDensity resolution={window.devicePixelRatio || 1}>
          <FarmWorld textures={textures} plots={plots} season={season} producing={producing} />
        </Application>
      )}
    </div>
  )
}

function FarmWorld({ textures, plots, season, producing }: Required<Props> & { textures: Record<TextureName, Texture> }) {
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

  // 바닥 마름모가 화면에 꽉 차게 배율·위치를 잡는다 — 카메라 역할. getLocalBounds()는 이미지 위쪽의
  // 투명 여백까지 범위로 쳐서 위가 텅 빈다. 가장 높은 헛간 용마루도 바닥 맨 위 꼭짓점보다 아래라
  // 바닥 외곽만 맞추면 된다 (울타리 기둥 몫으로 위쪽만 조금 띄움).
  const bounds = useMemo(() => {
    const minX = toScreen(0, GROUND.h - 1).x - TILE_W
    const maxX = toScreen(GROUND.w - 1, 0).x + TILE_W
    const minY = toScreen(0, 0).y - TILE_H - 16
    const maxY = toScreen(GROUND.w - 1, GROUND.h - 1).y + TILE_H + 8 // +8: 흙 두께
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
  }, [])
  const PAD = 4
  const scale = Math.max(0, Math.min((size.w - PAD * 2) / bounds.w, (size.h - PAD * 2) / bounds.h))
  const offsetX = (size.w - bounds.w * scale) / 2 - bounds.x * scale
  const offsetY = (size.h - bounds.h * scale) / 2 - bounds.y * scale

  const ground = useMemo(() => {
    const tiles: { key: string; gx: number; gy: number; name: TextureName }[] = []
    for (let gy = 0; gy < GROUND.h; gy++) {
      for (let gx = 0; gx < GROUND.w; gx++) {
        const inBarn = gx === BARN.x && gy >= BARN.y && gy < BARN.y + 2
        tiles.push({ key: `${gx},${gy}`, gx, gy, name: inBarn ? 'planks_N' : 'dirt_N' })
      }
    }
    return tiles
  }, [])

  const fences = useMemo(() => {
    const list: { key: string; gx: number; gy: number; name: TextureName }[] = []
    for (let i = 0; i < FIELD.w; i++) {
      list.push({ key: `fs${i}`, gx: FIELD.x + i, gy: FIELD.y, name: 'fenceLow_S' })
      // 앞쪽 울타리 가운데는 비워서 드나드는 길처럼 보이게 한다
      if (i !== 1) list.push({ key: `fn${i}`, gx: FIELD.x + i, gy: FIELD.y + FIELD.h - 1, name: 'fenceLow_N' })
    }
    for (let j = 0; j < FIELD.h; j++) {
      list.push({ key: `fe${j}`, gx: FIELD.x, gy: FIELD.y + j, name: 'fenceLow_E' })
      list.push({ key: `fw${j}`, gx: FIELD.x + FIELD.w - 1, gy: FIELD.y + j, name: 'fenceLow_W' })
    }
    return list
  }, [])

  return (
    <pixiContainer x={offsetX} y={offsetY} scale={scale}>
      <pixiContainer tint={SEASON_TINT[season]}>
        {ground.map((tile) => <Tile key={tile.key} gx={tile.gx} gy={tile.gy} texture={textures[tile.name]} />)}
        {Array.from({ length: FIELD.w * FIELD.h }, (_, i) => {
          const gx = i % FIELD.w
          const gy = Math.floor(i / FIELD.w)
          const planted = plots.some((plot) => plot.grid_x === gx && plot.grid_y === gy)
          return planted ? <Tile key={`farmland${i}`} gx={FIELD.x + gx} gy={FIELD.y + gy} texture={textures.dirtFarmland_N} /> : null
        })}
      </pixiContainer>
      <pixiContainer sortableChildren>
        {fences.map((fence) => <Tile key={fence.key} gx={fence.gx} gy={fence.gy} layer={1} texture={textures[fence.name]} />)}
        {plots.map((plot) => <Crop key={plot.id} plot={plot} textures={textures} season={season} />)}
        <Barn textures={textures} producing={producing} />
        <Tile gx={6} gy={3} layer={2} texture={textures.hayBalesStacked_N} />
        <Tile gx={7} gy={4} layer={2} texture={textures.hayBales_N} />
        <Tile gx={5} gy={1} layer={2} texture={textures.sacksCrate_N} />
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
function Barn({ textures, producing }: { textures: Record<TextureName, Texture>; producing: boolean }) {
  const { x: bx, y: by } = BARN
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
// 커서, 그냥 두면 빈 땅을 눌러도 근처 작물이 튄다. 실제로 보이는 부분만 누를 수 있게 좁힌다.
const CROP_HIT = new Rectangle(-TILE_W * 0.6, -72, TILE_W * 1.2, 72 + TILE_H * 0.6)
const TREE_HIT = new Rectangle(-32, -80, 64, 88)

// 작물 하나. 누르면 위아래로 눌렸다 튀어오른다 (useTick = 매 프레임 Update).
function Crop({ plot, textures, season }: { plot: FarmPlot; textures: Record<TextureName, Texture>; season: Season }) {
  const gx = FIELD.x + plot.grid_x
  const gy = FIELD.y + plot.grid_y
  const { x, y } = toScreen(gx, gy)
  const node = useRef<Container | null>(null)
  const bounce = useRef(1) // 0→1로 진행, 1이면 정지
  const sway = useRef(plot.id * 1.7) // 작물마다 흔들리는 박자를 다르게

  useTick(useCallback((ticker: Ticker) => {
    const crop = node.current
    if (!crop) return
    sway.current += ticker.deltaMS / 1000
    crop.skew.x = Math.sin(sway.current * 1.3) * 0.03 // 바람에 살랑
    if (bounce.current < 1) {
      bounce.current = Math.min(1, bounce.current + ticker.deltaMS / 450)
      const t = bounce.current
      const squash = Math.sin(t * Math.PI * 3) * (1 - t) * 0.25
      crop.scale.set(1 + squash * 0.6, 1 - squash)
    }
  }, []))

  const tree = plot.crop_code === 'cherry_tree'
  return (
    <pixiContainer ref={node} x={x} y={y} zIndex={depth(gx, gy, 2)} eventMode="static" cursor="pointer"
      hitArea={tree ? TREE_HIT : CROP_HIT} onPointerTap={() => { bounce.current = 0 }}>
      {tree
        ? <CherryTree season={season} />
        : <pixiSprite texture={plot.crop_code === 'fixed_crop_basic' ? textures.corn_N : textures.cornYoungDouble_N} anchor={ANCHOR} />}
    </pixiContainer>
  )
}

// Kenney 농장 팩에는 나무가 없다. 최종 아트(트리포+블렌더) 전까지 도형으로 그린다.
function CherryTree({ season }: { season: Season }) {
  const leaf = season === 'FALL' ? 0xd99a3c : season === 'WINTER' ? 0xe9eef2 : 0x6f9a4a
  const leafLight = season === 'FALL' ? 0xe8b55a : season === 'WINTER' ? 0xffffff : 0x8db65c
  const draw = useCallback((g: Graphics) => {
    g.clear()
    g.ellipse(0, 0, 22, 9).fill({ color: 0x3b2a1a, alpha: 0.18 })
    g.roundRect(-4, -34, 8, 34, 3).fill({ color: 0x7a5233 })
    g.circle(-13, -40, 17).fill({ color: leaf })
    g.circle(13, -42, 18).fill({ color: leaf })
    g.circle(0, -58, 19).fill({ color: leafLight })
    if (season !== 'WINTER') {
      for (const [cx, cy] of [[-14, -34], [9, -44], [1, -60], [16, -32]]) g.circle(cx, cy, 3.5).fill({ color: 0xc8323c })
    }
  }, [leaf, leafLight, season])
  return <pixiGraphics draw={draw} />
}
