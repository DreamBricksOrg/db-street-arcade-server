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

test('giroscópio: orient só no perfil motion; faixa e arredondamento', () => {
  const m = { profile: 'motion' }
  assert.equal(classifyMessage('{"action":"orient","al":0,"be":0,"ga":0,"ax":0,"ay":9.81,"az":0,"lx":0,"ly":0,"lz":0}').reason, 'unknown action', 'arcade não aceita')
  assert.deepEqual(classifyMessage('{"action":"orient","al":359.96,"be":-179.123,"ga":12.34,"ax":0.04,"ay":9.8123,"az":-1.26,"lx":-3,"ly":0,"lz":150}', m),
    { kind: 'analog', action: 'orient', al: 360, be: -179.1, ga: 12.3, ax: 0, ay: 9.8, az: -1.3, lx: -3, ly: 0, lz: 150, bt: 0 })
  for (const bad of [
    '{"action":"orient","al":361,"be":0,"ga":0,"ax":0,"ay":9.81,"az":0,"lx":0,"ly":0,"lz":0}', '{"action":"orient","al":-1,"be":0,"ga":0,"ax":0,"ay":9.81,"az":0,"lx":0,"ly":0,"lz":0}', '{"action":"orient","al":0,"be":181,"ga":0,"ax":0,"ay":9.81,"az":0,"lx":0,"ly":0,"lz":0}',
    '{"action":"orient","al":0,"be":0}', '{"action":"orient","al":"0","be":0,"ga":0,"ax":0,"ay":9.81,"az":0,"lx":0,"ly":0,"lz":0}',
    '{"action":"orient","al":0,"be":0,"ga":0}', '{"action":"orient","al":0,"be":0,"ga":0,"ax":201,"ay":0,"az":0,"lx":0,"ly":0,"lz":0}',
  ]) assert.equal(classifyMessage(bad, m).kind, 'invalid', bad)
})

test('giroscópio: bt (clique/centralizar) é opcional, inteiro 0…3', () => {
  const m = { profile: 'motion' }
  const o = (bt) => `{"action":"orient","al":1,"be":2,"ga":3,"ax":0,"ay":0,"az":0,"lx":0,"ly":0,"lz":0${bt === undefined ? '' : `,"bt":${bt}`}}`
  assert.equal(classifyMessage(o(3), m).bt, 3)
  assert.equal(classifyMessage(o(), m).bt, 0)
  for (const bad of [4, -1, 1.5, '"1"']) assert.equal(classifyMessage(o(bad), m).kind, 'invalid', String(bad))
})

test('giroscópio: nada além de orient (sem botões, dpad nem Xbox)', () => {
  const m = { profile: 'motion' }
  for (const a of ['btn_A', 'dpad_up', 'btn_X', 'btn_LB', 'stick_L', 'aim', 'swing']) {
    assert.equal(classifyMessage(`{"action":"${a}","state":"pressed","x":0,"y":0}`, m).kind, 'invalid', a)
  }
})

test('profile explícito vale mais que extended; extended continua sendo xbox', () => {
  assert.equal(classifyMessage('{"action":"btn_LB","state":"pressed"}', { extended: true }).kind, 'input')
  assert.equal(classifyMessage('{"action":"btn_LB","state":"pressed"}', { profile: 'xbox' }).kind, 'input')
  assert.equal(classifyMessage('{"action":"btn_LB","state":"pressed"}', { profile: 'arcade' }).kind, 'invalid')
})
