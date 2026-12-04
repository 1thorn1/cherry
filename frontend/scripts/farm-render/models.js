// 팩에 없는 농장 물건을 코드로 깎아 만든다 (scene.html이 불러 쓴다). 단위는 칸 — 1 = 바닥 한 칸.
// 원기둥·상자를 그대로 붙이지 않고, 기본 도형에서 시작해 꼭짓점을 직접 밀고 당겨(조각) 손으로 깎은 느낌을 낸다:
//   lump   — 꼭짓점을 노이즈만큼 바깥/안쪽으로 밀어 울퉁불퉁하게 (돌, 흙덩이, 깃털)
//   bend   — 꼭짓점 위치를 함수로 옮긴다 (가로대 처짐, 기울어진 말뚝, 꼬리 들어 올리기)
//   paint  — 면마다 색을 아주 조금씩 다르게 칠한다 (붓 터치처럼). 아래쪽은 살짝 어둡게(땅 그림자)
// 닭은 뼈(Bone)를 심고 꼭짓점마다 어느 뼈를 따라갈지 가중치를 준 SkinnedMesh다 — 뼈만 돌려서 자세를 만든다.
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const V2 = (x, y) => new THREE.Vector2(x, y)

// 고정 난수 — 다시 구워도 똑같은 모양이 나오게
export function rng(seed) {
  let s = Math.floor(seed * 9973) % 2147483647 || 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

// 부드러운 3D 노이즈 (사인 몇 겹). 같은 좌표면 늘 같은 값이라 이웃 꼭짓점끼리 이어진 모양이 된다.
function noise(x, y, z, seed = 0) {
  return Math.sin(x * 2.1 + seed * 1.7 + Math.cos(z * 1.3 + seed)) * Math.cos(y * 1.9 - seed + z * 0.8) * 0.6 +
    Math.sin(x * 4.3 - z * 3.7 + y * 2.2 + seed * 3.1) * 0.3 + Math.sin(z * 7.1 + x * 5.3 - seed) * 0.1
}

// 꼭짓점을 공유하도록 합친다 — 안 합치면 면마다 따로 밀려서 틈이 벌어진다
function weld(geometry) {
  geometry.deleteAttribute('normal')
  geometry.deleteAttribute('uv')
  return mergeVertices(geometry, 1e-4)
}

// 중심에서 바깥 방향으로 노이즈만큼 밀기
function lump(geometry, amount, freq = 6, seed = 0) {
  const g = weld(geometry)
  const pos = g.attributes.position
  const p = new THREE.Vector3()
  g.computeBoundingBox()
  const center = g.boundingBox.getCenter(new THREE.Vector3())
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i)
    const dir = p.clone().sub(center)
    if (dir.lengthSq() < 1e-8) continue
    dir.normalize()
    p.addScaledVector(dir, noise(p.x * freq, p.y * freq, p.z * freq, seed) * amount)
    pos.setXYZ(i, p.x, p.y, p.z)
  }
  return g
}

function bend(geometry, fn) {
  const pos = geometry.attributes.position
  const p = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i)
    fn(p)
    pos.setXYZ(i, p.x, p.y, p.z)
  }
  return geometry
}

// 면마다 색 칠하기. color는 '#hex' 또는 (면 중심, 면 법선) => '#hex' 함수.
// jitter = 면마다 밝기 흔들림, shade = 바닥 쪽 어둡게 할 높이(그 위로는 원래 색)
function paint(geometry, color, { jitter = 0.06, seed = 1, shade = 0 } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  g.deleteAttribute('uv')
  g.computeVertexNormals()
  const pos = g.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const random = rng(seed)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const mid = new THREE.Vector3(), n = new THREE.Vector3()
  const col = new THREE.Color()
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2)
    mid.copy(a).add(b).add(c).divideScalar(3)
    n.subVectors(c, b).cross(a.clone().sub(b)).normalize()
    col.set(typeof color === 'function' ? color(mid, n) : color)
    const hsl = {}
    col.getHSL(hsl)
    let light = hsl.l * (1 + (random() - 0.5) * 2 * jitter)
    if (shade > 0 && mid.y < shade) light *= 0.72 + 0.28 * Math.max(0, mid.y / shade)
    col.setHSL(hsl.h, hsl.s, Math.min(1, light))
    for (let k = 0; k < 3; k++) colors.set([col.r, col.g, col.b], (i + k) * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return g
}

const MATERIAL = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
function mesh(geometry) {
  const m = new THREE.Mesh(geometry, MATERIAL)
  m.castShadow = true
  m.receiveShadow = true
  return m
}
// 여러 조각을 한 덩어리로 (그리는 횟수를 줄이고, 뼈 붙이기도 쉽게)
function merge(parts) {
  return mergeGeometries(parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g
    for (const name of Object.keys(out.attributes)) if (!['position', 'normal', 'color', 'skinIndex', 'skinWeight'].includes(name)) out.deleteAttribute(name)
    return out
  }))
}
function place(geometry, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz))
  return geometry.applyMatrix4(m)
}

// ── 나무 재료 ─────────────────────────────────────────────────────────

const WOOD = '#8a6248'
const WOOD_LIGHT = '#a07752'
const WOOD_DARK = '#6b4a38'

// 네모난 말뚝: 4각 회전체(Lathe)로 단면은 네모, 머리는 지붕처럼 깎아 뾰족하게. 살짝 기울고 결이 울퉁불퉁.
function post(height, r, seed, color = WOOD) {
  const random = rng(seed)
  const profile = [V2(0, -0.02), V2(r, -0.02), V2(r * 1.04, height * 0.45), V2(r * 0.97, height), V2(r * 0.5, height + r * 0.8), V2(0, height + r * 1.05)]
  let g = new THREE.LatheGeometry(profile, 4, Math.PI / 4)
  g = lump(g, r * 0.12, 30, seed)
  const lean = (random() - 0.5) * 0.06
  const lean2 = (random() - 0.5) * 0.06
  bend(g, (p) => { p.x += p.y * lean; p.z += p.y * lean2 })
  return paint(g, color, { seed, jitter: 0.08, shade: 0.08 })
}

// 가로대: 둥글게 모서리 깎은 긴 판자. 가운데가 조금 처지고, 결 따라 살짝 비틀린다.
function rail(length, thick, seed, color = WOOD_LIGHT) {
  let g = new RoundedBoxGeometry(length, thick, thick * 0.7, 2, thick * 0.25)
  g = weld(g)
  const sag = 0.012 + rng(seed)() * 0.01
  bend(g, (p) => {
    const t = (2 * p.x) / length
    p.y -= sag * (1 - t * t)
    p.z += Math.sin(p.x * 9 + seed) * 0.004
  })
  return paint(g, color, { seed: seed + 3, jitter: 0.07 })
}

// ── 울타리 ───────────────────────────────────────────────────────────
// 한 칸 길이 한 토막. 가로대 둘 + 맨 앞(-0.5) 말뚝 하나. 다음 토막의 말뚝이 이 토막 끝을 받친다.
// axis 'x' = 격자 gx 방향으로 뻗음, 'z' = gy 방향. post만 = 마지막 모서리용 말뚝 하나.
export function fence({ axis = 'x', seed = 1, postOnly = false }) {
  const parts = [place(post(0.3, 0.035, seed), { x: -0.5 })]
  if (!postOnly) {
    parts.push(place(rail(1.04, 0.04, seed + 1), { y: 0.12, z: 0.01 }))
    parts.push(place(rail(1.04, 0.04, seed + 2), { y: 0.235, z: 0.01, rx: 0.03 }))
  }
  const object = mesh(merge(parts))
  if (axis === 'z') object.rotation.y = -Math.PI / 2
  const group = new THREE.Group()
  group.add(object)
  return group
}

// ── 돌 ───────────────────────────────────────────────────────────────
// 이십면체를 납작하게 누르고 울퉁불퉁하게. 위를 향한 면은 이끼(또는 눈).
function stone(size, seed, { snow = false, moss = true } = {}) {
  let g = new THREE.IcosahedronGeometry(size, 1)
  g = lump(g, size * 0.28, 5 / size * 0.1, seed)
  bend(g, (p) => { p.y *= 0.62; if (p.y < 0) p.y *= 0.4 })
  const top = snow ? '#eef3f6' : '#6f8a4a'
  return paint(g, (_, n) => (n.y > 0.72 && (snow || moss) ? top : '#8d8f96'), { seed, jitter: 0.1 })
}

// ── 연못 ──────────────────────────────────────────────────────────────
// 바닥에 납작하게 깔리는 웅덩이. 가장자리 둑(진흙→잔디), 물(가운데일수록 깊은 색), 둘레 돌, 수련, 부들.
// winter = 꽁꽁 언 연못 (얼음, 눈 덮인 돌, 수련 없음)
export function pond({ radius = 1.3, winter = false, seed = 4 }) {
  const random = rng(seed)
  const N = 56
  const shape = Array.from({ length: N }, (_, i) => {
    const t = (i / N) * Math.PI * 2
    return 1 + 0.13 * Math.sin(2 * t + 1.2) + 0.08 * Math.sin(3 * t + 2.4) + 0.04 * Math.sin(5 * t + 0.3)
  })
  const at = (i, scale, y) => {
    const t = (i / N) * Math.PI * 2
    const r = radius * shape[i % N] * scale
    return new THREE.Vector3(Math.cos(t) * r * 1.2, y, Math.sin(t) * r)
  }
  const parts = []

  // 둑: 물가(진흙, 물보다 살짝 아래) → 중간(밝은 흙) → 바깥(잔디, 땅 높이) 세 고리를 이어 붙인 띠
  const rings = [[1.0, -0.03, winter ? '#9aa6ad' : '#6e5038'], [1.08, 0.012, winter ? '#c9d3d8' : '#8d6b49'], [1.2, 0, '#6f9d4f']] // 바깥은 들판 잔디색과 같게 (겨울에도 들판은 잔디)
  const bank = []
  const bankColors = []
  const col = new THREE.Color()
  for (let i = 0; i < N; i++) {
    for (let r = 0; r < rings.length - 1; r++) {
      const wob = (k) => 1 + (rng(seed + i * 7 + k)() - 0.5) * 0.05
      const a = at(i, rings[r][0] * wob(r), rings[r][1]), b = at(i + 1, rings[r][0] * wob(r + 9), rings[r][1])
      const c = at(i, rings[r + 1][0] * wob(r + 1), rings[r + 1][1]), d = at(i + 1, rings[r + 1][0] * wob(r + 10), rings[r + 1][1])
      bank.push(...a.toArray(), ...c.toArray(), ...b.toArray(), ...b.toArray(), ...c.toArray(), ...d.toArray())
      for (const ring of [r, r + 1, r, r, r + 1, r + 1]) { col.set(rings[ring][2]); bankColors.push(col.r, col.g, col.b) }
    }
  }
  const bankGeometry = new THREE.BufferGeometry()
  bankGeometry.setAttribute('position', new THREE.Float32BufferAttribute(bank, 3))
  bankGeometry.setAttribute('color', new THREE.Float32BufferAttribute(bankColors, 3))
  bankGeometry.computeVertexNormals()
  parts.push(bankGeometry)

  // 물: 가장자리에서 가운데로 갈수록 깊은 색 (부채꼴 삼각형). 얼음이면 희푸르게.
  const edge = winter ? '#b9d6e2' : '#7fb6c8'
  const deep = winter ? '#d6e7ee' : '#4f8fae'
  const water = []
  const waterColors = []
  for (let i = 0; i < N; i++) {
    const a = at(i, 1.02, -0.022), b = at(i + 1, 1.02, -0.022)
    const ma = at(i, 0.5, -0.021), mb = at(i + 1, 0.5, -0.021)
    const center = new THREE.Vector3(0, -0.02, 0)
    water.push(...a.toArray(), ...ma.toArray(), ...b.toArray(), ...b.toArray(), ...ma.toArray(), ...mb.toArray(), ...ma.toArray(), ...center.toArray(), ...mb.toArray())
    for (const k of [0, 1, 0, 0, 1, 1, 1, 2, 1]) {
      col.set(k === 0 ? edge : deep)
      if (k === 2) col.offsetHSL(0, 0, -0.04)
      waterColors.push(col.r, col.g, col.b)
    }
  }
  const waterGeometry = new THREE.BufferGeometry()
  waterGeometry.setAttribute('position', new THREE.Float32BufferAttribute(water, 3))
  waterGeometry.setAttribute('color', new THREE.Float32BufferAttribute(waterColors, 3))
  waterGeometry.computeVertexNormals()
  parts.push(waterGeometry)

  // 둘레 돌: 물가를 따라 군데군데 1~3개씩 무리 지어
  for (let i = 0; i < N; i += 3 + Math.floor(random() * 5)) {
    const count = 1 + Math.floor(random() * 3)
    for (let k = 0; k < count; k++) {
      const p = at(i + k, 1.04 + random() * 0.08, 0)
      const size = 0.05 + random() * 0.06
      parts.push(place(stone(size, seed * 31 + i * 3 + k, { snow: winter }), { x: p.x, y: -0.005, z: p.z, ry: random() * 6 }))
    }
  }

  if (!winter) {
    // 수련잎: 한쪽이 V자로 갈라진 둥근 잎. 몇 장은 꽃을 단다.
    for (let k = 0; k < 6; k++) {
      const t = random() * Math.PI * 2
      const r = radius * (0.35 + random() * 0.45)
      const leaf = new THREE.CircleGeometry(0.075 + random() * 0.035, 12, 0.35, Math.PI * 2 - 0.7)
      place(leaf, { x: Math.cos(t) * r * 1.2, y: -0.012, z: Math.sin(t) * r, rx: -Math.PI / 2, rz: random() * 6 })
      parts.push(paint(leaf, '#5d8a3a', { seed: k + 40, jitter: 0.1 }))
      if (k % 3 === 0) {
        // 꽃: 꽃잎 6장을 비스듬히 세운 작은 별 모양
        for (let j = 0; j < 6; j++) {
          const petal = new THREE.ConeGeometry(0.018, 0.05, 3)
          const angle = (j / 6) * Math.PI * 2
          place(petal, { x: Math.cos(t) * r * 1.2 + Math.cos(angle) * 0.018, y: 0.005, z: Math.sin(t) * r + Math.sin(angle) * 0.018, rz: -Math.cos(angle) * 0.9, rx: Math.sin(angle) * 0.9 })
          parts.push(paint(petal, j % 2 ? '#f2c4d0' : '#f7dbe2', { seed: j }))
        }
      }
    }
  }

  // 부들·갈대: 뒤쪽 물가에 한 무더기 (앞에 두면 물을 가린다).
  // 잎은 판을 세워 끝으로 갈수록 좁히고 바깥으로 휘게 깎는다. 부들은 곧은 줄기 끝에 갈색 이삭.
  const reedColor = winter ? '#b59a6a' : '#6f9446'
  const reedDark = winter ? '#9a8058' : '#567a36'
  for (let k = 0; k < 18; k++) {
    const t = -Math.PI * 0.6 + (random() - 0.5) * 1.0
    const p = at(Math.round((t / (Math.PI * 2)) * N + N) % N, 0.97 + random() * 0.14, 0)
    const h = 0.14 + random() * 0.16
    const out = new THREE.Vector2(p.x, p.z).normalize().multiplyScalar(0.04 + random() * 0.08) // 물 반대쪽·옆으로 휨
    const twist = random() * Math.PI
    const blade = new THREE.PlaneGeometry(0.034, h, 1, 5)
    place(blade, { y: h / 2, ry: twist })
    bend(blade, (v) => {
      const u = Math.max(0, v.y / h)
      v.x *= 1 - u * 0.9; v.z *= 1 - u * 0.9 // 끝으로 갈수록 뾰족
      v.x += p.x + out.x * u * u; v.z += p.z + out.y * u * u; v.y -= 0.02 + u * u * 0.03
    })
    parts.push(paint(blade, (m) => (m.y < h * 0.4 ? reedDark : reedColor), { seed: k, jitter: 0.12 }))
    if (k % 4 === 0) {
      const stemH = h + 0.08
      parts.push(paint(place(new THREE.CylinderGeometry(0.004, 0.005, stemH, 3), { x: p.x, y: stemH / 2 - 0.02, z: p.z }), reedDark, { seed: k }))
      let head = new THREE.CapsuleGeometry(0.013, 0.05, 2, 6)
      head = lump(head, 0.002, 60, k)
      parts.push(paint(place(head, { x: p.x, y: stemH - 0.04, z: p.z }), '#6b4a32', { seed: k + 5 }))
    }
  }
  const object = mesh(merge(parts))
  const group = new THREE.Group()
  group.add(object)
  return group
}

// ── 우물 ──────────────────────────────────────────────────────────────
// 돌을 한 장씩 엇갈려 쌓은 둥근 담 + 나무 기둥 둘 + 너와 지붕 + 도르래 줄에 매달린 두레박.
export function well({ seed = 9, yaw = 0.25 }) {
  const random = rng(seed)
  const parts = []
  const R = 0.24
  // 돌담 세 줄 + 갓돌 한 줄. 줄마다 반 칸씩 엇갈리게.
  const rows = [[0.035, 11, 0.07], [0.1, 11, 0.068], [0.163, 11, 0.066], [0.222, 13, 0.05]]
  rows.forEach(([y, count, h], row) => {
    for (let i = 0; i < count; i++) {
      const t = ((i + (row % 2) * 0.5) / count) * Math.PI * 2 + random() * 0.05
      const w = ((2 * Math.PI * R) / count) * 0.96
      let g = new RoundedBoxGeometry(w, h, row === 3 ? 0.1 : 0.075, 1, h * 0.25)
      g = lump(g, 0.008, 22, seed + row * 20 + i)
      const gray = ['#8d8f96', '#9b9a96', '#7f8289', '#a3a09a'][Math.floor(random() * 4)]
      parts.push(paint(place(g, { x: Math.cos(t) * R, y: y + (random() - 0.5) * 0.006, z: Math.sin(t) * R, ry: -t + Math.PI / 2 }),
        (_, n) => (row === 3 && n.y > 0.7 ? '#a8a69f' : gray), { seed: i + row * 13, jitter: 0.08, shade: 0.05 }))
    }
  })
  // 안쪽 어두운 물
  parts.push(paint(place(new THREE.CircleGeometry(R * 0.82, 14), { y: 0.17, rx: -Math.PI / 2 }), '#2f4b57', { jitter: 0.04 }))
  // 기둥 둘, 지붕 받치는 들보, 도르래 굴대
  for (const side of [-1, 1]) parts.push(place(post(0.6, 0.026, seed + side + 3, WOOD_DARK), { x: side * (R + 0.02) }))
  parts.push(place(rail(R * 2 + 0.16, 0.034, seed + 7, WOOD_DARK), { y: 0.61 }))
  const axle = paint(place(new THREE.CylinderGeometry(0.02, 0.02, R * 2 - 0.02, 6), { y: 0.46, rz: Math.PI / 2 }), WOOD_LIGHT, { seed: 2 })
  parts.push(axle)
  // 굴대에 감긴 밧줄 + 늘어진 줄 + 두레박(위가 넓은 통에 테 두 줄, 손잡이)
  parts.push(paint(place(new THREE.CylinderGeometry(0.027, 0.027, 0.09, 8), { y: 0.46, rz: Math.PI / 2 }), '#c8a96a', { seed: 3, jitter: 0.12 }))
  parts.push(paint(place(new THREE.CylinderGeometry(0.004, 0.004, 0.17, 3), { y: 0.37 }), '#b89a60'))
  const bucket = new THREE.LatheGeometry([V2(0, 0), V2(0.04, 0), V2(0.05, 0.075), V2(0.044, 0.075), V2(0.034, 0.01), V2(0, 0.01)], 9)
  parts.push(paint(place(lump(bucket, 0.002, 30, 5), { y: 0.215 }), WOOD, { seed: 8, jitter: 0.1 }))
  for (const y of [0.228, 0.275]) parts.push(paint(place(new THREE.TorusGeometry(0.044 + (y - 0.215) * 0.12, 0.004, 3, 12), { y, rx: Math.PI / 2 }), '#55575e'))
  parts.push(paint(place(new THREE.TorusGeometry(0.045, 0.003, 3, 10, Math.PI), { y: 0.29 }), '#55575e'))

  // 너와 지붕: 양쪽 비탈에 작은 판자를 네 줄씩 겹쳐 얹는다 (아래 줄이 위 줄 밑으로). 판마다 조금씩 비뚤게.
  const roofColors = ['#7b4f3a', '#8a5a40', '#6e4634']
  const pitch = 0.62
  for (const side of [-1, 1]) {
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 5; i++) {
        let g = new RoundedBoxGeometry(0.11, 0.016, 0.13, 1, 0.005)
        g = lump(g, 0.004, 40, seed + side * 50 + row * 9 + i)
        const along = -0.232 + i * 0.116 + ((row % 2) - 0.5) * 0.024
        const down = 0.03 + row * 0.085
        parts.push(paint(place(g, {
          x: along, y: 0.66 + 0.04 - down * Math.sin(pitch), z: side * (0.02 + down * Math.cos(pitch)),
          rx: side * pitch + (random() - 0.5) * 0.06, ry: (random() - 0.5) * 0.08,
        }), roofColors[(i + row) % 3], { seed: i * 7 + row, jitter: 0.1 }))
      }
    }
  }
  // 박공판: 지붕 양 끝의 삼각형 판. 이게 없으면 지붕 끝이 판자 두께로만 보여 한쪽 비탈만 있는 외지붕처럼 읽힌다.
  for (const end of [-1, 1]) {
    // 지붕이 박공보다 튀어나오면 위에서 내려다볼 때 박공이 가려진다 — 지붕 끝과 박공을 나란히 맞춘다
    const tri = new THREE.Shape([V2(-0.25, 0), V2(0.25, 0), V2(0, 0.19)])
    let gable = new THREE.ExtrudeGeometry(tri, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 })
    gable = lump(gable, 0.003, 30, end + 20)
    place(gable, { x: end * 0.3 - 0.011, y: 0.515, ry: Math.PI / 2 })
    parts.push(paint(gable, WOOD_DARK, { seed: end + 30, jitter: 0.08 }))
  }
  // 용마루
  parts.push(place(rail(0.64, 0.035, seed + 11, '#5f3d2e'), { y: 0.705 }))

  const object = mesh(merge(parts))
  // 용마루가 카메라 쪽을 향하게 돌려 박공(삼각 지붕 끝)이 보이게 — 옆으로 두면 한쪽 비탈만 보여 외지붕처럼 보인다
  object.rotation.y = yaw // 정면으로 똑바로 보면 납작해 보여서 살짝 돌린다
  const group = new THREE.Group()
  group.add(object)
  return group
}

// ── 닭 (뼈대 있는 모델) ───────────────────────────────────────────────
// 뼈: 뿌리 → 몸통 → 목 → 머리,  몸통 → 꼬리. 조각마다 따라갈 뼈를 정하고(가중치),
// 목은 아래쪽은 몸통, 위쪽은 머리를 섞어 따라가서 고개를 숙이면 부드럽게 휜다.
// frame: 0 서 있기, 1 고개 반쯤 숙임, 2 모이 쪼기(부리가 땅), 3 고개 갸웃
const BONE = { root: 0, body: 1, neck: 2, head: 3, tail: 4 }
const POSES = [
  { body: 0, neck: 0, head: 0, tail: 0, turn: 0 },
  { body: -0.22, neck: -0.55, head: -0.2, tail: 0.1, turn: 0 },
  { body: -0.38, neck: -1.05, head: -0.35, tail: 0.18, turn: 0 },
  { body: 0.04, neck: 0.12, head: 0.1, tail: -0.05, turn: 0.55 },
]

function skin(geometry, weights) {
  const pos = geometry.attributes.position
  const index = new Float32Array(pos.count * 4)
  const weight = new Float32Array(pos.count * 4)
  const p = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i)
    const w = typeof weights === 'function' ? weights(p) : weights // { 뼈 번호: 가중치 }
    Object.entries(w).slice(0, 4).forEach(([bone, value], k) => { index[i * 4 + k] = Number(bone); weight[i * 4 + k] = value })
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4))
  return geometry
}

export function chicken({ variant = 'white', frame = 0 }) {
  const brown = variant === 'brown'
  const feather = brown ? '#b5683a' : '#f1ebdf'
  const featherDark = brown ? '#8e4b2a' : '#d9d0c0'
  const parts = []
  const add = (g, color, weights, opts) => parts.push(skin(paint(g, color, opts), weights))

  // 몸통: 공을 앞뒤로 늘이고, 엉덩이 쪽 윗면을 끌어올려 꼬리로 이어지는 물방울 모양. 가슴은 앞으로 볼록.
  let body = new THREE.SphereGeometry(0.1, 12, 9)
  body = weld(body)
  bend(body, (p) => {
    p.x *= 1.25; p.z *= 0.85; p.y *= 0.88
    if (p.x < 0 && p.y > -0.02) p.y += -p.x * 0.75 * (0.4 + p.y * 6)  // 엉덩이를 들어 꼬리로
    if (p.x > 0.04) p.y += (p.x - 0.04) * 0.5                        // 가슴은 위로
    if (p.y < -0.05) p.y = -0.05 + (p.y + 0.05) * 0.5                // 배는 납작
  })
  body = lump(body, 0.006, 40, 3)
  place(body, { y: 0.15 })
  add(body, (m) => (m.y < 0.11 ? featherDark : feather), (p) => (p.x > 0.06 && p.y > 0.17 ? { [BONE.body]: 0.6, [BONE.neck]: 0.4 } : { [BONE.body]: 1 }), { seed: 2, jitter: 0.07 })

  // 날개: 납작한 물방울을 몸 옆에 붙이고 끝을 뒤로 들어 올린다
  for (const side of [-1, 1]) {
    let wing = new THREE.SphereGeometry(0.06, 8, 6)
    wing = weld(wing)
    bend(wing, (p) => { p.x *= 1.35; p.z *= 0.32; p.y *= 0.75; if (p.x < 0) p.y -= p.x * 0.45 })
    place(wing, { x: -0.015, y: 0.16, z: side * 0.082, rx: side * -0.15 })
    add(wing, featherDark, { [BONE.body]: 1 }, { seed: 5 + side, jitter: 0.08 })
  }

  // 꼬리 깃: 납작한 잎 세 장을 부채처럼 위로
  for (let k = -1; k <= 1; k++) {
    let f = new THREE.SphereGeometry(0.05, 7, 5)
    f = weld(f)
    bend(f, (p) => { p.z *= 0.25; p.x *= 0.6; p.y *= 1.3 })
    place(f, { x: -0.13, y: 0.27, z: k * 0.028, rz: 0.45 + k * 0.05, rx: k * 0.25 })
    add(f, k === 0 ? feather : featherDark, { [BONE.tail]: 1 }, { seed: 8 + k })
  }

  // 목: 위로 갈수록 가늘어지는 회전체. 아래는 몸통, 위는 머리를 따라간다 (사이는 섞음)
  const neck = new THREE.LatheGeometry([V2(0.048, 0), V2(0.042, 0.05), V2(0.034, 0.09), V2(0, 0.1)], 8)
  place(neck, { x: 0.085, y: 0.18, rz: -0.25 })
  add(neck, feather, (p) => {
    const t = Math.min(1, Math.max(0, (p.y - 0.19) / 0.08))
    return { [BONE.neck]: 1 - t * 0.5, [BONE.head]: t * 0.5 }
  }, { seed: 11 })

  // 머리 (뼈: 머리) — 공, 부리(세모뿔), 볏 셋, 턱볏, 눈
  const head = new THREE.SphereGeometry(0.05, 10, 8)
  place(head, { x: 0.115, y: 0.29, sx: 1.1 })
  add(head, feather, { [BONE.head]: 1 }, { seed: 12 })
  const beak = new THREE.ConeGeometry(0.018, 0.045, 4)
  place(beak, { x: 0.172, y: 0.283, rz: -Math.PI / 2 - 0.15 })
  add(beak, '#e3a537', { [BONE.head]: 1 })
  for (let k = 0; k < 3; k++) {
    let comb = new THREE.SphereGeometry(0.017 - k * 0.002, 6, 5)
    comb = lump(comb, 0.002, 60, k)
    place(comb, { x: 0.135 - k * 0.026, y: 0.34 - k * 0.006, sy: 1.3, sz: 0.55 })
    add(comb, '#c9363f', { [BONE.head]: 1 })
  }
  const wattle = new THREE.SphereGeometry(0.014, 6, 5)
  place(wattle, { x: 0.155, y: 0.252, sy: 1.5, sz: 0.6 })
  add(wattle, '#c9363f', { [BONE.head]: 1 })
  for (const side of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.009, 6, 4)
    place(eye, { x: 0.14, y: 0.3, z: side * 0.041 })
    add(eye, '#1e1a18', { [BONE.head]: 1 }, { jitter: 0 })
  }

  // 다리: 가는 정강이 + 발가락 셋 (뿌리 뼈 — 움직이지 않음)
  for (const side of [-1, 1]) {
    const shin = new THREE.CylinderGeometry(0.008, 0.01, 0.08, 5)
    place(shin, { x: 0.01, y: 0.04, z: side * 0.035 })
    add(shin, '#e0a23a', { [BONE.root]: 1 })
    for (const angle of [-0.5, 0, 0.5]) {
      const toe = new THREE.CylinderGeometry(0.005, 0.006, 0.04, 4)
      place(toe, { x: 0.01 + Math.cos(angle) * 0.018, y: 0.004, z: side * 0.035 + Math.sin(angle) * 0.018, rz: Math.PI / 2, ry: -angle })
      add(toe, '#d6952f', { [BONE.root]: 1 })
    }
  }

  // 뼈대. 뼈 위치 = 관절(돌아가는 중심).
  const bones = Object.keys(BONE).map(() => new THREE.Bone())
  bones[BONE.body].position.set(0, 0.1, 0)
  bones[BONE.neck].position.set(0.09, 0.08, 0)   // 몸통 기준
  bones[BONE.head].position.set(0.02, 0.1, 0)     // 목 기준
  bones[BONE.tail].position.set(-0.1, 0.06, 0)
  bones[BONE.root].add(bones[BONE.body])
  bones[BONE.body].add(bones[BONE.neck], bones[BONE.tail])
  bones[BONE.neck].add(bones[BONE.head])

  const skinned = new THREE.SkinnedMesh(merge(parts), MATERIAL)
  skinned.castShadow = true
  skinned.add(bones[BONE.root])
  skinned.bind(new THREE.Skeleton(bones))

  // 자세 잡기: 뼈만 돌린다 (z축 = 앞뒤로 숙이기, y축 = 고개 돌리기)
  const pose = POSES[frame]
  bones[BONE.body].rotation.z = pose.body
  bones[BONE.neck].rotation.z = pose.neck
  bones[BONE.head].rotation.set(0, pose.turn, pose.head)
  bones[BONE.tail].rotation.z = pose.tail

  const group = new THREE.Group()
  group.add(skinned)
  group.rotation.y = -0.35 // 옆모습보다 살짝 이쪽을 보게
  return group
}

// ── 밭 바닥 ───────────────────────────────────────────────────────────
// 판은 칸끼리 이어 붙여야 해서 옆면은 반듯하게 두고 윗모서리만 살짝 둥글게 깎는다.
// 갈아둔 밭은 두둑 세 줄을 흙더미처럼 빚고(길쭉한 캡슐을 눌러 울퉁불퉁하게), 고랑에 흙덩이 몇 개.
export function soilTile({ tilled = false, top, side, ridge }) {
  const thickness = 0.09
  const parts = []
  const slab = place(new RoundedBoxGeometry(1, thickness, 1, 2, 0.012), { y: -thickness / 2 })
  parts.push(paint(slab, (m, n) => (n.y > 0.5 ? top : side), { seed: tilled ? 3 : 4, jitter: 0.03 }))
  const random = rng(tilled ? 21 : 22)
  if (tilled) {
    for (const [k, z] of [-0.3, 0, 0.3].entries()) {
      let mound = new THREE.CapsuleGeometry(0.075, 0.74, 3, 8)
      mound = weld(mound)
      place(mound, { rz: Math.PI / 2 })
      bend(mound, (p) => {
        p.y = Math.max(-0.01, p.y) * 0.42 // 아래 반쪽은 판에 묻고 위는 낮게 누른다
        p.y += noise(p.x * 9, k, p.z * 9, k + 2) * 0.008
        p.z += Math.sin(p.x * 5 + k) * 0.012
      })
      place(mound, { z })
      parts.push(paint(mound, (m) => (m.y > 0.02 ? ridge : top), { seed: 30 + k, jitter: 0.07 }))
    }
  }
  // 흙덩이·자갈 몇 개 (갈아둔 밭은 고랑에, 맨흙은 아무 데나)
  for (let i = 0; i < (tilled ? 5 : 7); i++) {
    const x = (random() - 0.5) * 0.8
    const z = tilled ? [-0.15, 0.15][i % 2] + (random() - 0.5) * 0.05 : (random() - 0.5) * 0.8
    let clod = new THREE.DodecahedronGeometry(0.018 + random() * 0.012, 0)
    clod = lump(clod, 0.004, 80, i)
    place(clod, { x, y: 0.004, z, sy: 0.6 })
    parts.push(paint(clod, tilled ? ridge : (i % 3 ? side : '#9a9790'), { seed: i }))
  }
  const object = mesh(merge(parts))
  object.castShadow = tilled
  const group = new THREE.Group()
  group.add(object)
  return group
}

// ── 달 ────────────────────────────────────────────────────────────────
// 둥근 달을 이십면체로 깎고 군데군데 움푹 팬 크레이터를 눌러 만든다. 크레이터 바닥은 조금 어둡게.
// 하늘 그림에서 원 두 개를 겹쳐 초승달을 오려내면, 같은 그림의 달무리가 오린 자리에 비쳐
// 두 원이 겹친 것처럼 보였다 — 그래서 달은 입체로 굽고 달무리는 앱에서 따로 그린다.
export function moon({ seed = 3 }) {
  let g = new THREE.IcosahedronGeometry(0.42, 4)
  g = weld(g)
  const random = rng(seed)
  const craters = Array.from({ length: 13 }, () => ({
    dir: new THREE.Vector3(random() - 0.5, random() - 0.5, random() * 0.6 + 0.2).normalize(),
    size: 0.06 + random() * 0.08,
  }))
  const dent = (p) => {
    let depth = 0
    for (const c of craters) {
      const d = p.clone().normalize().distanceTo(c.dir) / c.size
      if (d < 1) depth = Math.max(depth, (1 - d * d) * 0.022)
    }
    return depth
  }
  bend(g, (p) => {
    const r = p.length()
    p.multiplyScalar((r - dent(p) + noise(p.x * 9, p.y * 9, p.z * 9, seed) * 0.006) / r)
  })
  g = paint(g, (m) => (0.42 - m.length() > 0.008 ? '#e2dbc2' : '#f6f1dd'), { seed, jitter: 0.03 })
  const object = mesh(g)
  object.castShadow = false
  object.position.y = 0.45
  // 카메라 쪽(1,1,1)으로 크레이터 면을 돌린다
  object.lookAt(new THREE.Vector3(10, 10.45, 10))
  const group = new THREE.Group()
  group.add(object)
  return group
}

// ── 요일 팻말 ─────────────────────────────────────────────────────────
// 땅에 박은 말뚝 하나에 판자를 단 작은 팻말. 판은 앞 울타리와 나란히(x 방향) 서서 카메라 쪽(+z)을 본다.
// 글자는 앱에서 판 위치에 비스듬히(아이소 x축 기울기) 얹는다 — 판 앞면 가운데 = (0, 0.25, 0.044).
export function sign({ seed = 5 }) {
  const parts = [post(0.3, 0.022, seed, WOOD_DARK)]
  let board = new RoundedBoxGeometry(0.56, 0.28, 0.028, 2, 0.012)
  board = lump(board, 0.003, 30, seed)
  bend(board, (p) => { p.y += Math.sin(p.x * 7 + seed) * 0.004 }) // 손으로 자른 판처럼 살짝 비뚤게
  place(board, { y: 0.25, z: 0.03 })
  parts.push(paint(board, (_, n) => (n.z > 0.6 ? '#c79a64' : WOOD), { seed: seed + 1, jitter: 0.06 }))
  const group = new THREE.Group()
  group.add(mesh(merge(parts)))
  return group
}
