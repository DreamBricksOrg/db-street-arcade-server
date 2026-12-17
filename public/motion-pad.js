// Controle por giroscópio no celular (totens com controller 'motion').
// Só repassa a orientação real do aparelho, 1:1, sem calibrar, suavizar nem limitar:
//   orient { action:'orient', al, be, ga, ax, ay, az, lx, ly, lz }   ~40/s, só quando muda
//     al/be/ga = graus do DeviceOrientationEvent; ax/ay/az = aceleração com gravidade e lx/ly/lz = linear (m/s²)
// Mesma assinatura do gamepad e do xbox-pad: initMotionPad(onInput) → { destroy }.

const SEND_MS = 25
const NO_SENSOR_MS = 1500

const HTML = `
  <div class="mp-start" data-mp="start">
    <p class="mp-title">Controle por giroscópio</p>
    <p class="mp-sub">O site mostra o celular exatamente na posição em que você o segura.</p>
    <button type="button" class="mp-big" data-mp="go">Começar</button>
    <p class="mp-err" data-mp="err" hidden></p>
  </div>
  <div class="mp-play" data-mp="play" hidden>
    <p class="mp-angles" data-mp="angles">—</p>
    <p class="mp-sub" data-mp="hint">Girando o celular, o modelo na tela gira igual.</p>
  </div>`

export function initMotionPad(onInput, root = document.getElementById('motion-pad')) {
  if (!root) throw new Error('#motion-pad not found')
  root.innerHTML = HTML
  root.hidden = false
  const $ = (k) => root.querySelector(`[data-mp="${k}"]`)

  let latest = null          // { al, be, ga }
  let acc = { ax: 0, ay: 0, az: 0, lx: 0, ly: 0, lz: 0 }
  let sent = null
  let wake = null
  const cleanups = []
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)) }

  on(window, 'deviceorientation', (e) => {
    if (e.alpha == null || e.beta == null) return
    latest = { al: e.alpha, be: e.beta, ga: e.gamma ?? 0 }
  })

  on(window, 'devicemotion', (e) => {
    const g = e.accelerationIncludingGravity, l = e.acceleration
    acc = { ax: g?.x ?? 0, ay: g?.y ?? 0, az: g?.z ?? 0, lx: l?.x ?? 0, ly: l?.y ?? 0, lz: l?.z ?? 0 }
  })

  const timer = setInterval(() => {
    if (!latest) return
    const { al, be, ga } = latest
    const msg = { action: 'orient', al, be, ga, ...acc }
    const key = JSON.stringify(msg)
    if (key === sent) return
    sent = key
    onInput(msg)
    $('angles').textContent = `α ${al.toFixed(0)}°  β ${be.toFixed(0)}°  γ ${ga.toFixed(0)}°\n${Math.hypot(acc.ax, acc.ay, acc.az).toFixed(1)} m/s²`
  }, SEND_MS)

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
    navigator.wakeLock?.request('screen').then((l) => { wake = l }).catch(() => {})
    setTimeout(() => {
      if (!latest) $('hint').textContent = window.isSecureContext ? 'Este aparelho não tem giroscópio.' : 'Os sensores só funcionam em HTTPS.'
    }, NO_SENSOR_MS)
  })
  on(document, 'visibilitychange', () => {
    if (!document.hidden && wake?.released) navigator.wakeLock?.request('screen').then((l) => { wake = l }).catch(() => {})
  })

  return {
    destroy() {
      clearInterval(timer)
      for (const fn of cleanups.splice(0)) fn()
      wake?.release?.().catch(() => {})
      root.hidden = true
    },
  }
}
