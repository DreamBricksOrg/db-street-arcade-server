// src/lib/inputs.js
// What a phone may send over /ws/game, and how fast — pure, clock injectable.
//
// The gamepad (public/gamepad.js) only ever sends these 8 actions with
// 'pressed' | 'released'. Anything else is a modified client and is dropped
// before it reaches Redis, the UDP socket or an iframe's SSE stream.

export const ACTIONS = new Set([
  'dpad_up', 'dpad_down', 'dpad_left', 'dpad_right',
  'btn_A', 'btn_B', 'btn_X', 'btn_Y',
])
export const STATES = new Set(['pressed', 'released'])

// Controle de Xbox (totem Windows, session.transport === 'agent'): mais botões e eixos analógicos.
export const XBOX_ACTIONS = new Set(['btn_LB', 'btn_RB', 'btn_L3', 'btn_R3', 'btn_start', 'btn_back'])
export const STICKS   = new Set(['stick_L', 'stick_R'])   // { x, y } em −1…1 (y positivo = para baixo)
export const TRIGGERS = new Set(['trig_L', 'trig_R'])     // { value } em 0…1

// Controle por giroscópio (controller 'motion'): o celular é o Wii Remote.
//   aim   { x, y, r }  ponteiro absoluto relativo à calibração, −1…1 (x = giro, y = tom, r = rolagem do pulso)
//   swing { p, d }     batida detectada no celular: p = força 0…1, d = lado −1 (revés) … +1 (forehand)
export const MOTION_ACTIONS = new Set(['btn_A', 'btn_B'])

const round2 = (n) => Math.round(n * 100) / 100
const inRange = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max

/**
 * `profile` diz o que o celular pode mandar: 'arcade' (8 botões), 'xbox' (botões extras e
 * analógicos, sessão de agente Windows) ou 'motion' (aim/swing + A/B). `extended: true` = 'xbox'.
 * @returns {{ kind: 'input', action, state } | { kind: 'analog', action, x?, y?, r?, v? } | { kind: 'swing', action, p, d } | { kind: 'ping' } | { kind: 'invalid', reason }}
 */
export function classifyMessage(raw, { extended = false, profile = extended ? 'xbox' : 'arcade' } = {}) {
  let msg
  try { msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString()) } catch { return { kind: 'invalid', reason: 'not JSON' } }
  if (!msg || typeof msg !== 'object') return { kind: 'invalid', reason: 'not an object' }
  if (msg.type === 'ping') return { kind: 'ping' }
  if (profile === 'motion') {
    if (msg.action === 'aim') {
      if (!inRange(msg.x, -1, 1) || !inRange(msg.y, -1, 1) || !inRange(msg.r, -1, 1)) return { kind: 'invalid', reason: 'bad aim value' }
      return { kind: 'analog', action: 'aim', x: round2(msg.x), y: round2(msg.y), r: round2(msg.r) }
    }
    if (msg.action === 'swing') {
      if (!inRange(msg.p, 0, 1) || !inRange(msg.d, -1, 1)) return { kind: 'invalid', reason: 'bad swing value' }
      return { kind: 'swing', action: 'swing', p: round2(msg.p), d: round2(msg.d) }
    }
    if (!MOTION_ACTIONS.has(msg.action)) return { kind: 'invalid', reason: 'unknown action' }
    if (!STATES.has(msg.state)) return { kind: 'invalid', reason: 'unknown state' }
    return { kind: 'input', action: msg.action, state: msg.state }
  }
  const extended_ = profile === 'xbox'
  if (extended_ && STICKS.has(msg.action)) {
    if (!inRange(msg.x, -1, 1) || !inRange(msg.y, -1, 1)) return { kind: 'invalid', reason: 'bad stick value' }
    return { kind: 'analog', action: msg.action, x: round2(msg.x), y: round2(msg.y) }
  }
  if (extended_ && TRIGGERS.has(msg.action)) {
    if (!inRange(msg.value, 0, 1)) return { kind: 'invalid', reason: 'bad trigger value' }
    return { kind: 'analog', action: msg.action, v: round2(msg.value) }
  }
  if (!ACTIONS.has(msg.action) && !(extended_ && XBOX_ACTIONS.has(msg.action))) return { kind: 'invalid', reason: 'unknown action' }
  if (!STATES.has(msg.state)) return { kind: 'invalid', reason: 'unknown state' }
  return { kind: 'input', action: msg.action, state: msg.state }
}

/**
 * Token bucket: `ratePerSec` sustained, bursts up to `burst`. A frantic
 * button masher stays well under 30/s; a script does not.
 */
export function createTokenBucket({ ratePerSec = 30, burst = 40, now = Date.now } = {}) {
  let tokens = burst
  let last = now()
  return function take() {
    const t = now()
    tokens = Math.min(burst, tokens + ((t - last) / 1000) * ratePerSec)
    last = t
    if (tokens < 1) return false
    tokens -= 1
    return true
  }
}
