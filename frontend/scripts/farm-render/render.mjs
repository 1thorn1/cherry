// Quaternius 로우폴리 모델(CC0)을 농장용 아이소메트릭 PNG로 굽는다.
// 블렌더 대신 헤드리스 크로미움 + Three.js로 렌더한다 — 씬(카메라·조명)은 scene.html에 고정.
//
//   node scripts/farm-render/render.mjs <팩 폴더> [출력 폴더]
//
// <팩 폴더> 안에 Quaternius 팩을 아래 이름으로 풀어둔다 (quaternius.com, 전부 CC0):
//   Ultimate Crops/OBJ/            작물 (단계별 _1~_4)
//   Ultimate Nature/OBJ/           나무 (초록·가을·눈 버전)
//   LowPoly Farm Buildings/OBJ/    헛간
//   Medieval Village/Buildings/OBJ/ 집
//   Ultimate Platformer/Nature/OBJ/ 구름
// 원본 모델은 레포에 넣지 않는다(용량). 결과 PNG만 public/farm/q/에 커밋한다.
// ONLY=barn,house 처럼 이름을 주면 그것만 다시 굽는다.
import { chromium } from 'playwright'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = process.argv[2]
const out = resolve(process.argv[3] ?? join(here, '../../public/farm/q'))
if (!source || !existsSync(source)) {
  console.error('사용법: node scripts/farm-render/render.mjs <팩 폴더> [출력 폴더]')
  process.exit(1)
}
const crops = '/src/Ultimate Crops/OBJ/'
const nature = '/src/Ultimate Nature/OBJ/'
const farm = '/src/LowPoly Farm Buildings/OBJ/'
const village = '/src/Medieval Village/Buildings/OBJ/'
const platformer = '/src/Ultimate Platformer/Nature/OBJ/'

// 주차마다 다른 작물을 심는다 (FarmCanvas의 WEEK_CROPS와 같은 목록). 당근·밀은 1~3단계가 너무 작아 뺐다.
export const CROPS = ['BushBerries', 'Corn', 'Tomato', 'Beet', 'Pumpkin', 'Apple']
// 나무는 계절마다 바뀐다: 봄·여름 초록, 가을 단풍, 겨울 눈. 같은 번호끼리 같은 배율(ref)로.
const TREES = ['CommonTree_1', 'CommonTree_2', 'PineTree_1', 'PineTree_2']
const TREE_SEASONS = { green: '', autumn: 'Autumn_', snow: 'Snow_' }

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
  house_glow: { model: 'House_2', base: village, cols: 2, fit: 1.5, glow: { panes: ['Windows'] } },
}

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
    : null
  if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' })
  route.fulfill({ status: 200, contentType: types[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) })
})
page.on('pageerror', (e) => console.error('page error:', e.message))
await page.goto('http://render.local/')
await page.waitForFunction(() => window.ready === true)

mkdirSync(out, { recursive: true })
const only = process.env.ONLY?.split(',')
for (const [name, spec] of Object.entries(SPRITES)) {
  if (only && !only.includes(name)) continue
  const dataUrl = await page.evaluate((s) => window.renderSprite(s), spec)
  writeFileSync(join(out, `${name}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'))
  console.log('rendered', name)
}
await browser.close()
