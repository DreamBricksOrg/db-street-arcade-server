// Canvas do ping-pong no estilo do tênis de mesa do Wii Sports Resort: câmera alta atrás do jogador
// local (fantasma translúcido perto da câmera), oponente de frente do outro lado, mesa azul de borda
// branca desenhada aqui (casa com a física), gramado e piscina de fundo (assets/scene.jpg).
// Arte gerada pelo Higgsfield: scripts/gen-pingpong-art.py.
import { NET_H, HIT_Z } from './core.js'

export const W = 1280, H = 720
// Câmera com inclinação (pitch) ajustada para a referência; ZK alonga a mesa (física 2×2 → proporção real).
const CAM = { y: 1.97, z: 3.45, pitch: 0.9, f: 589, cy: 586 }, ZK = 1.5
const COS = Math.cos(CAM.pitch), SIN = Math.sin(CAM.pitch)
const FLOOR = -1                                    // o chão fica 1 unidade abaixo do tampo (mesa de 76 cm)

/** Mundo (x,y,z) → pixel; `k` = pixels por unidade naquele ponto (para raios/tamanhos). */
export const project = (x, y, z) => {
  const dy = y - CAM.y, dz = CAM.z - z * ZK
  const f = dz * COS - dy * SIN, u = dy * COS + dz * SIN
  return { x: W / 2 + (CAM.f * x) / f, y: CAM.cy - (CAM.f * u) / f, k: CAM.f / f }
}

const img = (src) => { const i = new Image(); i.src = src; return i }
const ready = (i) => i.complete && i.naturalWidth > 0
const scene = img('assets/scene.jpg')               // 1280×724: gramado xadrez em círculo + piscina
const far = img('assets/player-far.png')            // 4 células 256×320: pronto, forehand, backhand, comemorando
const near = img('assets/player-near.png')          // de costas, pronto (o golpe gira/espelha este)
const CELL = { w: 256, h: 320 }
const FAR_POSE = { ready: 0, forehand: 1, backhand: 2, win: 3 }
const FAR_PADDLE = { ready: -13, forehand: -69, backhand: 35, win: 0 }   // x da raquete na célula, a partir do centro
const NEAR_PADDLE = 117 / 311                       // x da raquete no sprite de costas, a partir do centro (fração da largura)
export const COLORS = ['#e3342f', '#f2c40f']        // camisa do jogador de perto / de longe

const SWING_MS = 320
const FAR_Z = -HIT_Z - 0.45                         // oponente um pouco atrás do plano de batida
const FAR_H = 2.4                                   // altura da célula (o boneco tem cabeção: maior que a escala real)
const FAR_LIFT = 0.35                               // os pés ficam escondidos pela mesa: sobe o boneco para mostrar a raquete
const shown = [null, null]                          // x suavizado de cada boneco (pose troca sem teleporte)
const ease = (seat, x) => (shown[seat] = shown[seat] === null ? x : shown[seat] + (x - shown[seat]) * 0.35)

const path = (ctx, pts) => {
  ctx.beginPath()
  pts.forEach(([x, y, z], i) => { const p = project(x, y, z); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y) })
  ctx.closePath()
}
const quad = (ctx, x0, x1, y, z0, z1, fill) => { path(ctx, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]); ctx.fillStyle = fill; ctx.fill() }

function background(ctx) {
  if (ready(scene)) ctx.drawImage(scene, 0, 0, W, (W * scene.naturalHeight) / scene.naturalWidth)
  else { ctx.fillStyle = '#4caf50'; ctx.fillRect(0, 0, W, H) }
}

function leg(ctx, x, z) {
  const top = project(x, -0.06, z), bot = project(x, FLOOR, z), r = 0.045 * top.k
  const g = ctx.createLinearGradient(top.x - r, 0, top.x + r, 0)
  g.addColorStop(0, '#c9d3de'); g.addColorStop(0.45, '#ffffff'); g.addColorStop(1, '#aeb9c6')
  ctx.fillStyle = g
  ctx.beginPath(); ctx.moveTo(top.x - r, top.y); ctx.lineTo(top.x + r, top.y); ctx.lineTo(bot.x + r * 0.8, bot.y); ctx.lineTo(bot.x - r * 0.8, bot.y); ctx.closePath(); ctx.fill()
  ctx.beginPath(); ctx.ellipse(bot.x, bot.y, r * 1.3, r * 0.5, 0, 0, Math.PI * 2); ctx.fillStyle = '#e6ebf1'; ctx.fill()
}

function table(ctx) {
  const T = 0.1                                                      // espessura do tampo
  path(ctx, [[-0.95, FLOOR, -1], [1.1, FLOOR, -1], [1.1, FLOOR, 0.95], [-0.95, FLOOR, 0.95]])   // sombra no gramado
  ctx.fillStyle = 'rgba(10,50,10,.28)'; ctx.fill()
  for (const [x, z] of [[-0.85, -0.85], [0.85, -0.85]]) leg(ctx, x, z)
  for (const [x, z] of [[-0.85, 0.85], [0.85, 0.85]]) leg(ctx, x, z)
  // laterais e frente do tampo (brancas, como a borda grossa da referência)
  path(ctx, [[-1, 0, 1], [1, 0, 1], [1, -T, 1], [-1, -T, 1]]); ctx.fillStyle = '#e9eef4'; ctx.fill()
  path(ctx, [[1, 0, -1], [1, 0, 1], [1, -T, 1], [1, -T, -1]]); ctx.fillStyle = '#cfd8e2'; ctx.fill()
  path(ctx, [[-1, 0, -1], [-1, 0, 1], [-1, -T, 1], [-1, -T, -1]]); ctx.fillStyle = '#cfd8e2'; ctx.fill()
  quad(ctx, -1, 1, 0, -1, 1, '#ffffff')                               // borda branca
  const B = 0.045
  const a = project(0, 0, -1), b = project(0, 0, 1)
  const blue = ctx.createLinearGradient(0, a.y, 0, b.y)
  blue.addColorStop(0, '#3d7de0'); blue.addColorStop(1, '#2457c5')
  quad(ctx, -1 + B, 1 - B, 0, -1 + B, 1 - B, blue)
  quad(ctx, -0.007, 0.007, 0, -1 + B, 1 - B, 'rgba(255,255,255,.95)')  // linha central
  path(ctx, [[-1 + B, 0, -1 + B], [-0.1, 0, -1 + B], [-0.6, 0, 1 - B], [-1 + B, 0, 1 - B]])     // brilho do plástico
  ctx.fillStyle = 'rgba(255,255,255,.10)'; ctx.fill()
}

function net(ctx) {
  const L = 1.1
  for (const x of [-L, L]) {                                          // postes brancos
    const top = project(x, NET_H + 0.03, 0), bot = project(x, -0.04, 0), r = 0.035 * top.k
    ctx.fillStyle = '#f4f7fa'; ctx.strokeStyle = '#9aa7b5'; ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.roundRect(top.x - r, top.y - r, r * 2, bot.y - top.y + r, r); ctx.fill(); ctx.stroke()
  }
  path(ctx, [[-L, 0, 0], [L, 0, 0], [L, NET_H, 0], [-L, NET_H, 0]])
  ctx.fillStyle = 'rgba(25,35,55,.42)'; ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = -L; x <= L; x += 0.05) { const p = project(x, 0, 0), q = project(x, NET_H, 0); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y) }
  for (const y of [NET_H / 3, (2 * NET_H) / 3]) { const p = project(-L, y, 0), q = project(L, y, 0); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y) }
  ctx.stroke()
  const p = project(-L, NET_H, 0), q = project(L, NET_H, 0)
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(3, 0.02 * p.k)
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke()
}

function ball(ctx, b) {
  const onTable = Math.abs(b.x) <= 1 && Math.abs(b.z) <= 1
  const sh = project(b.x, onTable ? 0 : FLOOR, b.z), bp = project(b.x, b.y, b.z)
  ctx.fillStyle = 'rgba(0,0,0,.3)'
  ctx.beginPath(); ctx.ellipse(sh.x, sh.y, 0.045 * sh.k, 0.02 * sh.k, 0, 0, Math.PI * 2); ctx.fill()
  const r = Math.max(4, 0.04 * bp.k)
  const g = ctx.createRadialGradient(bp.x - r * 0.35, bp.y - r * 0.35, r * 0.1, bp.x, bp.y, r)
  g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#f3c79a')
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bp.x, bp.y, r, 0, Math.PI * 2); ctx.fill()
}

const poseOf = (seat, ui, pad, foreSide) => {
  if (ui.won?.seat === seat && ui.now - ui.won.at < 1600) return 'win'
  if (ui.now - (ui.swingAt?.[seat] ?? -1e9) < SWING_MS) return foreSide ? 'forehand' : 'backhand'
  return 'ready'
}

function farPlayer(ctx, pad, ui) {
  const pose = poseOf(1, ui, pad, pad.x <= 0.15)                      // de frente: a direita dele é a esquerda da tela
  const z = FAR_Z
  const foot = project(0, FLOOR, z), unit = foot.k                  // pixels por unidade nos pés
  const h = FAR_H * unit, w = (h * CELL.w) / CELL.h
  const x = ease(1, pad.x - (FAR_PADDLE[pose] / CELL.h) * FAR_H)
  const p = project(x, FLOOR, z)
  const hop = (pose === 'win' ? Math.abs(Math.sin((ui.now - ui.won.at) / 140)) * 0.25 : 0) * unit + (p.y - project(x, FLOOR + FAR_LIFT, z).y)
  ctx.fillStyle = 'rgba(10,50,10,.3)'
  ctx.beginPath(); ctx.ellipse(p.x, p.y, w * 0.32, w * 0.09, 0, 0, Math.PI * 2); ctx.fill()
  if (ready(far)) {
    const k = far.naturalWidth / (CELL.w * 4)
    ctx.drawImage(far, FAR_POSE[pose] * CELL.w * k, 0, CELL.w * k, CELL.h * k, p.x - w / 2, p.y - h - hop, w, h)
  } else { ctx.fillStyle = COLORS[1]; ctx.fillRect(p.x - w / 6, p.y - h - hop, w / 3, h) }
}

function nearPlayer(ctx, pad, ui) {
  const fore = pad.x >= -0.2                                          // de costas: a direita dele é a direita da tela
  const pose = poseOf(0, ui, pad, fore)
  const h = H * 0.62, w = ready(near) ? (h * near.naturalWidth) / near.naturalHeight : h * 0.78
  const hit = project(pad.x, 0.3, HIT_Z)
  const x = ease(0, hit.x - (fore ? 1 : -1) * NEAR_PADDLE * w)
  const t = Math.min(1, (ui.now - (ui.swingAt?.[0] ?? -1e9)) / SWING_MS)
  const turn = pose === 'forehand' ? -Math.sin(t * Math.PI) * 0.28 : pose === 'backhand' ? Math.sin(t * Math.PI) * 0.28 : 0
  const hop = pose === 'win' ? Math.abs(Math.sin((ui.now - ui.won.at) / 140)) * 40 : 0
  ctx.save()
  ctx.globalAlpha = 0.58                                              // fantasma, como na referência
  ctx.translate(x, H + 18 - hop)
  ctx.rotate(turn)
  if (!fore) ctx.scale(-1, 1)                                         // backhand = o mesmo boneco espelhado
  if (ready(near)) ctx.drawImage(near, -w / 2, -h, w, h)
  else { ctx.fillStyle = COLORS[0]; ctx.fillRect(-w / 6, -h, w / 3, h) }
  ctx.restore()
}

function label(ctx, text, x, y, size, fill = '#fff') {
  ctx.font = `800 ${size}px system-ui, sans-serif`
  ctx.lineJoin = 'round'; ctx.lineWidth = size / 4.5; ctx.strokeStyle = 'rgba(15,23,42,.85)'
  ctx.strokeText(text, x, y); ctx.fillStyle = fill; ctx.fillText(text, x, y)
}

function scoreboard(ctx, m, names) {
  const w = 420, h = 64, x = 20, y = 16                              // canto: o oponente fica no meio, no alto
  ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 32); ctx.fill()
  ctx.strokeStyle = 'rgba(15,23,42,.15)'; ctx.lineWidth = 2; ctx.stroke()
  ctx.textBaseline = 'middle'
  for (const seat of [0, 1]) {
    const left = seat === 0
    ctx.fillStyle = COLORS[seat]
    ctx.beginPath(); ctx.arc(left ? x + 32 : x + w - 32, y + h / 2, 14, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#0f172a'; ctx.font = '700 20px system-ui, sans-serif'; ctx.textAlign = left ? 'left' : 'right'
    ctx.fillText((names?.[seat] ?? '').slice(0, 14), left ? x + 54 : x + w - 54, y + h / 2)
  }
  ctx.textAlign = 'center'; ctx.font = '800 34px system-ui, sans-serif'; ctx.fillStyle = '#0f172a'
  ctx.fillText(`${m.score[0]} - ${m.score[1]}`, x + w / 2, y + h / 2 + 1)
  ctx.textBaseline = 'alphabetic'
}

/**
 * ui: { now, swingAt:[ms,ms], won:{seat,at}, flash:{seat,text,at}, names, humans:[bool,bool], hud, message }
 */
export function draw(ctx, m, ui = {}) {
  ui.now ??= performance.now()
  background(ctx)
  farPlayer(ctx, m.paddles[1], ui)
  const b = m.ball
  if (b.z < -1) ball(ctx, b)
  table(ctx)
  if (b.z >= -1 && b.z < 0) ball(ctx, b)
  net(ctx)
  if (b.z >= 0) ball(ctx, b)
  nearPlayer(ctx, m.paddles[0], ui)

  scoreboard(ctx, m, ui.names)
  ctx.textAlign = 'center'
  if (ui.flash && ui.now - ui.flash.at < 900) {
    const p = ui.flash.seat === 0 ? { x: shown[0] ?? W / 2, y: H * 0.5 } : { x: project(shown[1] ?? 0, 1.1, FAR_Z).x, y: project(0, 1.1, FAR_Z).y }
    const rise = (ui.now - ui.flash.at) / 25
    label(ctx, ui.flash.text, p.x, p.y - rise, 40, ui.flash.text === 'Perfeito!' ? '#facc15' : '#fff')
  }
  const msg = ui.message ?? ({ serve: ui.humans?.[m.server] ? `Saque de ${ui.names[m.server] || 'quem joga'}: faça o movimento de bater` : null, over:`Fim! Vitória de ${ui.names?.[m.winner] || (m.winner === 0 ? 'quem está perto' : 'quem está longe')}` })[m.phase]
  if (msg) label(ctx, msg, W / 2, H - 34, 34)
  if (ui.hud) { ctx.textAlign = 'left'; label(ctx, ui.hud, 18, H - 18, 20) }
}
