// src/modules/agent/agent.routes.js
// Totem Windows: um PC com o agente (agent/) que cria controles de Xbox virtuais.
// O agente se conecta AQUI (SSE de saída, serve atrás de NAT) com a chave do totem
// (X-Totem-Key) e recebe os mesmos pacotes de um jogo: player_join, inputs, player_leave.
//
//   GET  /api/agent/events  → SSE: hello + pacotes do jogo (instância 'default' do totem)
//   POST /api/agent/hello   → { version } atualiza o registro; devolve a config do totem
//
// Online = chave Redis `agent:online:{totemId}` (TTL 45 s, renovada a cada 15 s enquanto
// o SSE está aberto), válida entre processos; sem Redis vale o stream deste processo.

import fp from 'fastify-plugin'
import { createLogger } from '../../lib/logger.js'
import { safeEqual } from '../../lib/auth.js'

const log = createLogger('agent.routes')

const ONLINE_TTL_S = 45
const REFRESH_MS   = 15_000

async function agentRoutes(fastify) {
  const hub = fastify.instanceHub
  const redis = () => fastify.redisPublisher ?? null
  const col = () => fastify.mongo.client.db().collection('totems')

  const touch = async (totemId) => {
    const r = redis()
    if (!r) return
    await r.pipeline().setex(`agent:online:${totemId}`, ONLINE_TTL_S, '1').set(`agent:seen:${totemId}`, String(Date.now()), 'EX', 86_400).exec()
  }

  fastify.decorate('agentOnline', async (totemId) => {
    if (hub.count(totemId, 'default') > 0) return true
    const r = redis()
    return r ? (await r.exists(`agent:online:${totemId}`)) === 1 : false
  })
  fastify.decorate('agentLastSeen', async (totemId) => {
    const raw = await redis()?.get(`agent:seen:${totemId}`)
    return raw ? Number(raw) : null
  })

  /** Totem Windows dono da chave do cabeçalho X-Totem-Key (ou null). */
  async function totemOfKey(request) {
    const key = String(request.headers['x-totem-key'] ?? '')
    if (!key) return null
    const totem = await col().findOne({ gameKey: key, agent: { $ne: null } })
    return totem && safeEqual(key, totem.gameKey) ? totem : null
  }

  const config = (t) => ({
    totemId: t._id, name: t.name, maxPlayers: t.maxPlayers ?? 2, controller: t.controller ?? 'xbox',
    sessionDurationMs: t.sessionDurationMs, paused: Boolean(t.paused),
  })

  fastify.post('/api/agent/hello', {
    schema: {
      tags: ['Agent'], summary: 'Agent registers its version; returns the totem config (X-Totem-Key)',
      body: { type: 'object', properties: { version: { type: 'string', maxLength: 32 } } },
    },
  }, async (request, reply) => {
    const totem = await totemOfKey(request)
    if (!totem) return reply.status(401).send({ error: 'Chave inválida ou totem removido' })
    await col().updateOne({ _id: totem._id }, { $set: { 'agent.version': request.body?.version ?? null, 'agent.lastSeenAt': new Date() } })
    return config(totem)
  })

  fastify.get('/api/agent/events', {
    schema: { tags: ['Agent'], summary: 'Game packet stream for the Windows agent (X-Totem-Key)' },
  }, async (request, reply) => {
    const totem = await totemOfKey(request)
    if (!totem) return reply.status(401).send({ error: 'Chave inválida ou totem removido' })
    const totemId = String(totem._id)

    // Um agente por totem: uma conexão nova (reconexão após queda) substitui a antiga.
    hub.closeInstance(totemId, 'default')

    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache',
      'Connection': 'keep-alive', 'X-Accel-Buffering': 'no',
    })
    reply.raw.write(`data: ${JSON.stringify({ type: 'hello', ...config(totem) })}\n\n`)
    hub.add(totemId, 'default', reply.raw)
    await touch(totemId).catch(() => {})
    const timer = setInterval(() => touch(totemId).catch(() => {}), REFRESH_MS)
    fastify.opsNotify?.(totemId)
    log.info({ totemId }, 'Agent connected')

    request.raw.on('close', () => {
      clearInterval(timer)
      hub.remove(totemId, 'default', reply.raw)
      // Só sai do ar se não houver outro stream (a reconexão já pode ter assumido).
      if (hub.count(totemId, 'default') === 0) {
        redis()?.pipeline().del(`agent:online:${totemId}`).set(`agent:seen:${totemId}`, String(Date.now()), 'EX', 86_400).exec().catch(() => {})
      }
      fastify.opsNotify?.(totemId)
      log.info({ totemId }, 'Agent disconnected')
    })
  })
}

export default fp(agentRoutes, { name: 'agent-routes' })
