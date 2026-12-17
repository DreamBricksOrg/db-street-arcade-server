// public/session.js
// TASK-C9.2 — Sessão JS
//
// Responsibilities:
//   1. Read sessionId from URL: /play/<sessionId>
//   2. Generate or restore playerId (player-store.js: survives refresh and tab close)
//   3. Validate session via GET /api/sessions/:id
//   4. Manage visual states: loading → error | playing
//   5. Build WebSocket URL and hand off to ArcadeWsClient (C9.1)
//   6. Wire gamepad inputs to WebSocket send (C9.3)

import { ArcadeWsClient } from '/websocket-client.js'
import { initGamepad }    from '/gamepad.js'
import { initXboxPad }    from '/xbox-pad.js'
import { initMotionPad }  from '/motion-pad.js'
import { applySkin }      from '/pad-skin.js'
import { getPlayer, setPlayer } from '/player-store.js'
import { createAudio }          from '/audio/engine.js'
import { profileFor }           from '/audio/profiles.js'

// ── DOM refs ─────────────────────────────────────────────────────────────────
const $loading    = document.getElementById('loading')
const $error      = document.getElementById('error-screen')
const $errorMsg   = document.getElementById('error-msg')
const $errorTitle = document.getElementById('error-title')
const $errorActs  = document.getElementById('error-actions')
const $play       = document.getElementById('play-screen')
const $sidLabel   = document.getElementById('sid-label')
const $conn       = document.getElementById('conn')
const $sound      = document.getElementById('sound-btn')
const $gate       = document.getElementById('sound-gate')

// ── Extract sessionId from URL ────────────────────────────────────────────────
const sessionId = location.pathname.split('/play/')[1]?.trim()

if (!sessionId) {
  showError('URL inválida — sessionId não encontrado.')
} else {
  boot(sessionId)
}

// ── Boot sequence ─────────────────────────────────────────────────────────────

async function boot(sid) {
  // 1. Validate session
  let session
  try {
    const res = await fetch(`/api/sessions/${sid}`)
    if (res.status === 404) return showError('Sessão não encontrada ou expirada.')
    if (!res.ok)            return showError(`Erro do servidor: ${res.status}`)
    session = await res.json()
  } catch (err) {
    return showError(`Falha de rede: ${err.message}`)
  }

  // Where "Jogar novamente" goes: the same totem AND the same iframe instance.
  const replayUrl = session.totemId
    ? `/play/totem?id=${session.totemId}` +
      (session.instanceId && session.instanceId !== 'default'
        ? `&instance=${encodeURIComponent(session.instanceId)}` : '')
    : null

  if (session.status === 'finished') {
    return showEnded(replayUrl)
  }

  // 2. Generate or restore playerId (C9.2: persists across refreshes)
  const storageKey = `sa_player_${sid}`
  let playerId = getPlayer(storageKey)
  if (!playerId) {
    playerId = 'p_' + crypto.randomUUID().slice(0, 8)
    setPlayer(storageKey, playerId)
  }

  // 3. Update page metadata
  // Anonymous nickname ("Capivara Veloz") matches the name shown on the game screen
  document.title           = `Street Arcade — ${session.nickname || sid.slice(0, 8)}`
  $sidLabel.textContent    = session.nickname || sid.slice(0, 8) + '…'
  if (session.nickname) $sidLabel.classList.add('is-nick')

  // 3b. Visual personalizado do controle (opcional; falha = visual padrão)
  let skin = null
  if (session.totemId) {
    try {
      const r = await fetch(`/api/totems/${session.totemId}/pad-skin`)
      if (r.ok) skin = (await r.json()).skin
    } catch { /* sem skin */ }
  }
  if (session.controller !== 'xbox' && session.controller !== 'motion') applySkin(skin)

  // 4. Transition to play screen
  $loading.style.display = 'none'
  $play.style.display    = 'flex'

  // 4b. Som no celular: música do jogo em loop + efeitos que o jogo dispara (cues).
  // O navegador só libera o áudio com um toque real (click). Tentamos já ao conectar
  // (funciona onde o site já foi liberado) e, se o som não subir, um aviso de tela
  // cheia pede UM toque — o controle não serve, pois cancela os eventos de toque.
  const profile = profileFor(session.game)
  const audio = createAudio(profile)
  audio.startMusic()
  audio.unlock()
  paintSound(audio.muted)
  $sound.hidden = !profile.music   // jogo sem trilha (Giro): sem botão de som nem aviso
  const gateTimer = setInterval(() => { if (audio.running) { $gate.hidden = true; clearInterval(gateTimer) } }, 300)
  setTimeout(() => { if (profile.music && !audio.running && !audio.muted) $gate.hidden = false }, 500)
  $gate.addEventListener('click', () => { audio.unlock(); $gate.hidden = true })
  $sound.addEventListener('click', () => {
    audio.unlock()
    audio.setMuted(!audio.muted)
    paintSound(audio.muted)
  })

  // 5. Build WebSocket URL
  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const wsUrl   = `${wsProto}//${location.host}/ws/game?sessionId=${sid}&playerId=${playerId}`

  // 6. Create WS client (C9.1)
  const ws = new ArcadeWsClient(wsUrl, {
    onOpen() {
      setConnected(true)
    },
    onClose(code) {
      setConnected(false)
      if (code === 1008) finish() // policy violation — session ended
    },
    onError() {
      setConnected(false)
    },
    onMessage(data) {
      if (data.type === 'event') handleServerEvent(data)
    },
  })

  // 7. Init gamepad and wire inputs to WS (C9.3)
  // Totem Windows: controle de Xbox completo no lugar do de 8 botões.
  const xbox = session.controller === 'xbox'
  const motion = session.controller === 'motion'
  if (xbox || motion) document.getElementById('gamepad').hidden = true
  const send = (input) => ws.send(input)
  const gp = xbox ? initXboxPad(send) : motion ? initMotionPad(send, { buttons: session.game === 'pointer' }) : initGamepad(send)
  if (xbox) applySkin(skin, 'xbox')   // depois do init: é ele que cria os botões


  function destroyAll() {
    ws.destroy()
    gp.destroy()
  }

  // Fim da sessão (pelo fechamento do WS ou pelo evento, o que chegar primeiro).
  let finished = false
  function finish() {
    if (finished) return
    finished = true
    clearInterval(gateTimer)
    $gate.hidden = true
    audio.cue('over')
    audio.stopMusic()
    audio.stop()
    destroyAll()
    showEnded(replayUrl)
  }

  function handleServerEvent(data) {
    const ev = data?.data
    if (ev?.event === 'session_ended') finish()
    else if (ev?.event === 'cue') { audio.cue(ev.cue); if (motion) navigator.vibrate?.(30) }   // acerto/ponto: o celular treme
  }
}

// ── Visual state helpers ──────────────────────────────────────────────────────

function paintSound(muted) {
  $sound.textContent = muted ? '🔇' : '🔊'
  $sound.setAttribute('aria-label', muted ? 'Ligar o som' : 'Desligar o som')
}

function setConnected(connected) {
  $conn.className   = 'db-badge ' + (connected ? 'db-badge--success' : 'db-badge--warning')
  $conn.textContent = connected ? 'Conectado' : 'Reconectando…'
}

function showError(msg, title = 'Não deu para conectar') {
  $loading.style.display = 'none'
  $play.style.display    = 'none'
  $error.style.display   = 'flex'
  $errorMsg.textContent  = msg
  if ($errorTitle) $errorTitle.textContent = title
}

// "Game over" screen: session ended (death, kick or timeout). Offers a way
// back to the totem entry page, where the player joins the END of the queue.
function showEnded(replayUrl) {
  showError('Valeu por jogar! Quer outra rodada? Você entra no fim da fila.', 'Fim de jogo')
  if (!replayUrl || !$errorActs) return
  if (document.getElementById('play-again-btn')) return

  const btn = document.createElement('a')
  btn.id = 'play-again-btn'
  btn.className = 'db-btn db-btn--primary db-btn--lg db-btn--block'
  btn.href = replayUrl
  btn.textContent = 'Jogar novamente'
  $errorActs.appendChild(btn)
}
