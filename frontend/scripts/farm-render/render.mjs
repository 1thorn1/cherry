// Quaternius 로우폴리 모델(CC0)을 농장용 아이소메트릭 PNG로 굽는다.
// 블렌더 대신 헤드리스 크로미움 + Three.js로 렌더한다 — 씬(카메라·조명)은 scene.html에 고정.
//
//   node scripts/farm-render/render.mjs <팩 폴더> [출력 폴더]
//   CUSTOM_ONLY=1 node scripts/farm-render/render.mjs   팩 없이 직접 깎은 모델(models.js)만 굽기
//
// <팩 폴더> 안에 Quaternius 팩을 아래 이름으로 풀어둔다 (quaternius.com, 전부 CC0):
//   Ultimate Crops/OBJ/            작물 (단계별 _1~_4)
//   Ultimate Nature/OBJ/           나무 (초록·가을·눈 버전)
//   LowPoly Farm Buildings/OBJ/    헛간
//   Medieval Village/Buildings/OBJ/ 집
//   Medieval Village/Props/OBJ/    앞마당 소품 (건초·통·상자·수레·벤치·자루)
//   Ultimate Platformer/Nature/OBJ/ 구름
//   Kenney Nature Kit/Models/OBJ format/  꽃 (kenney.nl, CC0 — 색은 KENNEY_PALETTE로 바꿔 굽는다)
// 원본 모델은 레포에 넣지 않는다(용량). 결과 PNG만 public/farm/q/에 커밋한다.
// ONLY=barn,house 처럼 이름을 주면 그것만 다시 굽는다.
import { chromium } from 'playwright'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = process.argv[2] ?? ''
const out = resolve(process.argv[3] ?? join(here, '../../public/farm/q'))
if (!process.env.CUSTOM_ONLY && (!source || !existsSync(source))) {
  console.error('사용법: node scripts/farm-render/render.mjs <팩 폴더> [출력 폴더]')
  process.exit(1)
}
const crops = '/src/Ultimate Crops/OBJ/'
const nature = '/src/Ultimate Nature/OBJ/'
const farm = '/src/LowPoly Farm Buildings/OBJ/'
const village = '/src/Medieval Village/Buildings/OBJ/'
const villageProps = '/src/Medieval Village/Props/OBJ/'
const PROPS = ['Hay', 'Package_1', 'Package_2', 'Barrel', 'Crate', 'Cart', 'Bench_1', 'Bags']
const platformer = '/src/Ultimate Platformer/Nature/OBJ/'
const kenney = '/src/Kenney Nature Kit/Models/OBJ format/'

// Kenney 자연 팩은 잎이 청록, 흙이 주황인 화풍이라 그대로 섞으면 튄다. 재질 이름별로 Quaternius 톤으로 바꾼다.
const KENNEY_PALETTE = {
  grass: '#5f7d45', leafsGreen: '#4b623e', leafsDark: '#3a4c30', leafsFall: '#a96f45', dirt: '#8a6248', dirtDark: '#6b4a38',
  stone: '#8a8d96', stoneDark: '#6f727b', wood: '#7c564c', woodBark: '#62433e', woodBarkDark: '#533833', woodDark: '#5a3f38',
  woodInner: '#b18c52', woodBirch: '#c0c3bc', water: '#6fa8c0', colorRed: '#c0353d', colorRedDark: '#8e2830',
  colorYellow: '#d9b84e', colorTan: '#b18c52', colorPurple: '#9a78c2', colorWhite: '#e8e6dc', corn: '#b8a050',
}

// 들판 장식: 이름 → [모델(봄~가을), 모델(겨울, 없으면 겨울엔 숨김)]
const DECOR = {
  grass1: ['Grass_Short'], grass2: ['Grass_2'], plant1: ['Plant_1'], plant2: ['Plant_3'],
  bush1: ['Bush_1', 'Bush_Snow_1'], bush2: ['Bush_2', 'Bush_Snow_2'],
  rock1: ['Rock_Moss_2', 'Rock_Snow_2'], rock2: ['Rock_Moss_5', 'Rock_Snow_5'],
  log: ['WoodLog_Moss', 'WoodLog_Snow'], stump: ['TreeStump_Moss', 'TreeStump_Snow'],
}
const FLOWERS = { red: 'flower_redA', yellow: 'flower_yellowA', purple: 'flower_purpleB' }

// 주차마다 다른 작물을 심는다 (FarmCanvas의 WEEK_CROPS와 같은 목록). 당근·밀은 1~3단계가 너무 작아 뺐다.
export const CROPS = ['BushBerries', 'Corn', 'Tomato', 'Beet', 'Pumpkin', 'Apple']
// 나무는 계절마다 바뀐다: 봄·여름 초록, 가을 단풍, 겨울 눈. 같은 번호끼리 같은 배율(ref)로.
const TREES = ['CommonTree_1', 'CommonTree_2', 'PineTree_1', 'PineTree_2']
const TREE_SEASONS = { green: '', autumn: 'Autumn_', snow: 'Snow_' }

// 갈아둔 밭 단계별 흙 색: [윗면, 옆면, 두둑]
const TILLED_STAGES = [
  { top: '#a5835f', side: '#7a5a3e', ridge: '#b08e69' },
  { top: '#916647', side: '#6c4a32', ridge: '#9d7252' },
  { top: '#7a4e32', side: '#5e3b25', ridge: '#8c5c3c' },
  { top: '#64391f', side: '#4f2e1a', ridge: '#76472b' },
  { top: '#4e2a15', side: '#3e2111', ridge: '#603620' },
]

// 출력 이름 → 렌더 설정
export const SPRITES = {
  tile_grass: { tile: 'grass' },
  tile_soil: { tile: 'soil' },
  tile_tilled: { tile: 'tilled' },
  // 작물 1~4단계는 같은 배율이어야 자라는 게 보인다 (ref = 다 자란 모델)
  ...Object.fromEntries(CROPS.flatMap((crop) => [1, 2, 3, 4].map((stage) => [`${crop.toLowerCase()}_${stage}`, {
    model: `${crop}_${stage}`, base: crops, ref: `${crop}_4`, fit: crop === 'Apple' ? 0.95 : 0.8,
  }]))),
  ...Object.fromEntries(TREES.flatMap((tree) => Object.entries(TREE_SEASONS).map(([season, prefix]) => {
    const [kind, n] = tree.split('_')
    return [`tree_${kind.replace('Tree', '').toLowerCase()}${n}_${season}`, {
      model: `${kind}_${prefix}${n}`, base: nature, ref: tree, fit: 0.95, maxHeight: 1.6,
    }]
  }))),
  // 건물은 2×2칸. 밤에 창문 불빛을 겹치려고 `_glow`(창문만 칠한 그림)를 같은 구도로 하나 더 굽는다.
  barn: { model: 'Barn', base: farm, cols: 2, fit: 1.7 },
  barn_glow: { model: 'Barn', base: farm, cols: 2, fit: 1.7, glow: { frames: 'White', walls: ['LightRed', 'DarkRed'], roof: 'RoofBlack' } },
  house: { model: 'House_2', base: village, cols: 2, fit: 1.5 },
  // 하늘에 떠다니는 구름. 땅이 없으니 발밑 그림자는 굽지 않는다. 시간대 색은 앱에서 tint로 입히므로
  // 원래 누런 회색 대신 거의 흰색으로 굽는다 (tint는 곱하기라 흰색이어야 색이 그대로 나온다).
  ...Object.fromEntries([1, 2, 3].map((n) => [`cloud_${n}`, { model: `Cloud_${n}`, base: platformer, fit: 0.95, shadowCatcher: false, palette: { Cloud: '#f6f8fb' } }])),
  ...Object.fromEntries(Object.entries(DECOR).flatMap(([name, [green, snow]]) => [
    [`deco_${name}_green`, { model: green, base: nature, fit: 0.8 }],
    ...(snow ? [[`deco_${name}_snow`, { model: snow, base: nature, ref: green, fit: 0.8 }]] : []),
  ])),
  ...Object.fromEntries(Object.entries(FLOWERS).map(([name, model]) => [`deco_flower_${name}`, { model, base: kenney, fit: 0.6, palette: KENNEY_PALETTE }])),
  ...Object.fromEntries(PROPS.map((model) => [`prop_${model.toLowerCase()}`, { model, base: villageProps, fit: 0.8 }])),
  house_glow: { model: 'House_2', base: village, cols: 2, fit: 1.5, glow: { panes: ['Windows'] } },
  // ── 직접 깎은 모델 (models.js) — 팩이 없어도 구워진다 ──
  fence_x: { custom: 'fence', options: { axis: 'x', seed: 1 } },
  fence_z: { custom: 'fence', options: { axis: 'z', seed: 2 } },
  fence_post: { custom: 'fence', options: { postOnly: true, seed: 3 } },
  pond_green: { custom: 'pond', cols: 3, options: {} },
  pond_snow: { custom: 'pond', cols: 3, options: { winter: true } },
  well: { custom: 'well', cols: 2 }, // 지붕 그림자가 길어서 큰 캔버스에 굽는다
  moon: { custom: 'moon', shadowCatcher: false },
  sign: { custom: 'sign' }, // 밭 앞 요일 팻말 (글자는 앱에서 얹는다)
  // 갈아둔 밭 — 그날 완료 개수 단계(0~4)마다 흙 색을 달리 굽는다. 깃허브 잔디처럼 많이 한 날일수록 진하다
  // (0 = 마른 연갈색 흙, 4 = 물을 듬뿍 준 짙은 흙). 작물 높이와 함께 두 겹으로 보여준다.
  ...Object.fromEntries(TILLED_STAGES.map((colors, stage) => [`tile_tilled_${stage}`, { tile: 'tilled', options: colors }])),
  ...Object.fromEntries(['white', 'brown'].flatMap((variant) => [0, 1, 2, 3].map((frame) =>
    [`chicken_${variant}_${frame}`, { custom: 'chicken', options: { variant, frame } }]))),
}
// 팩이 필요 없는 그림 (밭 칸 + 직접 깎은 모델). CUSTOM_ONLY=1 이면 이것만 굽는다.
const SELF_MADE = Object.keys(SPRITES).filter((name) => SPRITES[name].custom || name === 'tile_soil' || name.startsWith('tile_tilled'))

const types = { '.html': 'text/html', '.js': 'text/javascript', '.obj': 'text/plain', '.mtl': 'text/plain', '.png': 'image/png' }
const threeRoot = join(here, '../../node_modules/three')

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage()
// file://로는 ES 모듈·importmap이 막혀서, 가짜 호스트로 요청을 가로채 디스크 파일을 내준다.
await page.route('http://render.local/**', (route) => {
  const path = decodeURIComponent(new URL(route.request().url()).pathname)
  const file = path === '/' ? join(here, 'scene.html')
    : path.startsWith('/three/') ? join(threeRoot, path.slice('/three/'.length))
    : path.startsWith('/src/') ? join(source, path.slice('/src/'.length))
    : path.startsWith('/lib/') ? join(here, path.slice('/lib/'.length))
    : null
  if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' })
  route.fulfill({ status: 200, contentType: types[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) })
})
page.on('pageerror', (e) => console.error('page error:', e.message))
await page.goto('http://render.local/')
await page.waitForFunction(() => window.ready === true)

mkdirSync(out, { recursive: true })
const only = process.env.ONLY?.split(',') ?? (process.env.CUSTOM_ONLY ? SELF_MADE : null)
for (const [name, spec] of Object.entries(SPRITES)) {
  if (only && !only.includes(name)) continue
  const dataUrl = await page.evaluate((s) => window.renderSprite(s), spec)
  writeFileSync(join(out, `${name}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'))
  console.log('rendered', name)
}
await browser.close()
