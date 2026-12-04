// games/snake/public/game.js
// Snake multiplayer para o Street Arcade: cada celular é uma cobra. Mesmo visual dos
// outros jogos (fundo preto, placar desenhado no próprio canvas, faixa de recordes).
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const W = 800, H = 660, FIELD_H = 600; // campo 800×600 + faixa de placar embaixo
const ORANGE = '#ff5722';
const GRID_SIZE = 20;
const TILE_COUNT_X = W / GRID_SIZE;
const TILE_COUNT_Y = FIELD_H / GRID_SIZE;
let scale = 1;

function resize() {
  const px = Math.min(2560, Math.max(800, Math.round(canvas.clientWidth * (window.devicePixelRatio || 1))));
  canvas.width = px;
  canvas.height = Math.round(px * H / W);
  scale = px / W;
}
new ResizeObserver(resize).observe(canvas);

// ── Config do jogo (defaults; sobrescrita pelo .env do server via /config) ──
const CFG = {
  gameSpeed: 5,       // movimentos da cobra por segundo
  pointsPerFood: 10,  // pontos por comida
  boostMoves: 3,      // movimentos por frame segurando B
};

const PALETTE = [ORANGE, '#4ee1ff', '#7dff7a', '#ffd23f', '#ff7ad9', '#b79cff'];
let colorIndex = 0;

let players = {};
// player format: { pid, color, path: [{x,y}], dir: {x,y}, pendingDir: {x,y}, score, alive, boosting }

let hiScore = 0;       // melhor pontuação do totem (ranking)
let lastScore = null;  // pontos de quem morreu por último
let t = 0;
// Anonymous animal names from player_join (nm), keyed by the 8-char pid.
const names = {};
let food = spawnFood();

// ── Lógica Central do Jogo ──────────────────────────────────────────────────
function spawnFood() {
  return {
    x: Math.floor(Math.random() * TILE_COUNT_X),
    y: Math.floor(Math.random() * TILE_COUNT_Y)
  };
}

function processPlayerMove(p, pid, pids) {
  if (!p.alive) return;

  // Atualiza a direção real para a direção pendente lida do gamepad
  p.dir = { ...p.pendingDir };

  const head = p.path[0];
  const newHead = { x: head.x + p.dir.x, y: head.y + p.dir.y };

  p.path.unshift(newHead); // Adiciona a nova cabeça

  // Checa se comeu a comida
  if (newHead.x === food.x && newHead.y === food.y) {
    p.score += CFG.pointsPerFood;
    if (p.score > hiScore) hiScore = p.score;
    // som no celular do jogador (só no /embed; a ponte do totem físico ignora)
    fetch('cue', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cue: 'eat', pid }),
    }).catch(() => {});
    food = spawnFood();
  } else {
    p.path.pop(); // Remove rastro se não comeu
  }

  // Checar colisões para a nova cabeça
  // Colisão Parede
  if (newHead.x < 0 || newHead.x >= TILE_COUNT_X || newHead.y < 0 || newHead.y >= TILE_COUNT_Y) {
    die(p); return;
  }

  // Colisão com OUTROS e SI MESMO
  for (let targetPid of pids) {
    let target = players[targetPid];
    if (!target.alive) continue;

    for (let i = 0; i < target.path.length; i++) {
      if (targetPid === pid && i === 0) continue; // ignora a propria cabeca

      let segment = target.path[i];
      if (newHead.x === segment.x && newHead.y === segment.y) {
        die(p);
        return;
      }
    }
  }
}

function updateGame() {
  let pids = Object.keys(players);

  for (let pid of pids) {
    let p = players[pid];
    if (!p.alive) continue;

    const moves = p.boosting ? CFG.boostMoves : 1;
    for (let i = 0; i < moves; i++) {
      processPlayerMove(p, pid, pids);
      if (!p.alive) break; // se morrer no meio do boost, interrompe
    }
  }
}

function die(player) {
  player.alive = false;
  player.path = [];
  lastScore = player.score;

  // Notifica o backend via proxy do server.js — encerra a sessão ativa do totem
  fetch('end-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pid: player.pid, score: player.score }),
  }).catch(() => {});
}

// ── Melhor pontuação do totem (backend: /ranking, mesmo formato no embed e na ponte) ──
function loadBest() {
  fetch('ranking', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : []))
    .then(rows => { if (rows[0]) hiScore = Math.max(hiScore, rows[0].score); })
    .catch(() => {});
}
loadBest();
setInterval(loadBest, 15000);

// ── Desenho ─────────────────────────────────────────────────────────────────
const mono = (w, size) => `${w} ${size}px "IBM Plex Mono", monospace`;
const glow = (color, blur) => { ctx.shadowColor = color; ctx.shadowBlur = blur * scale; };

function draw() {
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  // Comida
  ctx.fillStyle = '#ff4d4d';
  glow('#ff4d4d', 10);
  ctx.beginPath();
  const radius = GRID_SIZE / 2;
  ctx.arc(food.x * GRID_SIZE + radius, food.y * GRID_SIZE + radius, radius - 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Cobras
  const list = Object.values(players);
  list.forEach(p => {
    if (!p.alive) return;

    // Efeito incandescente (Glow) se estiver dando boost
    if (p.boosting) {
      glow(p.color, 15);
      ctx.fillStyle = '#ffffff';
    } else {
      ctx.shadowBlur = 0;
      ctx.fillStyle = p.color;
    }

    p.path.forEach((part, index) => {
      // Cabeça mais cheia, corpo ligeiramente menor
      const margin = index === 0 ? 0 : 2;
      ctx.fillRect(
        part.x * GRID_SIZE + margin,
        part.y * GRID_SIZE + margin,
        GRID_SIZE - margin * 2,
        GRID_SIZE - margin * 2
      );
    });

    ctx.shadowBlur = 0; // não afeta as outras cobras
  });

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (!list.length) {
    ctx.fillStyle = ORANGE; ctx.font = mono(600, 56);
    ctx.fillText('SNAKE', W / 2, FIELD_H / 2 - 30);
    if (Math.floor(t * 1.5) % 2 === 0) { ctx.fillStyle = '#fff'; ctx.font = mono(600, 18); ctx.fillText('ESCANEIE O QR CODE PARA JOGAR', W / 2, FIELD_H / 2 + 30); }
  }

  // Faixa de baixo: placar de cada jogador, melhor e última pontuação
  ctx.strokeStyle = 'rgba(255,87,34,0.25)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, FIELD_H); ctx.lineTo(W, FIELD_H); ctx.stroke();

  const ranked = [...list].sort((a, b) => b.score - a.score);
  const slot = W / Math.max(1, Math.min(ranked.length, 6));
  ctx.font = mono(600, 12); ctx.textAlign = 'left';
  ranked.slice(0, 6).forEach((p, i) => {
    ctx.globalAlpha = p.alive ? 1 : 0.4;
    ctx.fillStyle = p.color;
    ctx.fillRect(i * slot + 14, FIELD_H + 12, 8, 8);
    ctx.fillText((names[p.pid] ?? p.pid.slice(0, 6)).slice(0, 14), i * slot + 28, FIELD_H + 16);
    ctx.fillStyle = '#fff'; ctx.fillText(String(p.score), i * slot + 28 + Math.min(14, (names[p.pid] ?? p.pid.slice(0, 6)).length) * 7.4 + 8, FIELD_H + 16);
    ctx.globalAlpha = 1;
  });

  ctx.font = mono(500, 12);
  const s5 = (v) => (v === null ? '—' : String(Math.floor(v)).padStart(5, '0'));
  ctx.fillStyle = 'rgba(255,87,34,0.85)'; ctx.fillText('MELHOR PONTUAÇÃO', 14, H - 14);
  ctx.fillStyle = '#fff'; ctx.fillText(s5(hiScore), 158, H - 14);
  ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(s5(lastScore), W - 14, H - 14);
  ctx.fillStyle = 'rgba(255,87,34,0.85)'; ctx.fillText('ÚLTIMA PONTUAÇÃO', W - 66, H - 14);
}

// ── Inicializar Novo Jogador ────────────────────────────────────────────────
function addPlayer(pid) {
  const color = PALETTE[colorIndex % PALETTE.length];
  colorIndex++;

  players[pid] = {
    pid, color,
    score: 0,
    alive: true,
    boosting: false,
    // Spawn seguro no centro com variação
    path: [{
      x: Math.floor(TILE_COUNT_X / 2) + (Math.random() * 4 - 2 | 0),
      y: Math.floor(TILE_COUNT_Y / 2) + (Math.random() * 4 - 2 | 0)
    }],
    dir: { x: 1, y: 0 },
    pendingDir: { x: 1, y: 0 }
  };
}

// ── SSE: Receber eventos UDP via Node.js Server ──────────────────────────────
const evtSource = new EventSource('events');

evtSource.onmessage = function (event) {
  try {
    const data = JSON.parse(event.data);
    if (data.type === 'connected' || data.type === 'init') return;

    // Jogadores entram e saem individualmente — nunca há reset de board.
    if (data.type === 'player_join') {
      if (data.nm) names[data.pid] = data.nm;
      return;
    }

    if (data.type === 'player_leave') {
      delete players[data.pid];
      return;
    }

    // Formato Street Arcade: { sid, pid, a: "dpad_up", s: 1 }
    const { pid, a: action, s: state } = data;

    if (!players[pid] && state === 1) {
      addPlayer(pid);
    }

    const p = players[pid];
    if (!p) return;

    if (!p.alive) return;

    // Atualiza estado de boost
    if (action === 'btn_B') p.boosting = (state === 1);

    // Apenas atuar em press (state 1) para direção
    if (state === 1) {
      // Trada as direções evitando curva 180 (voltar pra trás)
      if (action === 'dpad_up'    && p.dir.y !== 1)  p.pendingDir = { x: 0, y: -1 };
      if (action === 'dpad_down'  && p.dir.y !== -1) p.pendingDir = { x: 0, y: 1 };
      if (action === 'dpad_left'  && p.dir.x !== 1)  p.pendingDir = { x: -1, y: 0 };
      if (action === 'dpad_right' && p.dir.x !== -1) p.pendingDir = { x: 1, y: 0 };
    }

  } catch (e) {
    console.warn('Erro ao parsear mensagem SSE', e);
  }
};

// ── Boot: carrega config do server e inicia o loop ───────────────────────────
let loopTimer = null;

function startLoop() {
  clearInterval(loopTimer);
  loopTimer = setInterval(updateGame, 1000 / CFG.gameSpeed);
}

let last = performance.now();
function frame(now) {
  t += Math.min(0.05, (now - last) / 1000);
  last = now;
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

fetch('config')
  .then(r => r.json())
  .then(cfg => { Object.assign(CFG, cfg); startLoop(); })
  .catch(() => {
    console.warn('[config] usando defaults (/config indisponível)');
    startLoop();
  });
