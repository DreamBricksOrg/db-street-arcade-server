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

const round2 = (n) => Math.round(n * 100) / 100
const inRange = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max

/**
 * `extended` libera os botões do Xbox e os analógicos (só sessões de agente Windows).
 * @returns {{ kind: 'input', action, state } | { kind: 'analog', action, x?, y?, v? } | { kind: 'ping' } | { kind: 'invalid', reason }}
 */
export function classifyMessage(raw, { extended = false } = {}) {
  let msg
  try { msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString()) } catch { return { kind: 'invalid', reason: 'not JSON' } }
  if (!msg || typeof msg !== 'object') return { kind: 'invalid', reason: 'not an object' }
  if (msg.type === 'ping') return { kind: 'ping' }
  if (extended && STICKS.has(msg.action)) {
    if (!inRange(msg.x, -1, 1) || !inRange(msg.y, -1, 1)) return { kind: 'invalid', reason: 'bad stick value' }
    return { kind: 'analog', action: msg.action, x: round2(msg.x), y: round2(msg.y) }
  }
  if (extended && TRIGGERS.has(msg.action)) {
    if (!inRange(msg.value, 0, 1)) return { kind: 'invalid', reason: 'bad trigger value' }
    return { kind: 'analog', action: msg.action, v: round2(msg.value) }
  }
  if (!ACTIONS.has(msg.action) && !(extended && XBOX_ACTIONS.has(msg.action))) return { kind: 'invalid', reason: 'unknown action' }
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
