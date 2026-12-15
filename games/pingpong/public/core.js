// Lógica pura do ping-pong (sem DOM, testada em tests/unit/pingpong-core.test.mjs).
//
// Mundo: a mesa vai de x −1…1 e z −1…1; a rede está em z = 0. O lado 0 é o jogador local
// (z > 0, perto da câmera); o lado 1 é o oponente (z < 0). y é a altura sobre a mesa.
// Cada raquete fica num plano de batida (z = ±HIT_Z).
//
// Jogabilidade estilo Wii: o boneco vai SOZINHO até a bola (`track`); o jogador só faz a batida.
//   - d (lado do golpe, −1…1) → para onde a bola vai, em x de TELA (os dois humanos olham a mesma tela)
//   - p (força 0…1) → velocidade e profundidade
//   - timing → bater cedo puxa a bola para a esquerda da tela, tarde empurra para a direita;
//     no tempo certo vai onde o golpe mandou e mais rápida. Fora da janela = furo (e não tenta de novo).
// shortcut: o saque não exige quicar no próprio lado primeiro, nem há efeito de verdade, e a bola
// é um ponto — refinar depois do teste em aparelho real.

export const G = 7
export const NET_H = 0.12
export const HIT_Z = 1.15
export const REACH_X = 0.45      // a raquete tem de estar a essa distância lateral da bola
export const EARLY = 0.24        // s antes do instante perfeito que ainda vale
export const LATE = 0.2          // s depois
export const LAG = 0.06          // a batida chega pelo celular → WS → Redis → SSE: o "perfeito" fica um pouco depois do plano
export const PERFECT = 0.3       // |timing| até aqui = batida perfeita
export const LOCK_TAU = 0.6      // a bola está a menos disso do plano: golpe fora da janela vira furo
export const SUBSTEP = 1 / 120

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const zSide = (side) => (side === 0 ? 1 : -1)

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
    whiff: [false, false],     // furou nesta bola: não tenta de novo até a próxima
    lastShot: null,            // { side, timing −1…1, perfect } da última batida (para o desenho)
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

/** Alvo lateral (x de tela) da devolução: o lado do golpe manda, o timing desvia (cedo = esquerda). */
export const aimX = (d, timing) => clamp(0.7 * d + 0.55 * timing, -1.25, 1.25)

function launch(m, side, p, d, timing = 0, serve = false) {
  const b = m.ball
  const s = zSide(side)
  const perfect = Math.abs(timing) <= PERFECT
  const tx = serve ? clamp(0.7 * d, -0.85, 0.85) : aimX(d, timing)
  const tz = -s * (0.3 + 0.6 * p)
  const T = 0.95 - 0.35 * p - (perfect && !serve ? 0.08 : 0)
  m.lastShot = { side, timing, perfect: perfect && !serve }
  b.vx = (tx - b.x) / T
  b.vz = (tz - b.z) / T
  b.vy = (0.5 * G * T * T - b.y) / T
  const tn = -b.z / b.vz                                  // instante em que cruza a rede
  const yn = b.y + b.vy * tn - 0.5 * G * tn * tn
  if (yn < NET_H + 0.05) b.vy += (NET_H + 0.05 - yn) / tn
  m.lastHitter = side
  m.bounces = 0
  m.netOk = false
  m.whiff = [false, false]
  m.phase = 'rally'
}

/**
 * Atraso da batida em relação ao instante perfeito (s; negativo = cedo), ou null se a bola não
 * está vindo para o lado `side`. Perfeito = LAG depois de a bola cruzar o plano de batida.
 */
export function lateness(m, side) {
  const b = m.ball, s = zSide(side)
  if (m.phase !== 'rally' || m.lastHitter === side || b.vz * s <= 0) return null
  return -(s * HIT_Z - b.z) / b.vz - LAG
}

/**
 * Batida do jogador `side` com força p (0…1) e lado d (−1…1). No saque lança a bola; no rali
 * vale dentro da janela de timing (o boneco já está lá, ver `track`). @returns {boolean} acertou
 */
export function swing(m, side, p, d) {
  if (m.phase === 'serve' && m.server === side) { placeServe(m); launch(m, side, clamp(p, 0.2, 0.8), d, 0, true); return true }
  const e = lateness(m, side)
  if (e === null || m.whiff[side]) return false
  if (e < -EARLY || e > LATE || Math.abs(m.ball.x - m.paddles[side].x) > REACH_X) {
    if (-e - LAG < LOCK_TAU) m.whiff[side] = true          // a bola já estava perto: furou
    return false
  }
  launch(m, side, clamp(p, 0, 1), clamp(d, -1, 1), e < 0 ? e / EARLY : e / LATE)
  return true
}

/**
 * Leva a raquete (e o boneco) até onde a bola vai cruzar o plano de batida; sem bola vindo, volta
 * ao meio. `err` desloca o alvo (IA), `speed` limita a corrida (unidades/s).
 */
export function track(m, side, dt, { speed = 4, err = 0 } = {}) {
  const b = m.ball, s = zSide(side), pad = m.paddles[side]
  let tx = 0, ty = 0.3
  if (m.phase === 'serve' && m.server === side) tx = pad.x
  else if (lateness(m, side) !== null) {
    const t = Math.max(0, (s * HIT_Z - b.z) / b.vz)
    tx = clamp(b.x + b.vx * t + err, -1.3, 1.3)
    ty = clamp(b.y + b.vy * t - 0.5 * G * t * t, 0.08, 0.55)
  }
  const max = speed * dt
  pad.x += clamp(tx - pad.x, -max, max)
  pad.y += clamp(ty - pad.y, -max, max)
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

// a bola fica na mão de quem saca (também no instante do saque: a batida pode chegar antes do quadro)
const placeServe = (m) => Object.assign(m.ball, { x: m.paddles[m.server].x, y: 0.35, z: zSide(m.server) * 1.0, vx: 0, vy: 0, vz: 0 })

/** Avança o jogo. @returns {Array<{t:string}>} eventos (bounce, point) deste passo */
export function step(m, dt) {
  const events = []
  m.phaseT += dt
  if (m.phase === 'serve') { placeServe(m); return events }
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
 * IA fraca/forte (level 0…1): o mesmo `track` dos humanos, com erro de posição e de timing e
 * corrida mais lenta. Chame a cada quadro: `ai(m, side, dt)`. `rng` é injetável nos testes.
 */
export function createAi({ level = 0.5, rng = Math.random } = {}) {
  let err = null, when = 0, dir = 0, swung = false, serveWait = 0
  const blunder = 0.04 + 0.2 * (1 - level)                // chance de bater atrasado e para fora
  return (m, side, dt) => {
    if (m.phase === 'serve') {
      swung = false
      if (m.server !== side) return
      serveWait += dt
      if (serveWait > 0.9) { serveWait = 0; swing(m, side, 0.4, (rng() - 0.5) * 0.6) }
      return
    }
    if (m.phase !== 'rally') return
    const e = lateness(m, side)
    if (e === null) { swung = false; err = null; track(m, side, dt, { speed: 1.2 + 2.4 * level }); return }
    if (err === null) {                                   // nova bola: sorteia o erro desta devolução
      err = (rng() - 0.5) * (1 - level) * 1.2
      when = (rng() - 0.5) * (0.12 + 0.3 * (1 - level))
      dir = (rng() - 0.5) * 1.6
      if (rng() < blunder) { when = LATE * 0.95; dir = 1 }   // tarde + para a direita = fora
    }
    track(m, side, dt, { speed: 1.2 + 2.4 * level, err })
    if (!swung && e >= when) {
      swung = true
      swing(m, side, 0.3 + 0.4 * level * rng(), dir)
    }
  }
}
