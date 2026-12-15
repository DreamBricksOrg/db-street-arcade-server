// Ping-pong no /embed: até 2 celulares (controle por giroscópio) jogam 1×1; vaga vazia = IA.
// Contrato da plataforma: SSE 'events', 'config', 'cue', 'end-session' (URLs relativas).
// Sem celular nenhum, vira uma demo IA × IA; com ?mouse=1 o mouse ocupa o assento 0 (teste).
import { createMatch, step, swing, createAi, paddleFromAim } from './core.js'
import { createLobby } from './lobby.js'
import { draw } from './render.js'

const canvas = document.getElementById('game')
const ctx = canvas.getContext('2d')
const qs = new URLSearchParams(location.search)

const cfg = await fetch('config', { cache: 'no-store' }).then(r => (r.ok ? r.json() : {})).catch(() => ({}))
const winPoints = Number(cfg.winPoints) || 11
const level = Math.min(1, Math.max(0, Number(qs.get('ai') ?? cfg.aiLevel ?? 0.5)))

const lobby = createLobby()
const ais = [createAi({ level }), createAi({ level })]
let m = createMatch({ winPoints })
let reported = false
let lastHit = { seat: -1, at: 0, d: 0 }, wonAt = { seat: -1, at: 0 }   // para a pose do avatar de cima

const newMatch = () => { m = createMatch({ winPoints }); reported = false }
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})
const cue = (name, seat) => { const pid = lobby.seats[seat]?.pid; if (pid && pid !== 'mouse') post('cue', { cue: name, pid }) }

// ── Plataforma ──────────────────────────────────────────────────────────────
const joinSeat = (pid, name) => { if (lobby.join(pid, name) !== null) newMatch() }
const leaveSeat = (pid) => { if (lobby.leave(pid) >= 0) newMatch() }

const onInput = (pid, d) => {
  const seat = lobby.seatOf(pid)
  if (seat < 0) return
  if (d.a === 'aim') Object.assign(m.paddles[seat], paddleFromAim(d))
  else if (d.a === 'swing') { if (swing(m, seat, d.p, d.d)) cue('hit', seat) }
  else if (d.a === 'btn_A' && d.s === 1 && m.phase === 'serve') swing(m, seat, 0.5, 0)
}

const events = new EventSource('events')
events.onmessage = (e) => {
  let d
  try { d = JSON.parse(e.data) } catch { return }
  if (d.type === 'player_join') { joinSeat(d.pid, d.nm); cue('join', lobby.seatOf(d.pid)) }
  else if (d.type === 'player_leave') leaveSeat(d.pid)
  else if (d.pid && d.a) onInput(d.pid, d)
}

// Fim da partida: cada humano leva 10 por ponto + 50 se venceu; a sessão dele acaba e a fila anda.
const finish = () => {
  reported = true
  lobby.seats.forEach((s, seat) => {
    if (!s || s.pid === 'mouse') return
    post('end-session', { pid: s.pid, score: m.score[seat] * 10 + (m.winner === seat ? 50 : 0) })
    cue(m.winner === seat ? 'start' : 'over', seat)
  })
}

// HUD: recorde do totem e fila de espera (mesmos endpoints do embed).
let hud = ''
const pollHud = async () => {
  const [rank, qs] = await Promise.all([
    fetch('ranking', { cache: 'no-store' }).then(r => (r.ok ? r.json() : [])).catch(() => []),
    fetch('queue-state', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null),
  ])
  hud = [rank[0] ? `Recorde: ${rank[0].score}` : '', qs?.queue?.length ? `Fila: ${qs.queue.length}` : ''].filter(Boolean).join('  ·  ')
}
pollHud(); setInterval(pollHud, 10000)

// ── Mouse (teste sem celular) ───────────────────────────────────────────────
if (qs.has('mouse')) {
  joinSeat('mouse', 'Mouse')
  const aim = { x: 0, y: 0 }
  let last = { x: 0, t: 0, vx: 0 }
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect()
    aim.x = ((e.clientX - r.left) / r.width) * 2 - 1
    aim.y = ((e.clientY - r.top) / r.height) * 2 - 1
    Object.assign(m.paddles[0], paddleFromAim(aim))
    last = { x: e.clientX, t: e.timeStamp, vx: ((e.clientX - last.x) / Math.max(1, e.timeStamp - last.t)) * 1000 }
  })
  canvas.addEventListener('pointerdown', () => {
    if (m.phase === 'over') return newMatch()
    const speed = Math.min(1, Math.abs(last.vx) / 1500)
    swing(m, 0, 0.4 + 0.5 * speed, Math.sign(last.vx) * Math.min(1, speed * 2))
  })
}

// ── Laço ────────────────────────────────────────────────────────────────────
let prev = performance.now()
const frame = (now) => {
  const dt = Math.min(1 / 30, (now - prev) / 1000)
  prev = now
  for (const seat of [0, 1]) if (!lobby.isHuman(seat)) ais[seat](m, seat, dt)
  const before = m.score.join(), hitter = m.lastHitter
  const evs = step(m, dt)
  if (m.lastHitter !== hitter && m.lastHitter !== null) lastHit = { seat: m.lastHitter, at: now, d: m.ball.vx }
  for (const e of evs) if (e.t === 'point') { wonAt = { seat: e.winner, at: now }; cue('point', e.winner); cue('lose', 1 - e.winner) }
  if (m.score.join() !== before && m.phase === 'over' && !reported) finish()
  if (m.phase === 'over' && lobby.humans() === 0 && m.phaseT > 4) newMatch()   // demo: recomeça sozinha
  const pose = now - wonAt.at < 1500 && wonAt.seat === 1 ? 'win'
    : now - lastHit.at < 300 && lastHit.seat === 1 ? (lastHit.d >= 0 ? 'forehand' : 'backhand') : 'ready'
  draw(ctx, m, { pose, hud, names: lobby.seats.map((s) => s?.name || (s ? '' : 'IA')) })
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
