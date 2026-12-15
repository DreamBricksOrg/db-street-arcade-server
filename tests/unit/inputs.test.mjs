// tests/unit/inputs.test.mjs — what a phone may send over /ws/game, and how fast.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyMessage, createTokenBucket } from '../../src/lib/inputs.js'

test('aceita só as 8 ações do gamepad com pressed/released', () => {
  assert.deepEqual(classifyMessage('{"action":"btn_A","state":"pressed"}'), { kind: 'input', action: 'btn_A', state: 'pressed' })
  assert.equal(classifyMessage(Buffer.from('{"action":"dpad_left","state":"released"}')).kind, 'input')
  assert.equal(classifyMessage('{"action":"btn_Z","state":"pressed"}').reason, 'unknown action')
  assert.equal(classifyMessage('{"action":"btn_A","state":1}').reason, 'unknown state')
  assert.equal(classifyMessage('{"action":"<script>","state":"pressed"}').kind, 'invalid')
})

test('ping do cliente é reconhecido; lixo é inválido', () => {
  assert.deepEqual(classifyMessage('{"type":"ping"}'), { kind: 'ping' })
  assert.equal(classifyMessage('nada').reason, 'not JSON')
  assert.equal(classifyMessage('null').reason, 'not an object')
  assert.equal(classifyMessage('[1]').kind, 'invalid')
})

test('token bucket: rajada até o limite, depois só a taxa sustentada', () => {
  let t = 0
  const take = createTokenBucket({ ratePerSec: 10, burst: 5, now: () => t })
  const burst = Array.from({ length: 8 }, () => take())
  assert.deepEqual(burst, [true, true, true, true, true, false, false, false])
  t += 100 // 0,1 s → 1 ficha
  assert.equal(take(), true)
  assert.equal(take(), false)
  t += 10_000
  assert.equal(Array.from({ length: 6 }, () => take()).filter(Boolean).length, 5, 'não acumula além do burst')
})

test('controle de Xbox: botões e analógicos só com extended (sessão de agente)', () => {
  const x = { extended: true }
  assert.equal(classifyMessage('{"action":"btn_LB","state":"pressed"}').reason, 'unknown action')
  assert.deepEqual(classifyMessage('{"action":"btn_LB","state":"pressed"}', x), { kind: 'input', action: 'btn_LB', state: 'pressed' })
  assert.equal(classifyMessage('{"action":"btn_start","state":"released"}', x).kind, 'input')
  assert.equal(classifyMessage('{"action":"stick_L","x":0.5,"y":-0.5}').reason, 'unknown action')
  assert.deepEqual(classifyMessage('{"action":"stick_L","x":0.5,"y":-0.5}', x), { kind: 'analog', action: 'stick_L', x: 0.5, y: -0.5 })
  assert.deepEqual(classifyMessage('{"action":"trig_R","value":1}', x), { kind: 'analog', action: 'trig_R', v: 1 })
})

test('analógicos: faixa, tipo e arredondamento a 2 casas', () => {
  const x = { extended: true }
  assert.deepEqual(classifyMessage('{"action":"stick_R","x":0.12345,"y":-0.98765}', x), { kind: 'analog', action: 'stick_R', x: 0.12, y: -0.99 })
  for (const bad of [
    '{"action":"stick_L","x":1.01,"y":0}', '{"action":"stick_L","x":0}', '{"action":"stick_L","x":"0","y":0}',
    '{"action":"stick_L","x":null,"y":0}', '{"action":"trig_L","value":-0.1}', '{"action":"trig_L","value":2}', '{"action":"trig_L"}',
  ]) assert.equal(classifyMessage(bad, x).kind, 'invalid', bad)
  assert.equal(classifyMessage('{"action":"stick_L","x":1e999,"y":0}', x).kind, 'invalid', 'Infinity vira null no JSON')
})

test('giroscópio: aim e swing só no perfil motion; faixa e arredondamento', () => {
  const m = { profile: 'motion' }
  assert.equal(classifyMessage('{"action":"aim","x":0,"y":0,"r":0}').reason, 'unknown action', 'arcade não aceita')
  assert.deepEqual(classifyMessage('{"action":"aim","x":0.12345,"y":-1,"r":0.5}', m), { kind: 'analog', action: 'aim', x: 0.12, y: -1, r: 0.5 })
  assert.deepEqual(classifyMessage('{"action":"swing","p":0.876,"d":-1}', m), { kind: 'swing', action: 'swing', p: 0.88, d: -1 })
  for (const bad of [
    '{"action":"aim","x":1.1,"y":0,"r":0}', '{"action":"aim","x":0,"y":0}', '{"action":"aim","x":"0","y":0,"r":0}',
    '{"action":"swing","p":-0.1,"d":0}', '{"action":"swing","p":1.1,"d":0}', '{"action":"swing","p":1}',
  ]) assert.equal(classifyMessage(bad, m).kind, 'invalid', bad)
})

test('giroscópio: só A/B de botão; sem dpad, X/Y nem Xbox', () => {
  const m = { profile: 'motion' }
  assert.equal(classifyMessage('{"action":"btn_A","state":"pressed"}', m).kind, 'input')
  assert.equal(classifyMessage('{"action":"btn_B","state":"released"}', m).kind, 'input')
  for (const a of ['dpad_up', 'btn_X', 'btn_LB', 'stick_L']) {
    assert.equal(classifyMessage(`{"action":"${a}","state":"pressed","x":0,"y":0}`, m).kind, 'invalid', a)
  }
})

test('profile explícito vale mais que extended; extended continua sendo xbox', () => {
  assert.equal(classifyMessage('{"action":"btn_LB","state":"pressed"}', { extended: true }).kind, 'input')
  assert.equal(classifyMessage('{"action":"btn_LB","state":"pressed"}', { profile: 'xbox' }).kind, 'input')
  assert.equal(classifyMessage('{"action":"btn_LB","state":"pressed"}', { profile: 'arcade' }).kind, 'invalid')
})
