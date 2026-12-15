// Lógica pura do ping-pong (sem DOM, testada em tests/unit/pingpong-core.test.mjs).
//
// Mundo: a mesa vai de x −1…1 e z −1…1; a rede está em z = 0. O lado 0 é o jogador local
// (z > 0, perto da câmera); o lado 1 é o oponente (z < 0). y é a altura sobre a mesa.
// Cada raquete fica num plano de batida (z = ±HIT_Z) e se move em x/y pelo `aim` do celular.
// shortcut: o saque não exige quicar no próprio lado primeiro, nem há efeito de verdade (d só
// desvia o alvo), e a bola é um ponto — refinar depois do teste em aparelho real.

export const G = 7
export const NET_H = 0.12
export const HIT_Z = 1.15
export const REACH_Z = 0.3
export const REACH_R = 0.35
export const SUBSTEP = 1 / 120

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const zSide = (side) => (side === 0 ? 1 : -1)

/** aim (−1…1, y negativo = ponta para cima) → posição da raquete no plano de batida. */
export function paddleFromAim(aim) {
  return { x: clamp(aim.x, -1, 1) * 1.1, y: clamp(0.3 - aim.y * 0.25, 0.08, 0.55) }
}

export function createMatch({ winPoints = 11, firstServer = 0 } = {}) {
  return {
    winPoints,
    score: [0, 0],
    firstServer,
    server: firstServer,
    phase: 'serve',            // serve | rally | point | over
    phaseT: 0,
    winner: null,
    ball: { x: 0, y: 0.35, z: zSide(firstServer) * 1.0, vx: 0, vy: 0, vz: 0 },
    paddles: [{ x: 0, y: 0.3 }, { x: 0, y: 0.3 }],
    lastHitter: null,
    bounces: 0,                // quiques no lado de quem recebe, desde a última batida
    netOk: false,
    pointBy: null,
  }
}

/** Quem saca: troca a cada 2 pontos; no 10–10 (winPoints−1) troca a cada ponto. */
export function serverFor(score, firstServer, winPoints) {
  const total = score[0] + score[1]
  const deuceAt = 2 * (winPoints - 1)
  const turns = score[0] >= winPoints - 1 && score[1] >= winPoints - 1
    ? (winPoints - 1) + (total - deuceAt)
    : Math.floor(total / 2)
  return (firstServer + turns) % 2
}

function launch(m, side, p, d) {
  const b = m.ball
  const s = zSide(side)
  const offset = b.x - m.paddles[side].x
  const tx = clamp(m.paddles[side].x * 0.3 + d * 0.6 * (0.5 + p) + offset * 1.5, -1.2, 1.2)
  const tz = -s * (0.25 + 0.6 * p)
  const T = 0.95 - 0.35 * p
  b.vx = (tx - b.x) / T
  b.vz = (tz - b.z) / T
  b.vy = (0.5 * G * T * T - b.y) / T
  const tn = -b.z / b.vz                                  // instante em que cruza a rede
  const yn = b.y + b.vy * tn - 0.5 * G * tn * tn
  if (yn < NET_H + 0.05) b.vy += (NET_H + 0.05 - yn) / tn
  m.lastHitter = side
  m.bounces = 0
  m.netOk = false
  m.phase = 'rally'
}

/** A bola está ao alcance da raquete do lado `side`? */
export function inReach(m, side) {
  const b = m.ball, s = zSide(side), pad = m.paddles[side]
  const comingIn = b.vz * s > 0
  return m.phase === 'rally' && m.lastHitter !== side && comingIn
    && Math.abs(b.z - s * HIT_Z) <= REACH_Z
    && Math.hypot(b.x - pad.x, b.y - pad.y) <= REACH_R
}

/**
 * Batida do jogador `side` com força p (0…1) e lado d (−1…1).
 * No saque lança a bola; no rali só vale com a bola ao alcance. @returns {boolean} acertou
 */
export function swing(m, side, p, d) {
  if (m.phase === 'serve' && m.server === side) { launch(m, side, clamp(p, 0.2, 0.8), d); return true }
  if (!inReach(m, side)) return false
  launch(m, side, clamp(p, 0, 1), clamp(d, -1, 1))
  return true
}

function score(m, winner, why) {
  m.score[winner]++
  m.pointBy = winner
  m.phase = 'point'
  m.phaseT = 0
  const [a, b] = m.score
  if (Math.max(a, b) >= m.winPoints && Math.abs(a - b) >= 2) { m.phase = 'over'; m.winner = a > b ? 0 : 1 }
  return { t: 'point', winner, why }
}

function substep(m, dt, events) {
  const b = m.ball
  const prev = { y: b.y, z: b.z }
  b.vy -= G * dt
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt
  const hitter = m.lastHitter, other = 1 - hitter

  // rede: cruzou z = 0 baixo demais
  if (prev.z * b.z <= 0 && prev.z !== b.z && !m.netOk) {
    if (b.y < NET_H) { events.push(score(m, other, 'net')); return }
    m.netOk = true
  }
  if (b.y <= 0 && prev.y > 0) {
    const onTable = Math.abs(b.x) <= 1 && Math.abs(b.z) <= 1
    if (!onTable) {                                           // fora da mesa
      events.push(score(m, m.bounces >= 1 ? hitter : other, m.bounces >= 1 ? 'missed' : 'out'))
      return
    }
    const side = b.z > 0 ? 0 : 1
    if (side === hitter) { events.push(score(m, other, 'own-side')); return }
    m.bounces++
    b.y = 0; b.vy = -b.vy * 0.85
    events.push({ t: 'bounce', side })
    if (m.bounces >= 2) events.push(score(m, hitter, 'missed'))
  }
}

/** Avança o jogo. @returns {Array<{t:string}>} eventos (bounce, point) deste passo */
export function step(m, dt) {
  const events = []
  m.phaseT += dt
  if (m.phase === 'serve') {
    const s = zSide(m.server)
    Object.assign(m.ball, { x: m.paddles[m.server].x, y: 0.35, z: s * 1.0, vx: 0, vy: 0, vz: 0 })
    return events
  }
  if (m.phase === 'point') {
    if (m.phaseT >= 1.2) {
      m.server = serverFor(m.score, m.firstServer, m.winPoints)
      m.phase = 'serve'; m.phaseT = 0; m.lastHitter = null; m.bounces = 0
    }
    return events
  }
  if (m.phase !== 'rally') return events
  for (let t = 0; t < dt && m.phase === 'rally'; t += SUBSTEP) substep(m, Math.min(SUBSTEP, dt - t), events)
  return events
}

/**
 * IA fraca/forte (level 0…1): segue a bola prevista com erro e velocidade limitados.
 * Chame a cada quadro: `ai(m, side, dt)`. `rng` é injetável nos testes.
 */
export function createAi({ level = 0.5, rng = Math.random } = {}) {
  let err = 0, swung = false, serveWait = 0
  return (m, side, dt) => {
    const b = m.ball, s = zSide(side), pad = m.paddles[side]
    if (m.phase === 'serve') {
      swung = false
      if (m.server !== side) return
      serveWait += dt
      if (serveWait > 0.9) { serveWait = 0; swing(m, side, 0.4, (rng() - 0.5) * 0.6) }
      return
    }
    if (m.phase !== 'rally') return
    let tx = 0, ty = 0.3
    if (b.vz * s > 0 && m.lastHitter !== side) {
      const t = Math.max(0, (s * HIT_Z - b.z) / b.vz)
      if (!swung && err === 0) err = (rng() - 0.5) * (1 - level) * 0.9
      tx = clamp(b.x + b.vx * t + err, -1.1, 1.1)
      ty = clamp(b.y + b.vy * t - 0.5 * G * t * t, 0.08, 0.55)
      if (!swung && inReach(m, side)) {
        swung = true
        swing(m, side, 0.3 + 0.4 * level * rng(), (rng() - 0.5) * (1 - level) * 1.6)
      }
    } else { swung = false; err = 0 }
    const maxMove = (1.2 + 2.4 * level) * dt
    pad.x += clamp(tx - pad.x, -maxMove, maxMove)
    pad.y += clamp(ty - pad.y, -maxMove, maxMove)
  }
}
