# Controle por giroscópio (estilo Wii) — plano

Terceiro tipo de controle do Street Arcade, ao lado do `arcade` (8 botões) e do `xbox` (totem Windows):
o **celular vira o Wii Remote**. Roda no próprio site (`play.html`), sem agente e sem Windows. Primeiro
consumidor: um ping-pong estilo Wii Sports (fase 2, plano à parte depois que o controle estiver de pé).

Base de conhecimento: `gyro-cursor-demo/` (ponteiro por `DeviceOrientationEvent`, calibração, suavização,
HTTPS obrigatório). Aqui o ponteiro vira **raquete** e entra a detecção de **batida** (aceleração).

## 1. Experiência

1. Jogador escaneia o QR → fila → sessão (fluxo de hoje, sem mudança).
2. `play.html` vê `controller: 'motion'` e mostra a tela "Segure como um controle de Wii" com um botão
   **Começar** (o toque é obrigatório: iOS só libera os sensores depois de um gesto).
3. Calibração: "Aponte para a tela e toque em Centralizar" — a pose atual vira o zero. Botão **Centralizar**
   sempre visível (o `alpha` deriva em aparelhos sem bússola boa).
4. Em jogo: a inclinação move a raquete; um movimento rápido de braço é uma **batida**; o celular vibra
   quando o jogo manda `cue` (acerto, ponto) — o canal `cue` já existe.
5. Tela travada em pé e acordada (Wake Lock), tela cheia no primeiro toque (já feito em `fullscreen.js`).
   Um botão grande `A` serve de "sacar/confirmar".

## 2. Protocolo (celular → backend → jogo)

Mensagens novas, só aceitas em sessões `controller: 'motion'` (mesma ideia do `extended` do Xbox):

| `action` | Campos | Quando | Significado |
|----------|--------|--------|-------------|
| `aim` | `x`, `y` (−1…1), `r` (−1…1) | ~40/s, só se mudou | Ponteiro relativo à calibração: `x` = giro (yaw), `y` = tom (pitch), `r` = rolagem do pulso. Posição **absoluta**, não delta: pacote perdido não deixa a raquete errada |
| `swing` | `p` (0…1), `d` (−1…1) | evento, ≤ 4/s | Batida: `p` = força (pico de aceleração normalizado), `d` = lado (−1 revés … +1 forehand). Detectada **no celular** para não mandar 60 amostras/s de acelerômetro |
| `btn_A`, `btn_B` | `state` | evento | Botões de sempre (sacar, pausar) |

- Limites: `aim` 60/s com rajada de 90; `swing` 8/s; o resto igual ao token bucket de hoje.
- Validação em `src/lib/inputs.js` (`classifyMessage`): faixa, tipo e arredondamento a 2 casas, como já é feito
  com `stick`/`trig`. Fora disso → `invalid` (e o contador de 200 recusas em 10 s fecha o socket).
- Pacote ao jogo (UDP/SSE): `{ sid, pid, a:'aim', x, y, r, ts }` e `{ sid, pid, a:'swing', p, d, ts }`.
  `pid` truncado em 8 chars, como sempre.

## 3. Backend

- **Totem**: `controller` passa a aceitar `'motion'` (hoje `'arcade' | 'xbox'`). Totem web escolhe no
  formulário ("Controle: Botões / Giroscópio"); o jogo declara o que suporta em `games/<jogo>/config.schema.json`
  (campo novo `controllers: ['motion']`) e o painel só oferece o que o jogo aceita.
- **Sessão**: `_createReserved` copia `totem.controller` para `session.controller` (hoje só o `transport` é
  copiado). `game.handler` troca `extended: transport === 'agent'` por um `profile` (`arcade | xbox | motion`)
  derivado de `session.controller`/`transport`; `classifyMessage(raw, { profile })`.
- **Rotas**: `/api/sessions/:id` já devolve `controller`; nada novo. `/embed/.../events` já repassa qualquer `a`.
- **Skin**: o editor de "Controle" não se aplica ao `motion` (sem botões para posicionar) — o card do totem
  esconde o botão nesse caso.

## 4. Celular (`public/`)

- `motion-core.js` — **lógica pura, testável em Node**: calibração (zero + wrap angular ±180°), mapeamento
  ângulo→−1…1 (`HALF_RANGE_DEG`), filtro passa-baixa, detector de batida (pico de |a| acima de limiar +
  janela de 120 ms + debounce 250 ms, sinal de `d` pelo eixo do pulso).
- `motion-pad.js` — fia sensores ao WebSocket: `DeviceOrientationEvent` + `DeviceMotionEvent`,
  `requestPermission()` no iOS, Wake Lock, vibração por `cue`, throttle, liberar tudo no `blur`. Mesma
  assinatura `initMotionPad(onInput) → { destroy }` do gamepad e do xbox-pad.
- `play.html`/`session.js`: terceiro ramo ao lado de `initGamepad`/`initXboxPad`; `session.js` já espera
  o controle antes de mostrar a tela.
- Fallback sem sensor (desktop/permissão negada): mouse move `aim`, clique faz `swing` — serve para testar
  e para o e2e.
- HTTPS: já é o caso em produção (nginx/Traefik). Em dev local no celular, precisa do certificado
  self-signed (o `gyro-cursor-demo/certs` mostra como). Sem contexto seguro a tela avisa e oferece o fallback.

## 5. Testes

- **Unit**: `motion-core` com traços sintéticos (parado, tremor da mão → nenhuma batida, arco rápido → 1 batida,
  duas batidas coladas → debounce, wrap em 359°→1°); `classifyMessage` (faixas, perfil errado recusado).
- **e2e** (`tests/e2e/`): socket de um totem `motion` manda `aim`/`swing` → chegam no SSE do iframe como
  pacote compacto; socket de totem `arcade` mandando `aim` é recusado; limite de taxa.
- **UI** (Playwright, projeto mobile): tela "Começar" → fallback por mouse → `aim` sai no WebSocket.
- **Manual em aparelho real** (obrigatório, sensor não se testa em emulador): iPhone Safari e Android Chrome;
  anotar `HALF_RANGE_DEG`, limiar de batida e latência medida (alvo < 100 ms do braço ao jogo).

## 6. Fases

1. **Protocolo e backend** (`inputs.js`, perfil no handler, `controller: 'motion'`, testes unit/e2e).
2. **Celular** (`motion-core`, `motion-pad`, ramo no `session.js`, fallback mouse, UI test).
3. **Painel** (seletor de controle no totem, esconder "Controle" no motion, doc no `CLAUDE.md`).
4. **Página de teste do controle** (`/play/motion-test`: raquete e medidor de força na tela do próprio celular)
   para calibrar em aparelho real antes de existir o jogo.
5. **Fase 2 — Ping-pong** (plano à parte): `games/pingpong/` (canvas, mesa em perspectiva, física simples,
   1×1 com fila, Miis gerados pelo Higgsfield como sprites), `config.schema.json` com dificuldade e pontos.

## 7. Riscos

- **Latência**: celular → WS → Redis → SSE → navegador. Se passar de ~100 ms, a batida parece atrasada.
  Mitigações: `aim` sem confirmação, o jogo prevê a posição da raquete, e (se preciso) atalho direto
  WS→SSE no mesmo processo sem passar pelo Redis.
- **Variação entre aparelhos**: acelerômetro e `alpha` mudam por marca; por isso calibração manual e
  limiar configurável em `gameConfig` do jogo.
- **iOS**: permissão por gesto, e "Movimento e orientação" desligado nas configurações do Safari bloqueia tudo —
  a tela explica o caminho.
- **Cheat**: a batida é detectada no celular, então um cliente modificado manda `swing` com `p=1` à vontade.
  Aceitável num arcade de evento; o jogo limita o efeito (cooldown, bola só reage se estiver ao alcance).
- **Cliente antigo em cache**: `play.html` novo precisa do `controller` da sessão; sessões antigas seguem `arcade`.

## 8. Decisões que assumi (diga se algum estiver errado)

- Detecção da batida no **celular**, não no jogo.
- Controle `motion` para **totens web (iframe)** primeiro; totem físico UDP funciona com o mesmo pacote, mas
  não está no escopo.
- Sem editor visual para o `motion` nesta fase.
- Um celular = uma raquete (sem sensor de duas mãos).
