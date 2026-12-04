import test from 'node:test'
import assert from 'node:assert/strict'
import {
  W, H, FLOOR, PADDLE, BALL_R, makeBricks, brickRect, stuckBall, launch, stepBall, cleared, speedFor,
} from '../../games/breakout/public/core.js'

test('fase 1: 6×16 tijolos, 2 fileiras de cima com 2 batidas', () => {
  const b = makeBricks(1)
  assert.equal(b.length, 96)
  assert.equal(b.filter(x => x.hp === 2).length, 32)
  assert.equal(makeBricks(4).filter(x => x.hp === 3).length, 32)
})

test('bola presa acompanha a raquete e lançar dá velocidade para cima', () => {
  const ball = stuckBall(100)
  stepBall(ball, 300, [], 0.016)
  assert.equal(ball.x, 300)
  launch(ball, 300, () => 0.5)
  assert.equal(ball.stuck, false)
  assert.ok(ball.vy < 0)
  assert.ok(Math.abs(Math.hypot(ball.vx, ball.vy) - 300) < 1e-6)
})

test('bola quica nas paredes e no teto', () => {
  const ball = { x: 3, y: 60, vx: -200, vy: -200, stuck: false }
  const ev = stepBall(ball, 400, [], 0.05)
  assert.ok(ball.vx > 0)
  assert.ok(ev.some(e => e.type === 'wall'))
  const top = { x: 400, y: 46, vx: 0, vy: -300, stuck: false }
  stepBall(top, 400, [], 0.05)
  assert.ok(top.vy > 0)
})

test('raquete: o ponto da batida muda o ângulo e a velocidade se mantém', () => {
  const center = { x: 400, y: PADDLE.y - BALL_R - 1, vx: 0, vy: 300, stuck: false }
  const ev = stepBall(center, 400, [], 0.01)
  assert.ok(ev.some(e => e.type === 'paddle'))
  assert.ok(center.vy < 0 && Math.abs(center.vx) < 5)
  const edge = { x: 400 + PADDLE.w / 2 - 2, y: PADDLE.y - BALL_R - 1, vx: 0, vy: 300, stuck: false }
  stepBall(edge, 400, [], 0.01)
  assert.ok(edge.vx > 100, 'ponta da direita manda para a direita')
  assert.ok(Math.abs(Math.hypot(edge.vx, edge.vy) - 300) < 1)
})

test('tijolo: ferido com 2 batidas, quebra na 2ª e dá pontos pela fileira', () => {
  const bricks = makeBricks(1)
  const target = bricks.find(b => b.r === 0 && b.c === 5)
  const r = brickRect(target)
  const mk = () => ({ x: r.x + r.w / 2, y: r.y - BALL_R - 2, vx: 0, vy: 200, stuck: false })   // por cima da fileira de cima
  let ball = mk()
  let ev = stepBall(ball, 400, bricks, 0.05)
  assert.ok(ev.some(e => e.type === 'hit'))
  assert.equal(target.hp, 1)
  assert.ok(ball.vy < 0, 'a bola volta')
  ball = mk()
  ev = stepBall(ball, 400, bricks, 0.05)
  const br = ev.find(e => e.type === 'break')
  assert.ok(br && br.points === 60)
  assert.equal(target.hp, 0)
})

test('bola que passa do chão é perdida', () => {
  const ball = { x: 50, y: FLOOR - 1, vx: 0, vy: 300, stuck: false }
  const ev = stepBall(ball, 700, [], 0.05)
  assert.ok(ev.some(e => e.type === 'lost'))
})

test('fase limpa quando todos os tijolos caem; velocidade sobe por fase com teto', () => {
  const b = makeBricks(1)
  assert.equal(cleared(b), false)
  b.forEach(x => { x.hp = 0 })
  assert.equal(cleared(b), true)
  assert.ok(speedFor(5, 2) > speedFor(5, 1))
  assert.equal(speedFor(5, 99), speedFor(5, 100))
  assert.ok(W === 800 && H === 450)
})
