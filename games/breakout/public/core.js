// games/breakout/public/core.js
// Regras do Breakout, sem DOM nem rede (testável em Node): tijolos, bola, raquete.
export const W = 800
export const H = 450
export const TOP = 40                // a bola quica aqui (acima fica o placar)
export const FLOOR = H - 26          // passou daqui, perdeu a bola (abaixo fica a faixa de pontuação)
export const BRICK_COLS = 16
export const BRICK_ROWS = 6
export const BRICK_W = 46
export const BRICK_H = 16
export const BRICK_GAP = 2
export const BRICK_X0 = (W - BRICK_COLS * (BRICK_W + BRICK_GAP)) / 2 + BRICK_GAP / 2
export const BRICK_Y0 = TOP + 24
export const PADDLE = { w: 90, h: 10, y: H - 56, speed: 420 }
export const BALL_R = 5

/** Tijolos da fase: as 2 fileiras de cima aguentam 2 batidas (3 a partir da fase 4). */
export function makeBricks(level = 1) {
  const bricks = []
  for (let r = 0; r < BRICK_ROWS; r++) {
    for (let c = 0; c < BRICK_COLS; c++) {
      bricks.push({ c, r, hp: r < 2 ? (level >= 4 ? 3 : 2) : 1 })
    }
  }
  return bricks
}

export const brickRect = (b) => ({
  x: BRICK_X0 + b.c * (BRICK_W + BRICK_GAP),
  y: BRICK_Y0 + b.r * (BRICK_H + BRICK_GAP),
  w: BRICK_W, h: BRICK_H,
})

/** px/s da bola numa fase: ballSpeed 1–10 e +6 % por fase (teto 1,8×). */
export const speedFor = (ballSpeed = 5, level = 1) => (180 + ballSpeed * 30) * Math.min(1.8, 1 + (level - 1) * 0.06)

/** Bola presa na raquete, pronta para lançar. */
export const stuckBall = (paddleX) => ({ x: paddleX, y: PADDLE.y - BALL_R, vx: 0, vy: 0, stuck: true })

export function launch(ball, speed, rng = Math.random) {
  if (!ball.stuck) return
  const a = (rng() * 0.6 - 0.3) // ±0,3 rad da vertical
  ball.vx = Math.sin(a) * speed
  ball.vy = -Math.cos(a) * speed
  ball.stuck = false
}

/**
 * Avança a bola `dt` segundos (em passos curtos, sem atravessar tijolo).
 * Quebrar/ferir tijolos muda `bricks`. @returns {Array<{type:'wall'|'paddle'|'hit'|'break'|'lost', points?:number}>}
 */
export function stepBall(ball, paddleX, bricks, dt) {
  const events = []
  if (ball.stuck) { ball.x = paddleX; ball.y = PADDLE.y - BALL_R; return events }
  const speed = Math.hypot(ball.vx, ball.vy)
  const steps = Math.max(1, Math.ceil((speed * dt) / 3))
  const h = dt / steps
  for (let i = 0; i < steps; i++) {
    ball.x += ball.vx * h
    ball.y += ball.vy * h

    if (ball.x < BALL_R) { ball.x = BALL_R; ball.vx = Math.abs(ball.vx); events.push({ type: 'wall' }) }
    else if (ball.x > W - BALL_R) { ball.x = W - BALL_R; ball.vx = -Math.abs(ball.vx); events.push({ type: 'wall' }) }
    if (ball.y < TOP + BALL_R) { ball.y = TOP + BALL_R; ball.vy = Math.abs(ball.vy); events.push({ type: 'wall' }) }

    // Raquete: o ponto da batida define o ângulo (centro = vertical, pontas = 60°).
    if (ball.vy > 0 && ball.y + BALL_R >= PADDLE.y && ball.y - BALL_R <= PADDLE.y + PADDLE.h &&
        Math.abs(ball.x - paddleX) <= PADDLE.w / 2 + BALL_R) {
      const off = Math.max(-1, Math.min(1, (ball.x - paddleX) / (PADDLE.w / 2)))
      const ang = off * (Math.PI / 3)
      const sp = Math.max(speed, 1)
      ball.vx = Math.sin(ang) * sp
      ball.vy = -Math.cos(ang) * sp
      ball.y = PADDLE.y - BALL_R
      events.push({ type: 'paddle' })
    }

    for (const b of bricks) {
      if (b.hp <= 0) continue
      const r = brickRect(b)
      const nx = Math.max(r.x, Math.min(ball.x, r.x + r.w))
      const ny = Math.max(r.y, Math.min(ball.y, r.y + r.h))
      const dx = ball.x - nx, dy = ball.y - ny
      if (dx * dx + dy * dy > BALL_R * BALL_R) continue
      // lado menos fundo = por onde a bola entrou
      const penX = Math.min(ball.x + BALL_R - r.x, r.x + r.w - (ball.x - BALL_R))
      const penY = Math.min(ball.y + BALL_R - r.y, r.y + r.h - (ball.y - BALL_R))
      // devolve a bola para fora do tijolo, senão ela bateria de novo no passo seguinte
      if (penX < penY) {
        const left = ball.x < r.x + r.w / 2
        ball.vx = (left ? -1 : 1) * Math.abs(ball.vx)
        ball.x = left ? r.x - BALL_R - 0.01 : r.x + r.w + BALL_R + 0.01
      } else {
        const above = ball.y < r.y + r.h / 2
        ball.vy = (above ? -1 : 1) * Math.abs(ball.vy)
        ball.y = above ? r.y - BALL_R - 0.01 : r.y + r.h + BALL_R + 0.01
      }
      b.hp--
      events.push(b.hp <= 0 ? { type: 'break', points: 10 * (BRICK_ROWS - b.r) } : { type: 'hit' })
      break // um tijolo por passo
    }

    if (ball.y > FLOOR) { events.push({ type: 'lost' }); break }
  }
  return events
}

export const cleared = (bricks) => bricks.every(b => b.hp <= 0)
