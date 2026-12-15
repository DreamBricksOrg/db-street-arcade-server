// tests/unit/motion-core.test.mjs — ponteiro e batida do controle por giroscópio.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAimer, createSwingDetector, createGravityFilter, wrap, HALF_RANGE_DEG } from '../../public/motion-core.js'

test('wrap: diferença angular sem salto no 359°→1°', () => {
  assert.equal(wrap(10), 10)
  assert.equal(wrap(350), -10)
  assert.equal(wrap(-350), 10)
  assert.equal(wrap(180), -180)
  assert.equal(wrap(720 + 5), 5)
})

test('aimer: nada até calibrar; pose de calibração = centro', () => {
  const a = createAimer({ smoothing: 1 })
  assert.equal(a.update({ alpha: 10, beta: 0, gamma: 0 }), null)
  a.calibrate({ alpha: 10, beta: 5, gamma: 2 })
  assert.deepEqual(a.update({ alpha: 10, beta: 5, gamma: 2 }), { x: 0, y: 0, r: 0 })
})

test('aimer: direita → x+, ponta para cima → y−, limites em ±1, cruza 360° sem pular', () => {
  const a = createAimer({ smoothing: 1 })
  a.calibrate({ alpha: 355, beta: 0, gamma: 0 })
  // varrer para a direita = alpha diminui; 355 → 345 passa só 10° (metade do alcance 25° = 0.4)
  assert.equal(a.update({ alpha: 345, beta: 0, gamma: 0 }).x, 0.4)
  // cruzar o zero do compasso: 355 → 5 é girar 10° para a ESQUERDA
  assert.equal(a.update({ alpha: 5, beta: 0, gamma: 0 }).x, -0.4)
  assert.equal(a.update({ alpha: 355, beta: HALF_RANGE_DEG, gamma: 0 }).y, -1, 'ponta para cima')
  assert.equal(a.update({ alpha: 355, beta: -90, gamma: 0 }).y, 1, 'satura em 1')
  assert.equal(a.update({ alpha: 355, beta: 0, gamma: 30 }).r, 0.5)
})

test('aimer: suavização aproxima do alvo aos poucos', () => {
  const a = createAimer({ smoothing: 0.5 })
  a.calibrate({ alpha: 0, beta: 0, gamma: 0 })
  const xs = [1, 2, 3].map(() => a.update({ alpha: -25, beta: 0, gamma: 0 }).x)
  assert.deepEqual(xs, [0.5, 0.75, 0.88])
})

// 60 Hz; `peak` m/s² durante `ms`, resto zero. Devolve as batidas detectadas.
function run(samples, det = createSwingDetector()) {
  const out = []
  samples.forEach((a, i) => { const s = det(a, i * 16); if (s) out.push(s) })
  return out
}
const still = (n) => Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0 }))
const arc = (peak, dir = 1) => [0.2, 0.6, 1, 0.7, 0.3].map((k) => ({ x: dir * peak * k, y: 0, z: peak * k * 0.1 }))

test('batida: tremor da mão não dispara; braço rápido dispara uma vez', () => {
  const tremor = Array.from({ length: 120 }, (_, i) => ({ x: 2 * Math.sin(i), y: 2 * Math.cos(i), z: 1 }))
  assert.deepEqual(run(tremor), [])
  const swings = run([...still(10), ...arc(30), ...still(30)])
  assert.equal(swings.length, 1)
  assert.ok(swings[0].p > 0.5 && swings[0].p <= 1, JSON.stringify(swings[0]))
  assert.ok(swings[0].d > 0.9, 'aceleração para a direita')
})

test('batida: lado pelo sinal, força cresce com o pico, satura em 1', () => {
  assert.ok(run([...arc(30, -1), ...still(20)])[0].d < -0.9)
  const fraca = run([...arc(16), ...still(20)])[0].p
  const forte = run([...arc(32), ...still(20)])[0].p
  assert.ok(fraca < forte)
  assert.equal(run([...arc(200), ...still(20)])[0].p, 1)
})

test('batida: duas coladas viram uma (gap de 250 ms); depois do gap, outra', () => {
  assert.equal(run([...arc(30), ...still(2), ...arc(30), ...still(30)]).length, 1)
  assert.equal(run([...arc(30), ...still(30), ...arc(30), ...still(30)]).length, 2)
})

test('filtro de gravidade: aparelho parado (9,8 m/s² fixos) dá ~0; um tranco aparece', () => {
  const lin = createGravityFilter()
  let last
  for (let i = 0; i < 100; i++) last = lin({ x: 0, y: 0, z: 9.8 })
  assert.ok(Math.hypot(last.x, last.y, last.z) < 0.05)
  assert.ok(lin({ x: 25, y: 0, z: 9.8 }).x > 20)
})
