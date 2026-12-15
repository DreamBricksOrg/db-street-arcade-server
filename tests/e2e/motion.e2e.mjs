// tests/e2e/motion.e2e.mjs
// Controle por giroscópio (controller 'motion'): o celular manda aim/swing pelo WebSocket e o
// jogo do iframe recebe pacotes compactos pelo SSE. Usa um jogo de teste em tests/fixtures/games.
// Run: npm run test:e2e   (requer MongoDB + Redis locais)

import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'

const PORT = 3107
const BASE = `http://localhost:${PORT}`

let failures = 0
async function scenario(name, fn) {
  try { await fn(); console.log(`PASS  ${name}`) } catch (err) { failures++; console.error(`FAIL  ${name}\n      ${err.message}`) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function j(method, url, body) {
  const res = await fetch(BASE + url, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not json */ }
  return { status: res.status, body: json, text }
}

async function openStream(totemId, inst) {
  const ctrl = new AbortController()
  const res = await fetch(`${BASE}/embed/${totemId}/${inst}/events`, { signal: ctrl.signal })
  const stream = { status: res.status, packets: [], close: () => ctrl.abort() }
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
          if (line) { try { stream.packets.push(JSON.parse(line.slice(6))) } catch { /* ignore */ } }
        }
      }
    } catch { /* aborted */ }
  })()
  await sleep(150)
  return stream
}

function wsConnect(sessionId, playerId) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/game?sessionId=${sessionId}&playerId=${playerId}`)
    const timer = setTimeout(() => reject(new Error('WS connect timeout')), 3000)
    ws.onopen = () => { clearTimeout(timer); resolve(ws) }
    ws.onclose = (e) => { clearTimeout(timer); reject(new Error(`WS closed: ${e.code} ${e.reason}`)) }
  })
}

const server = spawn(process.execPath, ['src/server.js'], {
  env: {
    ...process.env, PORT: String(PORT), OPERATOR_PASSWORD: '', GAMES_DIR: './tests/fixtures/games',
    QUEUE_RESERVE_MS: '5000', QUEUE_SWEEP_MS: '500', QUEUE_JOIN_RATE_MAX: '1000',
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
const makeTotem = async (extra = {}) => {
  const r = await j('POST', '/api/totems', { name: `e2e-motion-${Math.random().toString(36).slice(2, 7)}`, game: 'motion-test', maxPlayers: 1, ...extra })
  assert.equal(r.status, 201, r.text)
  created.push(r.body._id)
  return r.body
}

await scenario('totem escolhe o controle; só vale se o jogo aceita; Windows continua Xbox', async () => {
  const t = await makeTotem({ controller: 'motion' })
  assert.equal(t.controller, 'motion')
  assert.equal((await makeTotem()).controller, 'arcade', 'padrão é arcade')
  const bad = await j('POST', '/api/totems', { name: 'e2e-motion-snake', game: 'snake', controller: 'motion' })
  assert.equal(bad.status, 400, 'jogo que não declara motion recusa')
  const invalid = await j('POST', '/api/totems', { name: 'e2e-motion-x', game: 'motion-test', controller: 'xbox' })
  assert.equal(invalid.status, 400)
  const swap = await j('PUT', `/api/totems/${t._id}`, { game: null, ip: '127.0.0.1', udpPort: 9999 })
  assert.equal(swap.status, 400, 'trocar para um jogo/totem sem motion não deixa controle órfão')
  const win = await j('POST', '/api/totems', { name: 'e2e-motion-win', agent: true, controller: 'motion' })
  assert.equal(win.status, 400)
})

await scenario('aim e swing chegam ao jogo; sessão informa controller motion', async () => {
  const t = await makeTotem({ controller: 'motion' })
  assert.equal((await fetch(`${BASE}/embed/${t._id}/mo1/`)).status, 200)   // registra a instância
  const stream = await openStream(t._id, 'mo1')
  assert.equal(stream.status, 200)
  const pj = await j('POST', `/api/totems/${t._id}/queue/join?instance=mo1`, { playerId: 'e2e_mo1' })
  assert.equal(pj.body.status, 'play')
  assert.equal((await j('GET', `/api/sessions/${pj.body.sessionId}`)).body.controller, 'motion')

  const ws = await wsConnect(pj.body.sessionId, 'e2e_mo1')
  await sleep(300)
  for (const m of [
    { action: 'aim', x: 0.12345, y: -0.5, r: 0.2 },
    { action: 'swing', p: 0.8, d: -1 },
    { action: 'btn_A', state: 'pressed' },
    { action: 'aim', x: 2, y: 0, r: 0 },            // fora da faixa
    { action: 'dpad_up', state: 'pressed' },        // arcade não vale no motion
    { action: 'swing', p: 1.5, d: 0 },              // força inválida
  ]) ws.send(JSON.stringify(m))
  await sleep(500)
  const inputs = stream.packets.filter(p => p.a)
  assert.deepEqual(inputs.map(p => p.a), ['aim', 'swing', 'btn_A'], JSON.stringify(inputs))
  assert.deepEqual([inputs[0].x, inputs[0].y, inputs[0].r], [0.12, -0.5, 0.2])
  assert.deepEqual([inputs[1].p, inputs[1].d], [0.8, -1])
  assert.equal(inputs[2].s, 1)
  ws.close(); stream.close()
})

await scenario('totem arcade não aceita aim/swing', async () => {
  const t = await makeTotem()
  await fetch(`${BASE}/embed/${t._id}/ar1/`)
  const stream = await openStream(t._id, 'ar1')
  const pj = await j('POST', `/api/totems/${t._id}/queue/join?instance=ar1`, { playerId: 'e2e_ar1' })
  const ws = await wsConnect(pj.body.sessionId, 'e2e_ar1')
  await sleep(300)
  ws.send(JSON.stringify({ action: 'aim', x: 0, y: 0, r: 0 }))
  ws.send(JSON.stringify({ action: 'swing', p: 1, d: 1 }))
  ws.send(JSON.stringify({ action: 'btn_A', state: 'pressed' }))
  await sleep(400)
  assert.deepEqual(stream.packets.filter(p => p.a).map(p => p.a), ['btn_A'])
  ws.close(); stream.close()
})

for (const id of created) await j('DELETE', `/api/totems/${id}`)
server.kill()
console.log(failures === 0 ? '\nALL SCENARIOS PASSED' : `\n${failures} SCENARIO(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
