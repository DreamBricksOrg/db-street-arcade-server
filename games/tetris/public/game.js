// games/tetris/public/game.js
// Tetris para o Street Arcade: cada celular é um tabuleiro (até 4 lado a lado).
// Limpar 2+ linhas manda linhas de lixo aos outros. Sem jogadores mostra a tela de espera.
// Contrato do jogo: SSE 'events' (player_join / player_leave / inputs), 'config',
// 'end-session', 'cue', 'ranking' — URLs relativas, iguais na ponte e no /embed.
import {
  COLS, ROWS, cellsOf, createGame, move, rotate, stepDown, hardDrop, tick, addGarbage, garbageFor, levelOf, collides,
} from './core.js'

const canvas = document.getElementById('gameCanvas')
const ctx = canvas.getContext('2d')
const W = 800, H = 450
const ORANGE = '#ff5722'
let scale = 1

function resize() {
  const px = Math.min(2560, Math.max(800, Math.round(canvas.clientWidth * (window.devicePixelRatio || 1))))
  canvas.width = px
  canvas.height = Math.round(px * H / W)
  scale = px / W
}
new ResizeObserver(resize).observe(canvas)

const CFG = { startLevel: 1, garbage: true }
const PALETTE = [ORANGE, '#4ee1ff', '#7dff7a', '#ffd23f', '#ff7ad9', '#b79cff']
const COLORS = { I: '#4ee1ff', O: '#ffd23f', T: '#b79cff', S: '#7dff7a', Z: '#ff4d4d', J: '#4d7bff', L: ORANGE, X: '#6b6b6b' }
const DAS = 0.17, ARR = 0.05 // atraso e repetição ao segurar ←/→

let players = {}   // pid → { pid, name, color, g (estado do core), held, das, overFor }
let colorIndex = 0
let hiScore = 0
let lastScore = null
let t = 0

function cue(name, pid) {
  fetch('cue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(pid ? { cue: name, pid } : { cue: name }),
  }).catch(() => {})
}

function addPlayer(pid, name) {
  if (players[pid]) { if (name) players[pid].name = name; return players[pid] }
  players[pid] = {
    pid, name: name ?? pid.slice(0, 6), color: PALETTE[colorIndex++ % PALETTE.length],
    g: createGame({ startLevel: CFG.startLevel }),
    held: { left: false, right: false, down: false }, das: { left: 0, right: 0 }, overFor: 0, ended: false,
  }
  return players[pid]
}

const live = () => Object.values(players).filter(p => !p.g.over)

function finish(p) {
  if (p.ended) return
  p.ended = true
  p.overFor = 3
  lastScore = p.g.score
  fetch('end-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pid: p.pid, score: p.g.score }),
  }).catch(() => {})
}

function afterLock(p, res) {
  if (!res?.cleared && !res?.locked) return
  const cleared = res.cleared ?? 0
  cue(cleared >= 4 ? 'tetris' : cleared > 0 ? 'line' : 'lock', p.pid)
  if (cleared >= 2 && CFG.garbage) {
    const n = garbageFor(cleared)
    for (const o of live()) if (o !== p) addGarbage(o.g, n)
  }
}

function update(dt) {
  t += dt
  for (const p of Object.values(players)) {
    const g = p.g
    if (g.over) { finish(p); p.overFor -= dt; continue }
    const lvBefore = levelOf(g)
    for (const side of ['left', 'right']) {
      if (!p.held[side]) continue
      p.das[side] -= dt
      while (p.das[side] <= 0) { move(g, side === 'left' ? -1 : 1); p.das[side] += ARR }
    }
    afterLock(p, tick(g, dt, p.held.down))
    if (levelOf(g) > lvBefore) cue('level', p.pid)
    if (g.score > hiScore) hiScore = g.score
  }
  for (const pid of Object.keys(players)) if (players[pid].g.over && players[pid].overFor <= 0) delete players[pid]
}

// ── Entrada ─────────────────────────────────────────────────────────────────
function onInput(pid, action, state) {
  const p = players[pid] ?? (state === 1 ? addPlayer(pid) : null)
  if (!p || p.g.over) return
  const on = state === 1
  if (action === 'dpad_left' || action === 'dpad_right') {
    const side = action === 'dpad_left' ? 'left' : 'right'
    p.held[side] = on
    if (on) { move(p.g, side === 'left' ? -1 : 1); p.das[side] = DAS }
  } else if (action === 'dpad_down') {
    p.held.down = on
    if (on) stepDown(p.g)
  } else if (!on) {
    return
  } else if (action === 'dpad_up' || action === 'btn_A') {
    rotate(p.g, 1)
  } else if (action === 'btn_X') {
    rotate(p.g, -1)
  } else if (action === 'btn_B') {
    const r = hardDrop(p.g)
    afterLock(p, { locked: true, cleared: r.cleared })
  }
}

const evtSource = new EventSource('events')
evtSource.onmessage = (event) => {
  let data
  try { data = JSON.parse(event.data) } catch { return }
  if (data.type === 'player_join') { addPlayer(data.pid, data.nm); cue('join', data.pid) }
  else if (data.type === 'player_leave') delete players[data.pid]
  else if (data.pid && data.a) onInput(data.pid, data.a, data.s)
}

// Teclado só para testar sem celular: ?kbd=1 (setas, Z/X girar, espaço queda)
if (new URLSearchParams(location.search).has('kbd')) {
  const map = { ArrowUp: 'dpad_up', ArrowDown: 'dpad_down', ArrowLeft: 'dpad_left', ArrowRight: 'dpad_right', z: 'btn_X', x: 'btn_A', ' ': 'btn_B' }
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
const mono = (w, size) => `${w} ${size}px "IBM Plex Mono", monospace`

function cell(x, y, c, color, alpha = 1) {
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.fillRect(x, y, c - 1, c - 1)
  ctx.fillStyle = 'rgba(255,255,255,0.18)'
  ctx.fillRect(x, y, c - 1, 2)
  ctx.globalAlpha = 1
}

function drawBoard(p, x0, y0, c) {
  const g = p.g
  ctx.fillStyle = 'rgba(255,255,255,0.04)'
  ctx.fillRect(x0, y0, COLS * c, ROWS * c)
  ctx.strokeStyle = p.color
  ctx.lineWidth = 1.5
  ctx.strokeRect(x0 - 1, y0 - 1, COLS * c + 2, ROWS * c + 2)

  for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
    const v = g.board[r][q]
    if (v) cell(x0 + q * c, y0 + r * c, c, COLORS[v])
  }
  if (g.piece) {
    const { type, rot, x, y } = g.piece
    let gy = y
    while (!collides(g.board, type, rot, x, gy + 1)) gy++
    for (const [cx, cy] of cellsOf(type, rot)) {
      if (gy + cy >= 0) cell(x0 + (x + cx) * c, y0 + (gy + cy) * c, c, COLORS[type], 0.22) // sombra de onde cai
      if (y + cy >= 0) cell(x0 + (x + cx) * c, y0 + (y + cy) * c, c, COLORS[type])
    }
  }

  // Lateral: próxima peça, pontos, nível e linhas
  const sx = x0 + COLS * c + c * 0.8
  ctx.textAlign = 'left'; ctx.textBaseline = 'top'
  ctx.fillStyle = 'rgba(255,87,34,0.85)'; ctx.font = mono(500, Math.max(8, c * 0.5))
  ctx.fillText('PRÓXIMA', sx, y0)
  for (const [cx, cy] of cellsOf(g.next, 0)) cell(sx + cx * c * 0.7, y0 + c * 0.9 + cy * c * 0.7, c * 0.7, COLORS[g.next])
  const rows = [['PONTOS', String(g.score)], ['NÍVEL', String(levelOf(g))], ['LINHAS', String(g.lines)]]
  rows.forEach(([k, v], i) => {
    const yy = y0 + c * 4.4 + i * c * 2.2
    ctx.fillStyle = 'rgba(255,87,34,0.85)'; ctx.font = mono(500, Math.max(8, c * 0.5)); ctx.fillText(k, sx, yy)
    ctx.fillStyle = '#fff'; ctx.font = mono(600, Math.max(10, c * 0.8)); ctx.fillText(v, sx, yy + c * 0.7)
  })

  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'
  ctx.fillStyle = p.color; ctx.font = mono(600, Math.max(9, c * 0.6))
  ctx.fillText(p.name.slice(0, 16), x0 + (COLS * c) / 2, y0 - 4)

  if (g.over) {
    ctx.fillStyle = 'rgba(0,0,0,0.7)'
    ctx.fillRect(x0, y0 + ROWS * c * 0.4, COLS * c, c * 3)
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.font = mono(600, c * 0.9)
    ctx.fillText('FIM DE JOGO', x0 + (COLS * c) / 2, y0 + ROWS * c * 0.4 + c * 1.5)
  }
}

function draw() {
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)

  const list = Object.values(players)
  if (!list.length) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillStyle = ORANGE; ctx.font = mono(600, 56)
    ctx.fillText('TETRIS', W / 2, H / 2 - 40)
    if (Math.floor(t * 1.5) % 2 === 0) { ctx.fillStyle = '#fff'; ctx.font = mono(600, 18); ctx.fillText('ESCANEIE O QR CODE PARA JOGAR', W / 2, H / 2 + 30) }
  } else {
    const n = Math.max(1, list.length)
    const slotW = W / n
    const c = Math.max(8, Math.min(Math.floor((H - 76) / ROWS), Math.floor((slotW - 14) / (COLS + 5))))
    const y0 = 26 + Math.floor((H - 76 - ROWS * c) / 2)
    list.forEach((p, i) => {
      const w = (COLS + 5) * c
      drawBoard(p, Math.round(i * slotW + (slotW - w) / 2), y0, c)
    })
  }

  // Faixa fixa embaixo: melhor e última pontuação
  ctx.textBaseline = 'middle'; ctx.font = mono(500, 12)
  const s5 = (v) => (v === null ? '—' : String(Math.floor(v)).padStart(5, '0'))
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,87,34,0.85)'; ctx.fillText('MELHOR PONTUAÇÃO', 14, H - 14)
  ctx.fillStyle = '#fff'; ctx.fillText(s5(hiScore), 158, H - 14)
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(s5(lastScore), W - 14, H - 14)
  ctx.fillStyle = 'rgba(255,87,34,0.85)'; ctx.fillText('ÚLTIMA PONTUAÇÃO', W - 66, H - 14)
}

// Para o teste automático do QA.
window.__tetris = { players: () => players, live }

let last = performance.now()
function loop(now) {
  update(Math.min(0.05, (now - last) / 1000))
  last = now
  draw()
  requestAnimationFrame(loop)
}
requestAnimationFrame(loop)
