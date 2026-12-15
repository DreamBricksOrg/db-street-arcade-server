# 🎮 Jogos do Street Arcade

Cada jogo é uma aplicação isolada que segue o padrão de integração descrito em
[`docs/game-integration.md`](../docs/game-integration.md): um `server.js` ponte
(UDP → SSE + proxies HTTP) e o jogo rodando no browser da TV do totem.

| Jogo | Pasta | HTTP | UDP | Descrição |
|---|---|---|---|---|
| 🐍 Snake | [`snake/`](snake/) | 9000 | 9001 | Cobras multiplayer; morrer = sessão encerra e a fila anda |
| 🚀 Nave | [`nave/`](nave/) | — | — | Só iframe (`/embed`): nave que quebra blocos e inimigos, igual à TV do site; sem ponte UDP. `?kbd=1` testa com o teclado |
| 🧱 Brick Rush | [`brick-rush/`](brick-rush/) | 9100 | 9101 | Platformer estilo Transformice; partidas de N rounds em mapas WFC |
| 🟦 Tetris | [`tetris/`](tetris/) | 9200 | 9201 | Um tabuleiro por celular; limpar 2+ linhas manda lixo aos outros. Também roda no `/embed` |
| 🏓 Breakout | [`breakout/`](breakout/) | 9300 | 9301 | Cooperativo: todos quebram os mesmos tijolos, cada um com raquete e vidas. Também roda no `/embed` |
| 🏸 Ping-pong | [`pingpong/`](pingpong/) | — | — | Só iframe (`/embed`), estilo tênis de mesa do Wii Sports Resort, controle por giroscópio (`controller: 'motion'`). 1×1; vaga vazia = IA. O boneco corre sozinho até a bola; o celular só manda a batida (`swing`): o lado do golpe escolhe para onde vai, a força a velocidade, e o timing desvia (cedo = esquerda, tarde = direita). `?mouse=1` testa com o mouse (mexer = direção, clique = batida). Arte: `scripts/gen-pingpong-art.py`. Plano: `docs/superpowers/specs/2026-12-15-pingpong-wii-design.md` |

## Convenções (todo jogo segue)

- **`.env`** com `BACKEND_URL`, `TOTEM_ID` e as configurações do jogo
- **`GET /config`** — expõe as configurações do `.env` pro browser
- **`GET /events`** — SSE que repassa os pacotes UDP do backend
- **`GET /queue-state`** — proxy da fila do totem (HUD/rotação)
- **`POST /end-session`** — proxy `{ pid }` → encerra a sessão do jogador no backend
- Jogadores indexados pelo **pid truncado de 8 chars** dos pacotes UDP
- `player_leave` remove o avatar na hora; sem reset de board quando alguém entra/sai

## Criando um jogo novo

1. Copie a pasta `snake/` (a ponte mais simples) ou `brick-rush/` (com partidas/rounds)
2. Troque as portas (HTTP e UDP) para valores livres
3. Cadastre um totem no dashboard apontando pra porta UDP escolhida
4. Siga o checklist do [`docs/game-integration.md`](../docs/game-integration.md)

## Rodando com Docker

Cada jogo tem seu próprio `Dockerfile` + `docker-compose.yml` (independentes
entre si e do compose do dashboard na raiz do repo):

```bash
cd games/snake && docker compose up -d --build
cd games/brick-rush && docker compose up -d --build
cd games/tetris && docker compose up -d --build
cd games/breakout && docker compose up -d --build
```

Cada compose publica a porta HTTP (TV) e a porta UDP (backend → jogo), e
sobrescreve `BACKEND_URL` do `.env` pra `http://host.docker.internal:3000` —
assim funciona out-of-the-box com o dashboard rodando no mesmo host (nativo
ou via `docker compose` na raiz). Se o dashboard estiver em outra máquina,
ajuste esse valor no `docker-compose.yml` do jogo. Depois de subir, cadastre
o totem no dashboard com o IP do host e a porta UDP publicada.

## Segurança das pontes

- A porta **UDP** da ponte só precisa ser alcançada pelo backend. Não abra UDP 9001/9101/9201/9301 no security group da AWS nem na security list da Oracle: quem alcançar essa porta pode injetar botões no jogo. (Portas publicadas pelo Docker não passam pelo `ufw`, então o firewall do host não protege.)
- Com `TOTEM_ID` no `.env`, a ponte **ignora** o totem que vier num pacote UDP; sem ele, aprende o id do primeiro `player_join`.
