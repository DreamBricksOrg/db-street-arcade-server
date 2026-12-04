# Street Arcade Agent (Windows)

Transforma o celular em **controle de Xbox** em qualquer jogo de Windows que aceite XInput. O agente fica no PC do jogo, conecta no backend (conexão de saída, funciona atrás de NAT) e cria um controle Xbox 360 virtual por jogador. A fila, o QR e o gamepad do celular são os mesmos do Street Arcade. Design: `docs/superpowers/specs/2026-12-04-agente-windows-controle-xbox-design.md`.

## Montar um PC (uma vez)

1. Instale o driver **ViGEmBus** (instalador assinado em <https://github.com/nefarius/ViGEmBus/releases>). O projeto foi arquivado em 2023 e não recebe correções; o instalador atual ainda funciona no Windows 10/11.
2. No painel, **Adicionar totem** → jogo **Windows (PC com o agente)**. Defina quantos jogadores (1–4: o limite do XInput) e o tempo de partida.
3. Abra o totem em **Editar** e copie a **chave do jogo**; o ID é o do próprio card.
4. Rode `StreetArcadeAgent.exe` (portátil, sem instalador, sem administrador). Na primeira vez ele pede o endereço do backend, o ID e a chave. A configuração fica em `%APPDATA%\StreetArcadeAgent\agent.json`.
5. Abra o jogo **à mão** e configure-o para usar controle. O QR aparece num canto da tela (`Ctrl+Alt+Q` mostra/oculta); quem escaneia entra na fila.

Ícone na bandeja: verde = online, laranja = sem conexão, vermelho = chave recusada. O menu tem registro, "Iniciar com o Windows" e reconfigurar.

## Como se comporta

- Cria os controles de uma vez (um por vaga) e os mantém, para o jogador 1…4 do jogo não mudar quando alguém sai.
- Nunca deixa botão preso: o controle zera ao sair o jogador, ao cair a conexão e depois de 10 s sem sinal de quem está apertando algo.
- Agente desligado → a fila fecha ("O jogo está offline") e, depois de 60 s, as sessões acabam.
- Trocar a chave no painel derruba o agente na hora (reconfigure-o no menu).
- Jogo qualquer não avisa a morte do jogador: a sessão termina por tempo, "Sair" ou pelo operador. Não há ranking.

## Desenvolvimento

```powershell
dotnet test agent/StreetArcade.Agent.Tests
dotnet publish agent/StreetArcade.Agent -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o dist
```

`StreetArcade.Agent.Core` (sem Windows) tem o protocolo, o mapeamento, o `PadManager` e o cliente SSE, testados com um controle falso (`IPadSink`). Só `ViGEmPadSink` conhece o driver.

## Limites conhecidos

- Jogos com anti-cheat podem recusar o controle virtual; prefira jogos locais/offline.
- Steam Input pode mapear o controle em dobro: desligue-o para o jogo.
- Latência celular → servidor → PC: meta ≤ 80 ms; meça com o jogo real. O agente não mede.
- Gatilhos são liga/desliga (o celular não sente força).
- O `.exe` não é assinado (o SmartScreen pode reclamar). A janela do QR captura o clique.
