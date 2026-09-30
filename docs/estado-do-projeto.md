# Telão: estado do projeto

Documento de passagem de bastão (2026-09-23). Resume tudo o que foi feito, as decisões e o que falta, para
continuar em outra conversa. Complementos: `docs/medicoes.md` (números e decisões D1–D12), `docs/protocolo.md`
(protocolo WebSocket), `docs/plano-original.md` (plano aprovado no início), `README.md` (como rodar),
`docs/guia-amigos.md` (uso da Activity) e `docs/teste-t17.md` (roteiro e ficha do teste de uma hora).

**Áudio no seletor nativo (24/09/2026):** removidos Fonte do áudio e Compartilhar áudio da página. Som e imagem são escolhidos no seletor do navegador. Janela pede áudio do aplicativo; monitor oferece áudio do sistema; guia usa seu próprio som. 368 testes em 33 arquivos, tipos e build aprovados. Interface e início sintético conferidos; reteste real das novas preferências ainda pendente. Detalhes em [audio-v02.md](audio-v02.md).

**CS2 em investigação (24/09/2026):** Diagnóstico da janela recebido: displaySurface window, 1280x720, frameRate configurado 30, endReason capture-ended e samples vazio. Isso registra fim da trilha ou do fluxo de captura antes da primeira amostra periódica, sem distinguir os dois caminhos nem informar a causa. Não prova ausência total de quadros, falha do encoder, problema de GPU, anti-cheat ou bug específico do Brave. audioTrackProvided false; não valida áudio. Evidência em lab-results/cs2-2026-09-24-window-capture-ended.json. A comparação de monitor sem limite já foi concluída: H.264 28,82 fps e VP8 28,51 fps antes do Alt+Tab, sem descartes; não repetir a matriz nem exigir limite de FPS no jogo. O dono só observou encerramento no CS2; isso não equivale a teste controlado de outras janelas. Em 25/09, o dono adiou explicitamente os testes. Comparar a janela do CS2 em Chrome/Edge fica para quando ele retomar; não solicitar novos testes agora. T17 continua adiada. Encerramento de janela ainda sem correção confirmada. Nenhuma mudança no código nesta análise; última suíte registrada: 375 testes em 34 arquivos, tipos e build aprovados.

**Revisão visual aprovada para reteste (24/09/2026):** por pedido do dono, layout voltou à linha compacta do Discord: sem cabeçalho decorativo, badges, sombras ou cartões grandes; interruptores verdes, seletor de áudio simples e botão no tamanho normal. Sem travessão nos textos da página. Build aprovado e aparência conferida em navegador local com fixture HTML/CSS; sem novo teste de mídia. Preferência registrada no CLAUDE.md.

**Atualização visual (24/09/2026):** página de transmissão reorganizada em imagem, áudio e compatibilidade; interruptores visuais, cartões de escopo de áudio, descrições curtas e ação principal em largura total. Controles nativos mantidos para teclado/leitor de tela. Build e tipos aprovados. Conferência visual local com HTML/CSS da página (fixture sem login/captura) em largura normal e iframe de 360 px; alternância por teclado dos radios e switches validada. Sem novo teste de transmissão nesta alteração.

**Interface atual:** controle de duas posições para áudio: Só o que eu escolher / Computador inteiro. Imagem escolhida apenas no seletor do navegador. Sem som continua disponível. 368 testes, tipos e build aprovados; reteste visual/real da interface pendente. Detalhes em [audio-v02.md](audio-v02.md).

**Último teste real:** Dono confirmou teste real em **Janela / jogo · solicitar áudio do aplicativo**: áudio do jogo chegou normalmente; música tocando no aplicativo Spotify e áudio do Discord não foram transmitidos. Isolamento entre esses aplicativos aprovado no ambiente testado. Navegador/versão, jogo, duração e preset desta rodada não foram informados. Não comprova isolamento entre janelas do mesmo aplicativo nem suporte universal. Áudio de tela inteira e T17 de uma hora continuam pendentes. Última validação automatizada: **373 testes**, tipos e build aprovados. Detalhes em [audio-v02.md](audio-v02.md).

**Implementação anterior:** modo **Jogo / sistema** adicionado à página de transmissão, com áudio autorizado de tela/janela, quando oferecido pelo navegador. Não isola um aplicativo nem captura microfone; pode retransmitir a call. **361 testes**, tipos e build aprovados; captura/escuta reais desse modo pendentes. Veja [audio-v02.md](audio-v02.md).

**Último reteste real:** reteste real de aproximadamente 15 minutos aprovado pelo dono: vídeo com áudio, jogo e alternância de transmissor, sem recorrência de `0/30`, travamentos ou desconexões. Em jogos pesados, 1080p60 oscilou entre 30–40 fps com aumento de latência; 720p30 manteve 30 fps e latência baixa segundo o relato. 720p30 é a referência prática nesse cenário; gargalo de 1080p60 ainda não isolado. Novo servidor `1552488816688758836` funcionando após orientação de instalação do bot. Última validação automatizada: **356 testes**, tipos e build aprovados. T17 de uma hora continua pendente. Detalhes em [correcoes-teste-amigos.md](correcoes-teste-amigos.md).

**Atualização anterior de 2026-09-23:** áudio de aba da v0.2 implementado e testado localmente; falta aceite no Discord (veja `docs/audio-v02.md`). T17 foi adiada explicitamente pelo dono. T18 adiantada com README revisado,
guia dos amigos, ficha de coleta e laboratório desligado por padrão. Faltam executar T17, registrar os resultados
e validar o guia com um amigo para encerrar essas tarefas. Nenhum resultado de soak foi presumido.

---

**v0.3 implementada (25/09/2026):** até quatro transmissores por sala, uma transmissão assistida por espectador, lista compacta na Activity e volume/ativação de som guardados por pessoa enquanto a Activity estiver aberta. Troca limpa players e mídia anterior; quem transmite pode assistir outra pessoa. Slots, recuperação de quadros, fallback, reconexão e saída da call são independentes. 393 testes em 36 arquivos, tipos e build aprovados; validação em navegador com quatro fontes sintéticas; aceite real no Discord continua adiado pelo dono. Detalhes em docs/multitransmissao-v03.md.

**v0.3.1 implementada (29/09/2026):** cada espectador assiste até quatro transmissões ao mesmo tempo, em grade com foco como no Discord (na faixa do foco, miniaturas com nome e vídeo), com som independente por quadro. Corrige a Activity que o commit inicial de 26/09 deixou sem entrar na sala (integração pela metade), e o `RoomSocket` passou a isolar erros da interface. 417 testes em 39 arquivos; `npm run check` (tipos, testes e build) aprovado; validação no navegador com quatro fontes sintéticas; aceite real no Discord e banda com vários quadros pendentes. Detalhes em docs/varias-telas-design.md.

## 1. O que é

Compartilhamento de tela **privado** para um servidor do Discord, para o dono e alguns amigos. Nasceu porque,
desde 17/08/2026, o Discord desativou Go Live, câmera e vídeo para usuários no Brasil (ordem da ANPD). Em vez de
tentar restaurar o recurso nativo (proxy, VPN, mods), o projeto tem **vídeo próprio integrado ao Discord**:

- **Quem assiste** usa uma **Activity não verificada** dentro do Discord (desktop ou web).
- **Quem transmite** clica em "Compartilhar tela" na Activity; abre uma **aba normal do Chrome/Edge/Brave**
  (o iframe da Activity não pode capturar tela), que captura a tela com `getDisplayMedia`.
- Um **servidor Node no PC do dono** faz o relay por WebSocket, **sem decodificar**. O vídeo é H.264 via
  WebCodecs; o espectador decodifica e desenha num `<canvas>`.
- **Não há WebRTC** (o proxy das Activities só aceita HTTP e WebSocket).
- **Não há processo de bot**: o token do bot só é usado em chamadas REST (quem está na Activity e em qual canal
  de voz cada pessoa está).

Não será publicado. "Telão" é nome provisório.

---

## 2. Ambiente e contas

| Item | Valor |
|---|---|
| Pasta do projeto | `C:\Users\Administrator\DiscBP` (git iniciado na branch `main`, **sem nenhum commit ainda**) |
| Máquina | Windows 11, Node 24.11, npm 11 |
| Rede do dono | Upload de 800 Mbps, **atrás de CGNAT** (Zaapnet): não dá para abrir porta |
| Hospedagem | O próprio PC + **Cloudflare Quick Tunnel** (`*.trycloudflare.com`). Custo zero, sem domínio. **A URL muda a cada `npm start`** |
| cloudflared | `C:\Program Files (x86)\cloudflared\cloudflared.exe` (instalado pelo winget) |
| App no Developer Portal | Application ID `1552149581297488023` |
| Portal: OAuth2 | Redirect placeholder `https://127.0.0.1`; Client Secret no `.env` |
| Portal: Bot | Token no `.env`; sem intents; bot convidado ao servidor de testes com View Channels + Connect |
| Portal: Activities | Ligadas; plataformas Web, iOS e Android; Maximum Participants 25; Age Gate e Proxy Authentication desligados |
| Portal: URL Mapping | `/` → hostname do túnel atual (**atualizar a cada `npm start`**) |
| Servidor de testes oficial | `1151943113036812308` (~53 membros), canal de voz `1151943117004611637` |
| Outros servidores | `1001314686576373842` (testes antigos); `1203685706422034512` (dos amigos, o dono não é moderador); **`1029895435223040020` = servidor futuro** (mais de 25 membros) |
| App Testers | edu (Discord `comocuidardepeixes`) e vinas. Conta do dono no Discord: `kmyzth` |

**Segredos só no `.env`** (fora do git). O `.env.example` vai para o git e só tem valores públicos (Application ID e
servidor permitido).

---

## 3. Stack

| Camada | Escolha |
|---|---|
| Monorepo | npm workspaces (`packages/*`, `apps/*`). O plano dizia pnpm; mudou para não instalar ferramenta global |
| Linguagem | TypeScript 7.0.2 (compilador nativo), `tsx` 4.23 para rodar o servidor |
| Servidor | Fastify 5.12 + `@fastify/static` 10 + `ws` 8.21 (modo `noServer`, `perMessageDeflate: false`) |
| Validação | valibot 1.5 (mensagens de controle) e JSON Schema do Fastify (rotas HTTP, com `coerceTypes: false`) |
| Web | Vite 8.3 (Rolldown), TS sem framework, multi-page (`index.html`, `share.html`, `lab.html`) |
| Discord | `@discord/embedded-app-sdk` 2.5 (só na Activity); REST com `fetch` nativo |
| Testes | Vitest 5 |

---

## 4. Estrutura

```
packages/protocol/        compartilhado servidor ↔ navegador
  src/header.ts           cabeçalho binário de 24 bytes (encode/decode, setSlot, seqGap, elapsedMs)
  src/control.ts          mensagens JSON (valibot), tipos servidor→cliente, CloseCode
  src/limits.ts           todas as constantes (filas, tempos, tamanhos)
  src/presets.ts          720p30, 1080p30 (padrão), 1080p60
apps/server/src/
  main.ts                 sobe o servidor (lê .env)
  app.ts                  buildApp: monta rotas, WebSocket, estáticos, voice watch
  config.ts               variáveis de ambiente
  tokens.ts               sessão (12 h) e passe (5 min) HMAC; TicketStore (tickets de uso único)
  discord.ts              OAuth (troca de code, /users/@me) e bot REST (activity-instances, voice-states), cache e 429
  auth.ts                 POST /api/auth/activity e /api/auth/dev
  room-routes.ts          POST /api/rooms/join
  share-routes.ts         share-ticket, share/redeem, rooms/:id/pass
  rooms.ts                estado das salas, sem I/O: presença, transmissor, watch, keyframes, backpressure
  ws-server.ts            /ws: origem, hello, ping, derrubada de conexão morta, ponte para rooms.ts
  voice-watch.ts          a cada 60 s: quem transmite continua no canal de voz?
  lab.ts                  rotas /lab/* dos testes de viabilidade (só com LAB=1)
apps/web/
  index.html              a Activity (precisa ser a raiz: o mapping "/" carrega "/")
  share.html              página de transmissão
  lab.html                página de laboratório (codecs e rede); só fora do Discord
  src/activity/           login (SDK), view, main (sala, botão de compartilhar, player)
  src/share/              resgate do ticket, captura, UI, helpers
  src/media/              broadcast-logic (encoder, política por quadro, empacotador), broadcaster.worker,
                          player-gate, player, video-render-queue, audio-logic, audio-capture, audio-capture.worklet,
                          audio-broadcaster, audio-player, test-source (imagem e tom sintéticos para dev)
  src/net/                room-socket (WS com reconexão, ping, relógio), api (fetch + erros em português)
  public/lab-samples/     keyframes H.264 de teste (Main e Baseline 1080p)
scripts/
  tunnel.mjs              túnel + servidor; "r"+Enter reinicia o servidor sem trocar a URL; queda → volta sozinho
  dev.mjs                 rebuild automático + servidor reiniciando sozinho (só localhost)
  probe-viewer.ts         espectador de diagnóstico (mostra quadros/s, Mbps, keyframes, atraso)
docs/                     estado-do-projeto (este), medicoes, protocolo, plano-original, guia-amigos, teste-t17
```

---

## 5. Como rodar

| Comando | O que faz |
|---|---|
| `npm start` | Build + túnel + servidor. Imprime a URL para o URL Mapping (e copia). **`r` + Enter**: build e reinício do servidor com a mesma URL. Queda do servidor: volta em 1 s |
| `npm run dev` | Rebuild do web e servidor reiniciando sozinho, em `http://localhost:8787` |
| `npm test` | 31 arquivos, **350 testes** (todos verdes em 2026-09-23) |
| `npm run typecheck` | protocol, server e web |
| `node --import tsx scripts/probe-viewer.ts --url ws://localhost:8787/ws --room <roomId>` | Diagnóstico de uma transmissão (precisa do `SESSION_SECRET` do `.env`) |

**`.env`:** `DISCORD_CLIENT_ID`, `VITE_DISCORD_CLIENT_ID` (o mesmo valor), `DISCORD_CLIENT_SECRET`,
`DISCORD_BOT_TOKEN`, `SESSION_SECRET`, `ALLOWED_GUILD_IDS=1151943113036812308`, `PORT=8787`, `PUBLIC_URL`
(vazio: o túnel preenche), `LAB=0` (uso normal; `1` só durante diagnóstico), `DEV_AUTH` (ausente = 0), `REQUIRE_VOICE`
(ausente = ligado), `TUNNEL_METRICS_PORT` (opcional, padrão 20241).

**Testar sem o Discord:** com `DEV_AUTH=1`, abrir `http://localhost:<porta>`. Aparece um login de teste por nome;
use nomes diferentes nas abas para criar pessoas diferentes na sala `dev:local`. Na página de transmissão, `?teste` usa uma imagem sintética animada
no lugar da tela, e `?teste=parado` simula tela parada. Para não brigar com o `npm start` do dono na 8787, testar
em outra porta (8788/8789); os comandos PowerShell estão no README.

---

## 6. Como funciona (fluxo)

1. **Activity:** `sdk.ready()` → `authorize` (escopo `identify`) → `POST /api/auth/activity` (o servidor troca o
   code e devolve `access_token` + sessão) → `authenticate` → `POST /api/rooms/join {instanceId}`. O bot confere
   em `activity-instances` se a pessoa está na instância e se o servidor é permitido. Sala = `guild:canal`; o
   servidor devolve um passe.
2. **WebSocket `/ws`:** `hello {pass}` → `welcome` + retrato da sala; ping a cada 15 s.
3. **Compartilhar:** `POST /api/rooms/:id/share-ticket` (o bot confere o voice state; deve existir um dos quatro slots disponível, ou ser reconexão da própria pessoa) → link `…/share.html#t=<ticket>` (uso único, 60 s, ticket no fragmento) → `openExternalLink`
   (o Discord pergunta "Leaving Discord").
4. **Página de transmissão:** confere se o navegador suporta (antes de gastar o ticket) → `POST /api/share/redeem`
   → escolhe a qualidade → `getDisplayMedia` → `MediaStreamTrackProcessor` → **Worker** (VideoEncoder H.264
   Annex-B + WebSocket próprio). Reconexão: `POST /api/rooms/:id/pass`.
5. **Relay:** o servidor carimba o slot e reenvia o mesmo buffer a quem deu `watch`. Quem começa a assistir só
   recebe a partir de um quadro-chave; pedidos de quadro-chave limitados a 1/s. Espectador com mais de 2 MiB na
   fila é descartado até um quadro-chave, e o quadro-chave só é pedido quando a fila esvazia.
6. **Espectador:** o porteiro (`player-gate`) filtra epoch, espera quadro-chave, detecta buraco no `seq` e fila
   do decoder acima de 3 → `VideoDecoder` (`no-preference`, nunca `prefer-software`) → desenha só o quadro mais
   recente num `<canvas>`. Estatísticas no canto do vídeo; o protocolo também as encaminha ao transmissor a
   cada 5 s, mas a página de transmissão ainda não exibe um painel por espectador.
7. **Encerramento:** botão Parar; "Parar de compartilhar" do navegador; fechar a aba (`pagehide`); transmissor
   caído (espera de 10 s por reconexão); **saiu da call** (conferido a cada 60 s, com até ~90 s de atraso por
   causa do cache de 30 s).

---

## 7. Tarefas da v0.1

| # | Tarefa | Estado |
|---|---|---|
| T1 | Esqueleto do monorepo, Fastify, `/healthz` | ✓ |
| T2 | `tunnel.mjs` + `npm start` | ✓ (depois ganhou `r` para reiniciar e volta automática após queda, mantendo a URL) |
| T2b | Plano B de hospedagem | Não foi necessário (D7) |
| T3 | Activity mínima com o SDK | ✓ |
| T4 | Teste de viabilidade do proxy | ✓ (`docs/medicoes.md`) |
| T5 | Teste de viabilidade de codecs | ✓ |
| T6 | `packages/protocol` | ✓ |
| T7 | Tokens e rotas de login | ✓ |
| T8 | Bot REST (instância, voice state, cache, 429) | ✓ verificado contra o Discord real |
| T9 | Entrada na sala, WebSocket e Activity com a lista da sala | ✓ verificado no Discord (dono + edu) |
| T10 | Lógica da sala (transmissor, keyframes, backpressure) | ✓ |
| T11 | Relay sobre WebSocket real | ✓ (inclui espectador travado sem afetar os outros) |
| T12 | Link de uso único + `share.html` | ✓ verificado no Discord |
| T13 | Captura + Worker + encoder | ✓ |
| T14 | Player | ✓ |
| T15 | Primeira transmissão real | ✓ **36 ms** da captura ao quadro desenhado, 31 fps, ~5,9 Mbps |
| T16 | Robustez | ✓ saiu da call → encerra; reinício do servidor no meio → os dois lados voltam em menos de 5 s |
| **T17** | **Soak de 1 h** com espectadores em **outros PCs** e a aba de transmissão minimizada com jogo | **Preparada; execução adiada pelo dono** (`docs/teste-t17.md`) |
| **T18** | **Documentação final** e limpeza | **Adiantada; falta incorporar T17 e validar o guia com um amigo** |

**T17, o que observar:** memória estável (Gerenciador de tarefas do navegador, sem aviso de VideoFrame), latência
estável, e os **travamentos com jogo aberto**. No T15, com jogo, transmissor e espectador no mesmo PC, o espectador
contou "3 descartados". É preciso repetir com o espectador em outro PC e anotar a linha da página de transmissão
(`descartados: N PC, M rede`) para saber se o encoder também sofreu. Esses números do transmissor zeram a cada
segundo; os descartes no espectador são acumulados pelo player. O roteiro explica essa diferença, RTT versus
latência do vídeo, coleta de memória e critérios de aceite. O critério original pede 3 ou mais espectadores;
um teste com menos participantes deve ser registrado como parcial.

**T18, preparação realizada em 2026-09-23:**

- `LAB=0` no `.env` local e no `.env.example`; as APIs e o WS `/lab/*` ficam desligados no uso normal.
- `lab.html` e `public/lab-samples/` mantidos para diagnosticar novos PCs. Os estáticos continuam no build;
  habilitar as rotas de diagnóstico exige `LAB=1` e reinício.
- Guia curto pronto em `docs/guia-amigos.md`; falta um amigo seguir o fluxo para validá-lo.
- README revisado: instalação, OAuth, bot, configuração, túnel, PowerShell, problemas comuns e laboratório.
- Roteiro e ficha da T17 prontos. `docs/medicoes.md` registra a preparação, sem preencher resultados ausentes.
- Fechamento pendente: realizar T17, investigar eventuais falhas e registrar os resultados reais.

---

## 8. Decisões (detalhes em `docs/medicoes.md`)

- **D1:** sem fragmentação de pacotes; `MAX_PACKET` 4 MiB (8 MiB passaram pelo proxy).
- **D2:** ping de aplicação a cada 15 s; conexão calada morre em ~125 s (é a Cloudflare).
- **D3:** origens aceitas no WebSocket: `https://1552149581297488023.discordsays.com`, a origem da `PUBLIC_URL` e
  localhost.
- **D4:** limite de taxa por usuário, nunca por IP (atrás do proxy, o IP que chega é da Cloudflare).
- **D5:** o decoder usa `no-preference`, nunca `prefer-software`: no Discord desktop o H.264 por software falha,
  mesmo com `isConfigSupported` dizendo que funciona.
- **D6:** H.264 Main por padrão (Baseline como alternativa). O nível H.264 vem do tamanho **real** do quadro × fps.
- **D7:** o Quick Tunnel basta: 10 espectadores × 7 Mbps = 70 Mbps sem perda.
- **D8:** 1080p30 é o padrão. Com jogo aberto, o encoder de hardware de um amigo levou 50 ms/quadro.
- **D9:** o aceite da T13 e da T17 inclui aba minimizada com jogo rodando.
- **D10:** para **abrir** a Activity, o App Tester precisa de Modo Desenvolvedor + Application Test Mode (ID do
  app, origem "Discord Proxy").
- **D11:** não depender do limite de 25 membros: dono e tester abriram num servidor de ~53 membros.
- **D12:** quem **entra** numa Activity já aberta (pelo perfil de quem está nela) não precisa de nada.

**Escopo decidido pelo dono:** celular fora por enquanto; qualquer pessoa da call pode transmitir; servidor no PC
dele (só funciona com o PC ligado); custo zero.

---

## 9. Números medidos (resumo)

- **Pelo proxy do Discord:** RTT de 24–45 ms (borda GRU ou GIG); mensagens de 8 MiB nos dois sentidos; 25 Mbps
  sustentados por 2 min.
- **10 espectadores simultâneos:** 45 Mbps (1080p30) e 70 Mbps (1080p60) sem perda, fila p95 ≤ 13 ms.
- **Quadros-chave 1080p:** 77–170 KB; delta médio de 5,6–12 KB.
- **Encode 1080p30 por hardware:** 7–17 ms por quadro; **50 ms com jogo aberto** (picos de 358 ms).
- **Primeira transmissão real:** 36 ms da captura ao quadro desenhado.

---

## 10. Problemas conhecidos e pendências técnicas

- **Nada commitado.** O dono ainda não pediu commit. Recomendado fazer o commit inicial antes de seguir.
- **Laboratório:** `LAB=0` configurado no `.env` local e no exemplo durante a preparação da T18. Ativá-lo apenas
  para diagnóstico temporário. Uma execução já aberta precisa reiniciar para aplicar mudanças no `.env`.
- **A URL do túnel muda a cada `npm start`** e o URL Mapping precisa ser atualizado à mão. Para mudar código
  sem trocar a URL: `r` + Enter no terminal do `npm start`. Isso só funciona depois de reiniciar o `npm start`
  uma vez com o `tunnel.mjs` novo.
- **Mudanças no `.env`:** reiniciar o `npm start` inteiro e atualizar o mapping. O script do túnel carrega os
  valores no próprio ambiente; `r` preserva esses valores e não aplica alterações a variáveis já herdadas.
- O aviso "Leaving Discord" aparece a cada link de transmissão ("Trust" só vale para aquela URL de túnel).
- O limite de requisições nas rotas `/api/auth/*` e `/api/share/*` (previsto no plano) **não foi implementado**.
  Risco baixo num projeto privado.
- As assinaturas do proxy do Discord (Proxy Authentication, `X-Signature-Ed25519`) **não são usadas**:
  endurecimento futuro.
- **Travamentos com jogo aberto:** investigar no T17.
- **D5 e implementação do player:** o teste real de codec está no laboratório. O `player.ts` configura o
  decoder com `no-preference` e recebe os quadros da transmissão; não faz o autoteste prévio com amostra
  descrito como intenção na D5. Manter essa diferença registrada ao interpretar os testes.
- O transmissor não assiste a si mesmo na Activity (por design; a página de transmissão tem prévia).
- O painel do navegador embutido do Claude não pinta quando está escondido, então o `requestAnimationFrame` não
  dispara e o player mostra "desenhados/decodificados". No Discord visível, o desenho é contínuo.
- **Servidor futuro `1029895435223040020`:** deve funcionar como no de testes (D11/D12), mas é preciso convidar o
  bot para lá, colocar o ID em `ALLOWED_GUILD_IDS` e conferir antes de migrar.

---

## 11. v0.2 implementada e roteiro seguinte

- **v0.2, áudio de aba (implementada; aceite no Discord pendente):** `getDisplayMedia({ audio: true })` só para aba (tela inteira no Windows traz a voz da
  call e dá eco). `AudioEncoder` Opus 48 kHz (~96 kbps), `kind = 2` no cabeçalho (o servidor já repassa áudio só
  para quem está `live`), `config.audio`. No espectador: buffer de ~80 ms, reset acima de 320 ms, clique para
  ativar o `AudioContext`, volume e sincronia com o vídeo pelo `ptsUs`. Teste sintético local confirmou envio,
  ativação, silenciar/retomar, troca de preset e reinício sem áudio. Não houve escuta humana nem captura de aba
  real pelo seletor nessa verificação. Checklist curto e limites em `docs/audio-v02.md`.
- **v0.3 implementada:** quatro slots no relay, seleção de uma transmissão por espectador, limpeza de mídia na troca e preferências de áudio por pessoa. Validação local concluída; teste real adiado. Veja `multitransmissao-v03.md`.
- **v0.3.1 implementada:** várias telas por espectador, grade com foco e som por quadro. Validação local concluída; teste real adiado. Veja `varias-telas-design.md`.
- **v0.4, modo link (opcional):** o mesmo `player.ts` fora do Discord, com OAuth web. Com CGNAT, precisa de **URL
  fixa**: túnel nomeado da Cloudflare com domínio grátis, ou uma VM Always Free da Oracle. WebRTC/LiveKit só aqui.
- **Futuro:** app desktop opcional só para quem transmite, para capturar o áudio de um processo específico.

---

## 12. Como trabalhar neste projeto (combinado com o dono)

- **Tudo em português do Brasil:** conversa, interface, comentários e documentação.
- **TDD:** teste primeiro, ver falhar pelo motivo certo, implementar. Nos testes críticos, provar com uma mutação
  de propósito que o teste pega o bug, e depois restaurar.
- **Commit só quando o dono pedir.** Antes de começar uma tarefa grande, perguntar se segue: ele costuma responder
  "Sim".
- **Segredos:** só no `.env`, nunca imprimir valores (conferir só se estão preenchidos).
- **Testes manuais locais:** rodar em outra porta (8788/8789), no máximo um processo por porta, e encerrar tudo
  no fim (conferir porta livre e só matar processos próprios; o `cloudflared` do dono usa métricas na 20241).
- **Testes no Discord:** passo a passo numerado para o dono, pedindo que ele cole os números e prints.
