// tests/unit/pingpong-core.test.mjs — física, regras e IA do ping-pong.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLobby } from '../../games/pingpong/public/lobby.js'
import { createMatch, step, swing, inReach, serverFor, createAi, paddleFromAim, HIT_Z } from '../../games/pingpong/public/core.js'

const run = (m, seconds, dt = 1 / 60) => { const ev = []; for (let t = 0; t < seconds; t += dt) ev.push(...step(m, dt)); return ev }

test('aim vira posição da raquete (ponta para cima = mais alto), com limites', () => {
  assert.deepEqual(paddleFromAim({ x: 0, y: 0 }), { x: 0, y: 0.3 })
  assert.ok(paddleFromAim({ x: 0, y: -1 }).y > paddleFromAim({ x: 0, y: 1 }).y)
  assert.equal(paddleFromAim({ x: 5, y: 9 }).x, 1.1)
})

test('saque: só o sacador lança; a bola cruza a rede e quica no lado do oponente', () => {
  const m = createMatch()
  assert.equal(swing(m, 1, 0.5, 0), false, 'quem recebe não saca')
  assert.equal(swing(m, 0, 0.5, 0), true)
  const ev = run(m, 1.6)
  assert.ok(ev.some(e => e.t === 'bounce' && e.side === 1), JSON.stringify(ev))
})

test('rali central: batida com a bola ao alcance devolve e quica no lado de quem saca', () => {
  const m = createMatch()
  swing(m, 0, 0.5, 0)
  let hit = false
  for (let t = 0; t < 4 && !hit; t += 1 / 60) {
    step(m, 1 / 60)
    if (m.phase !== 'rally') break
    m.paddles[1].x = m.ball.x; m.paddles[1].y = Math.min(0.55, Math.max(0.08, m.ball.y))
    if (inReach(m, 1)) hit = swing(m, 1, 0.5, 0)
  }
  assert.ok(hit, 'oponente alcançou a bola')
  assert.equal(m.lastHitter, 1)
  const ev = run(m, 1.6)
  assert.ok(ev.some(e => e.t === 'bounce' && e.side === 0), JSON.stringify(ev))
})

test('fora do alcance a batida não vale; bola que passa batida sem resposta = ponto de quem bateu', () => {
  const m = createMatch()
  swing(m, 0, 0.5, 0)
  assert.equal(swing(m, 1, 1, 0), false, 'bola ainda longe')
  const ev = run(m, 4)
  const pt = ev.find(e => e.t === 'point')
  assert.deepEqual([pt?.winner, pt?.why], [0, 'missed'])
  assert.deepEqual(m.score, [1, 0])
})

test('bola na rede: ponto de quem não bateu', () => {
  const m = createMatch()
  swing(m, 0, 0.5, 0)
  Object.assign(m.ball, { z: 0.01, y: 0.02, vz: -1, vy: 0, vx: 0 })
  const ev = run(m, 0.2)
  assert.deepEqual(ev.find(e => e.t === 'point'), { t: 'point', winner: 1, why: 'net' })
})

test('bola fora da mesa sem ter quicado: ponto do adversário de quem bateu', () => {
  const m = createMatch()
  swing(m, 0, 0.5, 0)
  Object.assign(m.ball, { x: 1.5, z: -0.5, y: 0.01, vx: 1, vz: -1, vy: -1 })
  m.netOk = true
  assert.equal(run(m, 0.2).find(e => e.t === 'point').why, 'out')
  assert.deepEqual(m.score, [0, 1])
})

test('saque alterna a cada 2 pontos; no 10–10 a cada ponto', () => {
  const seq = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2]].map(([a, b]) => serverFor([a, b], 0, 11))
  assert.deepEqual(seq, [0, 0, 1, 1, 0, 0])
  assert.deepEqual([[10, 10], [11, 10], [11, 11], [12, 11]].map((x) => serverFor(x, 0, 11)), [0, 1, 0, 1])
})

test('vence com 11 e 2 de vantagem', () => {
  const m = createMatch({ winPoints: 3 })
  const win = (side) => { m.phase = 'rally'; m.lastHitter = side; m.bounces = 1; Object.assign(m.ball, { x: 0, y: 0.01, z: -side * 0.5 + (side ? 1.4 : -1.4), vx: 0, vy: -1, vz: 0 }); run(m, 0.1) }
  win(0); win(0)
  assert.equal(m.phase, 'point')
  m.phase = 'rally'; m.score = [2, 2]; win(0)   // 3–2: ainda sem 2 de vantagem
  assert.notEqual(m.phase, 'over')
  m.phase = 'rally'; win(0)                     // 4–2
  assert.deepEqual([m.phase, m.winner], ['over', 0])
})

test('IA devolve o rali e marca ponto contra um jogador parado', () => {
  const m = createMatch()
  const ai = createAi({ level: 0.8, rng: () => 0.5 })
  let returns = 0
  for (let t = 0; t < 120 && m.score[0] + m.score[1] < 4; t += 1 / 60) {
    if (m.phase === 'serve' && m.server === 0) swing(m, 0, 0.5, 0)   // o humano só saca
    const before = m.lastHitter
    ai(m, 1, 1 / 60); step(m, 1 / 60)
    if (m.phase === 'rally' && before === 0 && m.lastHitter === 1) returns++
  }
  assert.ok(returns >= 2, `devoluções: ${returns}`)
  assert.ok(m.score[1] >= 1, `placar ${m.score}`)
})

test('HIT_Z é o plano de batida', () => assert.equal(HIT_Z, 1.15))

test('lobby: 2 assentos, 3º jogador fica de fora, sair libera, repetir pid não duplica', () => {
  const l = createLobby()
  assert.equal(l.join('aaaaaaaa', 'Ana'), 0)
  assert.equal(l.join('aaaaaaaa'), 0)
  assert.equal(l.join('bbbbbbbb', 'Beto'), 1)
  assert.equal(l.join('cccccccc'), null)
  assert.equal(l.humans(), 2)
  assert.equal(l.leave('aaaaaaaa'), 0)
  assert.equal(l.leave('zzzzzzzz'), -1)
  assert.deepEqual([l.isHuman(0), l.isHuman(1)], [false, true])
  assert.equal(l.join('cccccccc'), 0)
})
