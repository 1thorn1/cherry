import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mixColor, skyAt } from '../src/lib/farmSky.ts'

test('낮 12시는 밝은 하늘, 조명 그대로, 해만 떠 있다', () => {
  const sky = skyAt(12)
  assert.equal(sky.phase, '낮')
  assert.equal(sky.light, 0xffffff)
  assert.equal(sky.night, 0)
  assert.equal(sky.sun.alpha, 1)
  assert.equal(sky.moon.alpha, 0)
  assert.equal(sky.cloud, 0xffffff)
})

test('자정은 밤 — 창문 불빛이 다 켜지고 달이 하늘 한가운데', () => {
  const sky = skyAt(0)
  assert.equal(sky.phase, '밤')
  assert.equal(sky.night, 1)
  assert.equal(sky.sun.alpha, 0)
  assert.equal(sky.moon.alpha, 1)
  assert.equal(sky.moon.t, 0.5)
})

test('저녁 6시는 노을 — 해는 오른쪽으로 기울고 지평선이 주황빛', () => {
  const sky = skyAt(18)
  assert.equal(sky.phase, '노을')
  assert.ok(sky.sun.t > 0.85)
  assert.equal(sky.bottom, 0xffa66c)
  assert.equal(sky.cloud, 0xffc199) // 구름도 노을빛
})

test('키프레임 사이는 부드럽게 섞인다 (갑자기 바뀌지 않음)', () => {
  const before = skyAt(19.29)
  const after = skyAt(19.31)
  assert.ok(Math.abs(before.night - after.night) < 0.02)
})

test('24시를 넘거나 음수여도 하루 안으로 돌려서 계산한다', () => {
  assert.deepEqual(skyAt(25), skyAt(1))
  assert.deepEqual(skyAt(-1), skyAt(23))
})

test('색 섞기', () => {
  assert.equal(mixColor(0x000000, 0xffffff, 0.5), 0x808080)
})
