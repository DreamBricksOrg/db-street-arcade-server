// tests/unit/xbox-pad.test.mjs — vetor do stick virtual do celular e pacotes do agente.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stickVector } from '../../public/xbox-pad.js'

// O logger lê o env na importação (falha rápida): valores de mentira, nada conecta.
process.env.MONGO_URI ??= 'mongodb://localhost/x'
process.env.REDIS_URL ??= 'redis://localhost'
process.env.UDP_HOST ??= '127.0.0.1'
process.env.UDP_PORT ??= '9000'
const { UdpDispatcher } = await import('../../src/modules/udp/udp.dispatcher.js')
const { GameOutput } = await import('../../src/modules/game/game.output.js')

test('stick: zona morta, limite do círculo e y para baixo positivo', () => {
  assert.deepEqual(stickVector(2, 2, 50), { x: 0, y: 0 }, 'dentro da zona morta')
  assert.deepEqual(stickVector(50, 0, 50), { x: 1, y: 0 })
  assert.deepEqual(stickVector(500, 0, 50), { x: 1, y: 0 }, 'passou do raio: trava em 1')
  assert.deepEqual(stickVector(0, 25, 50), { x: 0, y: 0.5 }, 'dedo abaixo do centro = y positivo')
  const d = stickVector(300, 400, 50)
  assert.ok(Math.hypot(d.x, d.y) <= 1.01, 'na diagonal o módulo não passa de 1')
  assert.deepEqual(stickVector(10, 10, 0), { x: 0, y: 0 })
})

test('dispatcher: pacote digital, stick e gatilho no formato do agente', () => {
  const d = new UdpDispatcher({ gameOutput: {}, redisSubscriber: {} })
  const build = (data) => d._buildPacket('sessionid-1234', 'player-5678', data, 1234567890123)
  assert.deepEqual(build({ action: 'btn_A', state: 'pressed' }), { sid: 'sessioni', pid: 'player-5', a: 'btn_A', s: 1, ts: 7890123 })
  assert.equal(build({ action: 'btn_A', state: 'released' }).s, 0)
  assert.deepEqual(build({ action: 'stick_L', x: 0.5, y: -1 }), { sid: 'sessioni', pid: 'player-5', a: 'stick_L', x: 0.5, y: -1, ts: 7890123 })
  assert.deepEqual(build({ action: 'trig_R', v: 0 }), { sid: 'sessioni', pid: 'player-5', a: 'trig_R', v: 0, ts: 7890123 })
})

test('GameOutput: sessão de agente vai pelo canal do totem (sem UDP)', async () => {
  const published = [], udp = []
  const out = new GameOutput({
    udpSend: async (...a) => udp.push(a), hub: {}, publish: async (ch, msg) => published.push([ch, JSON.parse(msg)]),
  })
  await out.send({ totemId: 'T1', instanceId: 'default', transport: 'agent', totems: [{ ip: '1.2.3.4', udpPort: 1 }] }, { a: 'btn_A' })
  assert.deepEqual(published, [['inst:out:T1', { a: 'btn_A' }]])
  assert.equal(udp.length, 0)
  await out.send({ totemId: 'T1', instanceId: 'default', totems: [{ ip: '1.2.3.4', udpPort: 1 }] }, { a: 'btn_A' })
  assert.equal(udp.length, 1, 'totem físico segue por UDP')
})
