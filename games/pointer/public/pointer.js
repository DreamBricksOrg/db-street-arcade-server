// Mouse: cada celular vira um ponteiro na tela (estilo Magic Remote).
// Entrada = controle por giroscópio do backend (SSE 'events'): orient {al,be,ga,…,bt}
// bt: bit 1 = Clique (segurado), bit 2 = Centralizar (segurado). O clique vira um `click` real
// no elemento sob o ponteiro, então qualquer elemento da página responde.
import { createCursor } from './aim.js'

const COLORS = ['#4de1c1', '#ffb347', '#ff6b9a', '#7aa2ff', '#c8f169', '#b58cff']
const CFG = { widthDeg: 50 }
const players = {}                       // pid → { el, cursor, x, y, bt, name, color }

function addPlayer(pid, name) {
  if (players[pid]) { if (name) { players[pid].tag.textContent = name; tags() }; return players[pid] }
  const color = COLORS[Object.keys(players).length % COLORS.length]
  const el = document.createElement('div'); el.className = 'cursor'
  el.innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 2l17 9-7 2-3 7z" fill="${color}" stroke="#0b0e14" stroke-width="1.5" stroke-linejoin="round"/></svg><span style="background:${color}"></span>`
  document.body.appendChild(el)
  const p = players[pid] = { el, tag: el.querySelector('span'), cursor: createCursor({ widthDeg: CFG.widthDeg }), x: innerWidth / 2, y: innerHeight / 2, bt: 0, color }
  p.tag.textContent = name || ''
  tags()
  return p
}

// o apelido só aparece quando há mais de um ponteiro (para saber de quem é cada um)
function tags() {
  const many = Object.keys(players).length > 1
  for (const p of Object.values(players)) p.tag.hidden = !many || !p.tag.textContent
}

function press(p) {
  const target = document.elementFromPoint(p.x, p.y)
  const r = document.createElement('div'); r.className = 'ripple'
  r.style.cssText = `left:${p.x}px;top:${p.y}px;border-color:${p.color}`
  document.body.appendChild(r); setTimeout(() => r.remove(), 600)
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
  }
  requestAnimationFrame(frame)
}

const es = new EventSource('events')
es.onmessage = (ev) => {
  let d; try { d = JSON.parse(ev.data) } catch { return }
  if (d.type === 'player_join') addPlayer(d.pid, d.nm)
  else if (d.type === 'player_leave') { players[d.pid]?.el.remove(); delete players[d.pid]; tags() }
  else if (d.a === 'orient' && [d.al, d.be, d.ga].every(Number.isFinite)) onOrient(d.pid, d)
}

fetch('config').then((r) => r.json()).then((c) => { if (Number.isFinite(c.widthDeg)) CFG.widthDeg = c.widthDeg }).catch(() => {})
// teclado só para testar sem celular: C recentraliza
addEventListener('keydown', (e) => { if (e.key === 'c') for (const p of Object.values(players)) p.cursor.recenter() })
frame()
