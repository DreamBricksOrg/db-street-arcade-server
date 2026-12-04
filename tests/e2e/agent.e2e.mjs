// tests/e2e/agent.e2e.mjs
// Totem Windows: o agente (agent/) entra por SSE com a chave do totem e recebe
// join, inputs do controle de Xbox (digitais + analógicos) e leave.
// Run: npm run test:e2e   (requer MongoDB + Redis locais)

import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'

const PORT = 3106
const BASE = `http://localhost:${PORT}`

let failures = 0
async function scenario(name, fn) {
  try { await fn(); console.log(`PASS  ${name}`) } catch (err) { failures++; console.error(`FAIL  ${name}\n      ${err.message}`) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function j(method, url, body, headers = {}) {
  const res = await fetch(BASE + url, {
    method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not json */ }
  return { status: res.status, body: json, text }
}

/** SSE do agente: pacotes recebidos + se a conexão foi encerrada pelo servidor. */
async function openAgent(key) {
  const ctrl = new AbortController()
  const res = await fetch(`${BASE}/api/agent/events`, { signal: ctrl.signal, headers: key ? { 'X-Totem-Key': key } : {} })
  const agent = { status: res.status, packets: [], ended: false, close: () => ctrl.abort() }
  if (res.status !== 200) { await res.text().catch(() => {}); return agent }
  ;(async () => {
    const dec = new TextDecoder()
    let buf = ''
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true })
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, i).split('\n').find(l => l.startsWith('data: '))
          buf = buf.slice(i + 2)
          if (line) { try { agent.packets.push(JSON.parse(line.slice(6))) } catch { /* ignore */ } }
        }
      }
      agent.ended = true
    } catch { /* aborted */ }
  })()
  await sleep(200)
  return agent
}

function wsConnect(sessionId, playerId) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/game?sessionId=${sessionId}&playerId=${playerId}`)
    const timer = setTimeout(() => reject(new Error('WS connect timeout')), 3000)
    ws.onopen = () => { clearTimeout(timer); resolve(ws) }
    ws.onclose = (e) => { clearTimeout(timer); reject(new Error(`WS closed: ${e.code} ${e.reason}`)) }
  })
}

const join = (tid, playerId, qs = '') => j('POST', `/api/totems/${tid}/queue/join${qs}`, { playerId })

const server = spawn(process.execPath, ['src/server.js'], {
  env: {
    ...process.env, PORT: String(PORT), OPERATOR_PASSWORD: '',
    QUEUE_RESERVE_MS: '5000', QUEUE_SWEEP_MS: '500', QUEUE_JOIN_RATE_MAX: '1000', AGENT_OFFLINE_MS: '1500',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
server.stderr.on('data', d => process.stderr.write(`[server] ${d}`))
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(`${BASE}/health`)).ok) break } catch {}
  await sleep(250)
  if (i === 79) { console.error('Server did not boot'); process.exit(1) }
}

const created = []
const open = []
async function makeAgentTotem(extra = {}) {
  const r = await j('POST', '/api/totems', { name: `e2e-agent-${Math.random().toString(36).slice(2, 7)}`, agent: true, maxPlayers: 2, ...extra })
  assert.equal(r.status, 201, `create -> ${r.status} ${r.text}`)
  created.push(r.body._id)
  return r.body
}

await scenario('totem Windows: nasce com chave, controle xbox e sem jogo/UDP; limite de 4 controles', async () => {
  const t = await makeAgentTotem()
  assert.equal(t.controller, 'xbox')
  assert.ok(t.gameKey && t.agent)
  assert.equal(t.game, null)
  assert.equal(t.ip, null)
  const tooMany = await j('POST', '/api/totems', { name: 'e2e-agent-5', agent: true, maxPlayers: 5 })
  assert.equal(tooMany.status, 400)
  const arcade = await j('POST', '/api/totems', { name: 'e2e-sem-jogo' })
  assert.equal(arcade.status, 400, 'sem agent, game ou ip continua inválido')
})

await scenario('sem agente conectado a fila fecha (423 "offline"); com chave errada o SSE é recusado', async () => {
  const t = await makeAgentTotem()
  const r = await join(t._id, 'e2e_off1')
  assert.equal(r.status, 423)
  assert.equal(r.body.error, 'O jogo está offline')
  assert.equal((await openAgent(null)).status, 401)
  assert.equal((await openAgent('chave-errada')).status, 401)
  const arcade = await j('POST', '/api/totems', { name: 'e2e-arcade-key', game: 'snake' }); created.push(arcade.body._id)
  assert.equal((await openAgent(arcade.body.gameKey)).status, 401, 'chave de totem comum não vale')
})

await scenario('agente recebe hello, player_join, inputs de Xbox e player_leave', async () => {
  const t = await makeAgentTotem()
  const agent = await openAgent(t.gameKey); open.push(agent)
  assert.equal(agent.status, 200)
  assert.equal(agent.packets[0].type, 'hello')
  assert.equal(agent.packets[0].totemId, t._id)
  assert.equal(agent.packets[0].maxPlayers, 2)
  assert.equal(agent.packets[0].controller, 'xbox')

  const hello = await j('POST', '/api/agent/hello', { version: '1.2.3' }, { 'X-Totem-Key': t.gameKey })
  assert.equal(hello.status, 200)
  assert.equal((await j('GET', `/api/totems/${t._id}`)).body.agent.version, '1.2.3')
  assert.equal((await j('POST', '/api/agent/hello', {}, { 'X-Totem-Key': 'x' })).status, 401)

  const pj = await join(t._id, 'e2e_pad1')
  assert.equal(pj.status, 200); assert.equal(pj.body.status, 'play')
  assert.equal((await j('GET', `/api/sessions/${pj.body.sessionId}`)).body.controller, 'xbox')

  const ws = await wsConnect(pj.body.sessionId, 'e2e_pad1')
  await sleep(300)
  const joined = agent.packets.find(p => p.type === 'player_join')
  assert.ok(joined, 'player_join chegou')
  assert.equal(joined.pid, 'e2e_pad1')

  for (const m of [
    { action: 'btn_LB', state: 'pressed' }, { action: 'stick_L', x: 0.5, y: -1 },
    { action: 'trig_R', value: 1 }, { action: 'stick_R', x: 7, y: 0 },       // fora da faixa: descartado
    { action: 'btn_start', state: 'released' },
  ]) ws.send(JSON.stringify(m))
  await sleep(400)
  const inputs = agent.packets.filter(p => p.a)
  assert.deepEqual(inputs.map(p => p.a), ['btn_LB', 'stick_L', 'trig_R', 'btn_start'])
  assert.equal(inputs[0].s, 1)
  assert.deepEqual([inputs[1].x, inputs[1].y], [0.5, -1])
  assert.equal(inputs[2].v, 1)
  assert.equal(inputs[3].s, 0)

  await j('POST', `/api/sessions/${pj.body.sessionId}/end`)
  await sleep(300)
  assert.ok(agent.packets.find(p => p.type === 'player_leave' && p.pid === 'e2e_pad1'), 'player_leave chegou')
  ws.close()
})

await scenario('totem comum segue com o controle de 8 botões (controller arcade)', async () => {
  const arcade = await j('POST', '/api/totems', { name: 'e2e-arcade-pad', game: 'snake', maxPlayers: 1 }); created.push(arcade.body._id)
  assert.equal(arcade.body.controller, 'arcade')
  const pj = await join(arcade.body._id, 'e2e_arc1')
  assert.equal((await j('GET', `/api/sessions/${pj.body.sessionId}`)).body.controller, 'arcade')
})

await scenario('agente cai: fila fecha (423) e as sessões acabam com agent_offline', async () => {
  const t = await makeAgentTotem()
  const agent = await openAgent(t.gameKey)
  const pj = await join(t._id, 'e2e_drop1')
  assert.equal(pj.body.status, 'play')
  agent.close()
  await sleep(800)
  assert.equal((await join(t._id, 'e2e_drop2')).status, 423, 'fila fecha logo que o agente cai')
  await sleep(2500)
  const s = await j('GET', `/api/sessions/${pj.body.sessionId}`)
  assert.equal(s.body.status, 'finished')
  assert.equal(s.body.endReason, 'agent_offline')
})

await scenario('trocar a chave derruba o agente na hora; a antiga para de valer', async () => {
  const t = await makeAgentTotem()
  const agent = await openAgent(t.gameKey)
  assert.equal(agent.status, 200)
  const rot = await j('POST', `/api/totems/${t._id}/game-key`)
  assert.equal(rot.status, 200)
  await sleep(400)
  assert.equal(agent.ended, true, 'SSE encerrado pelo servidor')
  assert.equal((await openAgent(t.gameKey)).status, 401)
  const again = await openAgent(rot.body.gameKey); open.push(again)
  assert.equal(again.status, 200)
})

for (const a of open) a.close()
for (const id of created) await j('DELETE', `/api/totems/${id}`)
server.kill()
console.log(failures === 0 ? '\nALL SCENARIOS PASSED' : `\n${failures} SCENARIO(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
