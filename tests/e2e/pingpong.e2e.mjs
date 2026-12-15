// tests/e2e/pingpong.e2e.mjs
// Ping-pong (games/pingpong) no /embed: 2 celulares de giroscópio, pacotes aim/swing no SSE do jogo,
// end-session com pontos (ranking) e a fila andando.
// Run: npm run test:e2e   (requer MongoDB + Redis locais)

import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'

const PORT = 3108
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
    ...process.env, PORT: String(PORT), OPERATOR_PASSWORD: '',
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
  const r = await j('POST', '/api/totems', { name: `e2e-pp-${Math.random().toString(36).slice(2, 7)}`, game: 'pingpong', controller: 'motion', maxPlayers: 2, ...extra })
  assert.equal(r.status, 201, r.text)
  created.push(r.body._id)
  return r.body
}

await scenario('duas sessões motion chegam ao jogo; end-session guarda pontos e libera a vaga', async () => {
  const t = await makeTotem()
  assert.equal(t.controller, 'motion')
  assert.equal((await fetch(`${BASE}/embed/${t._id}/pp1/`)).status, 200)
  const stream = await openStream(t._id, 'pp1')
  const players = []
  for (const id of ['e2e_pp_a', 'e2e_pp_b']) {
    const pj = await j('POST', `/api/totems/${t._id}/queue/join?instance=pp1`, { playerId: id })
    assert.equal(pj.body.status, 'play', JSON.stringify(pj.body))
    players.push({ id, sid: pj.body.sessionId, ws: await wsConnect(pj.body.sessionId, id) })
  }
  await sleep(400)
  assert.equal(stream.packets.filter(p => p.type === 'player_join').length, 2)

  players[0].ws.send(JSON.stringify({ action: 'aim', x: 0.5, y: -0.5, r: 0 }))
  players[1].ws.send(JSON.stringify({ action: 'swing', p: 0.9, d: -1 }))
  await sleep(400)
  const a = stream.packets.find(p => p.a === 'aim'), s = stream.packets.find(p => p.a === 'swing')
  assert.ok(a && s && a.pid !== s.pid, JSON.stringify(stream.packets))

  const end = await j('POST', `/embed/${t._id}/pp1/end-session`, { pid: a.pid, score: 110 })
  assert.equal(end.status, 200, end.text)
  const rank = await j('GET', `/embed/${t._id}/pp1/ranking`)
  assert.equal(rank.body[0]?.score, 110)
  const qs = await j('GET', `/embed/${t._id}/pp1/queue-state`)
  assert.equal(qs.body.sessions.length, 1, 'só o outro continua')
  players.forEach(p => p.ws.close()); stream.close()
})

for (const id of created) await j('DELETE', `/api/totems/${id}`)
server.kill()
console.log(failures === 0 ? '\nALL SCENARIOS PASSED' : `\n${failures} SCENARIO(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
