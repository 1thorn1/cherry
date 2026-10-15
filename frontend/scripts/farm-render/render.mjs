// Quaternius 로우폴리 모델(CC0)을 농장용 아이소메트릭 PNG로 굽는다.
// 블렌더 대신 헤드리스 크로미움 + Three.js로 렌더한다 — 씬(카메라·조명)은 scene.html에 고정.
//
//   node scripts/farm-render/render.mjs <Quaternius 압축 푼 폴더> [출력 폴더]
//
// 원본 모델은 레포에 넣지 않는다(용량). 결과 PNG만 public/farm/q/에 커밋한다.
import { chromium } from 'playwright'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = process.argv[2]
const out = resolve(process.argv[3] ?? join(here, '../../public/farm/q'))
if (!source || !existsSync(source)) {
  console.error('사용법: node scripts/farm-render/render.mjs <Quaternius 압축 푼 폴더> [출력 폴더]')
  process.exit(1)
}
const crops = 'Nature Crops Pack - Jan 2020/OBJ/'
const buildings = 'LowPoly Farm Buildings/OBJ/'

// 출력 이름 → 렌더 설정. 작물은 1~4단계를 같은 배율로(ref = 다 자란 모델).
export const SPRITES = {
  tile_grass: { tile: 'grass' },
  tile_soil: { tile: 'soil' },
  tile_tilled: { tile: 'tilled' },
  // 앱에서 쓰는 작물만 굽는다. 다른 작물 시안이 필요하면 CROPS=Tomato,Corn 처럼 바꿔서 실행.
  ...Object.fromEntries((process.env.CROPS ?? 'BushBerries').split(',').flatMap((crop) =>
    [1, 2, 3, 4].map((stage) => [`${crop.toLowerCase()}_${stage}`, {
      model: `${crop}_${stage}`, base: `/src/${crops}`, ref: `${crop}_4`, fit: crop === 'Apple' ? 0.95 : 0.8,
    }]))),
  // 건물은 2×2칸. 밤에 창문 불빛을 겹치려고 `_glow`(창문만 칠한 그림)를 같은 구도로 하나 더 굽는다.
  ...Object.fromEntries((process.env.BUILDINGS ?? 'Barn').split(',').flatMap((building) => {
    const spec = { model: building, base: `/src/${buildings}`, cols: 2, fit: 1.7 }
    return [[building.toLowerCase(), spec], [`${building.toLowerCase()}_glow`, { ...spec, glow: { panes: ['Black'], frames: 'White', walls: ['LightRed', 'DarkRed'], roof: 'RoofBlack' } }]]
  })),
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
