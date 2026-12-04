# Street Arcade — Agente Windows: celular vira controle de Xbox em qualquer jogo

Data: 2026-12-04 · Status: proposta para aprovação · Parte 2 do projeto (parte 1: jogos próprios + n→n)

## 1. Objetivo

Hoje cada jogo do Street Arcade foi escrito por nós e conversa com o backend (UDP na ponte, SSE no iframe). Queremos que **qualquer jogo de Windows que aceite controle de Xbox** possa ser jogado pelo celular, **com a mesma fila e a mesma regra de totem**:

- o jogador escaneia o QR, entra na fila, é chamado, abre o gamepad no celular e joga;
- o gamepad é um **controle de Xbox completo** (D-pad, A/B/X/Y, LB/RB, LT/RT, dois sticks analógicos, L3/R3, Start, Back);
- um programa instalado no PC do jogo **cria o totem no painel sozinho** quando sobe, e emula um controle de Xbox por jogador usando o driver ViGEmBus.

### Decisões já tomadas

| Tema | Decisão |
|---|---|
| Linguagem do agente | C# (.NET 8), pela compatibilidade com a biblioteca oficial do ViGEm (`Nefarius.ViGEm.Client`) |
| Controle | Todos os botões e eixos do Xbox 360 |
| Jogadores por PC | 1 a 4 (limite do XInput). Um PC = um totem |
| Quem abre o jogo | O operador, manualmente. O agente só entrega controles |
| Distribuição | `.exe` portátil (sem instalador). O driver ViGEmBus é pré-requisito, instalado uma vez |

### Fora de escopo (por enquanto)

Abrir ou fechar o jogo pelo agente, vários totens num mesmo PC, DualShock 4, vibração (rumble) de volta para o celular, atualização automática do agente, ranking (não há como saber a pontuação de um jogo qualquer).

## 2. O que NetInput e NetJoy nos ensinam (e o que não servem)

Os dois leem controles reais, mandam o **estado bruto** por UDP/TCP na rede local, e do outro lado criam um controle virtual (ViGEmBus) que repete esse estado. Reaproveitamos a ideia: **um controle virtual por jogador, atualizado com o estado completo de botões, sticks e gatilhos**.

Não reaproveitamos a rede deles: é LAN direta, sem autenticação, sem fila, sem NAT e sem noção de "sessão". Aqui o caminho é celular → backend → agente.

**Risco do driver:** o ViGEmBus foi **arquivado em 02/11/2023 e está aposentado** (existe um aviso de fim de vida do autor). O instalador assinado para Windows 10/11 continua funcionando, mas não recebe correções. Ver §10.

## 3. Arquitetura

```
                                            Backend (AWS)
 Celular (gamepad "xbox")                  ┌──────────────────────────────────────┐
 ┌──────────────────────┐   WS /ws/game    │ GameHandler: valida, limita taxa     │
 │ sticks, gatilhos,    │ ───────────────► │   → Redis game:input:{sid}           │
 │ botões, D-pad        │                  │ UdpDispatcher → GameOutput.send()    │
 └──────────────────────┘                  │   ├─ totem físico  → UDP             │
                                           │   ├─ iframe        → SSE do iframe   │
                                           │   └─ totem "agente"→ SSE do agente ★ │
                                           └───────────────┬──────────────────────┘
                                                           │  SSE (conexão aberta
                                                           │  PELO AGENTE, de saída)
                                           ┌───────────────▼──────────────────────┐
                                           │ PC do jogo (Windows)                 │
                                           │  Agente C#: SSE → PadManager → ViGEm │
                                           │  Janela do QR · ícone na bandeja     │
                                           │  Jogo (aberto à mão) lê o XInput     │
                                           └──────────────────────────────────────┘
```

**Por que o agente se conecta ao backend (e não o contrário):** o totem físico recebe UDP porque o servidor alcança o IP dele. PC de evento fica atrás de NAT ou de rede de terceiros. Com uma conexão SSE **de saída**, o agente funciona em qualquer rede, sem abrir porta, e reaproveita o caminho que o iframe já usa (`InstanceHub` + canal Redis `inst:out:*`, que já funciona com vários processos).

A **fila e as sessões não mudam**: `TotemQueueService` continua dono do ciclo fila → sessão → vaga, com `maxPlayers` = número de controles virtuais.

## 4. Backend

### 4.1 Totem do tipo "agente"

Campos novos em `totems` (todos opcionais; totens existentes não mudam):

```js
{
  agent: {                       // presente = totem criado por um agente
    machineId: String,           // identifica o PC (não muda entre reinícios)
    version: String,             // versão do agente
    registeredAt: Date,
    lastSeenAt: Date | null,
  } | null,
  controller: 'arcade' | 'xbox', // layout do gamepad no celular ('arcade' = 8 botões atuais)
}
```

- Totem de agente tem `controller: 'xbox'`, `game: null`, `ip: null`. A regra "ao menos `game` ou `ip`" em `totem.service.js` passa a aceitar também `agent`.
- `maxPlayers` 1–4 para agente (validação específica; o limite geral continua 8).
- A **chave do totem** (`gameKey`, já existente) é a credencial do agente (`X-Totem-Key`). Gerar nova chave no painel derruba o agente na hora, como já acontece com jogos.
- Sessões ganham `transport: 'agent'` (copiado do totem ao criar a sessão em `totemQueue.service.js`).

### 4.2 Cadastro do agente (o programa "sobe o totem")

1. O **administrador** gera um **token de cadastro** no painel (uso único, vale 24 h): `POST /api/agents/tokens` (👑). Guardado com hash.
2. Na primeira execução o agente pede: URL do backend, token e nome do ponto. Chama:
   `POST /api/agents/register { token, machineId, name, maxPlayers }`
   → cria o totem e devolve `{ totemId, key }`. O agente grava isso em `%APPDATA%\StreetArcadeAgent\agent.json`.
3. Nas execuções seguintes **não precisa de token**: o agente faz `POST /api/agents/hello` com `X-Totem-Key`, que atualiza nome, versão e `maxPlayers` do totem (idempotente por `machineId`).
4. Se alguém apagar o totem no painel, o agente recebe 401 e mostra "totem removido: cadastre de novo".

Rotas novas:

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| POST | `/api/agents/tokens` | 👑 | Gera token de cadastro |
| GET | `/api/agents` | 🔒 | Lista agentes (online, versão, último contato) |
| POST | `/api/agents/register` | token | Cria o totem, devolve chave |
| GET | `/api/agent/events` | 🔑 | **SSE do agente** (pacotes do jogo) |
| POST | `/api/agent/hello` | 🔑 | Atualiza metadados |

### 4.3 Entrega dos pacotes (SSE do agente)

- `GET /api/agent/events` registra o stream no `InstanceHub` com a chave de instância `default` do totem (nenhum totem de agente tem UDP, então não há conflito).
- `GameOutput.send()` ganha um ramo: sessão com `transport: 'agent'` → publica em `inst:out:{totemId}:default` (mesmo mecanismo de iframe, vale para vários processos do backend).
- O agente recebe os mesmos pacotes de hoje: `player_join`, `player_leave`, inputs `{ sid, pid, a, s, ts }`, mais os **pacotes analógicos** da §5. Ao conectar recebe `{ type: 'hello', totemId, maxPlayers, controller }`.

### 4.4 Online, offline e pausa

- A conexão SSE é o "batimento": chave Redis `agent:online:{totemId}` com TTL de 45 s, renovada a cada ping (o hub já manda ping a cada 15 s).
- **Agente offline** → `join` responde `423` com a mensagem "O jogo está offline" (reaproveita o caminho de totem pausado); o painel mostra o totem offline.
- Offline por mais de **60 s** → o sweeper encerra as sessões vivas com `endReason: 'agent_offline'` e limpa a fila, para ninguém ficar esperando para sempre.
- Voltou → totem volta a aceitar entradas sozinho (não confundir com a pausa manual do operador, que continua separada).

### 4.5 Fim de sessão sem "morte"

Jogo qualquer não avisa quando o jogador morre. A sessão termina por: **tempo** (`sessionDurationMs`), **"Sair"** no celular, **remoção pelo operador** ou **agente offline**. O ranking não se aplica (sem pontuação). O painel esconde "Incorporar em um site" e ranking para totem de agente.

## 5. Protocolo de entrada (celular → agente)

Hoje: 8 ações digitais `pressed|released` (`src/lib/inputs.js`). Passa a ser:

**Digitais** (mesmo formato `{ action, state }`): `dpad_up|down|left|right`, `btn_A|B|X|Y`, e novos `btn_LB`, `btn_RB`, `btn_L3`, `btn_R3`, `btn_start`, `btn_back`.

**Analógicas** (novo):

| Mensagem do celular | Faixa | Pacote ao agente |
|---|---|---|
| `{ action: 'stick_L', x, y }` / `stick_R` | `x`,`y` em −1…1 (y positivo = para baixo na tela) | `{ sid, pid, a: 'stick_L', x, y, ts }` |
| `{ action: 'trig_L', value }` / `trig_R` | 0…1 | `{ sid, pid, a: 'trig_L', v, ts }` |

Regras de segurança (iguais às de hoje, aplicadas no `classifyMessage`):

- ações fora da lista são descartadas antes do Redis;
- números são validados (finito, dentro da faixa) e **arredondados a 2 casas**;
- **limite de taxa separado para analógicos**: 60/s sustentado, rajada de 90 (os digitais continuam em 30/s, rajada de 40). O celular já manda no máximo uma mensagem por quadro e só quando o valor muda;
- ação analógica só é aceita em totem com `controller: 'xbox'`.

## 6. Gamepad "xbox" no celular

`public/play.html` + `gamepad.js` ganham um segundo layout, escolhido pelo `controller` do totem (vem em `GET /api/sessions/:id`):

- **Paisagem** (tenta travar a orientação; sem suporte, mostra aviso "gire o celular").
- Esquerda: stick esquerdo (joystick virtual de toque, sempre ancorado) e D-pad abaixo. Direita: A/B/X/Y e stick direito abaixo. Topo: LB/LT à esquerda e RB/RT à direita. Centro: Back, Start.
- Multi-toque por `pointerId`, vibração curta ao tocar (já existe), zona morta de 8% no stick.
- LT/RT como botões de pressão analógica simulada: tocar manda 1, soltar manda 0 (sem sensor de força no celular), com opção de "meia pressão" por arrastar (fase posterior, se pedirem).
- O layout "arcade" de 8 botões continua para os totens atuais. A tela de espera, o som e as demais telas não mudam.

## 7. Agente Windows (`agent/`)

C# / .NET 8, **WinForms** (ícone na bandeja + uma janela pequena), publicado como executável único (`win-x64`, autocontido). WinForms em vez de WPF para o executável ficar menor.

```
agent/
  StreetArcade.Agent/            # o programa
    Program.cs                   # inicialização, instância única
    Config/AgentConfig.cs        # agent.json (backend, totemId, chave, nome)
    Net/BackendClient.cs         # register, hello, fila, QR
    Net/SseClient.cs             # conexão SSE com reconexão (1s→30s)
    Pads/IPadSink.cs             # interface: SetButton, SetAxis, SetTrigger, Reset
    Pads/ViGEmPadSink.cs         # implementação real (Nefarius.ViGEm.Client)
    Pads/PadManager.cs           # pid ↔ controle; mapeia ações; watchdog
    Pads/ActionMap.cs            # ação → botão/eixo do Xbox 360
    Ui/TrayApp.cs                # ícone, menu (log, sair, iniciar com o Windows)
    Ui/QrWindow.cs               # janela do QR sempre no topo
  StreetArcade.Agent.Tests/      # xUnit, usa um IPadSink falso
```

### 7.1 Controles virtuais

- Ao subir, o agente cria e conecta **`maxPlayers` controles Xbox 360 de uma vez** e os mantém conectados. Assim os índices do XInput (jogador 1…4) ficam estáveis e os jogos não perdem o controle quando alguém sai. Quando uma sessão começa, o jogador ganha o primeiro controle livre; quando termina, o controle volta ao neutro.
- Mapeamento (`ActionMap`): D-pad e A/B/X/Y/LB/RB/L3/R3/Start/Back → botões do Xbox 360; `stick_*` → eixos de 16 bits (`round(x·32767)`, com o Y invertido porque o celular conta para baixo); `trig_*` → byte 0–255.
- Os relatórios são enviados em lote (`SubmitReport`) uma vez por pacote recebido ou por quadro de 8 ms, o que for maior; não há loop de 1 ms.

### 7.2 Segurança de estado (nunca deixar botão preso)

- `player_leave`, sessão encerrada ou desconexão do celular → o controle volta ao neutro **na hora**.
- Perda da conexão SSE → **todos os controles vão ao neutro** imediatamente e o agente reconecta com backoff.
- Watchdog: um botão pressionado há mais de 10 s sem nenhum pacote do jogador é solto.
- Ao fechar o agente: neutraliza e desconecta os controles.

### 7.3 Janela do QR

O jogo ocupa a tela do PC, então o QR precisa ficar por cima: janela pequena sem borda, sempre no topo, num canto configurável, mostrando o QR permanente do totem (`/api/totems/:id/qr`), o texto "Jogue pelo celular", vagas livres ou tamanho da fila (`/api/totems/:id/queue`, com a chave) e o estado "offline/pausado". Atalho `Ctrl+Alt+Q` mostra/oculta; clicar passa para o jogo (janela transparente a cliques opcional).

### 7.4 Primeira execução e pré-requisito do driver

1. Se o ViGEmBus não estiver instalado, o agente mostra um aviso com o botão que abre a página do instalador assinado e **não tenta instalar sozinho** (o `.exe` é portátil e não pede administrador).
2. Sem `agent.json`: assistente pede URL, token, nome e número de controles (1–4).
3. Cadastra, conecta e já fica na bandeja. "Iniciar com o Windows" é uma chave `HKCU\...\Run` (sem administrador).

## 8. Painel

- Tela "Agentes Windows" (admin): gerar token, lista com nome, estado online/offline, versão, último contato, número de controles; copiar token com um clique; renovar a chave.
- Card do totem de agente: selo "PC", ponto verde/vermelho de online, QR do totem, fila, pausar, encerrar sessões — o que já existe. Sem "Incorporar", sem ranking.
- Atividade (`audit`): cadastro de agente, chave renovada, agente offline/online.

## 9. Testes

| Camada | O que cobre |
|---|---|
| Unit (Node) | `classifyMessage` com analógicos (faixa, NaN, ação analógica em totem arcade), arredondamento, limites de taxa separados |
| E2E (Node) | cadastro com token (uso único, expiração), `hello`, SSE do agente recebe `player_join`/inputs/`player_leave`, offline → `423`, volta → aceita, sweeper encerra sessões após 60 s offline, chave renovada derruba o SSE, agente sem chave → 401 |
| UI (Playwright) | layout "xbox": arrastar o stick manda `stick_L` com valores coerentes, gatilhos, multi-toque (stick + botão), totem arcade continua com 8 botões |
| C# (xUnit) | `ActionMap`, `PadManager` (atribuição de controle, neutralização no leave, na queda do SSE e no watchdog) com `IPadSink` falso; `SseClient` contra servidor de teste |
| Manual (checklist) | jogo real com XInput (ex.: um jogo de corrida/luta local) com 1 e 2 celulares; medição de latência (o pacote já traz `ts`: o agente registra p50/p95 de celular→agente) |

CI: um job novo `agent` em `windows-latest` roda `dotnet test` e publica o `.exe` como artefato; não precisa do driver (usa o sink falso).

## 10. Riscos e como tratamos

| Risco | Tratamento |
|---|---|
| ViGEmBus aposentado (sem correções, sem novas versões do Windows garantidas) | O agente isola o driver atrás de `IPadSink`; trocar de driver = trocar uma classe. Ler o aviso de fim de vida do autor e testar em Windows 10 e 11 na fase 0. Não sabemos de substituto equivalente com saída XInput: pesquisar na fase 0 |
| Jogos com anti-cheat recusam ou sinalizam controle virtual | Documentar; recomendar só jogos locais/offline. Fora do nosso controle |
| Steam Input mapeia o controle em dobro | Documentar: desligar o Steam Input para o jogo, ou "controlador Xbox" nativo |
| Latência (celular → AWS → PC) | Meta ≤ 80 ms ponta a ponta; medir na fase 0 e 3. Ruim para jogo de luta com janela de 1–2 quadros; ok para a maioria. Se for problema, backend perto do evento ou rede local direta (fora de escopo agora) |
| Rede do PC instável | Reconexão com backoff, neutralização imediata, offline → totem fecha entradas |
| SmartScreen/antivírus reclamam do `.exe` sem assinatura | Assinar com certificado de código quando houver; até lá, documentar a exceção |
| Wi-Fi/dados do celular caem no meio | Já tratado hoje: o gamepad reconecta; a sessão segue até o tempo; o agente neutraliza o controle enquanto o celular está fora |

## 11. Fases e critérios de aceite

**Fase 0 — Spike (1–2 dias).** Console C# que cria 2 controles Xbox 360 virtuais e os move por comandos de teclado/arquivo; confirmar num jogo real e no "Dispositivos e Impressoras". Ler o aviso de fim de vida do ViGEmBus. Medir latência numa rede ruim. *Aceite:* 2 controles aparecem como jogador 1 e 2 e o jogo responde.

**Fase 1 — Backend do agente.** Campos novos, token e cadastro, SSE do agente, ramo no `GameOutput`, online/offline/423, sweeper, testes unit e e2e. *Aceite:* um cliente SSE falso recebe join, inputs e leave; offline fecha a fila.

**Fase 2 — Protocolo e gamepad Xbox.** Analógicos no `inputs.js` com limites, layout "xbox" no celular, testes. *Aceite:* o stick manda valores certos, multi-toque funciona, totens atuais intactos.

**Fase 3 — Agente.** Projeto C#, cadastro, SSE, `PadManager` com segurança de estado, janela do QR, bandeja, `.exe` portátil, testes xUnit. *Aceite:* do zero: abrir o `.exe`, cadastrar, aparecer no painel, escanear o QR, jogar um jogo real com 2 celulares, fila funcionando.

**Fase 4 — Painel e acabamento.** Tela "Agentes Windows", selos, atividade, documentação de uso (README do agente, passo a passo do ViGEmBus, lista de jogos testados), job de CI do agente. *Aceite:* um operador novo monta um PC seguindo só o README.

## 12. Perguntas ainda abertas

1. **Jogo de teste:** qual jogo real usamos para validar (um local multiplayer com XInput que você tenha)?
2. **Nome do app e ícone:** "Street Arcade Agent" com a marca DreamBricks?
3. **Número de controles quando o jogo só aceita 1:** o operador define `maxPlayers = 1` no painel (cada totem decide). Confirmar que é isso.
4. **Onde fica o QR no PC:** canto padrão (inferior direito) e configurável. Confirmar.
