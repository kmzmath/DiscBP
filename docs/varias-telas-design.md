# v0.3.1: várias telas (design)

Design aprovado em seções pelo dono em 29/09/2026 e implementado em 29/09/2026. Aceite real no Discord adiado
pelo dono, como na v0.3. Este documento é a referência da v0.3.1, como `multitransmissao-v03.md` é para a v0.3.
Plano executado: `varias-telas-plano.md`.

## Ponto de partida

Em 25/09, entre 21:15 e 21:19, uma sessão começou a permitir que cada espectador assista várias transmissões
ao mesmo tempo e parou antes de integrar a Activity. O commit inicial de 26/09 (`2fd02df`) guardou esse
meio-termo. Resultado: o `main.ts` usa a API antiga do `WatchSelection`, o `npm run typecheck` falha com 18
erros e a Activity não entra na sala. No "conectando", `watch.reconnect()` chama `changed([])`, o `main.ts`
lê `live.user.id` de uma lista vazia e a exceção interrompe o `RoomSocket` antes de criar o WebSocket.
Os 399 testes passam porque o `main.ts` não tem teste.

Já pronto e testado:

- Protocolo: `watch` aceita `additive` e `stats` aceita `slot` opcional (`control.test.ts`).
- Servidor: vários `watch` por espectador, com estatísticas, fallback, término e congestionamento isolados
  por slot. `watch` sem `additive` substitui a inscrição, como na v0.3 (`rooms-multi.test.ts`).
- `WatchSelection` com a API nova (`toggle`, `promote`, `added`, `removed`), com 9 testes.

Rascunho sem teste e sem uso: `stream-tile.ts`, um quadro com Player, AudioPlayer, volume, estatísticas e
botões "Primeiro" e ×.

## Objetivo

Cada pessoa assiste até quatro transmissões ao mesmo tempo, numa grade com foco no estilo do Discord e com
som independente por quadro. Protocolo e servidor não mudam.

Fora do escopo: miniaturas em qualidade menor, que exigiriam outra codificação no transmissor ou quadros-chave
periódicos para todos; canvas ou AudioContext compartilhados; tela cheia ou janela separada por quadro;
estatísticas por espectador na página de transmissão; guardar preferências depois que a Activity fecha.

## Comportamento

### Abrir e fechar quadros

- Enquanto nada estiver aberto e a pessoa não tiver fechado tudo por conta própria, a primeira transmissão
  de outra pessoa abre sozinha. Isso vale ao entrar, quando alguém começa a transmitir numa sala sem
  transmissões e quando a última transmissão aberta termina, como na v0.3.
- Com algum quadro aberto, ou depois de a pessoa fechar tudo, transmissões novas não abrem sozinhas.
- Clicar numa transmissão da lista lateral abre o quadro; clicar de novo fecha. O × do quadro também fecha.
- Limite: as quatro vagas da sala. Não há limite próprio de quadros.
- A própria transmissão fica na lista como VOCÊ, sem clique e sem quadro.
- Fechar todos deixa o palco vazio com "Escolha uma transmissão na lista", e o Telão respeita a escolha.

### Grade com foco

- 1 quadro ocupa o palco. Com 2, lado a lado; com 3 ou 4, em 2x2. A ordem é a de abertura.
- Clicar no vídeo de um quadro põe esse quadro em foco: ele ocupa o palco e os outros ficam numa faixa
  embaixo. Clicar num quadro da faixa troca o foco. Clicar no quadro em foco volta à grade.
- Na faixa, os quadros são miniaturas: mostram nome e vídeo, e clicar põe em foco. Som, volume e × ficam no
  quadro em foco e na grade; fechar também funciona pela lista. Achado na validação: com 64 px de altura, os
  controles cobriam o centro da miniatura, e o clique para trocar o foco ligava o som.
- O foco é da pessoa, não do slot: continua se ela reconectar em outro slot. Ele só é desfeito por clique no
  quadro em foco, pelo × dele, pelo fim da transmissão dele ou quando ele sai da sala. Com um quadro só, o
  arranjo é único e o foco fica guardado.
- Palco mais alto que largo (celular): 2 quadros empilham em vez de ficar lado a lado.
- Foco pelo teclado com Tab e Enter; o estado é anunciado com `aria-pressed`.

### Som, estatísticas e avisos

- Cada quadro tem botão de som e volume. Vários podem tocar juntos.
- Volume e som ligado ficam guardados por pessoa enquanto a Activity estiver aberta. Quem entra começa sem
  som. O navegador pode exigir novo clique para retomar o áudio.
- Estatísticas (resolução, fps, Mbps, ms, descartes), erro de vídeo com "Tentar vídeo novamente" e o aviso
  de conexão atrasando aparecem só no quadro afetado. Na faixa do foco, as estatísticas ficam ocultas.

## Componentes

### `WatchSelection` (ajustado)

Decide quais transmissões estão abertas, a ordem e o foco. O foco fica aqui porque usa a mesma identidade da
seleção (id da pessoa) e precisa sobreviver às mesmas reconexões.

```ts
interface Callbacks {
  send(message: ClientMessage): void;
  added(broadcast: BroadcasterInfo): void;
  removed(slot: number): void;
  changed(open: BroadcasterInfo[], focused: number | null): void;
  configure(slot: number, config: MediaConfig): void;
  packet(slot: number, data: ArrayBuffer): void;
}

class WatchSelection {
  get current(): BroadcasterInfo[]; // abertas, na ordem de abertura
  get focused(): number | null;     // slot em foco, só com 2 ou mais abertas
  room(broadcasts: BroadcasterInfo[]): void;
  toggle(slot: number): void;       // lista e ×
  focus(slot: number): void;        // clique no vídeo: alterna o foco
  config(message: Extract<ServerMessage, { t: 'config' }>): void;
  ended(slot: number): void;
  reconnect(): void;
  media(data: ArrayBuffer): void;
}
```

Mudanças em relação ao rascunho:

- Sai `promote`, com seus testes.
- `focus(slot)` ignora slot não aberto; na mesma pessoa, desfaz o foco; em outra, troca.
- Só `toggle` e `ended` tiram alguém da seleção. Um retrato `room` sem a pessoa não apaga a escolha: depois
  de uma queda ou de um reinício do servidor, o espectador pode reconectar antes dos transmissores, e o
  primeiro retrato chega incompleto. Quem reaparece volta a abrir, na ordem original.
- Sem escolha manual, a transmissão que abriu sozinha não é uma escolha da pessoa: se ela não estiver no
  retrato (por exemplo, depois de uma queda), a abertura automática abre a primeira disponível, como na v0.3.
- O foco é limpo quando a pessoa focada sai da seleção (`toggle`, `ended` ou troca pela abertura automática) e
  mantido em `reconnect()`, nos retratos incompletos e na troca de `since` do transmissor.
- Em `ended`, se a pessoa encerrada estava aberta e nenhuma escolhida continua no ar, `manual` volta a
  `false` e a primeira transmissão disponível abre na hora.

### `TileBoard` (novo, `apps/web/src/activity/tile-board.ts`, sem DOM)

Gerencia os quadros por slot e calcula o arranjo.

```ts
export type TileRole = 'single' | 'grid' | 'focus' | 'strip';
export type BoardLayout = 'empty' | 'single' | 'grid' | 'focus';
export interface SoundPreference { volume: number; enabled: boolean }

export interface Tile {
  configure(config: MediaConfig): void;
  packet(data: ArrayBuffer): void;
  slow(): void;
  tick(): void;
  place(role: TileRole, index: number): void;
  close(): void;
}

export interface TileBoardOptions {
  create(broadcast: BroadcasterInfo, preference: SoundPreference): Tile;
  layout(layout: BoardLayout, count: number): void;
  failed(broadcast: BroadcasterInfo, error: unknown): void;
}

export class TileBoard {
  add(broadcast: BroadcasterInfo): void;
  remove(slot: number): void;
  arrange(open: BroadcasterInfo[], focused: number | null): void;
  configure(slot: number, config: MediaConfig): void;
  packet(slot: number, data: ArrayBuffer): void;
  slow(slot: number): void;
  tick(): void;
}
```

- `add` cria o quadro com a preferência da pessoa. Se ela não existir, cria `{ volume: 1, enabled: false }`.
  O mesmo objeto é reutilizado quando o quadro da pessoa é recriado.
- `configure`, `packet` e `slow` só chegam ao quadro do slot; slots sem quadro são ignorados.
- Arranjo: nenhum aberto é `empty`; 1 é `single`; 2 a 4 sem foco é `grid`, com o índice da ordem de
  abertura; com foco é `focus`, com o focado no papel `focus` e os outros como `strip`, na ordem de abertura.
- Toda chamada a um quadro, inclusive `create`, fica protegida: uma exceção vai para `failed` e não afeta os
  outros quadros nem quem chamou. Se `create` falhar, o slot fica sem quadro; a lista continua marcando a
  transmissão como aberta, e clicar nela fecha.

### Estatísticas (novo, `apps/web/src/activity/tile-stats.ts`, funções puras)

- `formatTileStats(stats)`: a linha da v0.3 (`formatStats` sai do `main.ts`), por exemplo
  `1920x1080 · 30 fps · 5.8 Mbps · 36 ms · 2 descartados`.
- `summarizeStats(slot, samples)`: a mensagem `stats` com `slot`, com a mesma regra da v0.3 descrita em
  `protocolo.md`: média de fps das 5 amostras de 1 s, média das latências disponíveis (0 sem nenhuma) e
  descartes acumulados do player.

### `StreamTile` (rascunho ajustado)

Implementa `Tile`. Cuida só do DOM de um quadro e é dono do seu Player e do seu AudioPlayer.

- O quadro é um grupo (`role="group"`, "Transmissão de Ana"), não uma seção rotulada, para não criar um marco
  de navegação por quadro.
- O canvas e a mensagem "Conectando ao vídeo…" ficam dentro de um botão de foco com rótulo fixo
  ("Foco em Ana") e estado em `aria-pressed`. No papel `single`, o botão fica desabilitado.
- Falhas de áudio aparecem no aviso do quadro. Para distinguir falha de estado normal, o `AudioStatus` do
  `AudioPlayer` ganha `failed: boolean`.
- Barra compacta sobre o vídeo, no estilo do Discord: nome sempre visível; som, volume e × aparecem ao passar
  o mouse ou com foco de teclado, e ficam sempre visíveis em telas de toque.
- Estatísticas e "Tentar vídeo novamente" ficam fora do botão de foco.
- `slow()` mostra por 4 s "Conexão atrasando: pulando para o quadro mais recente." usando `TransientNotice`.
- `tick()` mostra a linha de estatísticas e envia `summarizeStats` a cada 5 tiques.
- `place(role, index)` define `order`, `data-role` e o estado do botão de foco.
- Opções: `send`, `serverNow`, `close()` (chama `watch.toggle`) e `focus()` (chama `watch.focus`).
- Sai o botão "Primeiro".

### `view.ts` e `index.html`

- `ViewState`: sai `selectedSlot`, `videoReady`, `videoStats` e `videoError`; entra `openSlots: number[]`.
- A lista marca cada transmissão aberta com `aria-pressed`, com rótulo fixo "Assistir Ana": o estado não se
  repete no rótulo. A própria transmissão continua desabilitada.
- Mensagem do palco, quando não há quadro aberto, em ordem de prioridade:
  1. "Conectando…" ou "Reconectando…", nos estados `connecting` e `reconnecting` do socket. Na tela de
     login e depois de uma parada, valem as regras seguintes, como na v0.3.
  2. "Ninguém está transmitindo", com o texto de apoio atual.
  3. "Você está transmitindo pela aba do navegador.", quando só a própria transmissão existe.
  4. "Escolha uma transmissão na lista".
- No `index.html`, o palco passa a ter o contêiner `#tiles` e uma única mensagem (`#stage-message`). Saem o
  canvas `#video`, `#video-stats`, `#stage-live`, `#video-retry` e os controles de som da lateral.

### `main.ts`

Só liga as peças. Socket para `WatchSelection`, `WatchSelection` para `TileBoard`, e `TileBoard` cria cada
`StreamTile` e o coloca em `#tiles`. O clique na lista chama `watch.toggle`. `slow` vai para
`board.slow(slot)`. O intervalo de 1 s chama `board.tick()`. `failed` registra no console e mostra no aviso
geral "Não foi possível abrir a transmissão de Ana.". No `pagehide`, `watch.reconnect()` fecha os quadros e
libera decoders e áudio.

### `RoomSocket`

Os avisos para a interface (`onStatus`, `onMessage`, `onBinary`) passam a ser chamados de forma protegida:
uma exceção vai para o console e a conexão segue. É a correção do mecanismo que derrubou a Activity neste
incidente.

### CSS

- `.stage` com `container-type: size`; `#tiles` ocupa o palco com `data-layout` e `data-count`.
- `grid` com 2: duas colunas; com a container query `orientation: portrait`, duas linhas. `grid` com 3 ou 4:
  2x2.
- `focus`: o focado ocupa a largura toda; a faixa fica embaixo, com altura menor, e os quadros lado a lado.
  Na faixa, estatísticas, aviso e controles ficam ocultos.
- Cada canvas usa `object-fit: contain` sobre fundo preto.
- Saem as regras do vídeo único e dos controles de som da lateral.

### Script de verificação

`npm run check`: `typecheck`, `test` e `build` juntos. O typecheck teria acusado este incidente.

## Fluxo

```
servidor --room-->   WatchSelection --added-->          TileBoard --create--> StreamTile (Player + áudio)
                       |--watch (additive)--> servidor
servidor --config--> WatchSelection --configure(slot)--> TileBoard --> quadro do slot
servidor --mídia-->  WatchSelection --packet(slot)---->  TileBoard --> quadro do slot
servidor --slow-->   main --------------slow(slot)---->  TileBoard --> quadro do slot
lista ou × -------->  WatchSelection.toggle --removed/changed--> TileBoard --> fecha e rearruma
clique no vídeo --->  WatchSelection.focus --changed--> TileBoard --> rearruma
```

## Erros e reconexão

- Erro de vídeo, inclusive um PC que não aguente o quarto decoder: só aquele quadro mostra a falha e
  "Tentar vídeo novamente". O modo compatível (VP8) continua por slot.
- Som bloqueado pelo navegador: a mensagem aparece no quadro; basta clicar de novo no som.
- Queda da própria conexão: os quadros fecham e o palco mostra "Reconectando…". Ao voltar, as escolhas manuais
  reabrem, com ordem, foco e preferências, mesmo que os slots mudem (por exemplo, reinício do servidor com `r`).
  Sem escolha manual, vale a abertura automática.
- Transmissor reconecta (novo `since`): só o quadro dele reinicia; foco e som dele continuam.
- Transmissão termina: o quadro fecha; se estava em foco, volta à grade; se era a última aberta, abre a
  primeira disponível.

## Testes e verificação

TDD: escrever o teste, ver falhar, implementar.

- `WatchSelection`: foco (alternar, trocar, manter na reconexão com troca de slot, limpar no × e no fim),
  volta automática quando a última aberta termina, escolhas mantidas em retratos incompletos durante a
  reconexão e abertura automática sem herdar foco. Os testes de `promote` saem.
- `TileBoard`: um quadro por slot aberto; roteamento de config, pacotes e `slow` só para o slot certo;
  preferência reutilizada na recriação; arranjos `empty`, `single`, `grid` 2/3/4 e `focus`; exceção num
  quadro sem afetar os outros.
- `tile-stats`: formatação e resumo de 5 s com `slot`.
- `view.ts`: várias abertas na lista e as quatro mensagens do palco.
- `RoomSocket`: exceção em `onStatus` durante o "conectando" não impede a conexão, o hello e o welcome.
  É o teste de regressão deste incidente.
- Mutações de propósito, depois restauradas: remover o filtro por slot no `TileBoard`, não limpar o foco
  no × e deixar de proteger os avisos no `RoomSocket`. Os testes precisam falhar.
- No fim: `npm run check` aprovado.

### Validação no navegador

Servidor de teste na porta 8788 com `DEV_AUTH=1` e `LAB=0`. Quatro transmissões sintéticas com `?teste`, que
já trazem imagem animada e tom de 440 Hz, e dois espectadores. Conferir:

- Abrir e fechar pela lista e pelo ×.
- Grade com 2, 3 e 4; foco, troca de foco e volta à grade.
- Som ligado em vários quadros ao mesmo tempo, volume por quadro e preferência mantida ao reabrir.
- Viewport 390x740.
- Fim de uma transmissão em foco e da última aberta.
- Reinício do servidor mantendo escolhas e foco.
- Console dos espectadores sem erros.

Continuam pendentes o aceite real no Discord e a medição de banda com vários quadros no T17.

## Riscos

- Banda: cada quadro recebe a transmissão inteira, e o PC do dono envia uma cópia por quadro por espectador.
  O túnel foi medido até 70 Mbps; 10 espectadores com 4 quadros em 1080p30 dariam 180 Mbps, nunca medido.
  Se a conexão de um espectador engasgar, o relay rebaixa esse espectador para só quadros-chave, sem afetar
  os outros.
- Decoders: quatro decoders H.264 por hardware ao mesmo tempo no cliente do Discord não foram testados. Uma
  falha fica restrita ao quadro.
- Áudio: até quatro AudioContexts, criados só quando o som do quadro é ligado.
- Celular: com 4 quadros, cada um fica pequeno.

## Documentação ao final

- Este documento: seção de validação com os resultados.
- `protocolo.md`: várias inscrições por espectador com `additive`, `watch` sem `additive` substituindo a
  inscrição, `stats.slot` e `unwatch` por slot.
- `guia-amigos.md`: abrir várias transmissões, foco e som por quadro.
- `estado-do-projeto.md`, `multitransmissao-v03.md` (aviso de que a v0.3.1 permite vários `watch`) e
  `CLAUDE.md`.

## Validação local

Executada em 29/09/2026, no branch `v0.3.1-varias-telas`.

- `npm run check` aprovado: tipos dos três projetos sem erro, 417 testes em 39 arquivos e build de produção.
  Antes eram 399 testes em 36 arquivos, com o typecheck falhando desde o commit de 26/09.
- Todos os testes novos falharam antes pelo motivo previsto. Mutações detectadas pelos testes e depois
  restauradas: avisos sem proteção no `RoomSocket`, foco que não some no ×, limpeza de foco retirada da
  abertura automática, roteamento sem filtro de slot no `TileBoard` e quadro fechado ainda enviando
  estatísticas.
- A revisão das Tarefas 1 a 3 achou um caso de borda (foco herdado pela abertura automática), corrigido com
  teste.
- Navegador embutido, porta 8788, login de teste, quatro transmissões sintéticas em 720p30 (H.264, tom de
  440 Hz) e duas espectadoras:
  - Entrada: só a primeira transmissão abriu sozinha nas duas.
  - Grade: 2 lado a lado; 3 e 4 em 2x2, na ordem de abertura. Os quatro quadros decodificaram 31 fps, com 12 a
    30 ms da captura ao quadro.
  - Foco, troca pela faixa e volta à grade; × e reabertura pela lista; seleções independentes entre as duas.
  - Teclado: Tab chega ao botão de foco com contorno visível e mostra os controles; Enter alterna o foco.
  - Som ligado em dois quadros ao mesmo tempo, sem falha. Volume 30 e som ligado mantidos ao fechar e reabrir.
  - 390x740: dois quadros empilhados, controles sempre visíveis (tela de toque), sem rolagem horizontal.
  - Fim da transmissão em foco volta à grade; fim da última aberta abre a seguinte; fechar tudo é respeitado,
    inclusive depois de um retrato novo da sala e de uma reconexão.
  - Reinício do servidor: quadros recriados (comprovado marcando os elementos antes), slots trocados
    (Tx4 de 1 para 0, Tx3 de 0 para 1), mesma ordem e foco mantido no Tx4.
  - Console sem erros nem avisos nas seis abas.
- Defeito achado e corrigido na validação: na faixa, os controles invisíveis cobriam o centro das miniaturas, e
  o clique para trocar o foco caía em "Ativar som". Agora a faixa só mostra nome e vídeo; o mesmo clique passou
  a trocar o foco.
- No painel escondido do navegador embutido, o desenho ficou em cerca de 8 fps para 31 decodificados. É a
  limitação conhecida desse painel (`estado-do-projeto.md`), não do Telão.
- Não houve teste no Discord, escuta humana, captura real de tela, medição de banda com vários quadros nem soak.

## Decisões

| Decisão | Escolha |
|---|---|
| Limite de quadros | As quatro vagas da sala; só a primeira transmissão abre sozinha |
| Layout | Grade com foco, como no Discord |
| Som | Independente por quadro, preferências por pessoa |
| Estrutura | `TileBoard` sem DOM e com testes (abordagem A) |
| Foco | No `WatchSelection`, pelo id da pessoa |
| Retratos incompletos | Não apagam escolhas; só `toggle` e `ended` tiram alguém da seleção |
| Rótulos de alternância | Fixos, com o estado em `aria-pressed` |
| Faixa do foco | Só miniatura (nome e vídeo); som, volume e × na grade e no foco |
| Fonte de teste | Sem mudança: `?teste` já inclui o tom de 440 Hz |
