// Canvas do ping-pong: projeção em perspectiva e formas simples (a arte entra na fase 3).
import { NET_H, HIT_Z } from './core.js'

const W = 800, H = 500, F = 520, CAM = { y: 0.8, z: 2.8 }, HORIZON = 150

/** Mundo (x,y,z) → pixel. Devolve também a escala (para raios). */
export const project = (x, y, z) => {
  const depth = CAM.z - z
  return { x: W / 2 + (x / depth) * F, y: HORIZON + ((CAM.y - y) / depth) * F, k: F / depth }
}

let sheet = null                              // folha de poses sem o fundo branco (canvas)
const raw = new Image()
raw.onload = () => {                          // chroma key do branco: alpha cresce com o quanto o pixel foge do branco
  const c = document.createElement('canvas'); c.width = raw.naturalWidth; c.height = raw.naturalHeight
  const x = c.getContext('2d'); x.drawImage(raw, 0, 0)
  const img = x.getImageData(0, 0, c.width, c.height), d = img.data
  for (let i = 0; i < d.length; i += 4) d[i + 3] = Math.min(255, Math.max(0, (255 - Math.min(d[i], d[i + 1], d[i + 2]) - 12) * 8))
  x.putImageData(img, 0, 0)
  sheet = c
}
raw.src = 'assets/avatar.jpg'                  // gerada pelo Higgsfield (scripts/gen-pingpong-art.py)
const arena = new Image()
arena.src = 'assets/arena.jpg'          // fundo gerado pelo Higgsfield (1536×1152)
const RECTS = { forehand: [0, 200, 445, 730], backhand: [445, 200, 360, 730], ready: [805, 200, 300, 730], win: [1135, 200, 300, 730] }

const poly = (ctx, pts, fill) => {
  ctx.beginPath()
  pts.forEach(([x, y, z], i) => { const p = project(x, y, z); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y) })
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill()
}

function paddle(ctx, pad, z, color) {
  const p = project(pad.x, pad.y, z), r = 0.16 * p.k
  ctx.fillStyle = '#7c2d12'
  ctx.fillRect(p.x - r * 0.12, p.y, r * 0.24, r * 1.1)
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill()
  ctx.lineWidth = Math.max(1, r * 0.12); ctx.strokeStyle = '#1e293b'; ctx.stroke()
}

function avatar(ctx, x, z, color, pose = 'ready') {   // sprite quando carregou; senão corpo + cabeça simples
  const b = project(x * 0.6, 0, z), s = b.k
  if (sheet) {
    const k = sheet.width / 1536, [sx, sy, sw, sh] = RECTS[pose] ?? RECTS.ready   // recortes medidos na folha 1536×1152
    const h = 1.3 * s, w = (h * sw) / sh
    ctx.save()
    ctx.drawImage(sheet, sx * k, sy * k, sw * k, sh * k, b.x - w / 2, b.y - h, w, h)
    ctx.restore()
    return
  }
  ctx.fillStyle = color
  ctx.beginPath(); ctx.ellipse(b.x, b.y - 0.4 * s, 0.22 * s, 0.3 * s, 0, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = '#fde68a'
  ctx.beginPath(); ctx.arc(b.x, b.y - 0.87 * s, 0.17 * s, 0, Math.PI * 2); ctx.fill()
}

export function draw(ctx, m, ui = {}) {
  if (arena.complete && arena.naturalWidth) {                 // multidão/céu em cima, piso de madeira embaixo (sem as mesas da foto)
    const k = arena.naturalWidth / 1536
    ctx.drawImage(arena, 0, 0, 1536 * k, 640 * k, 0, 0, W, 215)
    ctx.drawImage(arena, 0, 905 * k, 1536 * k, 247 * k, 0, 215, W, H - 215)
  } else {
    const sky = ctx.createLinearGradient(0, 0, 0, H)
    sky.addColorStop(0, '#1e3a8a'); sky.addColorStop(0.1, '#38bdf8'); sky.addColorStop(0.11, '#e2e8f0'); sky.addColorStop(1, '#94a3b8')
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H)
  }

  avatar(ctx, m.paddles[1].x, -1.5, '#16a34a', ui.pose)
  poly(ctx, [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]], '#1d4ed8')               // tampo
  poly(ctx, [[-0.01, 0, -1], [0.01, 0, -1], [0.01, 0, 1], [-0.01, 0, 1]], '#e2e8f0')   // linha central
  poly(ctx, [[-1, 0, 0], [1, 0, 0], [1, 0, 0.01], [-1, 0, 0.01]], '#0f172a')
  paddle(ctx, m.paddles[1], -HIT_Z, '#16a34a')

  const b = m.ball, sh = project(b.x, 0, b.z), bp = project(b.x, b.y, b.z)
  ctx.fillStyle = 'rgba(0,0,0,.35)'
  ctx.beginPath(); ctx.ellipse(sh.x, sh.y, 0.05 * sh.k, 0.02 * sh.k, 0, 0, Math.PI * 2); ctx.fill()
  const drawBall = () => { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(bp.x, bp.y, Math.max(3, 0.04 * bp.k), 0, Math.PI * 2); ctx.fill() }
  if (b.z < 0) drawBall()
  poly(ctx, [[-1.08, 0, 0], [1.08, 0, 0], [1.08, NET_H, 0], [-1.08, NET_H, 0]], 'rgba(248,250,252,.85)')   // rede
  if (b.z >= 0) drawBall()

  paddle(ctx, m.paddles[0], HIT_Z, '#dc2626')

  ctx.fillStyle = '#fff'; ctx.font = '700 34px system-ui, sans-serif'; ctx.textAlign = 'center'
  ctx.fillText(`${m.score[0]}  ×  ${m.score[1]}`, W / 2, 44)
  ctx.font = '600 18px system-ui, sans-serif'
  if (ui.names) { ctx.textAlign = 'left'; ctx.fillText(ui.names[0] ?? '', 16, 30); ctx.textAlign = 'right'; ctx.fillText(ui.names[1] ?? '', W - 16, 30); ctx.textAlign = 'center' }
  ctx.font = '600 22px system-ui, sans-serif'
  const msg = ui.message ?? ({ serve: 'Saque!', over: m.winner === 0 ? 'Fim! Vitória do jogador de baixo' : 'Fim! Vitória do jogador de cima' })[m.phase]
  if (msg) ctx.fillText(msg, W / 2, H - 24)
  if (ui.hud) { ctx.font = '500 15px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#0f172a'; ctx.fillText(ui.hud, 14, H - 14) }
}
