// Ping-pong no /embed: até 2 celulares (controle por giroscópio) jogam 1×1; vaga vazia = IA.
// Contrato da plataforma: SSE 'events', 'config', 'cue', 'end-session' (URLs relativas).
// Estilo Wii: o boneco corre sozinho até a bola (core.track); o celular só manda a batida
// (`swing {p, d}`): o lado do golpe e o timing decidem para onde a bola vai. O `aim` é ignorado.
// Sem celular nenhum, vira uma demo IA × IA; com ?mouse=1 o mouse ocupa o assento 0 (teste):
// mexer o mouse = direção do golpe, clique = batida.
import { createMatch, step, swing, track, createAi, PERFECT } from './core.js'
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
const anim = { swingAt: [-1e9, -1e9], won: null, flash: null }   // poses e textos do desenho

const newMatch = () => { m = createMatch({ winPoints }); reported = false }
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})
const cue = (name, seat) => { const pid = lobby.seats[seat]?.pid; if (pid && pid !== 'mouse') post('cue', { cue: name, pid }) }

/** Batida de um humano: anima o boneco e diz como foi o tempo (cedo / perfeito / atrasado). */
const humanSwing = (seat, p, d) => {
  const now = performance.now()
  anim.swingAt[seat] = now
  const serving = m.phase === 'serve'
  if (!swing(m, seat, p, d)) {
    if (m.whiff[seat]) anim.flash = { seat, text: 'Errou!', at: now }
    return
  }
  cue('hit', seat)
  if (serving) return
  const t = m.lastShot.timing
  anim.flash = { seat, text: Math.abs(t) <= PERFECT ? 'Perfeito!' : t < 0 ? 'Cedo!' : 'Atrasado!', at: now }
}

// ── Plataforma ──────────────────────────────────────────────────────────────
const joinSeat = (pid, name) => { if (lobby.join(pid, name) !== null) newMatch() }
const leaveSeat = (pid) => { if (lobby.leave(pid) >= 0) newMatch() }

const onInput = (pid, d) => {
  const seat = lobby.seatOf(pid)
  if (seat < 0) return
  if (d.a === 'swing') humanSwing(seat, d.p, d.d)
  else if (d.a === 'btn_A' && d.s === 1 && m.phase === 'serve') humanSwing(seat, 0.5, 0)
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

// ── Mouse (teste sem celular): mexer = direção do golpe, clique = batida ────
if (qs.has('mouse')) {
  joinSeat('mouse', 'Mouse')
  let last = { x: 0, t: 0, vx: 0 }
  canvas.addEventListener('pointermove', (e) => {
    last = { x: e.clientX, t: e.timeStamp, vx: ((e.clientX - last.x) / Math.max(1, e.timeStamp - last.t)) * 1000 }
  })
  canvas.addEventListener('pointerdown', () => {
    if (m.phase === 'over') return newMatch()
    const speed = Math.min(1, Math.abs(last.vx) / 1500)
    humanSwing(0, 0.4 + 0.5 * speed, Math.sign(last.vx) * Math.min(1, speed * 2))
  })
}

// ── Laço ────────────────────────────────────────────────────────────────────
let prev = performance.now()
const frame = (now) => {
  const dt = Math.min(1 / 30, (now - prev) / 1000)
  prev = now
  const before = m.score.join(), hitter = m.lastHitter
  for (const seat of [0, 1]) {
    if (lobby.isHuman(seat)) track(m, seat, dt)
    else ais[seat](m, seat, dt)
  }
  const evs = step(m, dt)
  if (m.lastHitter !== hitter && m.lastHitter !== null && !lobby.isHuman(m.lastHitter)) anim.swingAt[m.lastHitter] = now
  for (const e of evs) if (e.t === 'point') { anim.won = { seat: e.winner, at: now }; cue('point', e.winner); cue('lose', 1 - e.winner) }
  if (m.score.join() !== before && m.phase === 'over' && !reported) finish()
  if (m.phase === 'over' && lobby.humans() === 0 && m.phaseT > 4) newMatch()   // demo: recomeça sozinha
  draw(ctx, m, { now, ...anim, hud, humans: [lobby.isHuman(0), lobby.isHuman(1)], names:lobby.seats.map((s) => s?.name || (s ? '' : 'IA')) })
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
