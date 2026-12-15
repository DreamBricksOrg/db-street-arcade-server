// tests/unit/pingpong-core.test.mjs — física, regras e IA do ping-pong.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLobby } from '../../games/pingpong/public/lobby.js'
import { createMatch, step, swing, lateness, track, aimX, serverFor, createAi, HIT_Z, EARLY, LATE } from '../../games/pingpong/public/core.js'

const run = (m, seconds, dt = 1 / 60) => { const ev = []; for (let t = 0; t < seconds; t += dt) ev.push(...step(m, dt)); return ev }

/** Saque do lado 0; o lado 1 corre sozinho (track) até a batida ficar `at` segundos atrasada. */
function serveAndWait(at, { follow = true } = {}) {
  const m = createMatch()
  swing(m, 0, 0.5, 0)
  for (let t = 0; t < 3 && m.phase === 'rally'; t += 1 / 240) {
    if (follow) track(m, 1, 1 / 240)
    step(m, 1 / 240)
    const e = lateness(m, 1)
    if (e !== null && e >= at) return m
  }
  throw new Error('a bola não chegou')
}
/** Onde a devolução quica (x). */
const landX = (m) => { for (let t = 0; t < 3; t += 1 / 240) if (step(m, 1 / 240).some(e => e.t === 'bounce')) return m.ball.x; return NaN }

test('alvo da devolução: o lado do golpe manda; cedo puxa para a esquerda, tarde para a direita', () => {
  assert.equal(aimX(0, 0), 0)
  assert.ok(aimX(1, 0) > 0.5 && aimX(-1, 0) < -0.5)
  assert.ok(aimX(0, -1) < 0 && aimX(0, 1) > 0)
  assert.ok(Math.abs(aimX(1, 0)) < 1, 'golpe no tempo para o lado ainda cai na mesa')
  assert.ok(aimX(1, 1) > 1, 'tarde + golpe para a direita sai da mesa')
})

test('saque que chega antes do quadro sai da mão de quem saca (não de onde a bola parou)', () => {
  const m = createMatch()
  Object.assign(m.ball, { z: -2, y: -0.5 })                   // bola parada onde o ponto anterior acabou
  swing(m, 0, 0.5, 0)
  assert.equal(m.ball.z, 1)
  assert.ok(m.ball.vz < 0)
})

test('o boneco vai sozinho até a bola e volta ao meio depois', () => {
  const m = createMatch()
  swing(m, 0, 0.5, 1)                                         // saque cruzado para a direita
  for (let t = 0; t < 1.2 && lateness(m, 1) !== null && lateness(m, 1) < 0; t += 1 / 60) { track(m, 1, 1 / 60); step(m, 1 / 60) }
  assert.ok(Math.abs(m.paddles[1].x - m.ball.x) < 0.1, `raquete ${m.paddles[1].x} × bola ${m.ball.x}`)
  m.phase = 'point'; m.paddles[0].x = 0.8
  for (let i = 0; i < 60; i++) track(m, 0, 1 / 60)
  assert.equal(m.paddles[0].x, 0)
})

test('timing: no tempo vai reto; cedo cai à esquerda, tarde à direita', () => {
  const perfect = serveAndWait(0); assert.equal(swing(perfect, 1, 0.5, 0), true)
  const early = serveAndWait(-EARLY * 0.8); assert.equal(swing(early, 1, 0.5, 0), true)
  const late = serveAndWait(LATE * 0.8); assert.equal(swing(late, 1, 0.5, 0), true)
  assert.equal(perfect.lastShot.perfect, true)
  assert.equal(early.lastShot.perfect, false)
  const [xp, xe, xl] = [landX(perfect), landX(early), landX(late)]
  assert.ok(Math.abs(xp) < 0.25, `perfeito ${xp}`)
  assert.ok(xe < xp - 0.25 && xl > xp + 0.25, `cedo ${xe} · perfeito ${xp} · tarde ${xl}`)
})

test('batida perfeita é mais rápida que uma fora do tempo', () => {
  const perfect = serveAndWait(0); swing(perfect, 1, 0.5, 0)
  const late = serveAndWait(LATE * 0.8); swing(late, 1, 0.5, 0)
  const flight = (m) => { for (let t = 0; t < 3; t += 1 / 240) if (step(m, 1 / 240).some(e => e.t === 'bounce')) return t; return NaN }
  assert.ok(flight(perfect) < flight(late) - 0.05)
})

test('furo: golpe fora da janela com a bola perto não vale e trava as tentativas até a próxima bola', () => {
  const m = serveAndWait(-EARLY - 0.1)
  assert.equal(swing(m, 1, 0.5, 0), false)
  while (lateness(m, 1) < 0) { track(m, 1, 1 / 240); step(m, 1 / 240) }
  assert.equal(swing(m, 1, 0.5, 0), false, 'travado: não acerta nem no tempo certo')
  const ev = run(m, 2)
  assert.deepEqual(ev.filter(e => e.t === 'point').map(e => e.winner), [0])
})

test('golpe com a bola ainda longe (balançou o celular sem querer) não trava', () => {
  const m = serveAndWait(-0.9)
  assert.equal(swing(m, 1, 0.5, 0), false)
  assert.deepEqual(m.whiff, [false, false])
  while (lateness(m, 1) < 0) { track(m, 1, 1 / 240); step(m, 1 / 240) }
  assert.equal(swing(m, 1, 0.5, 0), true)
})

test('sem correr até a bola (raquete longe) a batida não vale', () => {
  const m = createMatch()
  swing(m, 0, 0.5, 1)
  m.paddles[1].x = -1
  for (let t = 0; t < 2 && (lateness(m, 1) ?? -1) < 0; t += 1 / 240) step(m, 1 / 240)
  assert.equal(swing(m, 1, 0.5, 0), false)
})

test('saque: só o sacador lança; a bola cruza a rede e quica no lado do oponente', () => {
  const m = createMatch()
  assert.equal(swing(m, 1, 0.5, 0), false, 'quem recebe não saca')
  assert.equal(swing(m, 0, 0.5, 0), true)
  const ev = run(m, 1.6)
  assert.ok(ev.some(e => e.t === 'bounce' && e.side === 1), JSON.stringify(ev))
})

test('rali: batida no tempo devolve e quica no lado de quem saca', () => {
  const m = serveAndWait(0)
  assert.equal(swing(m, 1, 0.5, 0), true)
  assert.equal(m.lastHitter, 1)
  const ev = run(m, 1.6)
  assert.ok(ev.some(e => e.t === 'bounce' && e.side === 0), JSON.stringify(ev))
})

test('batida antes da bola vir não vale; bola que passa sem resposta = ponto de quem bateu', () => {
  const m = createMatch()
  swing(m, 0, 0.5, 0)
  assert.equal(swing(m, 1, 1, 0), false, 'bola ainda longe')
  assert.equal(swing(m, 0, 1, 0), false, 'quem bateu não bate de novo')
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
