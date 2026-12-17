// Mouse: cada celular vira um ponteiro na tela (estilo Magic Remote).
// Entrada = controle por giroscópio do backend (SSE 'events'): orient {al,be,ga,…,bt}
// bt: bit 1 = Clique (segurado), bit 2 = Centralizar (segurado). O clique vira um `click` real
// no elemento sob o ponteiro, então qualquer elemento da página responde.
import { createCursor } from './aim.js'

const $ = (id) => document.getElementById(id)
const COLORS = ['#4de1c1', '#ffb347', '#ff6b9a', '#7aa2ff', '#c8f169', '#b58cff']
const CFG = { widthDeg: 50 }
const players = {}                       // pid → { el, cursor, x, y, bt, name, color }
let clicks = 0

// alvos de teste
const grid = $('grid')
for (let i = 1; i <= 8; i++) {
  const t = document.createElement('div')
  t.className = 'tile'; t.innerHTML = `${i}<small>0 cliques</small>`; t.dataset.n = '0'
  t.addEventListener('click', () => { t.dataset.n = String(+t.dataset.n + 1); t.querySelector('small').textContent = `${t.dataset.n} cliques`; t.classList.add('hit'); setTimeout(() => t.classList.remove('hit'), 160) })
  grid.appendChild(t)
}

function addPlayer(pid, name) {
  if (players[pid]) { if (name) { players[pid].name = name; players[pid].tag.textContent = name }; return players[pid] }
  const color = COLORS[Object.keys(players).length % COLORS.length]
  const el = document.createElement('div'); el.className = 'cursor'
  el.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 2l17 9-7 2-3 7z" fill="${color}" stroke="#0b0e14" stroke-width="1.5" stroke-linejoin="round"/></svg><span style="background:${color}"></span>`
  document.body.appendChild(el)
  const p = players[pid] = { el, tag: el.querySelector('span'), cursor: createCursor({ widthDeg: CFG.widthDeg }), x: innerWidth / 2, y: innerHeight / 2, bt: 0, color, hovered: null }
  p.tag.textContent = name || ''
  p.tag.hidden = !name
  status()
  return p
}

function status() {
  const n = Object.keys(players).length
  $('status').textContent = n ? `${n} ponteiro${n > 1 ? 's' : ''}` : 'aguardando celular…'
}

function press(p) {
  const target = document.elementFromPoint(p.x, p.y)
  const r = document.createElement('div'); r.className = 'ripple'
  r.style.cssText = `left:${p.x}px;top:${p.y}px;border-color:${p.color}`
  document.body.appendChild(r); setTimeout(() => r.remove(), 600)
  clicks++; $('clicks').textContent = clicks
  target?.click()
}

function onOrient(pid, d) {
  const p = addPlayer(pid)
  const bt = d.bt ?? 0
  if (bt & 2 && !(p.bt & 2)) p.cursor.recenter()
  const pos = p.cursor.update(d.al, d.be, innerWidth, innerHeight)
  p.x = pos.x; p.y = pos.y
  if (bt & 1 && !(p.bt & 1)) press(p)
  p.bt = bt
}

function frame() {
  for (const p of Object.values(players)) {
    p.el.style.transform = `translate(${p.x}px, ${p.y}px)`
    const over = document.elementFromPoint(p.x, p.y)?.closest('.tile') ?? null
    if (over !== p.hovered) { p.hovered?.classList.remove('hover'); over?.classList.add('hover'); p.hovered = over }
  }
  requestAnimationFrame(frame)
}

const es = new EventSource('events')
es.onmessage = (ev) => {
  let d; try { d = JSON.parse(ev.data) } catch { return }
  if (d.type === 'player_join') addPlayer(d.pid, d.nm)
  else if (d.type === 'player_leave') { players[d.pid]?.el.remove(); players[d.pid]?.hovered?.classList.remove('hover'); delete players[d.pid]; status() }
  else if (d.a === 'orient' && [d.al, d.be, d.ga].every(Number.isFinite)) onOrient(d.pid, d)
}

fetch('config').then((r) => r.json()).then((c) => { if (Number.isFinite(c.widthDeg)) CFG.widthDeg = c.widthDeg }).catch(() => {})
// teclado só para testar sem celular: C recentraliza
addEventListener('keydown', (e) => { if (e.key === 'c') for (const p of Object.values(players)) p.cursor.recenter() })
frame()
