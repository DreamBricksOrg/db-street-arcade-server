// src/app.js
// Fastify application factory.
// Boot order: Static → Redis → MongoDB → WebSocket → UDP → Session (F7)

import Fastify, { LogController } from 'fastify'
import { env } from './config/env.js'
import { logger, createLogger } from './lib/logger.js'
import redisPlugin, { isRedisReachable } from './plugins/redis.js'
import mongoPlugin, { isMongoReachable } from './plugins/mongodb.js'
import websocketPlugin from './plugins/websocket.js'
import udpPlugin       from './plugins/udp.js'
import staticPlugin    from './plugins/static.js'
import authPlugin      from './plugins/auth.js'
import swaggerPlugin   from './plugins/swagger.js'
import gameRoutes      from './modules/game/game.routes.js'
import sessionRoutes   from './modules/session/session.routes.js'
import totemRoutes     from './modules/totem/totem.routes.js'
import embedRoutes     from './modules/embed/embed.routes.js'
import agentRoutes     from './modules/agent/agent.routes.js'
import operatorRoutes  from './modules/operator/operator.routes.js'
import settingsRoutes  from './modules/settings/settings.routes.js'
import usersRoutes     from './modules/users/users.routes.js'
import { UdpDispatcher } from './modules/udp/udp.dispatcher.js'
import { InstanceHub }   from './modules/instance/instance.hub.js'
import { GameOutput }    from './modules/game/game.output.js'
import { createInstanceRegistry } from './lib/instances.js'
import { createRedisInstanceRegistry } from './lib/instances.redis.js'
import { checkProductionEnv } from './lib/envCheck.js'

const log = createLogger('app')

export async function buildApp() {
  const app = Fastify({
    loggerInstance: logger,
    logController: new LogController({ disableRequestLogging: env.isProd }),
    // request.ip honours X-Forwarded-For only behind a known proxy (nginx)
    trustProxy: env.trustProxy,
  })

  // ── Health ────────────────────────────────────────────────────────────────
  // /health: liveness (the process answers). /health/ready: readiness — MongoDB
  // and Redis answer too; 503 otherwise (Docker HEALTHCHECK, load balancer).
  app.get('/health', async () => ({ status: 'ok', ts: Date.now() }))

  app.get('/health/ready', async (_request, reply) => {
    const probe = (fn) => Promise.race([
      fn().then(() => 'ok'),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), 1500)),
    ]).catch(() => 'down')
    const [mongo, redis] = await Promise.all([
      app.mongo ? probe(() => app.mongo.client.db().command({ ping: 1 })) : 'disabled',
      app.redisPublisher ? probe(() => app.redisPublisher.ping()) : 'disabled',
    ])
    const ready = [mongo, redis].every(s => s === 'ok' || (s === 'disabled' && env.isDev))
    return reply.status(ready ? 200 : 503).send({ status: ready ? 'ready' : 'unavailable', mongo, redis, ts: Date.now() })
  })

  // Production self-check (same rules as `npm run ops:check-env`).
  if (env.isProd) {
    for (const w of checkProductionEnv(process.env).warnings) log.warn(`[config] ${w}`)
  }

  // Behind nginx without TRUST_PROXY every visitor shares nginx's IP, so the
  // per-IP limits (queue/join, open iframes) block real people. Say so once.
  if (env.isProd && !env.trustProxy) {
    let warned = false
    app.addHook('onRequest', async (request) => {
      if (!warned && request.headers['x-forwarded-for']) {
        warned = true
        log.warn('Requests carry X-Forwarded-For but TRUST_PROXY is off — set TRUST_PROXY=true behind nginx, or per-IP limits will hit every visitor at once')
      }
    })
  }

  // ── Auth: registered first so its onRequest guard covers every route ─────
  await app.register(authPlugin)

  // ── Phase 7: Static files + /play/:sessionId ─────────────────────────────
  await app.register(staticPlugin)

  // ── Phase 3: Redis ────────────────────────────────────────────────────────
  // Reachability is probed BEFORE app.register(): avvio treats any rejected
  // plugin registration as boot-fatal for the whole instance — once one
  // register() call fails, every later register() call on this same `app`
  // rejects with that same cached error too, even inside its own try/catch.
  // Registering only after confirming the connection works keeps a down
  // Redis/Mongo an isolated warning in dev instead of a cascading crash.
  if (await isRedisReachable(env.redisUrl)) {
    await app.register(redisPlugin)
  } else if (env.isDev) {
    log.warn('Redis unavailable — pub/sub disabled')
  } else {
    throw new Error(`Redis unreachable: ${env.redisUrl}`)
  }

  // ── Phase 2: MongoDB ──────────────────────────────────────────────────────
  if (await isMongoReachable(env.mongoUri)) {
    await app.register(mongoPlugin)
  } else if (env.isDev) {
    log.warn('MongoDB unavailable — some features disabled')
  } else {
    throw new Error(`MongoDB unreachable: ${env.mongoUri}`)
  }

  // ── Phase 4: WebSocket + Game Routes ─────────────────────────────────────
  await app.register(websocketPlugin)
  await app.register(gameRoutes)

  // ── Phase 4.5: Swagger Documentation ──────────────────────────────────────
  await app.register(swaggerPlugin)

  // ── Phase 5: UDP ──────────────────────────────────────────────────────────
  await app.register(udpPlugin)

  // ── Phase 5.5: n→n instances ─────────────────────────────────────────────
  // Registry of embedded iframes + their SSE streams, and the single router
  // that sends game packets via UDP (physical totem) or SSE (iframe).
  // With Redis the registry and the iframe packets are shared by every
  // backend process (several replicas, restarts without dropping players);
  // without it (dev) everything stays in this process.
  const hub = new InstanceHub()
  const limits = {
    graceMs:     env.instanceGraceMs,
    maxPerIp:    env.maxInstancesPerIp,
    maxPerTotem: env.maxInstancesPerTotem,
  }
  const registry = app.redisPublisher
    ? createRedisInstanceRegistry({ redis: app.redisPublisher, ...limits, onClosed: (t, i) => hub.closeInstance(t, i) })
    : createInstanceRegistry(limits)
  registry.start?.()
  if (app.redisSubscriber) await hub.listen(app.redisSubscriber)
  app.decorate('instances', registry)
  app.decorate('instanceHub', hub)
  app.decorate('gameOutput', new GameOutput({
    udpSend: app.udpSend,
    hub,
    publish: app.redisPublisher ? (channel, msg) => app.redisPublisher.publish(channel, msg) : null,
  }))
  app.addHook('onClose', async () => { registry.stop?.(); hub.close() })

  // ── Phase 6: Session + Totem REST API + Embed ──────────────────────────────
  await app.register(usersRoutes)
  await app.register(settingsRoutes)
  await app.register(sessionRoutes)
  await app.register(totemRoutes)
  await app.register(operatorRoutes)
  await app.register(embedRoutes)
  await app.register(agentRoutes)

  // Start UDP dispatcher after all plugins are ready.
  // onReady fires after app.listen() completes — all decorators are available.
  app.addHook('onReady', async () => {
    if (!app.redisSubscriber) {
      log.warn('Redis unavailable — UDP dispatcher not started')
      return
    }
    const dispatcher = new UdpDispatcher(app)
    await dispatcher.start()
    // Expose dispatcher so GameHandler.onConnect() can call registerSession()
    app.decorate('udpDispatcher', dispatcher)
    log.info('UDP dispatcher ready')
  })

  return app
}
