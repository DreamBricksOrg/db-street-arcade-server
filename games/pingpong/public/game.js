// Ping-pong, fase 1: você (mouse/toque) contra a IA. A plataforma (SSE, celulares) entra na fase 2.
import { createMatch, step, swing, createAi, paddleFromAim } from './core.js'
import { draw } from './render.js'

const canvas = document.getElementById('game')
const ctx = canvas.getContext('2d')
const qs = new URLSearchParams(location.search)

let cfg = {}
try { cfg = await fetch('config', { cache: 'no-store' }).then(r => (r.ok ? r.json() : {})) } catch { /* standalone */ }
const winPoints = Number(cfg.winPoints) || 11
const level = Math.min(1, Math.max(0, Number(qs.get('ai') ?? cfg.aiLevel ?? 0.5)))

let m, ai
const reset = () => { m = createMatch({ winPoints }); ai = createAi({ level }) }
reset()

// Mouse/toque: posição → aim; clique/toque = batida (mais rápido o gesto, mais forte).
const aim = { x: 0, y: 0 }
let last = { x: 0, t: 0, vx: 0 }
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect()
  aim.x = ((e.clientX - r.left) / r.width) * 2 - 1
  aim.y = ((e.clientY - r.top) / r.height) * 2 - 1
  const dt = Math.max(1, e.timeStamp - last.t)
  last = { x: e.clientX, t: e.timeStamp, vx: ((e.clientX - last.x) / dt) * 1000 }
})
canvas.addEventListener('pointerdown', () => {
  if (m.phase === 'over') return reset()
  const speed = Math.min(1, Math.abs(last.vx) / 1500)
  swing(m, 0, 0.4 + 0.5 * speed, Math.sign(last.vx) * Math.min(1, speed * 2))
})

let prev = performance.now()
const frame = (now) => {
  const dt = Math.min(1 / 30, (now - prev) / 1000)
  prev = now
  Object.assign(m.paddles[0], paddleFromAim(aim))
  ai(m, 1, dt)
  step(m, dt)
  draw(ctx, m)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
