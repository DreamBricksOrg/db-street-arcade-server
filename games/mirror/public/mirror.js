// Giro: um smartphone 3D na mesma orientação do celular do jogador.
// Entrada = controle por giroscópio do backend: orient {al,be,ga} = os ângulos reais do
// DeviceOrientationEvent, 1:1 (giro completo de 360° em qualquer eixo), mais a aceleração (m/s²):
// ax/ay/az com gravidade, lx/ly/lz linear. Contrato do jogo: SSE 'events'.

const $ = (id) => document.getElementById(id)
const rad = (d) => (d * Math.PI) / 180

// ---- álgebra 3x3 mínima ---------------------------------------------------------------
const mul = (A, B) => A.map((_, i) => [0, 1, 2].map((j) => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]))
const tr = (A) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[j][i]))
const Rz = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]]
const Rx = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]]
const Ry = (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]]
const C = [[1, 0, 0], [0, 0, -1], [0, -1, 0]]   // Terra (E,N,U) → CSS (x, y baixo, z observador)
const B = [[1, 0, 0], [0, 0, -1], [0, 1, 0]]    // elemento CSS → celular deitado, tela para cima, ponta ao norte
const Ct = tr(C)

function matrixFor(alpha, beta, gamma) {
  const R = mul(mul(Rz(rad(alpha)), Rx(rad(beta))), Ry(rad(gamma)))
  return mul(mul(mul(C, R), Ct), B)
}

// suaviza a matriz (low-pass) e reortonormaliza as colunas — sem saltos nem deformação
function blend(cur, tgt, k) {
  const M = cur.map((r, i) => r.map((v, j) => v + (tgt[i][j] - v) * k))
  const col = (j) => [M[0][j], M[1][j], M[2][j]]
  const norm = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n) }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const c0 = norm(col(0))
  let c1 = col(1); const p = dot(c1, c0); c1 = norm(c1.map((x, i) => x - p * c0[i]))
  const c2 = cross(c0, c1)
  return [0, 1, 2].map((i) => [c0[i], c1[i], c2[i]])
}

// ---- estado ---------------------------------------------------------------------------
let latest = { a: 0, b: 0, g: 0 }     // última orientação recebida (graus)
let yawZero = 0                        // "Zerar giro": alpha de referência (bússola do celular é arbitrária)
let cur = matrixFor(0, 0, 0)
let current = null                     // pid exibido (o último que mexeu)
let accel = { ax: 0, ay: 0, az: 0, lx: 0, ly: 0, lz: 0 }
const names = {}                       // pid → apelido
const live = new Set()

const phone = $('phone')
function draw() {
  cur = blend(cur, matrixFor(latest.a - yawZero, latest.b, latest.g), 0.5)
  const m = cur
  phone.style.transform = `matrix3d(${m[0][0]},${m[1][0]},${m[2][0]},0,${m[0][1]},${m[1][1]},${m[2][1]},0,${m[0][2]},${m[1][2]},${m[2][2]},0,0,0,0,1)`
  $('va').textContent = latest.a.toFixed(0); $('vb').textContent = latest.b.toFixed(0); $('vg').textContent = latest.g.toFixed(0)
  $('scr-angles').innerHTML = `α ${latest.a.toFixed(0)}° &nbsp; β ${latest.b.toFixed(0)}° &nbsp; γ ${latest.g.toFixed(0)}°`
  const f = (n) => n.toFixed(1).padStart(5)
  $('acc').textContent = `${f(accel.ax)} ${f(accel.ay)} ${f(accel.az)}`
  $('lin').textContent = `${f(accel.lx)} ${f(accel.ly)} ${f(accel.lz)}`
  $('mag').textContent = Math.hypot(accel.lx, accel.ly, accel.lz).toFixed(1)
  requestAnimationFrame(draw)
}

function showStatus() {
  const on = live.size > 0
  $('status').classList.toggle('on', on)
  $('status-text').textContent = on ? `${names[current] || current || 'celular'} conectado` : 'aguardando celular…'
}

setInterval(() => {
  const d = new Date(); const t = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  $('t').textContent = t; $('clock').textContent = t
}, 1000)

// ---- SSE ------------------------------------------------------------------------------
const es = new EventSource('events')
es.onmessage = (ev) => {
  let d; try { d = JSON.parse(ev.data) } catch { return }
  if (d.type === 'player_join') {
    live.add(d.pid); if (d.nm) names[d.pid] = d.nm; current ??= d.pid; showStatus()
  } else if (d.type === 'player_leave') {
    live.delete(d.pid); if (current === d.pid) current = [...live][0] ?? null; showStatus()
  } else if (d.a === 'orient' && [d.al, d.be, d.ga].every(Number.isFinite)) {
    current = d.pid; live.add(d.pid)
    latest = { a: d.al, b: d.be, g: d.ga }
    accel = d
    showStatus()
  }
}

$('zero').addEventListener('click', () => { yawZero = latest.a })

showStatus()
draw()
