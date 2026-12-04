// games/breakout/public/game.js
// Breakout cooperativo para o Street Arcade: todos quebram os mesmos tijolos, cada
// celular com a sua raquete, a sua bola, as suas vidas e a sua pontuação.
// Contrato do jogo: SSE 'events' (player_join / player_leave / inputs), 'config',
// 'end-session', 'cue', 'ranking' — URLs relativas, iguais na ponte e no /embed.
import {
  W, H, TOP, FLOOR, PADDLE, BALL_R, BRICK_ROWS, makeBricks, brickRect, speedFor, stuckBall, launch, stepBall, cleared,
} from './core.js'

const canvas = document.getElementById('gameCanvas')
const ctx = canvas.getContext('2d')
const ORANGE = '#ff5722'
let scale = 1

function resize() {
  const px = Math.min(2560, Math.max(800, Math.round(canvas.clientWidth * (window.devicePixelRatio || 1))))
  canvas.width = px
  canvas.height = Math.round(px * H / W)
  scale = px / W
}
new ResizeObserver(resize).observe(canvas)

const CFG = { lives: 3, ballSpeed: 5 }
const PALETTE = [ORANGE, '#4ee1ff', '#7dff7a', '#ffd23f', '#ff7ad9', '#b79cff']
const ROW_COLORS = ['#ff4d4d', '#ff8a3d', '#ffd23f', '#7dff7a', '#4ee1ff', '#b79cff']
const AUTO_LAUNCH = 3 // s: a bola sai sozinha se ninguém lançar

let players = {}     // pid → { pid, name, color, x, ball, lives, score, held, over, overFor, stuckFor }
let bricks = makeBricks(1)
let level = 1
let colorIndex = 0
let hiScore = 0
let lastScore = null
let particles = []
let flash = 0        // "FASE n" na tela
let t = 0

function cue(name, pid) {
  fetch('cue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(pid ? { cue: name, pid } : { cue: name }),
  }).catch(() => {})
}

const alive = () => Object.values(players).filter(p => !p.over)

function addPlayer(pid, name) {
  if (players[pid]) { if (name) players[pid].name = name; return players[pid] }
  if (!alive().length) { level = 1; bricks = makeBricks(1) } // ninguém jogando: recomeça do zero
  const n = Object.keys(players).length
  players[pid] = {
    pid, name: name ?? pid.slice(0, 6), color: PALETTE[colorIndex++ % PALETTE.length],
    x: W * (0.25 + 0.5 * ((n % 3) / 2)), ball: null, lives: CFG.lives, score: 0,
    held: { left: false, right: false, boost: false }, over: false, overFor: 0, stuckFor: 0,
  }
  players[pid].ball = stuckBall(players[pid].x)
  return players[pid]
}

function burst(x, y, color) {
  for (let i = 0; i < 8; i++) particles.push({ x, y, vx: (Math.random() - 0.5) * 220, vy: (Math.random() - 0.5) * 220, life: 1, color })
}

function endPlayer(p) {
  p.over = true
  p.overFor = 2.5
  lastScore = p.score
  fetch('end-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pid: p.pid, score: p.score }),
  }).catch(() => {})
}

function nextLevel() {
  level++
  bricks = makeBricks(level)
  flash = 2
  cue('level')
  for (const p of alive()) { p.ball = stuckBall(p.x); p.stuckFor = 0 }
}

function update(dt) {
  t += dt
  flash = Math.max(0, flash - dt)
  for (const q of particles) { q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt * 2 }
  particles = particles.filter(q => q.life > 0)

  for (const p of Object.values(players)) {
    if (p.over) { p.overFor -= dt; continue }
    const dir = (p.held.right ? 1 : 0) - (p.held.left ? 1 : 0)
    p.x = Math.max(PADDLE.w / 2, Math.min(W - PADDLE.w / 2, p.x + dir * PADDLE.speed * (p.held.boost ? 1.8 : 1) * dt))

    if (p.ball.stuck) {
      p.stuckFor += dt
      if (p.stuckFor >= AUTO_LAUNCH) { launch(p.ball, speedFor(CFG.ballSpeed, level)); cue('launch', p.pid) }
    }
    for (const ev of stepBall(p.ball, p.x, bricks, dt)) {
      if (ev.type === 'paddle') cue('paddle', p.pid)
      else if (ev.type === 'hit') cue('hit', p.pid)
      else if (ev.type === 'break') {
        p.score += ev.points
        if (p.score > hiScore) hiScore = p.score
        cue('brick', p.pid)
      } else if (ev.type === 'lost') {
        p.lives--
        burst(p.ball.x, FLOOR, p.color)
        if (p.lives <= 0) { endPlayer(p); break }
        cue('life', p.pid)
        p.ball = stuckBall(p.x); p.stuckFor = 0
        break
      }
    }
  }
  if (alive().length && cleared(bricks)) nextLevel()
  for (const pid of Object.keys(players)) if (players[pid].over && players[pid].overFor <= 0) delete players[pid]
}

// ── Entrada ─────────────────────────────────────────────────────────────────
function onInput(pid, action, state) {
  const p = players[pid] ?? (state === 1 ? addPlayer(pid) : null)
  if (!p || p.over) return
  const on = state === 1
  if (action === 'dpad_left') p.held.left = on
  else if (action === 'dpad_right') p.held.right = on
  else if (action === 'btn_B') p.held.boost = on
  else if (on && p.ball.stuck && (action === 'btn_A' || action === 'dpad_up')) { launch(p.ball, speedFor(CFG.ballSpeed, level)); cue('launch', p.pid) }
}

const evtSource = new EventSource('events')
evtSource.onmessage = (event) => {
  let data
  try { data = JSON.parse(event.data) } catch { return }
  if (data.type === 'player_join') { addPlayer(data.pid, data.nm); cue('join', data.pid) }
  else if (data.type === 'player_leave') delete players[data.pid]
  else if (data.pid && data.a) onInput(data.pid, data.a, data.s)
}

// Teclado só para testar sem celular: ?kbd=1 (setas, espaço lança, Shift acelera)
if (new URLSearchParams(location.search).has('kbd')) {
  const map = { ArrowLeft: 'dpad_left', ArrowRight: 'dpad_right', ' ': 'btn_A', Shift: 'btn_B' }
  const key = (state) => (e) => { if (map[e.key]) { e.preventDefault(); onInput('teclado', map[e.key], state) } }
  addPlayer('teclado', 'Teclado')
  addEventListener('keydown', key(1))
  addEventListener('keyup', key(0))
}

fetch('config').then(r => r.json()).then(cfg => Object.assign(CFG, cfg)).catch(() => {})
function loadBest() {
  fetch('ranking', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : []))
    .then(rows => { if (rows[0]) hiScore = Math.max(hiScore, rows[0].score) })
    .catch(() => {})
}
loadBest()
setInterval(loadBest, 15000)

// ── Desenho ─────────────────────────────────────────────────────────────────
const glow = (color, blur) => { ctx.shadowColor = color; ctx.shadowBlur = blur * scale }
const mono = (w, size) => `${w} ${size}px "IBM Plex Mono", monospace`

function draw() {
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = 'rgba(255,87,34,0.25)'
  ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(0, TOP); ctx.lineTo(W, TOP); ctx.moveTo(0, FLOOR); ctx.lineTo(W, FLOOR); ctx.stroke()

  for (const b of bricks) {
    if (b.hp <= 0) continue
    const r = brickRect(b)
    ctx.save()
    ctx.globalAlpha = b.hp >= 3 ? 1 : b.hp === 2 ? 0.85 : 0.65 + (b.r === BRICK_ROWS - 1 ? 0.1 : 0.25)
    ctx.fillStyle = ROW_COLORS[b.r % ROW_COLORS.length]
    glow(ctx.fillStyle, 4)
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.restore()
  }

  const list = Object.values(players)
  for (const p of list) {
    ctx.globalAlpha = p.over ? 0.3 : 1
    ctx.save()
    ctx.fillStyle = p.color; glow(p.color, 10)
    ctx.fillRect(p.x - PADDLE.w / 2, PADDLE.y, PADDLE.w, PADDLE.h)
    ctx.beginPath(); ctx.arc(p.ball.x, p.ball.y, BALL_R, 0, Math.PI * 2); ctx.fillStyle = '#fff'; glow(p.color, 10); ctx.fill()
    ctx.restore()
    ctx.globalAlpha = 1
    if (!p.over && p.ball.stuck) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = p.color; ctx.font = mono(500, 10)
      ctx.fillText('A LANÇA A BOLA', p.x, PADDLE.y + 16)
    }
  }
  for (const q of particles) { ctx.globalAlpha = q.life; ctx.fillStyle = q.color; ctx.fillRect(q.x, q.y, 3, 3) }
  ctx.globalAlpha = 1

  // Placar: uma fatia da faixa de cima para cada jogador
  ctx.textBaseline = 'middle'
  list.forEach((p, i) => {
    const slot = W / Math.max(1, list.length)
    ctx.textAlign = 'left'; ctx.fillStyle = p.color; ctx.font = mono(600, 12)
    ctx.fillText(p.name.slice(0, 14), i * slot + 12, 14)
    ctx.fillStyle = '#fff'; ctx.fillText(String(p.score), i * slot + 12, 30)
    ctx.textAlign = 'right'; ctx.fillStyle = p.color
    ctx.fillText('♥'.repeat(Math.max(0, p.lives)), (i + 1) * slot - 12, 22)
  })
  ctx.textAlign = 'center'
  if (!list.length) {
    ctx.fillStyle = ORANGE; ctx.font = mono(600, 56); ctx.fillText('BREAKOUT', W / 2, H / 2 - 20)
    if (Math.floor(t * 1.5) % 2 === 0) { ctx.fillStyle = '#fff'; ctx.font = mono(600, 18); ctx.fillText('ESCANEIE O QR CODE PARA JOGAR', W / 2, H / 2 + 50) }
  } else if (flash > 0) {
    ctx.fillStyle = '#fff'; ctx.font = mono(600, 36); ctx.fillText(`FASE ${level}`, W / 2, H / 2 + 60)
  }

  // Faixa fixa embaixo: melhor e última pontuação
  ctx.font = mono(500, 12)
  const s5 = (v) => (v === null ? '—' : String(Math.floor(v)).padStart(5, '0'))
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,87,34,0.85)'; ctx.fillText('MELHOR PONTUAÇÃO', 14, H - 12)
  ctx.fillStyle = '#fff'; ctx.fillText(s5(hiScore), 158, H - 12)
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(s5(lastScore), W - 14, H - 12)
  ctx.fillStyle = 'rgba(255,87,34,0.85)'; ctx.fillText('ÚLTIMA PONTUAÇÃO', W - 66, H - 12)
}

window.__breakout = { players: () => players, bricks: () => bricks }

let last = performance.now()
function loop(now) {
  update(Math.min(0.05, (now - last) / 1000))
  last = now
  draw()
  requestAnimationFrame(loop)
}
requestAnimationFrame(loop)
