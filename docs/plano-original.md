> Cópia histórica do plano aprovado no início do projeto (2026-09-22). O estado atual está em
> `docs/estado-do-projeto.md`; onde os dois divergem, vale o estado atual (ex.: npm em vez de pnpm,
> celular fora do escopo, decisões D1–D12 de `docs/medicoes.md`).

# Telão: compartilhamento de tela próprio via Discord Activity (plano v0.1)

## Contexto
Desde 17/08/2026 o Discord desativou Go Live, câmera e vídeo no Brasil. Em vez de restaurar o recurso nativo (proxy/VPN/mods), vamos construir um sistema de vídeo próprio e privado para um servidor com menos de 25 membros. Quem assiste usa uma **Activity não verificada**; quem transmite usa uma **aba externa do Chrome/Edge**. Um **backend Node** faz o relay da mídia por WebSocket, sem decodificar. O projeto não será publicado. "Telão" é um nome provisório.

Referência de desenho: `Jc007zZ/discord-screen` (docs/como-funciona.md). Pegamos as ideias (aba de captura externa, WebCodecs + relay WS, keyframe sob demanda, descarte acima de 2 MB, sala expira 12 s depois de vazia) e mudamos o que segue:
- TypeScript;
- `avc.format: 'annexb'`, com SPS/PPS dentro do próprio stream;
- captura e encode num Worker;
- o descarte no servidor força keyframe;
- a checagem via bot é só REST, sem gateway.

## 1. Decisões e suposições

| Tema | Decisão | Origem |
|---|---|---|
| Servidor | Seu PC (Windows 11). Upload de 800 Mbps, custo zero. | Sua resposta |
| URL pública | **Cloudflare Quick Tunnel** (`*.trycloudflare.com`). O URL Mapping é atualizado à mão quando o túnel reinicia. | Sua resposta ("sem domínio") |
| Espectadores | 6 a 10 simultâneos | Sua resposta |
| Frontend | TypeScript + Vite, sem framework | Sua resposta |
| Rede | **Atrás de CGNAT** (o WAN do roteador está na faixa 100.64/10). Abrir porta ou usar DuckDNS no PC é inviável, então o **túnel é obrigatório**. Se o T4 mostrar limitação de banda, a T2b escolhe o plano B. | Confirmado |
| ⚠ Disponibilidade | **Suposição:** só funciona com o seu PC ligado. Config por `.env`, pronta para migrar depois (ex.: VM Always Free da Oracle). Docker fica fora da v0.1. | Assumido, confirme |
| Celular | **Fora do escopo por enquanto** (nem assistir nem transmitir). A Activity só precisa funcionar no Discord desktop e web. | Confirmado (2026-09-23) |
| ⚠ Transmissores | **Suposição:** qualquer pessoa da call pode transmitir. A página detecta navegador sem suporte e oferece "copiar link para abrir no Chrome/Edge". | Assumido, confirme |
| Bot | **Não há processo de bot.** O backend usa o token do bot só em REST: `activity-instances` e `voice-states`. Sem gateway e sem intents. | Proposta (pesquisa) |

## 2. Arquitetura

```
 Espectadores (cliente Discord)                         Transmissor (Chrome/Edge, aba normal)
 ┌───────────────────────────────┐   openExternalLink   ┌─────────────────────────────────────┐
 │ Activity  (index.html)        │ ───────────────────▶ │ share.html                          │
 │ SDK → auth → sala → WS        │  PUBLIC_URL/share    │ getDisplayMedia (main thread)       │
 │ VideoDecoder → <canvas>       │  #t=<ticket 60 s>    │ Worker: TrackProcessor→VideoEncoder │
 └──────────────┬────────────────┘                      └─────────────────┬───────────────────┘
                │ wss://{clientId}.discordsays.com/ws                      │ wss://<túnel>/ws (direto)
                ▼                                                          │
      Proxy do Discord (Cloudflare Workers, CSP, sem WebRTC)               │
                │ URL mapping "/" → <túnel>.trycloudflare.com              │
                ▼                                                          ▼
      Cloudflare Quick Tunnel ─────────────────────────▶ Seu PC: Node 24 (Fastify + ws) :8787
                                                          ├─ /          estáticos (build do Vite)
                                                          ├─ /api/*     auth, salas, tickets
                                                          ├─ /ws        relay binário (sem decodificar)
                                                          └─ REST Discord c/ Bot token: activity-instances, voice-states
```

- **Sala = canal:** `roomId = "{guild_id}:{channel_id}"`, a partir de `location` da instância da Activity.
- **Estado só em memória.** A sala some 12 s depois de vazia. O servidor nunca grava mídia.
- **v0.1:** um transmissor por sala. O campo `slot` já existe no protocolo para a v0.3.

## 3. Estrutura de pastas e tecnologias

Monorepo **pnpm workspaces**:

```
telao/
├─ package.json · pnpm-workspace.yaml · tsconfig.base.json · .env.example · README.md
├─ packages/
│  └─ protocol/                 # compartilhado servidor ↔ navegador; zero dependências de runtime
│     ├─ src/header.ts          # encode/decode do cabeçalho binário (24 bytes)
│     ├─ src/control.ts         # tipos + schemas (valibot) das mensagens JSON
│     ├─ src/limits.ts          # constantes (seção 4.4) e tabela de presets/codecs
│     └─ test/*.test.ts
├─ apps/
│  ├─ server/                   # Node 24 LTS, rodando com tsx
│  │  ├─ src/main.ts            # Fastify + @fastify/static + upgrade → ws (noServer, perMessageDeflate:false)
│  │  ├─ src/config.ts          # lê/valida .env
│  │  ├─ src/tokens.ts          # sessões/passes HMAC-SHA256 + tickets de uso único (node:crypto)
│  │  ├─ src/discord.ts         # troca de code, /users/@me, activity-instances, voice-states; cache + 429
│  │  ├─ src/routes.ts          # /api/*
│  │  ├─ src/rooms.ts           # LÓGICA PURA: salas, papéis, gating de keyframe, backpressure (sem I/O)
│  │  ├─ src/relay.ts           # liga sockets ws ↔ rooms.ts
│  │  └─ test/
│  └─ web/                      # Vite multi-page, TS puro
│     ├─ index.html             # Activity (tem que ser a raiz, porque o mapping "/" carrega "/")
│     ├─ share.html             # página externa de transmissão
│     ├─ src/activity/          # adaptador DiscordSDK (auth, instanceId, openExternalLink)
│     ├─ src/share/             # resgate do ticket, UI de preset, início/parada
│     ├─ src/media/broadcaster.worker.ts  # frames → VideoEncoder → pacotes → WS
│     ├─ src/media/player.ts    # pacotes → VideoDecoder → canvas (sem saber de Discord; reusado no modo link)
│     ├─ src/net/socket.ts      # WS: hello, ping/pong + offset de relógio, reconexão com backoff
│     └─ src/ui/                # DOM simples: lista da sala, overlay de stats, botões
└─ scripts/
   ├─ tunnel.mjs                # sobe cloudflared, lê hostname, inicia servidor com PUBLIC_URL, lembra do mapping
   ├─ fake-broadcaster.ts       # pacotes sintéticos (smoke/carga)
   └─ smoke.ts                  # cenários de relay ponta a ponta com clientes ws falsos
```

| Camada | Escolha | Por quê |
|---|---|---|
| Runtime | Node 24 LTS + `tsx` | O type stripping nativo do Node não processa pacotes de workspace (ficam em node_modules); o tsx evita um passo de build. |
| HTTP | Fastify 5, `@fastify/static`, `@fastify/rate-limit` | Log (pino), validação e estáticos prontos. São poucas rotas. |
| WebSocket | `ws` 8, modo `noServer`, **`perMessageDeflate: false`** | Comprimir vídeo gasta CPU sem ganho. `ws.bufferedAmount` serve para o backpressure. |
| Validação | valibot (em `protocol`) | O cliente não é confiável. O servidor valida toda mensagem de controle. |
| Web | Vite, TS, `@discord/embedded-app-sdk` | Multi-page: `index.html` (Activity) e `share.html`. |
| Discord REST | `fetch` nativo + wrapper de 429 | Sem discord.js, porque não há gateway. |
| Testes | Vitest, `scripts/smoke.ts`, Playwright opcional com `channel: 'chrome'` | O Chromium do Playwright não tem encoder H.264. Precisa ser o Chrome de marca. |
| Túnel | `cloudflared` (`winget install Cloudflare.cloudflared`) | Grátis, funciona atrás de CGNAT. |

## 4. Protocolo WebSocket

Um único endpoint `/ws`. **Frames de texto** levam controle em JSON. **Frames binários** levam mídia. A primeira mensagem do cliente tem que ser `hello`. Se não chegar em 5 s, o servidor fecha com 4001.

### 4.1 Cabeçalho binário (24 bytes, big-endian, via `DataView`)

| Offset | Tam | Campo | Semântica |
|---|---|---|---|
| 0 | u8 | `version` | `1`. Versão desconhecida → pacote descartado. |
| 1 | u8 | `kind` | `1` = vídeo, `2` = áudio (v0.2) |
| 2 | u8 | `flags` | bit0 = `KEY` (quadro-chave). Os outros bits são 0. |
| 3 | u8 | `slot` | Transmissor na sala (0–3). **O servidor sobrescreve no relay.** O cliente envia 0. |
| 4 | u16 | `epoch` | Sobe a cada reconfiguração do encoder (preset ou tamanho). O espectador só decodifica pacotes do epoch da última `config`. |
| 6 | u16 | `reserved` | 0. Reservado para fragmentação, se o spike T4 mostrar limite baixo de mensagem no proxy. |
| 8 | u32 | `seq` | Por (slot, kind), com wrap. Um buraco indica descarte no servidor e vira métrica. |
| 12 | u64 | `ptsUs` | Tempo de mídia em µs desde o início da transmissão (`frame.timestamp − t0`). Base para decode e sincronia A/V. |
| 20 | u32 | `captureMs` | Relógio **do servidor** em ms (mod 2³²), estimado na hora do encode. Serve só para medir a latência. |
| 24 | … | payload | `EncodedVideoChunk` H.264 **Annex-B** (SPS/PPS em todo keyframe) ou pacote Opus |

- **Fan-out sem cópia.** O servidor valida (tamanho ≥ 24 e ≤ `MAX_PACKET`, versão, remetente = transmissor da sala), escreve `buf[3] = slot` e manda o **mesmo** `Buffer` para todos os espectadores.
- **Por que Annex-B:** quem entra no meio só precisa do próximo keyframe. Não precisa de `description`/avcC.

### 4.2 Mensagens de controle (JSON, campo `t`)

| Direção | `t` | Campos | Uso |
|---|---|---|---|
| C→S | `hello` | `v, pass` | Autentica. `pass` é HMAC ligado a usuário, sala e papel (seção 5). |
| C→S / S→C | `ping` / `pong` | `c` / `c, s` | A cada 15 s. Calcula RTT e offset do relógio (estilo NTP). Mantém o proxy vivo. |
| S→C | `welcome` | `role, roomId, you, serverMs` | Resposta ao hello. |
| S→C | `room` | `broadcasters[{slot,user,config,since}], viewers[{id,name}]` | Snapshot inteiro a cada mudança. A sala é pequena, então não vale fazer deltas. |
| B→S→V | `config` | `slot, epoch, video{codec,width,height,fps,bitrate}` | O servidor guarda na sala e repassa. Quem entra depois recebe junto com o `room`. |
| V→S | `watch` / `unwatch` | `slot` | Opt-in para receber mídia. A Activity dá `watch` sozinha, exceto para o próprio transmissor. |
| V→S | `need-key` | `slot` | Erro no decoder ou fila cheia. |
| S→B | `key-request` | — | Com coalescência: no máximo 1 a cada `KEY_MIN_INTERVAL`. |
| S→V | `slow` | `slot` | "Sua conexão está atrasando: pulando para o próximo quadro-chave". |
| V→S→B | `stats` | `fps, latencyMs, dropped` | Opcional. Painel do transmissor. |
| B→S | `stop` | — | Encerra a transmissão. |
| S→C | `ended` | `slot, reason` | `stopped`, `disconnected`, `left-voice`, `replaced`. |
| S→C | `error` | `code, message` | — |

**Códigos de fechamento:**
- 4001: auth inválida ou expirada
- 4003: não está na instância ou na call
- 4009: sala já tem transmissor
- 4010: substituído (mesmo usuário conectou de novo)
- 4011: sala encerrada

### 4.3 Regras de keyframe e backpressure

**Servidor, estado por espectador e slot:** `idle → waitKey → live`.
- `watch` → `waitKey` e `key-request` para o transmissor.
- Em `waitKey`, descarta deltas. No primeiro `KEY`, passa a `live` e envia.
- Em `live`, se `ws.bufferedAmount > 2 MiB`: descarta, volta a `waitKey`, pede keyframe e manda `slow` uma vez.
  - Depois de um descarte, o próximo delta não decodifica. Por isso **sempre** volta a esperar keyframe.
- Pedidos de keyframe são agregados por transmissor: no máximo 1 por segundo. Isso evita que um espectador lento gere uma tempestade de keyframes para todos.

**Transmissor:**
- **Descarta antes do encode**, com `encoder.encodeQueueSize > 2` ou `ws.bufferedAmount > 1 MiB`. Quadro que não entrou no encoder não quebra a cadeia de referência, então não precisa de keyframe.
- **Tela parada não gera quadros** (o Chrome só emite quando algo muda). Guarda um clone do último `VideoFrame`. No `key-request`, reencoda com `new VideoFrame(last, {timestamp: agora})` e `{keyFrame: true}`.
- Mudou o tamanho da janela capturada: arredonda para par, `epoch++`, reconfigura, manda `config` e gera keyframe.
- Encoder não acompanha (fila cheia por mais de 3 s): sugere na UI baixar para 720p30.

**Espectador:**
- Recebeu `config`: roda `VideoDecoder.isConfigSupported` e configura com `optimizeForLatency: true`.
- Descarta pacote de outro `epoch`. Com `needKey`, descarta deltas.
- `decodeQueueSize > 3`, erro no decoder ou buraco em `seq` → `reset()` e reconfigura, `needKey = true`, `need-key` (limitado a 1 por segundo).
- Renderiza só o quadro mais recente: o callback de output guarda 1 `VideoFrame` e fecha o anterior. No `requestAnimationFrame`, faz `drawImage` e depois `frame.close()`. **Todo caminho fecha o frame.**
- Overlay de stats: fps, latência (`relógioServidor − captureMs`), Mbps, descartes.

### 4.4 Constantes (`packages/protocol/src/limits.ts`)
- **Backpressure e filas:** `VIEWER_HIGH_WATER` 2 MiB · `BROADCASTER_HIGH_WATER` 1 MiB · `ENCODE_QUEUE_MAX` 2 · `DECODE_QUEUE_MAX` 3 · `KEY_MIN_INTERVAL` 1000 ms
- **Validade de tokens:** `SHARE_TICKET_TTL` 60 s · `PASS_TTL` 5 min · `SESSION_TTL` 12 h
- **Salas e conexões:** `ROOM_GRACE` 12 s · `BROADCASTER_RECONNECT_GRACE` 10 s · `PING` 15 s (morto após 45 s) · `VOICE_RECHECK` 60 s
- **Tamanhos máximos:** `MAX_PACKET` 4 MiB (ajustar pelo T4) · `MAX_CONTROL` 16 KiB

**Presets.** O codec é escolhido com `VideoEncoder.isConfigSupported`: primeiro Main, depois Baseline; `prefer-hardware`, depois `no-preference`.

| Preset | Máx. | fps | Bitrate (VBR) | Main | Baseline |
|---|---|---|---|---|---|
| 720p30 | 1280×720 | 30 | 2,5 Mbps | `avc1.4d001f` | `avc1.42e01f` |
| **1080p30** (padrão) | 1920×1080 | 30 | 4,5 Mbps | `avc1.4d0028` | `avc1.42e028` |
| 1080p60 | 1920×1080 | 60 | 7 Mbps | `avc1.4d002a` | `avc1.42e02a` |

Encoder: `latencyMode: 'realtime'`, `avc: {format: 'annexb'}`, trilha com `contentHint = 'detail'`. Captura: `getDisplayMedia({video: {width: {max}, height: {max}, frameRate: {max}}, audio: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include'})`.

## 5. Fluxo de autenticação

**Tokens:**

| Token | Formato | Validade | Liga a | Para quê |
|---|---|---|---|---|
| `session` | HMAC-SHA256 `base64url(payload).base64url(mac)` | 12 h | usuário (id, nome, avatar) | `Authorization: Bearer` na API HTTP |
| `pass` | HMAC | 5 min | usuário + sala + papel | `hello` do WS. Reutilizável dentro da validade, para reconexão. |
| `shareTicket` | 32 bytes aleatórios, Map em memória | 60 s, **uso único** | usuário + sala | Só para levar a identidade da Activity até a aba externa |

**Sequência:**
1. **Activity:** `new DiscordSDK(CLIENT_ID)`, depois `await sdk.ready()`. Aqui já existem `sdk.instanceId`, `sdk.guildId` e `sdk.channelId`.
2. **Activity:** `sdk.commands.authorize({client_id, response_type: 'code', state: '', prompt: 'none', scope: ['identify']})` devolve `code`. Só `identify`: a guilda e o canal são validados no servidor.
3. **Activity → Servidor:** `POST /api/auth/activity {code}`, com URL relativa, que passa pelo proxy.
4. **Servidor → Discord:**
   - `POST /api/oauth2/token` (client_id, client_secret, `authorization_code`, code) devolve `access_token`.
   - `GET /users/@me` devolve o usuário.
   - O servidor emite `session` e responde `{access_token, session, user}`.
5. **Activity:** `sdk.commands.authenticate({access_token})`.
6. **Activity → Servidor:** `POST /api/rooms/join {instanceId}` com Bearer `session`.
7. **Servidor → Discord (Bot token):** `GET /applications/{appId}/activity-instances/{instanceId}` devolve `{location: {guild_id, channel_id}, users: [...]}`.
   - Exige usuário ∈ `users` e `guild_id` ∈ `ALLOWED_GUILD_IDS`. Cache de 10 s.
   - 404 → 4003.
8. **Servidor:** cria ou recupera a sala `guild:channel`, emite `pass{role: viewer}` e devolve `{roomId, pass}`.
9. **Activity:** abre `new WebSocket('wss://' + location.host + '/ws')`, envia `hello {pass}`, recebe `welcome` e `room`. Se houver transmissor, faz `watch` automático.
10. **"Compartilhar tela"** chama `POST /api/rooms/:roomId/share-ticket` (Bearer). O servidor:
    - revalida a presença (passo 7, com cache);
    - com `REQUIRE_VOICE=true`, chama `GET /guilds/{guild}/voice-states/{userId}` e exige `channel_id` igual ao da sala;
    - confere se o slot está livre ou é do próprio usuário;
    - emite `shareTicket` e devolve `{url: PUBLIC_URL + '/share.html#t=' + ticket}`.
11. **Activity:** `sdk.commands.openExternalLink({url})`.
    - Se voltar `opened: false` (usuário cancelou o aviso "sair do Discord"), mostra "Tentar de novo".
    - O ticket vai no **fragmento `#`**: não aparece em logs nem no Referer.
12. **Aba externa:**
    - Lê `location.hash` e apaga com `history.replaceState`.
    - `POST /api/share/redeem {ticket}`: o servidor consome o ticket e devolve `{session, pass{role: broadcaster}, roomId, user}`.
    - Abre `wss://<túnel>/ws` direto, sem passar pelo proxy do Discord, e manda `hello`.
    - Mostra "Transmitindo como X na call Y" e o seletor de preset.
13. **Reconexão:**
    - Espectador: repete o passo 6.
    - Transmissor: `POST /api/rooms/:roomId/pass {role: broadcaster}` com a `session` da aba (fica em `sessionStorage`), que revalida o voice state.
14. **Durante a transmissão:** a cada 60 s o servidor revalida o voice state do transmissor. Se ele saiu da call, envia `ended {reason: 'left-voice'}`. Assim uma aba esquecida não fica transmitindo.

**Defesas:**
- Checagem de `Origin` no upgrade do WS: `https://{CLIENT_ID}.discordsays.com`, a origem de `PUBLIC_URL` e `localhost` em dev.
- Comparação HMAC com `timingSafeEqual`.
- Rate limit em `/api/auth/*` e `/api/share/*`.
- Segredos só no servidor.
- Limite de tamanho e taxa por conexão.
- Assinaturas do proxy do Discord (`X-Signature-Ed25519`) ficam como endurecimento futuro.

**Modo dev sem Discord:** `POST /api/auth/dev {name}` só existe com `DEV_AUTH=1` **e** para requisição local (Host `localhost`, sem cabeçalhos de proxy). Ele entra na sala `dev:local`. Com isso dá para testar transmissor e player com duas abas locais.

**API HTTP:**
- `POST /api/auth/activity`
- `POST /api/auth/dev`
- `POST /api/rooms/join`
- `POST /api/rooms/:id/share-ticket`
- `POST /api/share/redeem`
- `POST /api/rooms/:id/pass`
- `GET /healthz`
- `GET /ws` (upgrade)

## 6. Discord Developer Portal, passo a passo

1. **Criar o app:** https://discord.com/developers/applications → *New Application* → nome ("Telão"). Você aceita os termos.
2. **General Information:** copie o *Application ID* para `DISCORD_CLIENT_ID` e `VITE_DISCORD_CLIENT_ID`.
3. **OAuth2:**
   - *Reset Secret* → `DISCORD_CLIENT_SECRET`.
   - Em *Redirects*, adicione `https://127.0.0.1`. É um placeholder exigido pelo fluxo do SDK.
4. **Installation:** marque *Guild Install* (e *User Install*, como a doc recomenda). Em *Install Link*, deixe *None*.
5. **Bot:**
   - *Reset Token* → `DISCORD_BOT_TOKEN`.
   - *Public Bot*: **desligado**.
   - *Requires OAuth2 Code Grant*: desligado.
   - **Nenhuma Privileged Gateway Intent.** Não há conexão de gateway, só REST.
6. **Convidar o bot:** *OAuth2 → URL Generator* → escopos `bot` + `applications.commands`, permissões **View Channels** + **Connect**. Sem isso, o endpoint de voice state recusa canais que o bot não vê. Abra a URL e escolha o servidor.
7. **Activities → Settings:**
   - *Enable Activities*. Isso cria o Entry Point Command "Launch".
   - Plataformas: Desktop, e iOS/Android se quiser testar no celular.
   - Orientação no celular: desbloqueada ou paisagem.
8. **Activities → URL Mappings:**
   - Mapping raiz: PREFIX `/` → TARGET `xxxx.trycloudflare.com` (sem `https://` e sem caminho).
   - Não precisa de outros mappings: estáticos, `/api` e `/ws` vão para a mesma origem.
   - **Atualize sempre que o túnel reiniciar.** O `scripts/tunnel.mjs` imprime o valor e copia para a área de transferência.
9. **App Testers:** adicione os amigos pelo username (limite de 50). Cada um precisa aceitar o convite.
10. **Servidor:** confirme que tem **menos de 25 membros**. Copie o ID do servidor (Modo Desenvolvedor → botão direito → Copiar ID) para `ALLOWED_GUILD_IDS`.
11. **Abrir:** entre num canal de voz → ícone de Activities (🚀) → "Telão". Se não aparecer, ative Configurações → Avançado → *Modo Desenvolvedor*.
12. **Depurar:** use o **Discord web no Chrome**. A Activity roda lá com o DevTools normal. No app desktop o DevTools vem desligado por padrão.

`.env`:

```
DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_BOT_TOKEN, ALLOWED_GUILD_IDS, SESSION_SECRET,
PORT=8787, PUBLIC_URL (vazio = descoberto pelo túnel), REQUIRE_VOICE=true, DEV_AUTH=0
```

## 7. Rotina de hospedagem (PC + Quick Tunnel)

- `pnpm start`:
  1. faz o build do web;
  2. `scripts/tunnel.mjs` roda `cloudflared tunnel --url http://localhost:8787 --metrics 127.0.0.1:20241`;
  3. lê `GET http://127.0.0.1:20241/quicktunnel` para obter o `hostname`;
  4. inicia o servidor com `PUBLIC_URL`;
  5. imprime **"Atualize o URL Mapping para: xxxx.trycloudflare.com"** e copia com `clip`.
- `pnpm dev`: roda `vite build --watch` e `tsx watch`. O túnel é opcional. Com `DEV_AUTH=1` você testa em `http://localhost:8787` sem o Discord.
- **Plano B (T2b, só se o T4 reprovar o Quick Tunnel ou a troca de URL ficar insuportável).** Com CGNAT há duas saídas grátis:
  1. **VM Always Free da Oracle** (São Paulo ou Vinhedo): IP público, 10 TB/mês de saída, DuckDNS + Caddy na VM. O relay sai do seu PC e passa a funcionar mesmo com ele desligado. Pede cartão só para verificação; capacidade ARM pode faltar; a Oracle recupera instâncias gratuitas ociosas.
  2. **Túnel nomeado + domínio grátis** (subdomínio gratuito delegado ao Cloudflare). A URL fica fixa e acaba a edição do mapping, mas o risco de termos e throttling da Cloudflare continua (R3).

  A escolha é feita com os números do T4. Não precisa decidir agora.

## 8. Riscos e pontos de falha

| # | Risco | Impacto | Mitigação e como detectar |
|---|---|---|---|
| R1 | **Limites não documentados do proxy do Discord:** tamanho de mensagem WS (Workers passou de 1 MiB para 32 MiB, mas o proxy do Discord não publica o dele), vazão por conexão, idle timeout, duração máxima | Keyframe grande derruba o WS; conexão cai | **Spike T4** mede tudo antes do resto. Campo `reserved` já previsto para fragmentar. Ping a cada 15 s. Reconexão com backoff. |
| R2 | **Latência extra:** espectador → borda CF → worker do Discord → túnel CF → PC | Mais ~20–80 ms | Overlay com `captureMs`. Meta: menos de 300 ms ponta a ponta. |
| R3 | **Quick Tunnel:** URL muda a cada reinício, sem SLA. Os termos do CDN da Cloudflare restringem servir vídeo em planos não-Enterprise; 10 × 4,5 Mbps ≈ 40 GB por sessão de 2 h | Mapping manual; possível throttling ou bloqueio | Script automatiza a descoberta da URL. Medir a vazão sustentada no T4. Se houver throttling, plano B (T2b): VM Oracle Always Free, que tira a Cloudflare do seu lado. Por causa do CGNAT não há rota direta ao PC. |
| R4 | **Banda do servidor:** N × bitrate. 10 espectadores dão 45 Mbps (1080p30) ou 70 Mbps (1080p60), mais ~5–7 Mbps de ingestão | Folgado nos seus 800 Mbps | Stats por espectador. Os **amigos que transmitem** precisam de 10 Mbps ou mais de upload para 1080p60. No celular, 1080p30 gasta cerca de 2 GB/h. |
| R5 | **TCP e head-of-line:** um espectador com perda trava só a própria fila | Ele cai para "só keyframes" | Descarte para `waitKey` e coalescência de 1 keyframe/s protegem os outros. Uma segunda camada de qualidade (simulcast) fica para depois. |
| R6 | **Codecs:** o encode H.264 via WebCodecs exige Chrome/Edge (Firefox não tem `MediaStreamTrackProcessor`). O decode no Electron do Discord e no WebView do celular ainda não foi verificado. No iOS, `VideoDecoder` existe desde o 16.4, mas `AudioDecoder` Opus só no iOS 26 (afeta a v0.2). | Tela preta para parte do grupo | **Spike T5** com matriz de `isConfigSupported` em cada cliente. Main→Baseline. Annex-B. Mensagem clara quando não houver suporte. |
| R7 | **Throttling da aba externa em segundo plano** (você vai estar no jogo, não na aba) | fps cai ou para | Pipeline no **Worker**: `processor.readable` transferido e WS dentro do worker. Teste de 10 min ou mais com a aba oculta (T13/T17). |
| R8 | **Encoder sem hardware** (GPU antiga, RDP) | CPU alta, fila cheia | `prefer-hardware` → `no-preference`. A UI sugere 720p30 quando a fila fica cheia. |
| R9 | **Vazamento de `VideoFrame`** | Memória de GPU esgota em minutos | `close()` em todos os caminhos. Soak de 1 h (T17). O aviso "garbage collected without being closed" conta como falha. |
| R10 | **`openExternalLink`:** mostra aviso "sair do Discord", abre o navegador **padrão** (pode não ser Chromium), clientes antigos devolvem `null` | O fluxo trava | Fragmento com ticket de 60 s. Botão "Tentar de novo". A página detecta falta de suporte e oferece copiar o link para outro navegador. |
| R11 | **Regras de app não verificado:** até 50 testers, cada um aceita o convite e liga o Application Test Mode. O limite de 25 membros **não barrou** dono nem tester num servidor de ~53 (medido em 2026-09-23), mas o Discord pode passar a aplicá-lo | A Activity some se o Discord mudar a regra | Modo link (v0.4). O player não depende do SDK (`src/media/player.ts`). |
| R12 | **Política do Discord:** usar uma Activity para levar vídeo a usuários do BR pode ser visto como contorno da restrição, e o app pode ser desativado | Perde a Activity | Projeto privado e sem publicação. Modo link como plano B. Nada de mídia gravada no servidor. |
| R13 | **Rate limit da API do Discord** | 429 em horários de pico | Cache de 10 s em activity-instances e 30 s em voice-states. Respeitar `retry_after`. |
| R14 | **Servidor exposto na internet via túnel** | Abuso de banda | Tudo exige token. Allowlist de guildas. Checagem de Origin. Limite de tamanho e taxa. `DEV_AUTH` só em localhost. |
| R15 | **Reinício do servidor ou queda do túnel** zera o estado em memória | Todos desconectam | Clientes reconectam com backoff e renovam o `pass`. O transmissor reenvia `config` e keyframe. Grace de 10 s para o transmissor. |

## 9. Tarefas da v0.1 (em ordem; cada uma testável)

> Antes da T1, escolher a pasta do projeto (ex.: `Documents\telao`). Esta sessão está numa pasta temporária.

| # | Tarefa | Pronto quando |
|---|---|---|
| T1 | Esqueleto: pnpm workspaces, tsconfig base, Vitest, Fastify servindo `apps/web/dist`, `/healthz` | `pnpm test` passa; `curl localhost:8787/healthz` devolve `ok` |
| T2 | `scripts/tunnel.mjs` + `pnpm start` (seção 7) | `https://xxxx.trycloudflare.com/healthz` abre no celular pelo 4G |
| T2b | *(condicional, depois do T4)* Plano B de hospedagem: VM Oracle Always Free ou túnel nomeado com domínio grátis (seção 7) | Critério do T4 (10 Mbps sustentados por 2 min) passa na nova rota |
| T3 | Portal configurado (seção 6) + Activity mínima: `ready()` e exibição de `instanceId`/`channelId` | Abre no seu canal de voz no desktop e no Discord web |
| T4 | **Spike: limites do proxy** (`spike.html`, descartável): RTT, mensagens de 256 KB / 1 / 2 / 4 MiB, 10 Mbps servidor→cliente por 2 min, 120 s ocioso | Resultados em `docs/medicoes.md`; decidido se precisa de fragmentação e qual `MAX_PACKET` |
| T5 | **Spike: codecs** (`caps.html`): matriz de `VideoDecoder`/`AudioDecoder.isConfigSupported` na Activity (desktop, web, Android, iOS) e de `VideoEncoder` (HW/SW) no PC de cada transmissor | Matriz em `docs/medicoes.md`; codec padrão confirmado |
| T6 | `packages/protocol`: header, schemas de controle, `limits.ts`, presets (TDD) | Testes de ida e volta, u64/wrap de `seq`, rejeição de versão e tamanho inválidos |
| T7 | `tokens.ts` (session/pass/ticket) + `POST /api/auth/activity` + `POST /api/auth/dev` | Testes unitários (expiração, adulteração, uso único); rota com `fetch` do Discord mockado |
| T8 | `discord.ts`: activity-instances, voice-states, cache, 429 | Testes com mock; chamada real contra uma instância aberta devolve o seu canal |
| T9 | `POST /api/rooms/join` + WS `hello/welcome/room/ping` + Activity com login e lista da sala | Duas contas veem uma à outra na lista; guilda fora da allowlist recebe 4003 |
| T10 | `rooms.ts` (lógica pura, TDD): ciclo da sala (grace de 12 s), 1 transmissor, watch/unwatch, `waitKey/live`, coalescência de keyframe, descarte com `bufferedAmount` | Testes com sockets falsos cobrindo as regras da seção 4.3 |
| T11 | `relay.ts` sobre `ws` real + `fake-broadcaster.ts` + `smoke.ts` | Smoke: o primeiro pacote de quem entra atrasado é KEY; espectador "pausado" é descartado sem afetar os outros; transmissor cai → `ended` |
| T12 | Share ticket + botão na Activity + `share.html` (resgate, limpeza do hash, WS como transmissor) | Clique na Activity → Chrome abre "Conectado como X na call Y"; o mesmo link falha na segunda vez e depois de 60 s |
| T13 | Transmissor: `getDisplayMedia` → Worker (TrackProcessor → VideoEncoder) → pacotes; presets; descarte antes do encode; keyframe sob pedido com o último quadro; reconfiguração por tamanho | Local com `DEV_AUTH`: stats de fps, bitrate e fila coerentes com o preset; **aba minimizada com um jogo rodando** por 10 min mantém o fps (ou o aviso de "baixe o preset" aparece) |
| T14 | Player: config → VideoDecoder, gating, render do último quadro, `close()`, reset em erro, `need-key`, overlay de stats | Local: aba A transmite, aba B assiste, menos de 150 ms na mesma máquina; com throttling de rede no DevTools recupera por keyframe |
| T15 | Ponta a ponta no Discord: você transmite e 2 ou mais amigos assistem (1 no celular); troca de preset em tempo real | Checklist: 3 presets funcionam; latência, CPU e Mbps por espectador anotados |
| T16 | Robustez: reconexão (espectador e transmissor), grace do transmissor, revalidação do voice state a cada 60 s, botão Parar, `pagehide` → `stop` | Reiniciar o servidor no meio da transmissão → os dois lados voltam em ~5 s; sair da call encerra a transmissão |
| T17 | Soak: 1 h, 3 ou mais espectadores, aba de transmissão em segundo plano | Memória estável (Gerenciador de tarefas do Chrome), sem aviso de VideoFrame, latência estável |
| T18 | Docs: README (setup, portal, rotina do túnel), `docs/protocolo.md`, `docs/medicoes.md` | Um amigo consegue seguir o README e rodar como App Tester |

Se T4 ou T5 invalidarem alguma premissa (ex.: limite de mensagem de 1 MiB ou H.264 indisponível no Discord mobile), paro e reviso o protocolo antes da T6.

## 10. Verificação
- **Automática:** `pnpm test` (protocol, tokens, discord mockado, rooms) e `pnpm smoke` (relay com clientes ws falsos: keyframe, backpressure, isolamento de salas, fim da transmissão).
- **Local, sem Discord:** `DEV_AUTH=1 pnpm dev`, duas abas em `localhost:8787`, uma transmitindo e outra assistindo. Checar o overlay de stats.
- **No Discord:** checklist do T15 e soak do T17. Registrar números em `docs/medicoes.md`: latência p50/p95, Mbps por espectador, CPU do transmissor e do servidor.
- **Playwright opcional:** Chrome de marca (`channel: 'chrome'`) com `--auto-select-desktop-capture-source` para automatizar T13 e T14.

## 11. Depois da v0.1 (o que já está previsto no desenho)
- **v0.2, áudio de aba:**
  - `kind = 2`, Opus 48 kHz via `AudioEncoder`, `config.audio`;
  - buffer de ~80 ms, com reset acima de 320 ms;
  - clique para ativar o `AudioContext`;
  - no iOS depende de `AudioDecoder` (iOS 26+).
- **v0.3, vários transmissores:** o `slot` 0–3 já está no cabeçalho, e `room.broadcasters` já é uma lista.
- **v0.4, modo link:**
  - o mesmo `player.ts` com outro adaptador de auth (OAuth web);
  - **exige URL fixa** para o redirect URI. Com CGNAT isso significa VM ou túnel nomeado com domínio grátis (plano B da seção 7);
  - WebRTC/LiveKit só neste modo.

## Fontes
- Discord, [Networking](https://docs.discord.com/developers/activities/development-guides/networking): proxy `discordsays.com`, sem WebRTC, URL mappings
- Discord, [Building an Activity](https://docs.discord.com/developers/activities/building-an-activity.md): authorize/token/authenticate, mapping `/`, cloudflared
- Discord, [Multiplayer Experience](https://docs.discord.com/developers/activities/development-guides/multiplayer-experience.md): `GET /applications/{id}/activity-instances/{instance}` com Bot token
- Discord, [Embedded App SDK](https://docs.discord.com/developers/developer-tools/embedded-app-sdk.md): `openExternalLink` devolve `{opened}`
- Discord, [Verified vs Unverified Activities](https://support-dev.discord.com/hc/en-us/articles/26576097154199-What-are-Verified-and-Unverified-Activities): menos de 25 membros, 50 testers
- Discord, [Voice Resource](https://discord.com/developers/docs/resources/voice): `GET /guilds/{guild}/voice-states/{user}`
- Cloudflare, [limite de mensagem WS de 1 MiB para 32 MiB](https://developers.cloudflare.com/changelog/2025-10-31-increased-websocket-message-size-limit)
- Referência: [Jc007zZ/discord-screen](https://github.com/Jc007zZ/discord-screen), `docs/como-funciona.md`
