// tests/unit/pointer-aim.test.mjs — ponteiro por giroscópio (games/pointer/public/aim.js)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pointing, createCursor, wrap180 } from '../../games/pointer/public/aim.js'

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`)

test('pointing: celular deitado apontando ao norte; alpha gira o rumo, beta sobe a ponta', () => {
  const p0 = pointing(0, 0); near(p0.yaw, 0); near(p0.pitch, 0)
  near(pointing(90, 0).yaw, -90)    // alpha cresce no sentido anti-horário → rumo diminui
  near(pointing(350, 0).yaw, 10)    // virar 10° para a direita (alpha 360→350)
  near(pointing(0, 30).pitch, 30)
})

test('cursor: começa no centro, gira para a direita/cima e o limite da tela segura', () => {
  const c = createCursor({ widthDeg: 50, smoothing: 0 })
  const first = c.update(100, 0, 1000, 500)
  near(first.x, 500); near(first.y, 250)
  const right = c.update(90, 0, 1000, 500)           // 10° para a direita = 200 px (20 px/°)
  near(right.x, 700); near(right.y, 250)
  const up = c.update(100, 5, 1000, 500)             // ponta sobe 5° = 100 px para cima
  near(up.x, 500); near(up.y, 150)
  assert.equal(c.update(40, 0, 1000, 500).x, 1000, 'passou da borda direita')
  c.recenter()
  near(c.update(40, 0, 1000, 500).x, 500)            // recentralizar: onde aponta vira o meio

  const smooth = createCursor({ widthDeg: 50, smoothing: 0.9 })   // mesmo com suavização forte, recentralizar vai ao centro na hora
  smooth.update(100, 0, 1000, 500); smooth.update(80, 0, 1000, 500)
  smooth.recenter()
  const snap = smooth.update(80, 0, 1000, 500)
  near(snap.x, 500); near(snap.y, 250)
})

test('cursor: gamma (rolagem do pulso) não existe na conta e a volta 359°→0° não salta', () => {
  const c = createCursor({ widthDeg: 50, smoothing: 0 })
  c.update(2, 0, 1000, 500)
  near(c.update(358, 0, 1000, 500).x, 500 + 4 * 20)  // 4° à direita atravessando o zero
  near(wrap180(190), -170)
})
