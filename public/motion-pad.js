// Controle por giroscópio no celular (totens com controller 'motion'): o celular é o Wii Remote.
// Mesma assinatura do gamepad e do xbox-pad: initMotionPad(onInput) → { destroy }.
//   aim   { action:'aim', x, y, r }      ~40/s, só quando muda (posição ABSOLUTA: pacote perdido não desvia)
//                                        o ping-pong ignora (o boneco corre sozinho); fica para jogos de mira
//   swing { action:'swing', p, d }       batida detectada aqui (motion-core.js): é o que o ping-pong usa
//   btn_A | btn_B { action, state }
// Sem sensor (desktop, permissão negada, HTTP): o mouse faz o ponteiro e o clique faz a batida.

import { createAimer, createSwingDetector, createGravityFilter } from '/motion-core.js'

const SEND_MS = 25
const NO_SENSOR_MS = 1500

const HTML = `
  <div class="mp-start" data-mp="start">
    <p class="mp-title">Segure como um controle de Wii</p>
    <p class="mp-sub">Celular deitado, tela para cima, ponta de cima apontada para a tela.</p>
    <button type="button" class="mp-big" data-mp="go">Começar</button>
    <p class="mp-err" data-mp="err" hidden></p>
  </div>
  <div class="mp-play" data-mp="play" hidden>
    <div class="mp-aim" aria-hidden="true"><i data-mp="dot"></i></div>
    <p class="mp-sub" data-mp="hint">Não precisa apontar: o boneco vai sozinho até a bola. Faça o movimento de bater na direção que quer rebater.</p>
    <div class="mp-row">
      <button type="button" class="mp-btn" data-mp="center">Centralizar</button>
      <button type="button" class="mp-btn mp-btn--a" data-btn="btn_A" aria-label="A">A</button>
      <button type="button" class="mp-btn" data-btn="btn_B" aria-label="B">B</button>
    </div>
  </div>`

export function initMotionPad(onInput, root = document.getElementById('motion-pad')) {
  if (!root) throw new Error('#motion-pad not found')
  root.innerHTML = HTML
  root.hidden = false
  const $ = (k) => root.querySelector(`[data-mp="${k}"]`)

  const aimer = createAimer()
  const swing = createSwingDetector()
  const linear = createGravityFilter()
  let latest = null          // última leitura de orientação
  let aim = { x: 0, y: 0, r: 0 }
  let sent = null
  let sensors = false        // chegou algum evento de sensor
  let mouse = false          // modo sem sensor
  let wake = null
  const cleanups = []
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)) }

  const calibrate = () => {
    if (latest) aimer.calibrate(latest)
    $('hint').textContent = 'Pronto! Agora é só bater na hora em que a bola chega.'
    navigator.vibrate?.(15)
  }

  // ── Sensores ───────────────────────────────────────────────────────────────
  on(window, 'deviceorientation', (e) => {
    if (e.alpha == null || e.beta == null) return
    sensors = true
    latest = { alpha: e.alpha, beta: e.beta, gamma: e.gamma ?? 0 }
    if (!aimer.calibrated) aimer.calibrate(latest)   // 1ª leitura = centro; o botão recalibra
    aim = aimer.update(latest) ?? aim
  })
  on(window, 'devicemotion', (e) => {
    const a = e.acceleration?.x != null ? e.acceleration : e.accelerationIncludingGravity && linear(e.accelerationIncludingGravity)
    if (!a || a.x == null) return
    const s = swing({ x: a.x, y: a.y, z: a.z }, performance.now())
    if (s) onInput({ action: 'swing', ...s })
  })

  // ── Envio do ponteiro: ~40/s, só se mudou ───────────────────────────────────
  const timer = setInterval(() => {
    const key = `${aim.x},${aim.y},${aim.r}`
    if (key !== sent) { sent = key; onInput({ action: 'aim', ...aim }) }
    const dot = $('dot')
    if (dot) dot.style.transform = `translate(${aim.x * 90}%, ${aim.y * 90}%)`
  }, SEND_MS)

  // ── Botões A/B (multi-toque por pointerId) ─────────────────────────────────
  const held = new Map()
  on(root, 'pointerdown', (e) => {
    const b = e.target.closest('[data-btn]')
    if (!b) return
    e.preventDefault()
    held.set(e.pointerId, b)
    b.classList.add('pressed')
    navigator.vibrate?.(20)
    onInput({ action: b.dataset.btn, state: 'pressed' })
  })
  const release = (e) => {
    const b = held.get(e.pointerId)
    if (!b) return
    held.delete(e.pointerId)
    b.classList.remove('pressed')
    onInput({ action: b.dataset.btn, state: 'released' })
  }
  on(root, 'pointerup', release)
  on(root, 'pointercancel', release)
  on(root, 'contextmenu', (e) => e.preventDefault())
  on($('center'), 'click', calibrate)

  // ── Começar: o iOS só libera os sensores com um toque ──────────────────────
  const fail = (msg) => { $('err').textContent = msg; $('err').hidden = false }
  on($('go'), 'click', async () => {
    try {
      for (const T of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) {
        if (typeof T?.requestPermission === 'function' && await T.requestPermission() !== 'granted') {
          return fail('Permissão negada. Nas configurações do Safari, ative "Movimento e orientação" e recarregue.')
        }
      }
    } catch (err) { return fail(`Não deu para ligar os sensores: ${err.message}`) }
    $('start').hidden = true
    $('play').hidden = false
    screen.orientation?.lock?.('portrait').catch(() => {})
    navigator.wakeLock?.request('screen').then((l) => { wake = l }).catch(() => {})
    setTimeout(() => { if (!sensors) useMouse() }, NO_SENSOR_MS)
  })
  on(document, 'visibilitychange', () => {
    if (!document.hidden && wake?.released) navigator.wakeLock?.request('screen').then((l) => { wake = l }).catch(() => {})
  })

  // ── Sem sensor: mouse = ponteiro, clique = batida ──────────────────────────
  function useMouse() {
    mouse = true
    $('hint').textContent = window.isSecureContext
      ? 'Sem sensores neste aparelho: use o mouse (clique = batida).'
      : 'Sensores só funcionam em HTTPS. Use o mouse para testar (clique = batida).'
    let lastX = 0, dir = 1
    const area = $('play')
    on(area, 'pointermove', (e) => {
      const r = area.getBoundingClientRect()
      const x = ((e.clientX - r.left) / r.width) * 2 - 1
      dir = e.clientX >= lastX ? 1 : -1
      lastX = e.clientX
      aim = { x: Math.max(-1, Math.min(1, Math.round(x * 100) / 100)), y: Math.max(-1, Math.min(1, Math.round((((e.clientY - r.top) / r.height) * 2 - 1) * 100) / 100)), r: 0 }
    })
    on(area, 'click', (e) => { if (!e.target.closest('button')) onInput({ action: 'swing', p: 0.7, d: dir }) })
  }

  return {
    get mouse() { return mouse },
    destroy() {
      clearInterval(timer)
      for (const b of held.values()) onInput({ action: b.dataset.btn, state: 'released' })
      held.clear()
      for (const fn of cleanups.splice(0)) fn()
      wake?.release?.().catch(() => {})
      root.hidden = true
    },
  }
}
