# Protocolo WebSocket

Implementação: `packages/protocol` (usado pelo servidor e pelo navegador). Um único endpoint `/ws`:
**frames de texto** são controle em JSON, **frames binários** são mídia. A primeira mensagem do cliente
precisa ser `hello`.

A v0.3 leva vídeo H.264 (ou VP8 no modo compatível) e áudio opcional Opus (`kind = 2`) em até quatro transmissões por sala, nos slots de 0 a 3. A versão binária permanece 1. Desde a v0.3.1, cada espectador pode assistir várias transmissões ao mesmo tempo.

## Pacote de mídia (binário)

Cabeçalho de 24 bytes, big-endian, seguido do payload.

| Offset | Tipo | Campo | Regra |
|---|---|---|---|
| 0 | u8 | `version` | `1`. Outro valor → pacote recusado (`version`). |
| 1 | u8 | `kind` | `1` vídeo, `2` áudio. Outro valor → recusado (`kind`). |
| 2 | u8 | `flags` | bit0 = quadro-chave. Bits desconhecidos são ignorados. |
| 3 | u8 | `slot` | 0–3. Quem transmite envia 0; o servidor carimba com `setSlot` no relay. |
| 4 | u16 | `epoch` | Sobe a cada reconfiguração do encoder; dá a volta em 65536. |
| 6 | u16 | reservado | 0. Fragmentação não é necessária (8 MiB passam pelo proxy). |
| 8 | u32 | `seq` | Por (slot, kind), com volta. `seqGap(prev, next)` conta os pacotes perdidos. |
| 12 | u64 | `ptsUs` | Tempo de mídia em µs desde o início da transmissão. Inteiro ≥ 0. |
| 20 | u32 | `captureMs` | Relógio do servidor (mod 2³²) na hora do encode. `elapsedMs(captureMs, agora)` dá a latência, com sinal. |
| 24 | … | payload | H.264 Annex-B (SPS/PPS em todo keyframe), VP8 ou Opus, conforme config. |

Tamanho máximo: `MAX_PACKET_BYTES` (4 MiB).

## Mensagens de controle (JSON)

Todas têm o campo `t`. As do cliente passam por `parseClientMessage`, que recusa texto acima de
`MAX_CONTROL_CHARS` (`too-large`), JSON inválido (`json`) ou fora do schema (`schema`) e **descarta campos extras**.

### Cliente → servidor

| `t` | Campos | Quem envia |
|---|---|---|
| `hello` | `v: 1`, `pass` (1–2048 caracteres) | todos, primeira mensagem |
| `ping` | `c` (horário do cliente) | todos, a cada 15 s |
| `config` | `epoch` (u16), `video {codec avc1.XXXXXX ou vp8, width, height, fps 1–60, bitrate 0,1–20 Mbps}`, `audio?` (abaixo) | transmissor |
| `stop` | — | transmissor |
| `watch` | `slot` (0 a 3), `additive?` (booleano) | espectador |
| `unwatch` | `slot` (0 a 3) | espectador |
| `need-key` | `slot` | espectador |
| `video-fallback` | `slot`, `epoch` | espectador assistindo; pede VP8 após falha H.264 |
| `stats` | `slot?`, `fps`, `latencyMs`, `dropped` | espectador |

### Servidor → cliente

| `t` | Campos |
|---|---|
| `welcome` | `role`, `roomId`, `you`, `serverMs` |
| `pong` | `c` (ecoado), `s` (horário do servidor) |
| `room` | `broadcasters[{slot, user, config, since}]`, `viewers[]` (retrato completo a cada mudança) |
| `config` | `slot`, `epoch`, `video`, `audio?` |
| `video-fallback` | `slot`, `epoch`; relay encaminha uma vez por transmissão, validando espectador e epoch |
| `key-request` | — (para o transmissor, no máximo 1/s) |
| `slow` | `slot` (o espectador foi para "só keyframes") |
| `stats` | `from`, `fps`, `latencyMs`, `dropped` (para o transmissor) |
| `ended` | `slot`, `reason`: `stopped` · `disconnected` · `left-voice` · `replaced` |
| `error` | `code`, `message` |

### Estatísticas na implementação atual

`audio`, quando presente, contém `{codec: "opus", sampleRate: 48000, numberOfChannels: 1|2, bitrate: 6000..128000}`.
O transmissor atual usa estéreo a 96 kbps, blocos de 20 ms (960 amostras). O payload é Opus cru, sem Ogg e sem
`description`; todos os chunks de áudio são do tipo `key`. O retrato `room.broadcasters[].config` conserva esse campo.
Uma nova config sem `audio` remove o áudio anterior. O relay só envia áudio configurado do epoch atual, para
espectadores assistindo e já em estado `live`; os limites de congestionamento continuam valendo.

Vídeo e áudio compartilham epoch e origem de `ptsUs`, com sequências independentes por kind. A origem usa o
relógio monotônico da captura; o primeiro quadro ancora os timestamps de vídeo nessa origem. O player só
decodifica áudio após ativação do usuário, agenda uma janela inicial de 80 ms e reinicia o relógio acima de
320 ms de acúmulo ou em descontinuidade. O vídeo aguarda o horário correspondente nesse relógio, com no máximo
24 quadros retidos; sem áudio ativo, desenha o quadro mais recente. Isso requer validação de sincronia percebida
nos clientes reais. Detalhes em [audio-v02.md](audio-v02.md).

A linha do transmissor inclui `áudio N kbps` quando ativo; ela contabiliza os pacotes binários de áudio, inclusive
o cabeçalho, no último intervalo nominal de um segundo. As estatísticas de vídeo continuam separadas.

Cada quadro da Activity envia `stats` com o seu `slot` a cada 5 s: `fps` é a média das últimas cinco amostras de 1 s; `latencyMs` é a média
das medianas disponíveis nesses intervalos (0 se nenhuma estiver disponível); `dropped` é o acumulado do
player, reiniciado no reset da transmissão. Não são percentis da sessão inteira.

O servidor encaminha esses valores ao transmissor com `from`, mas a página de transmissão ainda não os
apresenta por espectador. Sua linha de estatísticas vem do Worker local: os descartes de PC/rede são do último
intervalo, nominalmente de 1 s, e o número em ms é RTT. A latência estimada captura→desenho aparece no vídeo
do espectador. Veja [teste-t17.md](teste-t17.md) para a coleta manual.

## Seleção e isolamento

O servidor atribui o menor slot livre. Cada usuário pode ocupar um slot por sala; reabrir substitui
somente sua conexão. Na queda, o slot fica reservado por 10 segundos. A reconexão preserva o slot,
atualiza `since` e limpa a config até o transmissor reenviá-la. O cliente recria a reprodução
quando muda slot, usuário ou `since`, mesmo que o codec e epoch coincidam.

Desde a v0.3.1, cada conexão de espectador pode manter vários `watch`. Com `additive: true`, o slot é somado
às inscrições; sem `additive`, o `watch` substitui todas, como na v0.3, e clientes antigos continuam
funcionando. `unwatch` remove só aquele slot. O servidor reenvia a config da escolha antes de solicitar um
keyframe. Áudio e vídeo só são enviados para os inscritos naquele slot; os players também filtram o slot.
Configuração, pedidos de keyframe, fallback, término e congestionamento não resetam outros slots. `stats`
com `slot` vai para o transmissor daquele slot; sem `slot`, só é encaminhado quando o espectador assiste
exatamente uma transmissão.
O limite de quatro é verificado na API e, definitivamente, no ingresso WebSocket; tickets não reservam vagas.
O código 4009 encerra a tentativa com mensagem, sem um ciclo de reconexão automática.

## Códigos de fechamento

| Código | Significado |
|---|---|
| 4001 | Autenticação inválida ou expirada |
| 4003 | Não está na instância da Activity ou na call |
| 4009 | Os quatro slots estão ocupados por outras pessoas |
| 4010 | Substituído (o mesmo usuário conectou de novo) |
| 4011 | Sala encerrada |

## Presets

| Preset | Resolução | fps | Bitrate | Main | Baseline |
|---|---|---|---|---|---|
| 720p30 | 1280×720 | 30 | 2,5 Mbps | `avc1.4d001f` | `avc1.42e01f` |
| 720p60 | 1280×720 | 60 | 4,5 Mbps | `avc1.4d0020` | `avc1.42e020` |
| **1080p30** (padrão) | 1920×1080 | 30 | 4,5 Mbps | `avc1.4d0028` | `avc1.42e028` |
| 1080p60 | 1920×1080 | 60 | 7 Mbps | `avc1.4d002a` | `avc1.42e02a` |

O teste `presets.test.ts` confere, pela Tabela A-1 do H.264, que o nível de cada codec comporta resolução × fps.
