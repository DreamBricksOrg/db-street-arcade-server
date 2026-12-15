# Ping-pong estilo Wii Sports — plano

Jogo do `/embed` que consome o controle por giroscópio (`controller: 'motion'`, ver
`2026-12-15-controle-giroscopio-design.md`). Pasta: `games/pingpong/` (`public/` + `config.schema.json`).
Sem ponte de totem físico na v1 (só iframe/`/embed`, como nave, tetris e breakout).

## 1. Jogo
- **1×1, fila do totem.** `maxPlayers: 2`. Com 1 jogador, a vaga vazia é uma IA fraca até o 2º entrar.
- **Partida:** melhor de 11 pontos, diferença de 2 (valores no `config.schema.json`).
- **Visão:** mesa em perspectiva 2.5D no canvas (câmera atrás do jogador local, o oponente do outro lado).
  Cada jogador é uma cena: mesa, rede, raquete, bola, Mii.
- **Controle (revisto: igual ao Wii):** o boneco **corre sozinho** até onde a bola vai cruzar o plano de
  batida (`core.track`, o mesmo da IA). O celular só manda a **batida** (`swing {p, d}`; o `aim` é ignorado):
  `d` (lado do golpe, em x de tela — os dois jogadores olham a mesma tela) escolhe para onde a bola vai, `p`
  a velocidade/profundidade e o **timing** desvia: cedo puxa para a esquerda, tarde empurra para a direita;
  no tempo certo ("Perfeito!") vai onde o golpe mandou e mais rápida. Janela: 240 ms antes a 200 ms depois do
  instante perfeito (60 ms depois do plano, por causa da latência celular → SSE). Golpe fora da janela com a
  bola perto (< 0,6 s) = furo, e não tenta de novo nesta bola (evita sacudir o celular sem parar).
- **Saque:** quem saca toca A (`btn_A`) para lançar a bola e bate com a batida. B = "reiniciar mira" no jogo
  (o celular já tem Centralizar).
- **Fim da partida:** `POST end-session {pid, score}` para cada jogador (score = pontos feitos ×10 + bônus
  de vitória); o perdedor encerra, o vencedor também (partida acabou); a fila anda.

## 2. Contrato com a plataforma (já existe, nada novo no backend)
- `events` (SSE): `player_join {pid, nm}`, `aim`, `swing`, `btn_A`, `player_leave`.
- `config` → `gameConfig`; `queue-state`, `ranking` para HUD; `cue` para vibrar o celular (acerto, ponto, saque).
- `config.schema.json`: `"controllers": ["motion"]` (só giroscópio) + campos: pontos para vencer,
  dificuldade da IA, velocidade da bola, `lobbyWaitMs`.
- Totem criado no painel com o jogo `pingpong`; o campo "Controle" aparece sozinho e deve ficar em Giroscópio.

## 3. Arquitetura do jogo (`games/pingpong/public/`)
- `core.js` — **lógica pura, testada em `tests/unit`**: física da bola (gravidade, quique, rede, arco),
  janela de batida (tempo × distância da raquete à bola), pontuação/saque/placar, IA. Sem DOM.
- `render.js` — canvas: projeção em perspectiva, sprites, sombras, animação do Mii (swing por frames).
- `game.js` — SSE, laço de 60 fps, estados (lobby → saque → rali → ponto → fim), chamadas ao backend.
- `assets/` — sprites gerados (seção 4), PNG pequenos; **nada de fontes** (regra do repositório).

## 4. Arte com o Higgsfield (decisão do usuário)
- **Quem faz:** script de uso único `scripts/gen-pingpong-art.py` (Python, `higgsfield_client`, `HF_KEY`
  do ambiente; a chave nunca é lida nem impressa). Os PNG gerados entram no repositório; o script não é
  parte do runtime.
- **O que gerar** (estilo "Wii Sports": Mii de corpo inteiro, cabeça grande, cores chapadas, fundo liso):
  1. 4 Miis (poses: pronto, forehand, backhand, comemorando) × 2 personagens = 8 imagens.
  2. Fundo: quadra/estádio em estilo Wii (iluminação plana, cores saturadas).
  3. Mesa de ping-pong e raquete (vistas de topo e perspectiva).
  4. Ícone de bola e logo/título do jogo.
- **Limites já vistos:** o teste anterior (`soul/v2/standard`) saiu "brinquedo de plástico", não Mii plano —
  precisa de prompt mais rígido ("flat shading, cel-shaded, no gloss, Nintendo Mii style, white
  background") e remoção de fundo (`remove_background` do Higgsfield) para virar sprite.
- **Custo:** a conta é free com **2 créditos**. 8+ imagens exigem créditos. **Antes de gerar em lote:
  estimar o custo (`estimate_image_cost`) e pedir ao usuário para recarregar/aprovar.** Plano B sem
  crédito: Miis e mesa desenhados em canvas/SVG (formas simples), trocando por sprites depois.
- Sprites com direitos: o conteúdo é gerado, sem copiar personagens da Nintendo; evitar "Mii" no nome
  do arquivo/jogo (usar "avatar").

## 5. Testes
- Unit (`core.js`): quique e rede, janela de batida, saque alternado a cada 2 pontos, vitória por 2,
  IA nunca bate com força acima do limite.
- E2E (`tests/e2e/pingpong.e2e.mjs`): totem `pingpong` + `controller: motion`, 2 celulares simulados mandando
  `aim`/`swing` pelo WS; confere `end-session` e que a fila anda.
- UI (Playwright): `/embed/:totem` carrega, canvas desenha, placar sobe com batidas simuladas.

## 6. Fases
1. **Cena sem arte** (formas): `core.js` + testes, render em canvas, jogo contra a IA no mouse
   (fallback do controle), sem backend.
2. **Plataforma:** SSE, join/leave, 2 jogadores, `end-session`, `cue`, `config.schema.json`, e2e.
3. **Arte Higgsfield:** estimar custo → aprovação → gerar → remover fundo → integrar sprites.
4. **Polimento:** sons (WebAudio do overlay), HUD (`queue-state`/`ranking`), dificuldade, teste em aparelho
   real e ajuste do limiar de batida.

## 7. Riscos
- **Latência:** WS → Redis → SSE soma ~50–100 ms; a janela de batida precisa ser generosa (≥150 ms) e a
  raquete usar a posição mais recente, não a do instante exato da batida.
- **Sensor:** Android dá `acceleration` limpa, iOS só com a permissão; a calibração do ponteiro deriva com o
  tempo (botão Centralizar já existe; avaliar auto-centro em saque).
- **Arte:** custo e estilo (seção 4); por isso a fase 1 não depende dela.
- **Aparelho real:** nenhum limiar foi testado fora do navegador; `/play/motion-test` serve para isso antes.

## 8. Decisões que assumi (diga se alguma está errada)
- 1×1 com fila, sem duplas, sem ponte física, v1 só `/embed`.
- Arte gerada por script de uso único, PNG no repositório.
- Começar pela fase 1 (sem arte) para não travar nos créditos do Higgsfield.
