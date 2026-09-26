# Medições dos spikes (T4/T5)

Resultados brutos em `lab-results/` (fora do git). Caminho medido, salvo indicação em contrário:
cliente → proxy do Discord (`1552149581297488023.discordsays.com`, borda GRU) → Cloudflare Quick Tunnel → PC (atrás de CGNAT, 800 Mbps de upload).

## Clientes testados

| Rótulo | Cliente | Data | SDK | Rede | Codecs |
|---|---|---|---|---|---|
| matheus-desktop | Discord desktop 1.0.9258 (Electron 42, Chrome 148), Windows | 2026-09-23 | ✓ | ✓ | ✓ |
| matheus-chrome-direto | Chrome 153, Windows, direto no túnel (caminho do transmissor) | 2026-09-23 | — | ✓ | ✓ |
| matheus-web | Discord web no Chrome 153, Windows | 2026-09-23 | ✓ | ✓ | ✓ |
| edu-discord-app | Discord desktop 1.0.9258 de App Tester, com Application Test Mode | 2026-09-23 | ✓ | ✓ | ✓ |
| vinas (rotulado "vinas-web") | Discord desktop 1.0.9258 de App Tester, com Application Test Mode | 2026-09-23 | ✓ | ✓ | ✓ |
| edu-web | Chrome 153, PC de amigo, aba em primeiro plano | 2026-09-23 | — | ✓ | ✓ |
| vinas-web | Chrome 153, PC de amigo, **aba minimizada com jogo rodando** | 2026-09-23 | — | ✓ | ✓ |

Celular (Android/iOS) está **fora do escopo por enquanto** (decisão de 2026-09-23): nem assistir nem transmitir.

## Rede (T4)

| Medida | Resultado | Observação |
|---|---|---|
| Conexão WS | 282 ms | Inclui o handshake TLS pelo proxy |
| RTT (20 amostras) | mín 25,2 · mediana 25,8 · p95 28,4 ms | |
| Maior mensagem, ↑ e ↓ | **8 MiB passou nos dois sentidos** | 4 MiB: 335 ms ↑ / 352 ms ↓ |
| 1 espectador, 25 Mbps × 120 s | 3600/3600 msgs, 25,01 Mbps, fila p95 4 ms (máx 186) | Sem acúmulo no servidor |
| 10 espectadores × 4,5 Mbps × 60 s (1080p30) | 45,0 Mbps no total, 0 perdas, fila p95 5–11 ms (máx 80) | Via proxy do Discord |
| 10 espectadores × 7 Mbps × 60 s (1080p60) | 70,0 Mbps no total, 0 perdas, fila p95 5–13 ms (máx 136) | Via proxy do Discord |
| Socket ocioso | **Derrubado com 1006 após ~125 s** | Proxy ou túnel encerra conexão calada |

### Direto no túnel, sem o proxy do Discord (Chrome 153, caminho do transmissor)

| Medida | Resultado | Comparação com o proxy |
|---|---|---|
| Conexão WS | 211 ms | 282 ms pelo proxy |
| RTT | mín 26,7 · mediana 27,4 · p95 30,3 ms | igual: o proxy do Discord não soma latência perceptível; quem domina é o túnel |
| Maior mensagem, ↑ e ↓ | 8 MiB nos dois sentidos | 8 MiB ↑ em 1077 ms (≈ 62 Mbps de subida pelo túnel) |
| 25 Mbps × 120 s | 3600/3600, 25,01 Mbps, fila p95 9 ms (máx 197) | igual |
| Socket ocioso | **também cai com 1006 após ~125 s** | o corte vem da Cloudflare (túnel), não do proxy do Discord |

### Discord web (Activity no Chrome 153)

Mesmo quadro do desktop: conexão 193 ms, RTT mediana 23,8 ms (p95 26,9), 8 MiB nos dois sentidos,
25 Mbps × 120 s sem perda (fila p95 9 ms), socket ocioso cai em ~125 s. `sdk.platform` vem `desktop` também no navegador.

Os testes com 10 espectadores rodaram de um script no próprio PC (`scratchpad/aggregate.mjs`, com `Origin` do discordsays): o upload do túnel, que é o gargalo real, foi exercitado de verdade.

### Cabeçalhos que chegam ao servidor

- `Origin` no upgrade do WS: `https://1552149581297488023.discordsays.com`
- `Host`: o hostname do túnel
- `cf-connecting-ip` / `x-forwarded-for`: IP de worker da Cloudflare (`2a06:98c0:3600::103`), **não** o IP do usuário
- Não vem nenhum cabeçalho `x-discord-*` (Proxy Authentication está desligado no Portal)

Direto no túnel (página de transmissão): `Origin` é a própria URL do túnel (a origem de `PUBLIC_URL`) e
`cf-connecting-ip` traz o IP público real de quem acessa.

## Codecs (T5), Discord desktop

| | Resultado |
|---|---|
| APIs | VideoDecoder, VideoEncoder, AudioDecoder, AudioEncoder, MediaStreamTrackProcessor, getDisplayMedia, OffscreenCanvas, Worker: todas presentes |
| `isConfigSupported` H.264 (Baseline/Main/High, níveis 3.1–4.2) | HW ✓ · SW ✓ |
| **Decode real, keyframe 1080p** | `prefer-hardware`: Baseline 7,7 ms ✓, Main 2,5 ms ✓ · **`prefer-software`: falha no `configure()`** ("Unsupported configuration") |
| Opus | decode ✓ · encode ✓ |
| Encode 1080p30 Main HW (90 quadros sintéticos) | 9,3 ms médio · keyframes 77 e 115 KB · delta médio 5,6 KB |

**`isConfigSupported` mente no Discord desktop:** diz que há decoder H.264 por software, mas o `configure()` com `prefer-software` falha. Na prática, lá dentro o H.264 só decodifica por hardware.

## Codecs (T5), Chrome 153 (transmissor)

| | Resultado |
|---|---|
| APIs | todas presentes, inclusive `MediaStreamTrackProcessor` e `getDisplayMedia` |
| Encoder H.264, os 3 presets × Main/Baseline | HW ✓ · SW ✓ |
| Decode real 1080p | HW e SW ✓ (Main: 2,3 ms HW / 6,8 ms SW) — no Chrome o software funciona, ao contrário do Discord desktop. Na Activity pelo Discord web, idem (Main 2,0 ms HW / 6,9 ms SW). |
| Encode 1080p30 Main HW | 7,1 ms médio · keyframes 77 e 115 KB · delta médio 5,6 KB |

## Transmissores amigos (Chrome 153, direto no túnel)

| | edu (aba visível) | vinas (aba minimizada, jogando) |
|---|---|---|
| Encoder H.264, 3 presets × Main/Baseline | HW ✓ · SW ✓ | HW ✓ · SW ✓ |
| Encode 1080p30 Main HW: médio / máx | **16,7 / 171 ms** | **50 / 358 ms** |
| Keyframes · delta médio | 77 e 116 KB · 5,8 KB | 94 e 169 KB · 12,1 KB |
| Decode real Main: HW / SW | 7,0 / 11,7 ms | **16,5 / 11,6 ms** (HW mais lento que SW) |
| RTT | 31,5 ms | 29,5 ms |
| Upload de 8 MiB | 734 ms (≈ 90 Mbps) | 176 ms (≈ 380 Mbps) |
| 25 Mbps × 120 s ↓ | sem perda | sem perda |

**Transmitir jogando disputa a GPU com o jogo.** Com o jogo rodando, o encoder de hardware do vinas levou 50 ms
por quadro em média, com picos de 358 ms, e até o decoder de hardware ficou mais lento que o de software. 1080p30 pede
≤ 33 ms por quadro e 1080p60 pede ≤ 16,7 ms. Não dá para separar quanto disso foi a GPU ocupada e quanto foi o
throttling da aba minimizada: o benchmark do laboratório marca o ritmo com `setTimeout` na thread principal. O
transmissor real (T13) roda num Worker, puxado pela própria captura, e precisa ser testado nessa mesma situação.

O upload dos dois amigos sobra para qualquer preset (7 Mbps no 1080p60).

## App Testers dentro do Discord

Sem o Application Test Mode, a Activity não aparece para App Testers, mesmo com o convite aceito e na mesma call.
Com ele ligado (Application ID + origem **Discord Proxy**), os dois amigos abriram a Activity e caíram
**na mesma instância** (`instanceId` igual), no servidor `1203685706422034512`, que é diferente do servidor dos testes
do dono (`1001314686576373842`).

- No Discord desktop dos dois, o decode H.264 por software também falha e o por hardware funciona: D5 vale em 3 máquinas.
- Rede igual aos outros testes: RTT 28–33 ms, 8 MiB nos dois sentidos, 25 Mbps sem perda, ocioso cai em ~125 s.

## Decisões

| # | Decisão | Motivo |
|---|---|---|
| D1 | **Sem fragmentação.** `reserved` continua 0. `MAX_PACKET` fica em 4 MiB. | 8 MiB passaram nos dois sentidos; keyframes reais ficam em 100–300 KB. |
| D2 | **Ping de aplicação obrigatório a cada 15 s** (JSON `ping`/`pong`, não só ping de protocolo WS), **nos dois caminhos** (Activity e página de transmissão). Servidor derruba cliente sem tráfego há 45 s. | Conexão calada morre em ~125 s, com ou sem o proxy do Discord (o corte é da Cloudflare). |
| D3 | Checagem de `Origin` no upgrade: aceitar `https://{DISCORD_CLIENT_ID}.discordsays.com` e a origem de `PUBLIC_URL`. | Confirmado nos dois caminhos: a Activity manda o discordsays, a página de transmissão manda a URL do túnel. |
| D4 | Limite de taxa por **usuário autenticado**, nunca por IP. | O IP que chega é da Cloudflare. |
| D5 | Decoder com `hardwareAcceleration: 'no-preference'` (nunca `prefer-software`). O player faz uma **decodificação real de teste** ao abrir, sem confiar só em `isConfigSupported`. | Software H.264 indisponível no Discord desktop apesar do "sim" do `isConfigSupported`. |
| D6 | Codec padrão **H.264 Main** (Baseline como fallback do encoder). | Decode mais rápido no teste e ~13% menor que Baseline no mesmo quadro. |
| D7 | Quick Tunnel **basta por enquanto**; plano B (T2b) não é necessário agora. Reavaliar no soak de 1 h (T17). | 70 Mbps sustentados por 60 s sem perda nem fila. Throttling de longo prazo ainda não medido. |
| D8 | **1080p30 continua o padrão**; 1080p60 só como opção. O transmissor mostra quando o encoder não acompanha e sugere baixar o preset. | Jogando, o encoder de hardware de um amigo levou 50 ms/quadro (picos de 358 ms): não sustenta 60 fps e fica no limite em 30. |
| D9 | O critério de aceite da T13 e o soak (T17) incluem **aba minimizada com um jogo rodando**, não só aba oculta. | É o uso real, e foi exatamente o cenário que mais degradou. |
| D10 | App Testers precisam de **Modo Desenvolvedor + Application Test Mode com o Application ID** (origem "Discord Proxy") para ver a Activity. Está no README. | Sem isso não viam o app; com isso, os dois abriram e compartilharam a mesma instância. |
| D11 | **Não depender do limite de 25 membros:** o grupo usa a Activity como App Testers (até 50). Verificação do app e modo link ficam como plano B, não como pré-requisito do servidor futuro. | Dono e App Tester abriram a Activity num servidor de ~53 membros. |
| D12 | **Só quem abre a Activity precisa ser App Tester com Test Mode.** Quem entra numa instância já aberta (pelo perfil de quem está nela, no canal de voz) não precisa de nada. | Segunda conta sem nenhuma configuração entrou e assistiu (T15). |

## Pendências

- **Servidor futuro com mais de 25 membros** (`1029895435223040020`): pelo teste acima, deve funcionar para quem for
  App Tester com o Test Mode ligado (limite de 50 testers). Confirmar lá antes de migrar. Se o Discord passar a
  aplicar o limite, as saídas continuam sendo a verificação do app ou o modo link (v0.4).

### Verificação real da T8 (2026-09-23)

Com a Activity aberta pelo dono no servidor `1151943113036812308`, `getActivityInstance` devolveu a instância com o
dono na lista de `users` e o canal `1151943117004611637`, e `getVoiceChannel` (token do bot) devolveu **o mesmo canal**.

**Esse servidor tem ~53 membros e a Activity abriu para o dono e para um App Tester** (edu, com Application Test
Mode), os dois na **mesma instância**. Na prática, a regra de "menos de 25 membros" não barrou quem é da equipe ou
App Tester com o Test Mode ligado. A conexão do edu passou pela borda GIG (Rio) da Cloudflare: RTT 45 ms, contra
~28 ms pela GRU; o resto igual aos outros testes.

Servidor de testes oficial: `1151943113036812308` (`ALLOWED_GUILD_IDS`), desde 2026-09-23.

## Primeira transmissão real (T15, 2026-09-23)

Dono transmitindo um vídeo do YouTube pelo **Brave** (Chromium), captura de janela 1920x872, preset 1080p30;
espectador numa **segunda conta do próprio dono**, no Discord web (Chrome), mesmo PC.

| Ponta | Resultado |
|---|---|
| Página de transmissão | 1920x872 · 30 fps · 5,05 Mbps · RTT 25 ms |
| Activity do espectador | 1920x872 · 31 fps · 5,86 Mbps · **36 ms da captura ao quadro desenhado** |
| Trocar a qualidade ao vivo | funcionou |
| "Parar de compartilhar" na barra do Brave | encerrou a transmissão |
| Aba minimizada + jogo aberto | continuou, mas depois de um tempo travou algumas vezes e o espectador contou "3 descartados" |

- O Bitrate passou um pouco do alvo (4,5 Mbps) em vídeo com muito movimento: é VBR, esperado.
- Os descartes foram contados no **espectador**, que estava no mesmo PC do jogo e do transmissor: GPU dividida
  entre jogo, encoder e decoder. Repetir com o espectador em outro PC e anotar a linha da página de transmissão
  (`descartados: N PC, M rede`) para saber se o encoder também sofreu.
- **A segunda conta entrou na Activity pelo perfil do dono no canal de voz ("entrar na atividade") sem ser App
  Tester e sem Application Test Mode.** Só quem abre a instância precisa estar liberado (D12). Antes era
`1001314686576373842`; os App Testers usaram `1203685706422034512`, onde o dono não é moderador e não pode
convidar o bot.

## Preparação da T17 e documentação (2026-09-23)

**T17 ainda não executada:** sem amigos disponíveis para a sessão nesta etapa. Nenhuma medição de uma hora
foi adicionada. Roteiro, critérios de aceite e ficha estão em [teste-t17.md](teste-t17.md). O cenário completo
usa 3 ou mais espectadores em outros PCs, jogo ativo e página de transmissão minimizada; com menos
participantes, registrar o diagnóstico como parcial.

- `npm test`: **21 arquivos, 294 testes aprovados** nesta preparação.
- `npm run typecheck`: aprovado para protocol, server e web.
- `npm run build`: aprovado.
- Verificação HTTP em memória com a configuração local: `/healthz`, `/` e `/share.html` responderam 200;
  `/lab/headers`, `/lab/results` e `/api/auth/dev` responderam 404. A página estática `/lab.html` continua
  acessível (200), como previsto. Instância de verificação encerrada ao fim, sem abrir porta ou túnel.
- `LAB=0` aplicado no `.env` local e no exemplo. Laboratório e amostras mantidos para diagnóstico opcional.
- README e [guia dos amigos](guia-amigos.md) atualizados; validação do guia por um amigo ainda pendente.

Conferência das métricas com o código: descartes de **PC/rede no transmissor são por intervalo de 1 s** e
zeram após o envio das estatísticas; os do espectador são acumulados pelo player até seu reset. O número em
ms do transmissor é **RTT**. A latência estimada da captura ao desenho aparece **no canto do vídeo do espectador**.
Checkpoints manuais não permitem afirmar um p95 da hora inteira.

Conferência da D5: o laboratório faz decode real de amostras; o player atual usa `no-preference` diretamente
na transmissão, sem o autoteste prévio descrito na decisão. Os resultados medidos de incompatibilidade de
`prefer-software` continuam válidos como histórico dos clientes testados.

Para concluir: executar a sessão, registrar duração, clientes, memória, latência e ocorrências; investigar
travamentos se houver e só então atualizar T17/T18 no estado do projeto.

## Áudio de aba da v0.2 — verificação local (2026-09-23)

O dono adiou explicitamente a T17 e escolheu adiantar áudio de aba. A implementação está pronta para o
aceite curto no Discord descrito em [audio-v02.md](audio-v02.md). **Não há novos resultados de soak.**

- `npm test`: **26 arquivos, 327 testes aprovados**.
- `npm run typecheck`: aprovado nos três workspaces; `npm run build`: aprovado.
- Testes críticos comprovados com quatro mutações detectadas: superfície de aba, fechamento de AudioData
  do transmissor, limite de frames do player e créditos do AudioWorklet. Código restaurado antes da suíte final.
- Teste sintético em navegador Chromium embutido, servidor separado no localhost:8788, `DEV_AUTH=1`,
  `LAB=0`, uma aba transmitindo imagem + tom de 440 Hz e outra assistindo. Sem túnel/proxy do Discord.
- Opus estéreo 48 kHz/96 kbps configurado; estatística observada de **106 kbps**, incluindo cabeçalhos.
  Vídeo na fonte local em torno de 30 quadros decodificados/s. Preset mudou de 1080p30 para 720p30;
  o espectador passou a informar 1280×720 e permaneceu com estado “Som ativo”.
- Ativar som, volume zero, silenciar/retomar, parar e reiniciar sem áudio conferidos pela interface.
  Sem áudio, controles de som sumiram e o vídeo continuou (amostra de 31 fps, 3 ms).
- Com áudio ativo e navegador oculto, amostras da estimativa captura→desenho variaram de aproximadamente
  **200 a 299 ms** e houve até três descartes no player observado. Desenho variou abaixo do decode por
  execução em segundo plano. Não são p50/p95 nem garantia de latência/sincronia no Discord ou em outro PC.
- Nenhum erro/aviso nos consoles consultados. Uma falha simulada em configuração do decoder comprovou
  um aviso sobrescrito; correção testada preserva o erro até uma nova tentativa/configuração.
- Sem escuta humana, sem seletor de captura de aba real e sem medir CPU/memória durante uma hora.
  Falta conferir som percebido, sincronismo, reconexão com áudio nos clientes reais e estabilidade prolongada.

Atualizados README, guia dos amigos, protocolo e estado do projeto. O plano original permanece histórico;
os números anteriores de vídeo sem áudio não devem ser tratados como medição do novo player com som ativo.


## Reteste com amigos e correções (2026-09-23)

Arthie entrou sem tester/configuração e confirmou escuta e volume de aba no Discord instalado. Vídeo dono → amigo falhou, inclusive sem áudio; diagnóstico real recusou H.264 Main 1920×872 mesmo com preferência por hardware. Também houve relatos de entrada travada, baixo FPS com jogos, rolagem e avisos persistentes.

Correções, evidências e limites estão em [correcoes-teste-amigos.md](correcoes-teste-amigos.md). Verificação final: **350 testes / 31 arquivos**, tipos e build aprovados. Troca automática H.264 → VP8/720p30 e encaixe em iframe de 900×500 conferidos localmente. Sem novo teste em PCs dos amigos, benchmark de jogo ou soak; T17 permanece adiada.
# Retorno dos amigos: congelamento com áudio ativo (2026-09-23)

Dono confirmou VP8 recuperando cliente H.264 incompatível, entrada de primeira, layout e avisos,
áudio/volume/sincronismo e troca/parada/reinício de transmissor. Novo sintoma: `0/30` com Activity
visível e áudio tocando, independentemente do transmissor. Sem teste de silenciar durante a falha.
Fila de desenho agora limita espera contínua a 320 ms; player recupera ausência de RAF por timer
de 100 ms. Condições reproduzidas em testes automatizados; causa específica nos PCs ainda não
confirmada. 356 testes, tipos e build aprovados. Reteste real desta correção pendente; T17 adiada.
Detalhes: [correcoes-teste-amigos.md](correcoes-teste-amigos.md).


## Reteste real aprovado: estabilidade e jogos

Relato do dono após aplicar as correções: sessão de aproximadamente 15 minutos com amigos,
vídeo com áudio, jogo e alternância de transmissor. Não houve recorrência de 0/30, travamentos
nem desconexões. O novo servidor 1552488816688758836 também funcionou após a orientação de
instalar o bot; a permissão local já estava configurada.

| Cenário relatado | Resultado |
|---|---|
| Jogo pesado em 1080p60 | FPS variando entre 30 e 40; latência aumentava, perceptível no uso |
| Jogo pesado em 720p30 | 30 fps constantes, latência baixa e sem travamentos |

Resultado informado pelo usuário, sem novos logs instrumentados. Jogo, hardware, codec efetivo,
número de espectadores e valores numéricos de latência não foram informados; não atribuir o
limite de 1080p60 a CPU, GPU ou rede sem medições. 720p30 é a referência prática para esse cenário,
sem alteração automática dos presets. O teste curto passou; T17 de uma hora permanece pendente.
Áudio confirmado continua sendo o de aba, não áudio de sistema/jogos.


## Áudio isolado de janela/jogo: teste real

Dono confirmou teste real em **Janela / jogo · solicitar áudio do aplicativo**: áudio do jogo chegou normalmente; música tocando no aplicativo Spotify e áudio do Discord não foram transmitidos. Isolamento entre esses aplicativos aprovado no ambiente testado. Navegador/versão, jogo, duração e preset desta rodada não foram informados. Não comprova isolamento entre janelas do mesmo aplicativo nem suporte universal. Áudio de tela inteira e T17 de uma hora continuam pendentes.


## CS2: queda para 1 ou 2 fps (24/09/2026)

Dono relata transmissão funcionando nos demais cenários, mas Counter-Strike 2 fica em 1 ou 2 fps.
Em seguida confirmou que já comparou captura de janela e tela inteira, 720p e 1080p, tela cheia
exclusiva e janela sem bordas. Não informou codec, FPS pretendido ou contadores durante a falha.
Não atribuir a GPU, rede, anti-cheat ou decoder sem esses dados e não pedir novamente os mesmos comparativos.

Adicionado **Copiar diagnóstico** à página de transmissão: últimas 60 amostras em memória, com
tempos medidos no Worker, captura lida, saída do encoder, envio, filas, descartes e estado da conexão.
Taxas agora consideram o intervalo real do timer. Nenhuma mudança de captura, codec ou qualidade
automática foi feita nesta investigação. Roteiro e limites em [diagnostico-transmissao.md](diagnostico-transmissao.md).
374 testes, tipos e build aprovados; teste de intervalo real comprovado com mutação e restaurado.
Transmissão sintética local gerou estatísticas de vídeo/áudio e confirmou o botão de cópia e sua
disponibilidade após parar. Sem reprodução do CS2; relatório real e correção específica pendentes.


## Primeiro diagnóstico do CS2 recebido (24/09/2026)

Primeiro relatório real do CS2 no Brave com RTX 4070 Super: janela capturada, jogo exclusivo, VP8 960x720 com alvo de 30 fps, sem áudio. Nos primeiros 40 segundos do arquivo, antes da margem de Alt+Tab informada pelo dono, captura/encode/envio coincidem: média 9,5 fps, faixa 6 a 18,8. Sem descartes, fila do encoder zero; queda está na aquisição/entrega dos quadros, sem causa de GPU ou navegador comprovada. Últimos 10 a 20 segundos podem incluir Alt+Tab e não isolam o comportamento durante o jogo. FPS do jogo limitado/livre ainda não informado. Comparar outro navegador e, separadamente, limitar o FPS do jogo. Evidência em lab-results/cs2-2026-09-24-exclusive.json.

Arquivo recebido do dono, preservado em [cs2-2026-09-24-exclusive.json](../lab-results/cs2-2026-09-24-exclusive.json).
60 amostras com duração total de 59.999 ms; tempos desde o início de 600.003 a 659.001 ms.
Em todas elas, captureFps = encodedFps = fps. Média ponderada total de 11 fps, mediana de 9,1.
RTT de 25 a 26 ms; buffer de envio máximo de 31 KiB e média de 0,76 Mbps. Todos os contadores
de descarte zerados; conexão open e reconfiguring false. Intervalos entre amostras de 988 a 1.011 ms.

Os episódios de 0 a 2 fps e ausência de quadro por até 1.780 ms ocorreram nos últimos 11 segundos,
que podem coincidir com Alt+Tab. Não atribuir esses episódios diretamente ao jogo em movimento.
A baixa taxa nos primeiros 40 segundos permanece demonstrada; não é necessário trocar decoder,
bitrate ou aumentar filas com base neste relatório. A preferência no encoder é no-preference,
o que não identifica a implementação real como hardware ou software.

Nenhuma alteração especulativa no pipeline de captura/encode foi feita a partir deste relatório.
O pedido de janela foi identificado por displaySurface=window, mesmo com o jogo em tela cheia exclusiva.
A ausência de áudio nesta rodada não demonstra uma falha de áudio sem saber a escolha feita no seletor.

## Simplificação da escolha de áudio (24/09/2026)

Fonte e ativação de áudio removidas da página. O seletor nativo concentra imagem e som, com
windowAudio=window e systemAudio=include. 368 testes em 33 arquivos, tipos e build aprovados;
mutação de windowAudio para system detectada e restaurada. Página e início/parada com fonte
sintética local conferidos, sem erros no console. Reteste real das preferências combinadas
e do isolamento de janela pendente. Detalhes em [audio-v02.md](audio-v02.md).


## CS2 com limite de 60 fps e captura de monitor (24/09/2026)

Segunda rodada no Brave, CS2 limitado a 60 fps e captura de tela inteira: antes dos últimos 10 segundos de Alt+Tab, média de 29,27 fps (28,7 a 30,2), sem descartes, fila do encoder vazia e conexão aberta. VP8 960x720, alvo 30, sem áudio. Como fonte e limite de FPS mudaram juntos, não atribuir a melhora apenas a um deles. A tentativa de janela encerrou ao entrar no jogo, mostrando só Transmissão encerrada. Adicionado motivo de encerramento ao diagnóstico e aviso específico; não é correção da captura da janela. 375 testes em 34 arquivos, tipos e build aprovados. Próximo comparativo, se necessário: manter monitor e variar só o limite de FPS do jogo. Evidência em lab-results/cs2-2026-09-24-monitor-60fps.json.

Dono confirmou CS2 limitado a 60 fps e uso do Brave. Captura de janela encerrava ao entrar no jogo,
com apenas Transmissão encerrada na página; por isso trocou para tela inteira. Últimos 8 a 10 segundos
do relatório foram Alt+Tab. Arquivo preservado em [cs2-2026-09-24-monitor-60fps.json](../lab-results/cs2-2026-09-24-monitor-60fps.json).

Análise conservadora: excluir todas as amostras após elapsedMs final menos 10.000 ms deixou
49 amostras e 49.000 ms. Captura/encode/envio coincidiram em todas: média ponderada 29,2656 fps,
faixa 28,7 a 30,2. RTT entre 26 e 36 ms, buffer máximo 12 KiB e bitrate de 2,30 a 2,77 Mbps.
Nenhum descarte ou reconfiguração observado nesse trecho. No final houve 0 fps e passagem de
960x720 para 1280x720, seguida de recuperação, dentro do período informado de Alt+Tab.
Não interpretar esse trecho como falha durante o jogo nem atribuir o encerramento anterior ao monitor.

O relatório contém apenas a sessão de monitor. Não contém os eventos da tentativa de janela.
Código revisado: track ended na página pede parada; EOF do reader encerra a captura; erro de
leitura antes era tratado como EOF; encerramento definitivo do socket também para. Ausência
temporária de quadros não causa stop. Não foi identificada a causa de o navegador encerrar a janela.

Agora o Worker informa um motivo categorizado, preservado no relatório (endReason), incluindo
capture-ended, capture-read-error, connection-ended e user-stop. A página orienta selecionar
a fonte novamente quando a captura acaba e distingue erro de leitura. Não solicita uma captura
nova automaticamente nem troca janela por monitor. O diagnóstico permanece copiável mesmo se
a captura terminar antes da primeira amostra.

TDD: sete testes novos falharam antes da implementação e passaram depois; mutação que escondia
falha de leitura como EOF foi detectada e restaurada. 375 testes, tipos e build aprovados.
Sem nova captura real de CS2 pela automação. Resta retestar o encerramento de janela após atualizar.


## CS2 com limite de 120 fps e captura de monitor (24/09/2026)

Terceira rodada: CS2 limitado a 120 fps, tela inteira, Brave, Alt+Tab nos últimos 6 a 10 segundos. Excluindo conservadoramente os últimos 10 segundos, 49 amostras/49.004 ms com média de 29,31 fps (28,7 a 30,1), captura/encode/envio iguais, zero descartes, fila do encoder zero, RTT 23 a 24 ms. H.264 avc1.4d001f, 960x720, alvo 30, preferência prefer-hardware (não prova implementação real), sem áudio. A rodada de 60 fps usou VP8 e teve média 29,27; codec e limite mudaram, então não é comparativo isolado de FPS. Captura de janela ainda pendente. Próximo comparativo útil: manter monitor e CS2 a 120, com Modo compatível (VP8), para validar clientes que precisam dele. Evidência em lab-results/cs2-2026-09-24-monitor-120fps.json.

Arquivo preservado em [cs2-2026-09-24-monitor-120fps.json](../lab-results/cs2-2026-09-24-monitor-120fps.json).
Fonte informa monitor 1280x720 a 30 fps; o vídeo efetivo durante o jogo foi 960x720.
Analisadas amostras até elapsedMs final menos 10.000 ms: elapsedMs 59.003 a 107.010.
Bitrate médio ponderado de 2,51 Mbps, faixa de 1,39 a 4,08 Mbps. Buffer máximo 13 KiB,
idade máxima do último quadro 35 ms, conexão open, sem reconfiguração observada nesse trecho.
endReason=null. Nenhuma trilha de áudio fornecida e audioKbps=0.

No período final excluído, a imagem passou para 1280x720 em elapsedMs 113.005, com 19,9 fps,
depois 25,8 fps e recuperação para cerca de 29 a 30 fps. Isso está dentro da margem de Alt+Tab
informada pelo dono; não atribuir a queda ao jogo durante a análise do trecho principal.

| Rodada | Limite do CS2 | Fonte | Codec | FPS médio antes do Alt+Tab | Descartes |
|---|---|---|---|---|---|
| Segunda | 60 fps | Monitor | VP8 | 29,27 | 0 |
| Terceira | 120 fps | Monitor | H.264 | 29,31 | 0 |

Ambas mostraram envio estável, mas não validam ainda 120 fps com VP8, nem áudio nesta configuração,
nem captura de janela. Sem alteração de código nem nova execução de testes automatizados: rodada
de análise de evidência real e atualização de documentação. T17 de uma hora continua pendente.


## CS2 com limite de 120 fps, monitor e modo compatível (24/09/2026)

Quarta rodada: CS2 limitado a 120 fps, monitor, Brave, Modo compatível (VP8). Excluindo os últimos 10 segundos de Alt+Tab, 50 amostras/50.011 ms com média de 29,25 fps (28,6 a 30,2), captura/encode/envio iguais, zero descartes, fila do encoder zero e conexão aberta. RTT 25 a 28 ms. Vídeo efetivo VP8 960x720, alvo 30; nenhum áudio retornado/enviado. Comparação anterior com monitor/120/H.264: 29,31 fps, também estável. Configuração de referência de vídeo para esse ambiente: monitor, preset 720p30 e CS2 limitado a 120 fps, com ambos os codecs. Não comprova estabilidade prolongada, áudio ou recebimento no amigo incompatível. Encerramento da janela ainda pendente; diagnóstico já registra endReason. Evidência em lab-results/cs2-2026-09-24-monitor-120fps-vp8.json. Sem alterações de código nesta análise; última validação segue 375 testes em 34 arquivos, tipos e build aprovados.

Arquivo preservado em [cs2-2026-09-24-monitor-120fps-vp8.json](../lab-results/cs2-2026-09-24-monitor-120fps-vp8.json).
Relato do dono: Alt+Tab apenas nos últimos 6 a 10 segundos. Corte conservador em elapsedMs final
menos 10.000 ms: amostras de 19.010 a 68.012 ms; duração acumulada de 50.011 ms.
Média ponderada de 29,2533 fps. Bitrate médio de 2,52 Mbps, faixa de 1,80 a 3,06 Mbps; buffer
máximo de 22 KiB e idade máxima do último quadro de 35 ms. Sem reconfiguração observada no trecho.
Preferência de encoder no-preference, que não comprova hardware ou software. endReason=null.

No trecho final excluído, taxa de 20,2 fps e mudança para 1280x720 em elapsedMs 74.002; depois
retorno a aproximadamente 29 fps. Nenhum encerramento de conexão observado. A alteração coincide
com a margem informada de Alt+Tab, sem atribuição causal adicional.

| Limite do CS2 | Fonte | Codec | FPS médio antes do Alt+Tab | Descartes |
|---|---|---|---|---|
| 60 fps | Monitor | VP8 | 29,27 | 0 |
| 120 fps | Monitor | H.264 | 29,31 | 0 |
| 120 fps | Monitor | VP8 | 29,25 | 0 |

A rodada pedida de 120 com VP8 foi concluída. Não pedir sua repetição sem uma nova razão.
O resultado não reproduz queda persistente no VP8 nessa combinação. Falta investigar a tentativa
de janela que encerra ao entrar no jogo, usando seu próprio diagnóstico antes de iniciar outra
transmissão. Nenhum desses relatórios de monitor tinha áudio; validação com áudio e T17 seguem
pendentes. Não foi alterado o pipeline nem executada novamente a suíte, pois houve somente análise
e atualização de documentação.


## CS2 sem limite de FPS, monitor e H.264 (24/09/2026)

Quinta rodada: dono prefere jogar sempre com FPS ilimitado e informou CS2 a 400 a 500 fps, monitor, Brave, Alt+Tab nos últimos 6 a 10 segundos. H.264 avc1.4d001f, 960x720, alvo 30. Excluindo os últimos 10 segundos: 49 amostras/49.002 ms, média de envio 28,82 fps (26 a 30,1), zero descartes, fila do encoder zero e conexão aberta, RTT 24 a 26 ms. Rodada anterior de monitor/120/H.264 teve 29,31 fps. O uso sem limite não reproduziu a queda para 1 ou 2 fps neste trecho; não impor limite de FPS como solução definitiva. Manter FPS ilimitado como cenário desejado. Falta comparar ilimitado com VP8 e investigar encerramento/baixo FPS da captura de janela. Nenhuma trilha de áudio retornada/enviada nestes relatórios de monitor. Evidência em lab-results/cs2-2026-09-24-monitor-unlimited-h264.json. Sem alteração de código nesta análise; última suíte: 375 testes em 34 arquivos, tipos e build aprovados.

Arquivo preservado em [cs2-2026-09-24-monitor-unlimited-h264.json](../lab-results/cs2-2026-09-24-monitor-unlimited-h264.json).
400 a 500 fps é o desempenho do jogo informado pelo dono, não uma medição do Telão.
Corte conservador em elapsedMs final menos 10.000 ms: amostras de 80.005 a 128.008 ms.
Média ponderada de envio/encode de 28,8183 fps; captura lida de 28,8176 fps (27 a 30,1).
As taxas de captura e encode não são idênticas em cada amostra, mas as médias são praticamente
iguais e não houve descartes registrados. Buffer máximo 18 KiB, idade máxima do último quadro
45 ms, bitrate médio de 2,388 Mbps (1,24 a 3,66), intervalos de 994 a 1.009 ms.
Sem reconfiguração observada no trecho; endReason=null. A preferência prefer-hardware não
comprova qual implementação foi usada. Fonte inicial informa monitor 1280x720 a 30 fps.

No período final excluído, o tamanho passou para 1280x720 com taxa de 21,8 fps em elapsedMs
134.010, seguida de 25,8 e recuperação para aproximadamente 29 fps. Coincide com a margem
de Alt+Tab informada; não usar essa transição para caracterizar desempenho durante o jogo.

| Limite do CS2 | Fonte | Codec | FPS médio antes do Alt+Tab | Faixa | Descartes |
|---|---|---|---|---|---|
| 120 fps | Monitor | H.264 | 29,31 | 28,7 a 30,1 | 0 |
| Sem limite (400 a 500 relatados) | Monitor | H.264 | 28,82 | 26 a 30,1 | 0 |

A diferença observada entre as médias foi de aproximadamente 0,49 fps. São sessões curtas
separadas, sem controle da carga/cena; não é um benchmark causal nem comprova ausência de
pressão de GPU/CPU. Demonstra que o limite de 120 fps não foi necessário para manter envio
próximo de 30 fps nesta rodada de monitor/H.264. Continuam pendentes o caso de janela e o
comparativo sem limite com VP8. Áudio e estabilidade prolongada não foram validados aqui.

Nenhum ajuste especulativo de codec, filas ou captura, e nenhuma nova execução de testes
automatizados nesta rodada de análise/documentação.


## CS2 sem limite de FPS, monitor e modo compatível (24/09/2026)

Sexta rodada: CS2 sem limite de FPS, monitor, Brave e Modo compatível (VP8), Alt+Tab nos últimos 6 a 10 segundos. Excluídos os últimos 10 segundos, 49 amostras/48.996 ms: média de 28,51 fps (26,8 a 29,4), captura/encode/envio iguais em cada amostra, zero descartes registrados, fila do encoder zero e conexão aberta. VP8 960x720 com alvo 30, RTT 23 a 24 ms, sem áudio. Monitor/H.264 sem limite havia dado 28,82 fps. Comparativo de vídeo sem limite concluído com ambos os codecs; não pedir repetições dessa matriz sem nova evidência. Manter FPS ilimitado como cenário desejado pelo dono. A queda original para 1 ou 2 fps não foi reproduzida nas rodadas de monitor sem limite; causa do caso de janela permanece sem confirmação. Prioridade pendente: obter diagnóstico da própria janela se encerrar, antes de iniciar outra captura. Áudio nessa combinação e teste prolongado ainda pendentes. Evidência em lab-results/cs2-2026-09-24-monitor-unlimited-vp8.json. Nenhuma mudança de código nesta análise; última suíte: 375 testes em 34 arquivos, tipos e build aprovados.

Arquivo preservado em [cs2-2026-09-24-monitor-unlimited-vp8.json](../lab-results/cs2-2026-09-24-monitor-unlimited-vp8.json).
Corte conservador em elapsedMs final menos 10.000 ms: analisadas amostras de 70.010 a 118.001 ms.
Média ponderada exata de 28,5088 fps nas três etapas; bitrate médio 2,438 Mbps (2,15 a 2,83),
buffer de envio máximo 12 KiB, idade máxima do último quadro 47 ms e intervalos de 986 a 1.011 ms.
Sem reconfiguração observada, endReason=null. Preferência do encoder no-preference, sem comprovação
de hardware/software. Fonte inicial monitor 1280x720, vídeo efetivo durante o jogo 960x720.

Nos últimos segundos excluídos houve mudança para 1280x720 e amostra de 18,8 fps em elapsedMs
124.009, seguida de recuperação para cerca de 28 a 29 fps. A transição está dentro da margem
de Alt+Tab informada e não caracteriza a taxa durante o jogo.

| CS2 | Captura | Codec | FPS médio antes do Alt+Tab | Faixa | Descartes registrados |
|---|---|---|---|---|---|
| Sem limite | Monitor | H.264 | 28,82 | 26 a 30,1 | 0 |
| Sem limite | Monitor | VP8 | 28,51 | 26,8 a 29,4 | 0 |

A diferença de aproximadamente 0,31 fps entre médias é observação de sessões separadas, sem
controle de cena/carga. Não comprova superioridade causal de um codec. Ambas mantiveram envio
próximo do alvo, sem a queda persistente original. O relatório mede o transmissor e não confirma
a fluidez recebida no cliente incompatível nem a taxa interna da captura do navegador.
Nenhuma trilha de áudio fornecida, audioKbps=0; áudio continua fora desse comparativo.

O comparativo solicitado está concluído. Não há base nestas rodadas para impor limite de FPS
como condição de uso. A investigação deve focar a falha de janela e os cenários ainda não
validados, em vez de repetir as combinações de limite/codec já medidas. Sem alteração de código
nem nova execução de testes automatizados nesta rodada de análise/documentação.


## CS2: captura de janela encerrada, 24/09/2026

O dono enviou o diagnóstico da tentativa de janela que encerra sozinha, preservado em
`lab-results/cs2-2026-09-24-window-capture-ended.json`.

- Fonte inicial: janela, 1280x720, frameRate configurado 30. Não é medição de FPS entregue.
- `endReason: capture-ended`: evento ended da trilha de vídeo ou fim normal do readable no Worker.
- `samples: []`: nenhuma amostra periódica registrada. Não comprova zero quadros capturados.
- Áudio solicitado, mas `audioTrackProvided: false`; essa rodada não valida som.

A revisão do código confirmou que ausência temporária de quadros não encerra por timeout.
O motivo recebido não distingue ended nativo de fim do processor e não revela a causa original.
Não há evidência suficiente para atribuir a falha a Brave, CS2, Windows, GPU ou anti-cheat,
nem dados para avaliar encoder/rede nesta tentativa. Não há correção confirmada para a janela.

Comparativo de monitor sem limite continua válido: médias de 28,82 fps em H.264 e 28,51 fps em VP8,
sem descartes registrados antes do Alt+Tab. FPS ilimitado permanece o cenário de uso desejado.
Próximo isolamento: outra janela comum no mesmo Brave; se a falha for específica do CS2,
comparar a janela do jogo em Chrome/Edge mantendo as demais condições. Não repetir testes de
qualidade, tela cheia/sem bordas ou limites de FPS já realizados.

A especificação prevê fim da trilha quando a fonte fica permanentemente inacessível, mas não
padroniza as causas de inacessibilidade: [W3C Screen Capture](https://w3c.github.io/mediacapture-screen-share/#closed-and-minimized-display-surfaces).
Isso é contexto da API, não uma confirmação da causa desta falha.
Somente relatório e documentação atualizados; sem alteração de runtime e sem nova execução de testes.

Retorno do dono: só observou esse encerramento no CS2. Não declarou um teste controlado
de outra janela. Próximo comparativo recomendado: a mesma janela do CS2 em Chrome/Edge,
com FPS ilimitado e demais configurações mantidas. Para uma sessão no outro navegador,
abrir um link novo da Activity; a URL já resgatada no Brave não transfere a sessão.


## v0.3 implementada, 25/09/2026

Até quatro transmissores por sala e uma fonte por espectador. 393 testes em 36 arquivos,
typecheck e build aprovados. Integração com quatro sockets reais e isolamento de slots;
duas mutações críticas detectadas e restauradas. Conferência no navegador local com quatro
fontes sintéticas, H.264/VP8, troca, volume por pessoa, encerramento independente, reinício
e transmissor assistindo outra pessoa. Sem medições de desempenho real ou escuta humana.
Testes com amigos e demais pendências permanecem adiados. Detalhes e limites em
[multitransmissao-v03.md](multitransmissao-v03.md).
