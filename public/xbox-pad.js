// public/xbox-pad.js
// Controle de Xbox no celular (totens Windows, session.controller === 'xbox'):
// 2 sticks, 2 gatilhos, 2 bumpers, D-pad, ABXY, Back/Start e L3/R3 (apertar o stick com um 2º dedo).
// Mesmo contrato do gamepad.js: initXboxPad(onInput) → { destroy }. Multi-toque por pointerId.
//   digital  → { action, state: 'pressed'|'released' }
//   stick    → { action: 'stick_L'|'stick_R', x, y }   (−1…1, y positivo = para baixo)
//   gatilho  → { action: 'trig_L'|'trig_R', value }    (0 ou 1: o celular não sente força)

const DEADZONE = 0.08
const VIBRATE_MS = 30

/** Posição do dedo relativa ao centro do stick → vetor −1…1 (círculo, zona morta radial). */
export function stickVector(dx, dy, radius, deadzone = DEADZONE) {
  const len = Math.hypot(dx, dy)
  if (!radius || len / radius < deadzone) return { x: 0, y: 0 }
  const k = Math.min(1, len / radius) / len
  return { x: Math.round(dx * k * 100) / 100, y: Math.round(dy * k * 100) / 100 }
}

// skin = chave do visual personalizado (public/pad-skin.js)
const SKIN = { btn_LB: 'LB', trig_L: 'LT', btn_RB: 'RB', trig_R: 'RT', btn_back: 'back', btn_start: 'start',
  dpad_up: 'up', dpad_down: 'down', dpad_left: 'left', dpad_right: 'right', btn_A: 'A', btn_B: 'B', btn_X: 'X', btn_Y: 'Y' }
const BTN = (action, label, cls = '') => `<button type="button" class="xp-btn ${cls}" data-btn="${action}" data-skin="${SKIN[action]}" aria-label="${label}">${label}</button>`

const HTML = `
  <p class="xp-rotate">Gire o celular para jogar</p>
  <div class="xp-col xp-left">
    <div class="xp-row">${BTN('btn_LB', 'LB')}${BTN('trig_L', 'LT')}</div>
    <div class="xp-stick" data-stick="stick_L" data-skin="stickL" aria-label="Analógico esquerdo"><i></i></div>
    <div class="xp-dpad">
      ${BTN('dpad_up', '▲', 'u')}${BTN('dpad_left', '◀', 'l')}${BTN('dpad_right', '▶', 'r')}${BTN('dpad_down', '▼', 'd')}
    </div>
  </div>
  <div class="xp-center">${BTN('btn_back', 'Back', 'sm')}${BTN('btn_start', 'Start', 'sm')}</div>
  <div class="xp-col xp-right">
    <div class="xp-row">${BTN('trig_R', 'RT')}${BTN('btn_RB', 'RB')}</div>
    <div class="xp-face">${BTN('btn_Y', 'Y', 'y')}${BTN('btn_X', 'X', 'x')}${BTN('btn_B', 'B', 'b')}${BTN('btn_A', 'A', 'a')}</div>
    <div class="xp-stick" data-stick="stick_R" data-skin="stickR" aria-label="Analógico direito"><i></i></div>
  </div>`

export function initXboxPad(onInput, root = document.getElementById('xbox-pad')) {
  if (!root) throw new Error('#xbox-pad not found')
  root.innerHTML = HTML
  root.hidden = false
  screen.orientation?.lock?.('landscape').catch(() => {})   // só funciona em tela cheia; sem isso o aviso de giro cobre

  /** pointerId → { el, kind, ... } */
  const active = new Map()
  const lastStick = {}

  const sendBtn = (action, pressed) => {
    if (action.startsWith('trig_')) onInput({ action, value: pressed ? 1 : 0 })
    else onInput({ action, state: pressed ? 'pressed' : 'released' })
  }

  function sendStick(name, x, y) {
    const key = `${x},${y}`
    if (lastStick[name] === key) return
    lastStick[name] = key
    onInput({ action: name, x, y })
  }

  function onDown(e) {
    const stick = e.target.closest('[data-stick]')
    const btn = e.target.closest('[data-btn]')
    if (!stick && !btn) return
    e.preventDefault()
    if (stick) {
      const r = stick.getBoundingClientRect()
      active.set(e.pointerId, { kind: 'stick', el: stick, name: stick.dataset.stick, cx: r.left + r.width / 2, cy: r.top + r.height / 2, radius: r.width / 2 })
      stick.setPointerCapture?.(e.pointerId)
      onMove(e)
    } else {
      active.set(e.pointerId, { kind: 'btn', el: btn, action: btn.dataset.btn })
      btn.setPointerCapture?.(e.pointerId)
      btn.classList.add('pressed')
      navigator.vibrate?.(VIBRATE_MS)
      sendBtn(btn.dataset.btn, true)
    }
  }

  function onMove(e) {
    const a = active.get(e.pointerId)
    if (a?.kind !== 'stick') return
    const { x, y } = stickVector(e.clientX - a.cx, e.clientY - a.cy, a.radius)
    a.el.firstElementChild.style.transform = `translate(${x * 40}%, ${y * 40}%)`
    sendStick(a.name, x, y)
  }

  function onUp(e) {
    const a = active.get(e.pointerId)
    if (!a) return
    active.delete(e.pointerId)
    if (a.kind === 'stick') {
      a.el.firstElementChild.style.transform = ''
      sendStick(a.name, 0, 0)
    } else {
      a.el.classList.remove('pressed')
      sendBtn(a.action, false)
    }
  }

  // Nunca deixa nada preso se a página perde o foco no meio do toque.
  const releaseAll = () => { for (const id of [...active.keys()]) onUp({ pointerId: id }) }

  root.addEventListener('pointerdown', onDown)
  root.addEventListener('pointermove', onMove)
  root.addEventListener('pointerup', onUp)
  root.addEventListener('pointercancel', onUp)
  root.addEventListener('contextmenu', (e) => e.preventDefault())
  window.addEventListener('blur', releaseAll)
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll() })

  return {
    destroy() {
      releaseAll()
      root.removeEventListener('pointerdown', onDown)
      root.removeEventListener('pointermove', onMove)
      root.removeEventListener('pointerup', onUp)
      root.removeEventListener('pointercancel', onUp)
      window.removeEventListener('blur', releaseAll)
      root.hidden = true
    },
  }
}
