# v0.3.1: várias telas, plano de implementação

> **Para quem executar:** use `superpowers:subagent-driven-development` ou `superpowers:executing-plans` para
> seguir este plano tarefa por tarefa. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** cada espectador assiste até quatro transmissões ao mesmo tempo, numa grade com foco como no
Discord e com som independente por quadro, e a Activity volta a entrar na sala.

**Arquitetura:** `WatchSelection` decide quais transmissões estão abertas, a ordem e o foco, sempre por
pessoa. `TileBoard`, sem DOM, cria e fecha um quadro por slot, entrega config, pacotes e avisos ao quadro
certo e calcula o arranjo. `StreamTile` é o quadro: DOM, Player e AudioPlayer. O `main.ts` só liga as peças.
Protocolo e servidor não mudam.

**Tecnologias:** TypeScript 7 (`tsc`), Vite 8, Vitest 5, WebCodecs, Web Audio e CSS com container queries,
em Node 24.

**Spec:** `docs/varias-telas-design.md`. Leia antes de começar.

## Restrições globais

- Tudo em português do Brasil: interface, comentários, testes e docs. Nenhum travessão em texto novo.
- Visual compacto, próximo do Discord: sem cartões, sombras ou títulos decorativos.
- TDD: escrever o teste, rodar e ver falhar pelo motivo esperado, implementar, ver passar.
- Commit só quando o dono pedir. Os checkpoints deste plano não fazem commit.
- `packages/protocol` e `apps/server` não mudam.
- Testes manuais na porta 8788. A 8787 e a 20241 são do `npm start` e do cloudflared do dono.
- Segredos só no `.env`; nunca imprimir valores.
- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax` (tipos com `import type`) e
  imports com extensão `.ts`.
- Limite de quadros: as quatro vagas da sala. Só a primeira transmissão abre sozinha.

## Mapa de arquivos

| Arquivo | Ação | Responsabilidade |
|---|---|---|
| `apps/web/src/net/room-socket.ts` | Modificar | Avisos para a interface protegidos |
| `apps/web/test/room-socket.test.ts` | Modificar | Teste de regressão do incidente |
| `apps/web/src/activity/watch-selection.ts` | Reescrever | Seleção, ordem e foco por pessoa |
| `apps/web/test/watch-selection.test.ts` | Reescrever | Testes da seleção e do foco |
| `apps/web/src/activity/tile-board.ts` | Criar | Quadros por slot e arranjo, sem DOM |
| `apps/web/test/tile-board.test.ts` | Criar | Testes do `TileBoard` |
| `apps/web/src/activity/tile-stats.ts` | Criar | Linha de estatísticas e resumo de 5 s |
| `apps/web/test/tile-stats.test.ts` | Criar | Testes das estatísticas |
| `apps/web/src/media/audio-player.ts` | Modificar | `AudioStatus.failed` |
| `apps/web/test/audio-player.test.ts` | Modificar | Asserts de `failed` |
| `apps/web/src/activity/stream-tile.ts` | Reescrever | O quadro: DOM, Player e AudioPlayer |
| `apps/web/test/stream-tile.test.ts` | Criar | Testes do quadro com DOM falso |
| `apps/web/src/activity/view.ts` | Reescrever | Lista com várias abertas e mensagem do palco |
| `apps/web/test/view.test.ts` | Reescrever | Testes da renderização |
| `apps/web/index.html` | Modificar | Palco com `#tiles` e `#stage-message` |
| `apps/web/src/activity/style.css` | Modificar | Grade, foco, faixa e quadro |
| `apps/web/src/activity/main.ts` | Reescrever | Ligação entre as peças |
| `package.json`, `README.md`, `CLAUDE.md` | Modificar | `npm run check` |
| `docs/*.md` | Modificar | Registro da v0.3.1 |

## Comandos usados nas tarefas

- Um arquivo de teste: `npx vitest run apps/web/test/NOME.test.ts`
- Tipos do web fora do `main.ts`, válido até a Tarefa 6 (o `main.ts` só é consertado nela):

  ```bash
  npx tsc -p apps/web --noEmit 2>&1 | grep "error TS" | grep -v "src/activity/main.ts"
  ```

  Esperado: nenhuma linha.

---

### Tarefa 1: `RoomSocket` isola erros dos avisos para a interface

**Arquivos:**
- Modificar: `apps/web/src/net/room-socket.ts`
- Teste: `apps/web/test/room-socket.test.ts`

**Interfaces:**
- Consome: nada de outras tarefas.
- Produz: `RoomSocket` com a mesma API; exceções em `onStatus`, `onMessage` e `onBinary` vão para
  `console.error` e a conexão segue. Também vale para o Worker de transmissão, que usa a mesma classe.

- [ ] **Passo 1: escrever o teste que falha**

Em `apps/web/test/room-socket.test.ts`, troque a linha 5:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
```

Troque o `afterEach` (linhas 19 a 23) por:

```ts
afterEach(async () => {
  for (const s of sockets.splice(0)) s.stop();
  vi.restoreAllMocks();
  await app?.close();
  app = null;
});
```

Dentro de `describe('RoomSocket', ...)`, logo depois do primeiro `it`, acrescente:

```ts
  it('erro da interface ao tratar um aviso não impede a conexão', async () => {
    const url = await start();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const messages: ServerMessage[] = [];
    const socket = new RoomSocket({
      url,
      getPass: async () => tokens.issuePass(ANA, ROOM, 'viewer'),
      onMessage: (m) => messages.push(m),
      onStatus: () => {
        throw new Error('falha na interface');
      },
      pingIntervalMs: 60_000,
      backoffMs: () => 20,
    });
    sockets.push(socket);
    socket.start();
    await until(() => count(messages, 'room') === 1);
    expect(messages[0]).toMatchObject({ t: 'welcome', roomId: ROOM, you: ANA });
    expect(errors).toHaveBeenCalledTimes(2); // 'connecting' e 'open'
  });
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npx vitest run apps/web/test/room-socket.test.ts`

Esperado: o teste novo falha com `condição não aconteceu a tempo`, e o Vitest acusa um erro não tratado
`falha na interface`. É o mecanismo do incidente: a exceção no `onStatus('connecting')` interrompe o
`connect()` antes de criar o WebSocket.

- [ ] **Passo 3: implementar**

Em `apps/web/src/net/room-socket.ts`, acrescente este método logo depois de `serverNow()`:

```ts
  /** Avisos para a interface: um erro lá é registrado e não interrompe a conexão (incidente de 28/09/2026). */
  private notify(callback: () => void): void {
    try {
      callback();
    } catch (error) {
      console.error('[telão] erro ao tratar aviso da conexão:', error);
    }
  }
```

Troque as oito chamadas diretas pelos equivalentes protegidos:

| Onde | Antes | Depois |
|---|---|---|
| `stop()` | `this.opts.onStatus?.('stopped');` | `this.notify(() => this.opts.onStatus?.('stopped'));` |
| `connect()`, início | `if (this.attempt === 0) this.opts.onStatus?.('connecting');` | `if (this.attempt === 0) this.notify(() => this.opts.onStatus?.('connecting'));` |
| `connect()`, `FatalError` | `this.opts.onStatus?.('stopped', e.message);` | `const detail = e.message;` e, na linha seguinte, `this.notify(() => this.opts.onStatus?.('stopped', detail));` |
| `ws.onmessage`, binário | `this.opts.onBinary?.(ev.data as ArrayBuffer);` | `const data = ev.data as ArrayBuffer;` e, na linha seguinte, `this.notify(() => this.opts.onBinary?.(data));` |
| `ws.onmessage`, `welcome` | `this.opts.onStatus?.('open');` | `this.notify(() => this.opts.onStatus?.('open'));` |
| `ws.onmessage`, final | `this.opts.onMessage(msg);` | `this.notify(() => this.opts.onMessage(msg));` |
| `ws.onclose`, fatal | `this.opts.onStatus?.('stopped', fatal);` | `this.notify(() => this.opts.onStatus?.('stopped', fatal));` |
| `scheduleRetry()` | `this.opts.onStatus?.('reconnecting', detail);` | `this.notify(() => this.opts.onStatus?.('reconnecting', detail));` |

Confira: `grep -c "this.notify(" apps/web/src/net/room-socket.ts` deve dar `8`.

- [ ] **Passo 4: rodar e ver passar**

Rode: `npx vitest run apps/web/test/room-socket.test.ts`
Esperado: todos os testes do arquivo passam.

- [ ] **Passo 5: mutação de propósito**

Volte só a linha do início de `connect()` para `if (this.attempt === 0) this.opts.onStatus?.('connecting');`,
rode o mesmo comando e confirme que o teste novo falha. Restaure a versão protegida e confirme que tudo passa.

- [ ] **Passo 6: checkpoint, sem commit**

Rode o comando de tipos fora do `main.ts`. Esperado: nenhuma linha.

---

### Tarefa 2: `WatchSelection` com foco por pessoa

**Arquivos:**
- Reescrever: `apps/web/src/activity/watch-selection.ts`
- Reescrever: `apps/web/test/watch-selection.test.ts`

**Interfaces:**
- Consome: `BroadcasterInfo`, `ClientMessage`, `MediaConfig`, `ServerMessage` e `decodeHeader` de
  `@telao/protocol`.
- Produz (usado nas Tarefas 3 e 6):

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
    constructor(me: string, callbacks: Callbacks);
    get current(): BroadcasterInfo[];
    get focused(): number | null;
    room(broadcasts: BroadcasterInfo[]): void;
    toggle(slot: number): void;
    focus(slot: number): void;
    config(message: Extract<ServerMessage, { t: 'config' }>): void;
    ended(slot: number): void;
    reconnect(): void;
    media(data: ArrayBuffer): void;
  }
  ```

- [ ] **Passo 1: escrever os testes que falham**

Substitua todo o conteúdo de `apps/web/test/watch-selection.test.ts` por:

```ts
import { expect, it, vi } from 'vitest';
import { encodePacket, Kind, type BroadcasterInfo } from '@telao/protocol';
import { WatchSelection } from '../src/activity/watch-selection.ts';
const live = (slot: number, id = String(slot), since = 1): BroadcasterInfo => ({slot,user:{id,name:id,avatar:null},since,config:{epoch:1,video:{codec:'vp8',width:1280,height:720,fps:30,bitrate:2000000}}});
function setup() {
  const send=vi.fn(),added=vi.fn(),removed=vi.fn(),changed=vi.fn(),configure=vi.fn(),packet=vi.fn();
  return {send,added,removed,changed,configure,packet,watch:new WatchSelection('me',{send,added,removed,changed,configure,packet})};
}
it('seleciona primeira live de outra pessoa e adiciona outras sem reiniciar a anterior', () => {
  const t=setup(); t.watch.room([live(0,'me'),live(1),live(2)]); t.watch.toggle(2);
  expect(t.watch.current.map(b=>b.slot)).toEqual([1,2]); expect(t.removed).not.toHaveBeenCalled();
  expect(t.send.mock.calls.map(([m])=>m)).toEqual([{t:'watch',slot:1,additive:true},{t:'watch',slot:2,additive:true}]);
  t.watch.toggle(0); expect(t.watch.current).toHaveLength(2);
});
it('remover uma live fecha só ela e seleção vazia explícita é respeitada', () => {
  const t=setup(); t.watch.room([live(0),live(1)]); t.watch.toggle(1); t.watch.toggle(0);
  expect(t.watch.current.map(b=>b.slot)).toEqual([1]); expect(t.removed).toHaveBeenCalledWith(0);
  t.watch.toggle(1); t.watch.room([live(0),live(1),live(2)]);
  expect(t.watch.current).toEqual([]); expect(t.send).toHaveBeenCalledWith({t:'unwatch',slot:1});
});
it('direciona config e mídia ao player certo e descarta slots não selecionados', () => {
  const t=setup(); t.watch.room([live(0),live(1),live(2)]); t.watch.toggle(1); t.configure.mockClear();
  t.watch.config({t:'config',slot:2,...live(2).config!}); expect(t.configure).not.toHaveBeenCalled();
  for(const slot of [0,1,2]) t.watch.media(encodePacket({slot,kind:Kind.Audio,key:true,epoch:1,seq:0,ptsUs:0,captureMs:0},new Uint8Array([1])).buffer as ArrayBuffer);
  expect(t.packet.mock.calls.map(([slot])=>slot)).toEqual([0,1]);
  t.watch.toggle(1); t.watch.media(encodePacket({slot:1,kind:Kind.Video,key:true,epoch:1,seq:0,ptsUs:0,captureMs:0},new Uint8Array([1])).buffer as ArrayBuffer);
  expect(t.packet).toHaveBeenCalledTimes(2);
});
it('reconexão reinscreve escolhas e foco mesmo quando mudam de slot', () => {
  const t=setup(); t.watch.room([live(0,'a'),live(1,'b')]); t.watch.toggle(1); t.watch.focus(1);
  expect(t.watch.focused).toBe(1);
  t.watch.reconnect(); expect(t.removed).toHaveBeenCalledWith(0); expect(t.removed).toHaveBeenCalledWith(1);
  expect(t.changed).toHaveBeenLastCalledWith([], null);
  t.send.mockClear(); t.watch.room([live(2,'a'),live(0,'b')]);
  expect(t.watch.current.map(b=>b.user.id)).toEqual(['a','b']);
  expect(t.send.mock.calls.map(([m])=>m)).toEqual([{t:'watch',slot:2,additive:true},{t:'watch',slot:0,additive:true}]);
  expect(t.watch.focused).toBe(0); expect(t.changed).toHaveBeenLastCalledWith(t.watch.current, 0);
});
it('escolhas manuais sobrevivem a retratos sem elas durante a reconexão', () => {
  const t=setup(); t.watch.room([live(0,'a'),live(1,'b')]); t.watch.toggle(1);
  t.watch.reconnect(); t.watch.room([]); expect(t.watch.current).toEqual([]);
  t.watch.room([live(0,'b')]); expect(t.watch.current.map(b=>b.user.id)).toEqual(['b']);
  t.watch.room([live(0,'b'),live(1,'a')]); expect(t.watch.current.map(b=>b.user.id)).toEqual(['a','b']);
});
it('encerramento não desmarca outras lives nem seleciona ocupante novo de um slot', () => {
  const t=setup();t.watch.room([live(0),live(1)]);t.watch.toggle(1);t.watch.ended(0);
  t.watch.room([live(0,'nova',2),live(1)]);expect(t.watch.current.map(b=>b.slot)).toEqual([1]);
});
it('quando a última aberta termina, abre a primeira disponível; fechar tudo é respeitado', () => {
  const t=setup(); t.watch.room([live(0),live(1),live(2)]); t.watch.toggle(1); t.watch.toggle(0);
  expect(t.watch.current.map(b=>b.slot)).toEqual([1]);
  t.send.mockClear(); t.watch.ended(1);
  expect(t.watch.current.map(b=>b.slot)).toEqual([0]); expect(t.send).toHaveBeenCalledWith({t:'watch',slot:0,additive:true});
  t.watch.toggle(0); t.watch.room([live(0),live(2)]); expect(t.watch.current).toEqual([]);
});
it('reconexão de um transmissor reinicia somente seu player e aplica config idêntica', () => {
  const t=setup();t.watch.room([live(0),live(1)]);t.watch.toggle(1);t.removed.mockClear();t.configure.mockClear();
  t.watch.room([live(0),live(1,'1',2)]);expect(t.removed.mock.calls).toEqual([[1]]);
  expect(t.configure).toHaveBeenCalledOnce();expect(t.configure).toHaveBeenCalledWith(1,live(1).config);
});
it('foco alterna e troca sem renovar inscrição nem decoder, e só existe com duas ou mais abertas', () => {
  const t=setup(); t.watch.room([live(0),live(1),live(2)]);
  t.watch.focus(0); expect(t.watch.focused).toBeNull();
  t.watch.toggle(1); expect(t.watch.focused).toBe(0);
  t.send.mockClear(); t.added.mockClear(); t.removed.mockClear();
  t.watch.focus(1); expect(t.changed).toHaveBeenLastCalledWith([live(0),live(1)], 1);
  t.watch.focus(1); expect(t.watch.focused).toBeNull();
  t.watch.focus(2); expect(t.watch.focused).toBeNull();
  expect(t.send).not.toHaveBeenCalled(); expect(t.added).not.toHaveBeenCalled(); expect(t.removed).not.toHaveBeenCalled();
});
it('foco sai com o × e com o fim da transmissão focada, e não volta sozinho', () => {
  const t=setup(); t.watch.room([live(0),live(1),live(2)]); t.watch.toggle(1); t.watch.toggle(2);
  t.watch.focus(1); t.watch.toggle(1); expect(t.watch.focused).toBeNull();
  t.watch.toggle(1); expect(t.watch.focused).toBeNull();
  t.watch.focus(2); expect(t.watch.focused).toBe(2);
  t.watch.ended(2); expect(t.watch.focused).toBeNull(); expect(t.watch.current.map(b=>b.slot)).toEqual([0,1]);
});
it('abertura automática não herda o foco de quem saiu da seleção', () => {
  const t=setup(); t.watch.room([live(0,'a'),live(1,'b'),live(2,'c')]); t.watch.toggle(1); t.watch.focus(0);
  t.watch.reconnect(); t.watch.room([live(0,'b'),live(1,'c')]);
  t.watch.ended(0); expect(t.watch.current.map(b=>b.user.id)).toEqual(['c']);
  t.watch.room([live(1,'c'),live(2,'a')]); t.watch.toggle(2);
  expect(t.watch.current.map(b=>b.user.id)).toEqual(['c','a']); expect(t.watch.focused).toBeNull();
});
it('config duplicada não reativa áudio; novo slot é inscrito antes de configurar', () => {
  const t=setup();t.watch.room([live(0)]);t.configure.mockClear();
  t.watch.config({t:'config',slot:0,...live(0).config!});t.watch.room([live(0),live(1)]);
  expect(t.configure).not.toHaveBeenCalled();t.watch.toggle(1);
  expect(t.send.mock.invocationCallOrder.at(-1)).toBeLessThan(t.configure.mock.invocationCallOrder.at(-1)!);
});
it('duas pessoas podem selecionar conjuntos e ordens diferentes', () => {
  const a=setup(),b=setup();for(const t of [a,b])t.watch.room([live(0),live(1),live(2)]);
  a.watch.toggle(1);b.watch.toggle(2);b.watch.toggle(0);
  expect(a.watch.current.map(s=>s.slot)).toEqual([0,1]);expect(b.watch.current.map(s=>s.slot)).toEqual([2]);
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npx vitest run apps/web/test/watch-selection.test.ts`

Esperado: 6 falhas e 7 aprovados. Falham os três testes de foco e o de reconexão com foco (`t.watch.focus is
not a function`), o de retratos incompletos (`current` vazio em vez de `['b']`) e o da última aberta
(`current` vazio em vez de `[0]`).

Nota da execução: o teste "abertura automática não herda o foco" foi acrescentado na revisão das Tarefas 1 a
3, depois de um caso de borda achado ao rastrear o código; ele falhou antes da limpeza de foco em
`autoOpen()` e passou depois.

- [ ] **Passo 3: implementar**

Substitua todo o conteúdo de `apps/web/src/activity/watch-selection.ts` por:

```ts
import { decodeHeader, type BroadcasterInfo, type ClientMessage, type MediaConfig, type ServerMessage } from '@telao/protocol';

interface Callbacks {
  send(message: ClientMessage): void;
  added(broadcast: BroadcasterInfo): void;
  removed(slot: number): void;
  changed(open: BroadcasterInfo[], focused: number | null): void;
  configure(slot: number, config: MediaConfig): void;
  packet(slot: number, data: ArrayBuffer): void;
}

/** Seleção, ordem e foco locais, guardados por pessoa. Cada fonte tem inscrição e ciclo de reprodução independentes. */
export class WatchSelection {
  private broadcasts: BroadcasterInfo[] = [];
  /** Pessoas escolhidas, na ordem de abertura. Retratos incompletos não tiram ninguém daqui; só `toggle`,
   * `ended` e a abertura automática (quando nada escolhido está no ar) mudam a lista. */
  private desired: string[] = [];
  private focusedUser: string | null = null;
  private manual = false;
  private connected = false;
  private active = new Map<number, BroadcasterInfo>();
  private configs = new Map<number, string>();
  constructor(private readonly me: string, private readonly callbacks: Callbacks) {}

  /** Transmissões abertas, na ordem de abertura. */
  get current(): BroadcasterInfo[] {
    return this.desired.flatMap((id) => [...this.active.values()].filter((b) => b.user.id === id));
  }

  /** Slot em foco; só existe com duas ou mais transmissões abertas. */
  get focused(): number | null {
    const open = this.current;
    if (open.length < 2) return null;
    return open.find((b) => b.user.id === this.focusedUser)?.slot ?? null;
  }

  room(broadcasts: BroadcasterInfo[]): void {
    this.connected = true;
    this.broadcasts = broadcasts.filter((b) => b.user.id !== this.me);
    // Quem sumiu do retrato sem `ended` (queda, servidor reiniciado) continua escolhido e volta a abrir.
    this.autoOpen();
    this.sync();
  }

  toggle(slot: number): void {
    if (!this.connected) return;
    const next = this.broadcasts.find((b) => b.slot === slot);
    if (!next) return;
    this.manual = true;
    if (this.desired.includes(next.user.id)) this.forget(next.user.id);
    else this.desired = [...this.desired, next.user.id];
    this.sync();
  }

  focus(slot: number): void {
    const selected = this.active.get(slot);
    if (!selected) return;
    this.focusedUser = this.focusedUser === selected.user.id ? null : selected.user.id;
    this.notify();
  }

  config(message: Extract<ServerMessage, { t: 'config' }>): void {
    const { epoch, video, audio } = message;
    const config: MediaConfig = { epoch, video, ...(audio ? { audio } : {}) };
    this.broadcasts = this.broadcasts.map((b) => b.slot === message.slot ? { ...b, config } : b);
    const active = this.active.get(message.slot);
    if (active) {
      this.active.set(message.slot, { ...active, config });
      this.applyConfig(message.slot, config);
    }
  }

  ended(slot: number): void {
    const ended = this.broadcasts.find((b) => b.slot === slot);
    this.broadcasts = this.broadcasts.filter((b) => b.slot !== slot);
    if (ended && this.desired.includes(ended.user.id)) {
      this.forget(ended.user.id);
      // A última aberta terminou sem a pessoa fechar: abre a primeira disponível, como na v0.3.
      if (this.wanted().length === 0) this.manual = false;
      this.autoOpen();
    }
    this.sync();
  }

  reconnect(): void {
    this.connected = false;
    for (const slot of this.active.keys()) this.callbacks.removed(slot);
    this.active.clear();
    this.configs.clear();
    // Escolhas e foco são por pessoa e sobrevivem a mudanças de slot após reiniciar o servidor.
    this.callbacks.changed([], null);
  }

  media(data: ArrayBuffer): void {
    let slot: number;
    try { slot = decodeHeader(new Uint8Array(data)).slot; } catch { return; }
    if (this.connected && this.active.has(slot)) this.callbacks.packet(slot, data);
  }

  /** Escolhidas que estão transmitindo agora, na ordem de abertura. */
  private wanted(): BroadcasterInfo[] {
    return this.desired.flatMap((id) => this.broadcasts.filter((b) => b.user.id === id));
  }

  /** Sem escolha manual e sem escolhida no ar, abre a primeira transmissão de outra pessoa. */
  private autoOpen(): void {
    const first = this.broadcasts[0];
    if (this.manual || this.wanted().length > 0 || !first) return;
    this.desired = [first.user.id];
    // O foco só vale para quem continua na seleção.
    if (this.focusedUser !== first.user.id) this.focusedUser = null;
  }

  private forget(id: string): void {
    this.desired = this.desired.filter((other) => other !== id);
    if (this.focusedUser === id) this.focusedUser = null;
  }

  private notify(): void {
    this.callbacks.changed(this.current, this.focused);
  }

  private applyConfig(slot: number, config: MediaConfig): void {
    const signature = JSON.stringify(config);
    if (signature === this.configs.get(slot)) return;
    this.configs.set(slot, signature);
    this.callbacks.configure(slot, config);
  }

  private sync(): void {
    if (!this.connected) return;
    const wanted = this.wanted();
    for (const [slot, previous] of this.active) {
      if (wanted.some((b) => b.slot === slot && b.user.id === previous.user.id && b.since === previous.since)) continue;
      this.callbacks.send({ t: 'unwatch', slot });
      this.callbacks.removed(slot);
      this.active.delete(slot);
      this.configs.delete(slot);
    }
    for (const next of wanted) {
      if (!this.active.has(next.slot)) {
        this.active.set(next.slot, next);
        this.callbacks.added(next);
        // Inscreve antes de configurar: o decoder pode pedir fallback imediatamente.
        this.callbacks.send({ t: 'watch', slot: next.slot, additive: true });
      } else this.active.set(next.slot, next);
      if (next.config) this.applyConfig(next.slot, next.config);
    }
    this.notify();
  }
}
```

- [ ] **Passo 4: rodar e ver passar**

Rode: `npx vitest run apps/web/test/watch-selection.test.ts`
Esperado: 13 aprovados.

- [ ] **Passo 5: mutação de propósito**

Em `forget()`, apague a linha `if (this.focusedUser === id) this.focusedUser = null;`. Rode o mesmo comando e
confirme que `foco sai com o × e com o fim da transmissão focada, e não volta sozinho` falha. Restaure e
confirme 13 aprovados.

- [ ] **Passo 6: checkpoint, sem commit**

Rode o comando de tipos fora do `main.ts`. Esperado: nenhuma linha. O `main.ts` ganha erros novos, o que é
esperado até a Tarefa 6.

---

### Tarefa 3: `TileBoard`, os quadros por slot e o arranjo

**Arquivos:**
- Criar: `apps/web/src/activity/tile-board.ts`
- Criar: `apps/web/test/tile-board.test.ts`

**Interfaces:**
- Consome: `BroadcasterInfo` e `MediaConfig` de `@telao/protocol`. Recebe `arrange(open, focused)` do
  `changed` do `WatchSelection` (Tarefa 2).
- Produz (usado nas Tarefas 4 e 6):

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
    constructor(options: TileBoardOptions);
    add(broadcast: BroadcasterInfo): void;
    remove(slot: number): void;
    arrange(open: BroadcasterInfo[], focused: number | null): void;
    configure(slot: number, config: MediaConfig): void;
    packet(slot: number, data: ArrayBuffer): void;
    slow(slot: number): void;
    tick(): void;
  }
  ```

- [ ] **Passo 1: escrever os testes que falham**

Crie `apps/web/test/tile-board.test.ts`:

```ts
import { expect, it, vi } from 'vitest';
import type { BroadcasterInfo, MediaConfig } from '@telao/protocol';
import { TileBoard, type SoundPreference, type Tile, type TileRole } from '../src/activity/tile-board.ts';

const live = (slot: number, id = String(slot)): BroadcasterInfo => ({ slot, user: { id, name: id, avatar: null }, since: 1, config: null });
const config: MediaConfig = { epoch: 1, video: { codec: 'vp8', width: 1280, height: 720, fps: 30, bitrate: 2_000_000 } };

class FakeTile implements Tile {
  readonly configure = vi.fn();
  readonly packet = vi.fn();
  readonly slow = vi.fn();
  readonly tick = vi.fn();
  readonly close = vi.fn();
  readonly places: Array<[TileRole, number]> = [];
  constructor(readonly broadcast: BroadcasterInfo, readonly preference: SoundPreference) {}
  place(role: TileRole, index: number): void { this.places.push([role, index]); }
  get placed(): [TileRole, number] | undefined { return this.places.at(-1); }
}

function setup() {
  const tiles: FakeTile[] = [];
  const layout = vi.fn();
  const failed = vi.fn();
  const board = new TileBoard({
    create: (broadcast, preference) => {
      const tile = new FakeTile(broadcast, preference);
      tiles.push(tile);
      return tile;
    },
    layout,
    failed,
  });
  const tileOf = (slot: number) => tiles.filter((tile) => tile.broadcast.slot === slot).at(-1)!;
  return { board, tiles, layout, failed, tileOf };
}

it('cria um quadro por transmissão aberta e fecha só o que saiu', () => {
  const t = setup();
  t.board.add(live(0)); t.board.add(live(2));
  expect(t.tiles.map((tile) => tile.broadcast.slot)).toEqual([0, 2]);
  t.board.remove(0); t.board.remove(0);
  expect(t.tileOf(0).close).toHaveBeenCalledOnce();
  expect(t.tileOf(2).close).not.toHaveBeenCalled();
});

it('config, pacotes e aviso de atraso chegam só ao quadro do slot', () => {
  const t = setup();
  t.board.add(live(0)); t.board.add(live(1));
  const data = new ArrayBuffer(4);
  t.board.configure(1, config); t.board.packet(1, data); t.board.slow(1); t.board.packet(3, data);
  expect(t.tileOf(1).configure).toHaveBeenCalledWith(config);
  expect(t.tileOf(1).packet).toHaveBeenCalledWith(data);
  expect(t.tileOf(1).slow).toHaveBeenCalledOnce();
  expect(t.tileOf(0).configure).not.toHaveBeenCalled();
  expect(t.tileOf(0).packet).not.toHaveBeenCalled();
  expect(t.tileOf(0).slow).not.toHaveBeenCalled();
});

it('preferência de som é da pessoa e sobrevive à recriação do quadro', () => {
  const t = setup();
  t.board.add(live(0, 'ana'));
  const first = t.tileOf(0).preference;
  expect(first).toEqual({ volume: 1, enabled: false });
  first.volume = 0.3; first.enabled = true;
  t.board.remove(0); t.board.add(live(2, 'ana')); t.board.add(live(1, 'bia'));
  expect(t.tileOf(2).preference).toBe(first);
  expect(t.tileOf(1).preference).toEqual({ volume: 1, enabled: false });
});

it('arranjos: vazio, único, grade na ordem de abertura e foco com faixa', () => {
  const t = setup();
  t.board.arrange([], null);
  expect(t.layout).toHaveBeenLastCalledWith('empty', 0);
  const a = live(2, 'a'), b = live(0, 'b'), c = live(1, 'c');
  t.board.add(a);
  t.board.arrange([a], 2);
  expect(t.layout).toHaveBeenLastCalledWith('single', 1);
  expect(t.tileOf(2).placed).toEqual(['single', 0]);
  t.board.add(b); t.board.add(c);
  t.board.arrange([a, b, c], null);
  expect(t.layout).toHaveBeenLastCalledWith('grid', 3);
  expect([2, 0, 1].map((slot) => t.tileOf(slot).placed)).toEqual([['grid', 0], ['grid', 1], ['grid', 2]]);
  t.board.arrange([a, b, c], 1);
  expect(t.layout).toHaveBeenLastCalledWith('focus', 3);
  expect([1, 2, 0].map((slot) => t.tileOf(slot).placed)).toEqual([['focus', 0], ['strip', 1], ['strip', 2]]);
  t.board.arrange([a, b, c], 3);
  expect(t.layout).toHaveBeenLastCalledWith('grid', 3);
});

it('exceção num quadro é relatada uma vez e não afeta os outros nem quem chamou', () => {
  const t = setup();
  t.board.add(live(0)); t.board.add(live(1));
  t.tileOf(0).packet.mockImplementation(() => { throw new Error('quebrou'); });
  const data = new ArrayBuffer(4);
  expect(() => { t.board.packet(0, data); t.board.packet(0, data); t.board.tick(); }).not.toThrow();
  expect(t.failed).toHaveBeenCalledOnce();
  expect(t.failed).toHaveBeenCalledWith(t.tileOf(0).broadcast, expect.any(Error));
  expect(t.tileOf(0).tick).not.toHaveBeenCalled();
  t.board.packet(1, data); t.board.tick();
  expect(t.tileOf(1).packet).toHaveBeenCalledWith(data);
  expect(t.tileOf(1).tick).toHaveBeenCalledTimes(2);
  t.board.remove(0);
  expect(t.tileOf(0).close).toHaveBeenCalledOnce();
});

it('falha ao criar deixa o slot sem quadro e fora do arranjo', () => {
  const layout = vi.fn(), failed = vi.fn();
  const board = new TileBoard({ create: () => { throw new Error('sem canvas'); }, layout, failed });
  const a = live(0);
  expect(() => board.add(a)).not.toThrow();
  expect(failed).toHaveBeenCalledWith(a, expect.any(Error));
  expect(() => board.packet(0, new ArrayBuffer(1))).not.toThrow();
  board.arrange([a], null);
  expect(layout).toHaveBeenLastCalledWith('empty', 0);
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npx vitest run apps/web/test/tile-board.test.ts`
Esperado: falha ao carregar `../src/activity/tile-board.ts`, que ainda não existe.

- [ ] **Passo 3: implementar**

Crie `apps/web/src/activity/tile-board.ts`:

```ts
// Quadros do palco: um por transmissão aberta, com o arranjo da grade com foco (docs/varias-telas-design.md).
// Sem DOM: o StreamTile implementa Tile. Um quadro com defeito nunca derruba os outros nem quem chamou.
import type { BroadcasterInfo, MediaConfig } from '@telao/protocol';

export type TileRole = 'single' | 'grid' | 'focus' | 'strip';
export type BoardLayout = 'empty' | 'single' | 'grid' | 'focus';

/** Volume e intenção de ouvir, por pessoa, enquanto a Activity estiver aberta. */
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

interface Entry { broadcast: BroadcasterInfo; tile: Tile; broken: boolean }

export class TileBoard {
  private readonly tiles = new Map<number, Entry>();
  private readonly preferences = new Map<string, SoundPreference>();
  constructor(private readonly options: TileBoardOptions) {}

  add(broadcast: BroadcasterInfo): void {
    this.remove(broadcast.slot);
    let preference = this.preferences.get(broadcast.user.id);
    if (!preference) {
      preference = { volume: 1, enabled: false };
      this.preferences.set(broadcast.user.id, preference);
    }
    try {
      this.tiles.set(broadcast.slot, { broadcast, tile: this.options.create(broadcast, preference), broken: false });
    } catch (error) {
      this.options.failed(broadcast, error);
    }
  }

  remove(slot: number): void {
    const entry = this.tiles.get(slot);
    if (!entry) return;
    this.tiles.delete(slot);
    // Mesmo em quarentena, o quadro precisa soltar decoder e áudio.
    try {
      entry.tile.close();
    } catch (error) {
      if (!entry.broken) this.options.failed(entry.broadcast, error);
    }
  }

  arrange(open: BroadcasterInfo[], focused: number | null): void {
    const shown = open.flatMap((b) => this.tiles.get(b.slot) ?? []);
    const lead = shown.length > 1 ? shown.find((entry) => entry.broadcast.slot === focused) : undefined;
    const role: TileRole = shown.length === 1 ? 'single' : lead ? 'strip' : 'grid';
    if (lead) this.guard(lead, (tile) => tile.place('focus', 0));
    shown.filter((entry) => entry !== lead).forEach((entry, i) => this.guard(entry, (tile) => tile.place(role, lead ? i + 1 : i)));
    const layout: BoardLayout = shown.length === 0 ? 'empty' : shown.length === 1 ? 'single' : lead ? 'focus' : 'grid';
    this.options.layout(layout, shown.length);
  }

  configure(slot: number, config: MediaConfig): void { this.with(slot, (tile) => tile.configure(config)); }
  packet(slot: number, data: ArrayBuffer): void { this.with(slot, (tile) => tile.packet(data)); }
  slow(slot: number): void { this.with(slot, (tile) => tile.slow()); }
  tick(): void { for (const entry of this.tiles.values()) this.guard(entry, (tile) => tile.tick()); }

  private with(slot: number, action: (tile: Tile) => void): void {
    const entry = this.tiles.get(slot);
    if (entry) this.guard(entry, action);
  }

  /** Primeira exceção de um quadro: relata e põe o quadro em quarentena, sem novas chamadas até fechar. */
  private guard(entry: Entry, action: (tile: Tile) => void): void {
    if (entry.broken) return;
    try {
      action(entry.tile);
    } catch (error) {
      entry.broken = true;
      this.options.failed(entry.broadcast, error);
    }
  }
}
```

- [ ] **Passo 4: rodar e ver passar**

Rode: `npx vitest run apps/web/test/tile-board.test.ts`
Esperado: 6 aprovados.

- [ ] **Passo 5: mutação de propósito**

Troque o corpo de `with()` por `for (const entry of this.tiles.values()) this.guard(entry, action);`. Rode o
mesmo comando e confirme que `config, pacotes e aviso de atraso chegam só ao quadro do slot` falha.
Restaure e confirme 6 aprovados.

- [ ] **Passo 6: checkpoint, sem commit**

Rode o comando de tipos fora do `main.ts`. Esperado: nenhuma linha.

---

### Tarefa 4: o quadro (`StreamTile`), as estatísticas e o status do áudio

**Arquivos:**
- Criar: `apps/web/src/activity/tile-stats.ts` e `apps/web/test/tile-stats.test.ts`
- Modificar: `apps/web/src/media/audio-player.ts` e `apps/web/test/audio-player.test.ts`
- Reescrever: `apps/web/src/activity/stream-tile.ts`
- Criar: `apps/web/test/stream-tile.test.ts`

**Interfaces:**
- Consome: `Tile`, `TileRole` e `SoundPreference` da Tarefa 3; `Player` e `PlayerStats` de
  `../media/player.ts`; `AudioPlayer` de `../media/audio-player.ts`; `TransientNotice` de `./notice.ts`.
- Produz (usado na Tarefa 6):

  ```ts
  // tile-stats.ts
  export function formatTileStats(s: PlayerStats): string;
  export function summarizeStats(slot: number, samples: PlayerStats[]): Extract<ClientMessage, { t: 'stats' }>;
  // audio-player.ts
  export interface AudioStatus { available: boolean; enabled: boolean; failed: boolean; message: string }
  // stream-tile.ts
  export class StreamTile implements Tile {
    readonly element: HTMLDivElement;
    readonly broadcast: BroadcasterInfo;
    constructor(broadcast: BroadcasterInfo, preference: SoundPreference, options: {
      send(message: ClientMessage): void;
      serverNow(): number;
      close(): void;
      focus(): void;
    });
  }
  ```

- [ ] **Passo 1: testes das estatísticas, que falham**

Crie `apps/web/test/tile-stats.test.ts`:

```ts
import { expect, it } from 'vitest';
import type { PlayerStats } from '../src/media/player.ts';
import { formatTileStats, summarizeStats } from '../src/activity/tile-stats.ts';

const sample = (over: Partial<PlayerStats> = {}): PlayerStats => ({ fps: 30, decodedFps: 30, latencyMs: 40, mbps: 4.5,
  dropped: 0, width: 1920, height: 1080, decoderError: null, ...over });

it('linha do quadro segue o formato da v0.3', () => {
  expect(formatTileStats(sample())).toBe('1920x1080 · 30 fps · 4.5 Mbps · 40 ms');
  expect(formatTileStats(sample({ fps: 20, decodedFps: 30, latencyMs: null, dropped: 3 })))
    .toBe('1920x1080 · 20/30 fps · 4.5 Mbps · 3 descartados');
  expect(formatTileStats(sample({ decoderError: 'Unsupported configuration' }))).toBe('erro no decoder: Unsupported configuration');
});

it('resumo de 5 s leva o slot, as médias e os descartes acumulados', () => {
  const samples = [sample({ fps: 30, latencyMs: 40 }), sample({ fps: 29, latencyMs: null }), sample({ fps: 31, latencyMs: 50 }),
    sample({ fps: 28, latencyMs: 45 }), sample({ fps: 30, latencyMs: null, dropped: 2 })];
  expect(summarizeStats(2, samples)).toEqual({ t: 'stats', slot: 2, fps: 30, latencyMs: 45, dropped: 2 });
  expect(summarizeStats(1, [sample({ latencyMs: null })])).toEqual({ t: 'stats', slot: 1, fps: 30, latencyMs: 0, dropped: 0 });
  expect(summarizeStats(0, [])).toEqual({ t: 'stats', slot: 0, fps: 0, latencyMs: 0, dropped: 0 });
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npx vitest run apps/web/test/tile-stats.test.ts`
Esperado: falha ao carregar `../src/activity/tile-stats.ts`.

- [ ] **Passo 3: implementar as estatísticas**

Crie `apps/web/src/activity/tile-stats.ts`:

```ts
// Números de um quadro: a linha na tela (1 s) e o resumo para o transmissor (5 s), com as regras da v0.3.
import type { ClientMessage } from '@telao/protocol';
import type { PlayerStats } from '../media/player.ts';

export function formatTileStats(s: PlayerStats): string {
  if (s.decoderError) return `erro no decoder: ${s.decoderError}`;
  const fps = s.decodedFps > s.fps + 2 ? `${s.fps}/${s.decodedFps} fps` : `${s.fps} fps`;
  const parts = [`${s.width}x${s.height}`, fps, `${s.mbps} Mbps`];
  if (s.latencyMs !== null) parts.push(`${s.latencyMs} ms`);
  if (s.dropped) parts.push(`${s.dropped} descartados`);
  return parts.join(' · ');
}

/** Média de fps, média das medianas de latência disponíveis (0 sem nenhuma) e descartes acumulados do player. */
export function summarizeStats(slot: number, samples: PlayerStats[]): Extract<ClientMessage, { t: 'stats' }> {
  const latencies = samples.flatMap((s) => (s.latencyMs === null ? [] : [s.latencyMs]));
  return {
    t: 'stats',
    slot,
    fps: samples.length ? Math.round(samples.reduce((sum, s) => sum + s.fps, 0) / samples.length) : 0,
    latencyMs: latencies.length ? Math.round(latencies.reduce((sum, l) => sum + l, 0) / latencies.length) : 0,
    dropped: samples.at(-1)?.dropped ?? 0,
  };
}
```

- [ ] **Passo 4: rodar e ver passar**

Rode: `npx vitest run apps/web/test/tile-stats.test.ts`
Esperado: 2 aprovados.

- [ ] **Passo 5: asserts do status do áudio, que falham**

Em `apps/web/test/audio-player.test.ts`, no teste `preserva a falha de configuração até uma nova tentativa`:

- troque `toMatchObject({ enabled: false, message: expect.stringContaining('codec recusado') })` por
  `toMatchObject({ enabled: false, failed: true, message: expect.stringContaining('codec recusado') })`;
- troque `toMatchObject({ enabled: true, message: 'Som ativo' })` por
  `toMatchObject({ enabled: true, failed: false, message: 'Som ativo' })`.

- [ ] **Passo 6: rodar e ver falhar**

Rode: `npx vitest run apps/web/test/audio-player.test.ts`
Esperado: esse teste falha porque `failed` não existe no status.

- [ ] **Passo 7: implementar `failed`**

Em `apps/web/src/media/audio-player.ts`, troque a linha 3 por:

```ts
export interface AudioStatus { available: boolean; enabled: boolean; failed: boolean; message: string }
```

E, em `emit()`, troque a chamada por:

```ts
    this.changed({ available: !!this.config, enabled, failed: this.error !== undefined,
      message: this.error ?? (!this.config ? 'Transmissão sem áudio.' : enabled ? 'Som ativo' : 'Clique em Ativar som para ouvir a transmissão.') });
```

- [ ] **Passo 8: rodar e ver passar**

Rode: `npx vitest run apps/web/test/audio-player.test.ts`
Esperado: todos os testes do arquivo passam.

- [ ] **Passo 9: testes do quadro, que falham**

Crie `apps/web/test/stream-tile.test.ts`:

```ts
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BroadcasterInfo, MediaConfig } from '@telao/protocol';
import { StreamTile } from '../src/activity/stream-tile.ts';
import type { SoundPreference } from '../src/activity/tile-board.ts';

/** O mínimo de DOM que o StreamTile, o Player e o AudioPlayer usam. */
class FakeElement {
  hidden = false;
  disabled = false;
  removed = false;
  textContent = '';
  className = '';
  type = '';
  value = '';
  min = '';
  max = '';
  width = 300;
  height = 150;
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  private readonly listeners = new Map<string, Array<() => void>>();
  constructor(readonly tag: string) {}
  append(...items: FakeElement[]): void { this.children.push(...items); }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  addEventListener(type: string, listener: () => void): void { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]); }
  dispatch(type: string): void { for (const listener of this.listeners.get(type) ?? []) listener(); }
  remove(): void { this.removed = true; }
  getContext(): object { return { clearRect() {}, drawImage() {} }; }
  find(className: string): FakeElement {
    const found = this.search(className);
    if (!found) throw new Error(`sem .${className}`);
    return found;
  }
  private search(className: string): FakeElement | undefined {
    for (const child of this.children) {
      if (child.className.split(' ').includes(className)) return child;
      const inner = child.search(className);
      if (inner) return inner;
    }
    return undefined;
  }
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: (tag: string) => new FakeElement(tag) });
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const ana: BroadcasterInfo = { slot: 2, user: { id: 'ana', name: 'Ana', avatar: null }, config: null, since: 1 };
const withAudio: MediaConfig = { epoch: 1, video: { codec: 'vp8', width: 1280, height: 720, fps: 30, bitrate: 2_000_000 },
  audio: { codec: 'opus', sampleRate: 48_000, numberOfChannels: 2, bitrate: 96_000 } };

function setup(preference: SoundPreference = { volume: 0.5, enabled: false }) {
  const send = vi.fn(), close = vi.fn(), focus = vi.fn();
  const tile = new StreamTile(ana, preference, { send, serverNow: () => 0, close, focus });
  return { tile, root: tile.element as unknown as FakeElement, send, close, focus };
}

it('é um grupo com nome, volume da pessoa, foco anunciado e botões ligados às opções', () => {
  const t = setup();
  const view = t.root.find('tile-view');
  expect(t.root.attributes.get('role')).toBe('group');
  expect(t.root.attributes.get('aria-label')).toBe('Transmissão de Ana');
  expect(view.attributes.get('aria-label')).toBe('Foco em Ana');
  expect(t.root.find('tile-volume').value).toBe('50');
  view.dispatch('click'); t.root.find('tile-close').dispatch('click');
  expect(t.focus).toHaveBeenCalledOnce(); expect(t.close).toHaveBeenCalledOnce();
  t.tile.place('grid', 1);
  expect(t.root.dataset.role).toBe('grid'); expect(t.root.style.order).toBe('1');
  expect(view.disabled).toBe(false); expect(view.attributes.get('aria-pressed')).toBe('false');
  t.tile.place('focus', 0);
  expect(view.attributes.get('aria-pressed')).toBe('true');
  expect(view.attributes.get('aria-label')).toBe('Foco em Ana');
  t.tile.place('single', 0);
  expect(view.disabled).toBe(true);
});

it('aviso de atraso aparece por 4 s', () => {
  vi.useFakeTimers();
  const t = setup();
  const notice = t.root.find('tile-notice');
  expect(notice.hidden).toBe(true);
  t.tile.slow();
  expect(notice.hidden).toBe(false); expect(notice.textContent).toContain('atrasando');
  vi.advanceTimersByTime(4000);
  expect(notice.hidden).toBe(true);
});

it('falha de áudio aparece no aviso do quadro, e o atraso tem prioridade enquanto dura', () => {
  vi.useFakeTimers();
  const t = setup({ volume: 1, enabled: true }); // a pessoa já tinha ligado o som deste transmissor
  const notice = t.root.find('tile-notice');
  t.tile.configure(withAudio); // no Node não há AudioDecoder: ligar o som falha na hora
  expect(t.root.find('tile-sound').hidden).toBe(false);
  expect(notice.hidden).toBe(false); expect(notice.textContent).toContain('não suporta áudio Opus');
  t.tile.slow();
  expect(notice.textContent).toContain('atrasando');
  vi.advanceTimersByTime(4000);
  expect(notice.textContent).toContain('não suporta áudio Opus');
});

it('a cada 5 tiques envia as estatísticas com o slot; fechado, não envia mais nada', () => {
  const t = setup();
  for (let i = 0; i < 5; i++) t.tile.tick();
  expect(t.send).toHaveBeenCalledWith({ t: 'stats', slot: 2, fps: 0, latencyMs: 0, dropped: 0 });
  expect(t.root.find('tile-stats').textContent).toBe('300x150 · 0 fps · 0 Mbps');
  t.tile.close();
  expect(t.root.removed).toBe(true);
  for (let i = 0; i < 5; i++) t.tile.tick();
  expect(t.send).toHaveBeenCalledOnce();
});
```

- [ ] **Passo 10: rodar e ver falhar**

Rode: `npx vitest run apps/web/test/stream-tile.test.ts`
Esperado: os 4 testes falham com o rascunho atual (por exemplo, `sem .tile-view` ou `t.tile.place is not
a function`).

- [ ] **Passo 11: implementar o quadro**

Substitua todo o conteúdo de `apps/web/src/activity/stream-tile.ts` por:

```ts
// Um quadro do palco: nome, vídeo, som e estatísticas de uma transmissão (docs/varias-telas-design.md).
// Dono do seu Player e do seu AudioPlayer; close() libera tudo.
import type { BroadcasterInfo, ClientMessage, MediaConfig } from '@telao/protocol';
import { AudioPlayer } from '../media/audio-player.ts';
import { Player, type PlayerStats } from '../media/player.ts';
import { TransientNotice } from './notice.ts';
import type { SoundPreference, Tile, TileRole } from './tile-board.ts';
import { formatTileStats, summarizeStats } from './tile-stats.ts';

interface TileOptions {
  send(message: ClientMessage): void;
  serverNow(): number;
  /** × do quadro: fecha esta transmissão (WatchSelection.toggle). */
  close(): void;
  /** Clique no vídeo: alterna o foco (WatchSelection.focus). */
  focus(): void;
}

/** O resumo vai para o transmissor a cada tantos tiques de 1 s. */
const STATS_EVERY = 5;
const SLOW_MESSAGE = 'Conexão atrasando: pulando para o quadro mais recente.';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class StreamTile implements Tile {
  readonly element = element('div', 'tile');
  private readonly view = element('button', 'tile-view');
  private readonly canvas = element('canvas', 'tile-video');
  private readonly message = element('p', 'tile-message', 'Conectando ao vídeo…');
  private readonly stats = element('p', 'tile-stats');
  private readonly notice = element('p', 'tile-notice');
  private readonly retry = element('button', 'tile-retry', 'Tentar vídeo novamente');
  private readonly sound = element('button', 'tile-sound', 'Ativar som');
  private readonly volume = element('input', 'tile-volume');
  private readonly slowNotice: TransientNotice;
  private readonly audio: AudioPlayer;
  private readonly player: Player;
  private slowText: string | null = null;
  private audioProblem: string | null = null;
  private ready = false;
  private soundEnabled = false;
  private closed = false;
  private samples: PlayerStats[] = [];

  constructor(readonly broadcast: BroadcasterInfo, private readonly preference: SoundPreference, private readonly options: TileOptions) {
    const name = broadcast.user.name;
    this.element.dataset.slot = String(broadcast.slot);
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', `Transmissão de ${name}`);

    this.view.type = 'button';
    this.view.setAttribute('aria-label', `Foco em ${name}`);
    this.view.setAttribute('aria-pressed', 'false');
    this.canvas.hidden = true;
    this.view.append(this.canvas, this.message);
    this.view.addEventListener('click', () => options.focus());

    this.notice.setAttribute('role', 'status');
    this.notice.hidden = true;
    this.retry.type = 'button';
    this.retry.hidden = true;
    this.retry.addEventListener('click', () => {
      this.player.retry();
      this.showVideo(null);
    });

    this.sound.type = 'button';
    this.sound.hidden = true;
    this.sound.setAttribute('aria-label', `Ativar som de ${name}`);
    this.sound.addEventListener('click', () => {
      preference.enabled = !this.soundEnabled;
      if (preference.enabled) void this.audio.enable();
      else this.audio.mute();
    });
    this.volume.type = 'range';
    this.volume.min = '0';
    this.volume.max = '100';
    this.volume.value = String(Math.round(preference.volume * 100));
    this.volume.hidden = true;
    this.volume.setAttribute('aria-label', `Volume de ${name}`);
    this.volume.addEventListener('input', () => {
      preference.volume = Number(this.volume.value) / 100;
      this.audio.setVolume(preference.volume);
    });
    const close = element('button', 'tile-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', `Fechar a transmissão de ${name}`);
    close.addEventListener('click', () => options.close());
    const controls = element('div', 'tile-controls');
    controls.append(this.sound, this.volume, close);
    const bar = element('div', 'tile-bar');
    bar.append(element('span', 'name', name), controls);
    this.element.append(this.view, this.stats, this.notice, this.retry, bar);

    this.slowNotice = new TransientNotice((text) => {
      this.slowText = text;
      this.showNotice();
    });
    this.audio = new AudioPlayer((status) => {
      if (this.closed) return;
      this.soundEnabled = status.enabled;
      this.sound.hidden = this.volume.hidden = !status.available;
      this.sound.textContent = status.enabled ? 'Silenciar' : 'Ativar som';
      this.sound.setAttribute('aria-label', status.enabled ? `Silenciar ${name}` : `Ativar som de ${name}`);
      this.audioProblem = status.failed ? status.message : null;
      this.showNotice();
    }, broadcast.slot);
    this.audio.setVolume(preference.volume);
    this.player = new Player(this.canvas, {
      slot: broadcast.slot,
      send: (message) => { if (!this.closed) options.send(message); },
      serverNow: options.serverNow,
      onFirstFrame: () => {
        if (this.closed) return;
        this.ready = true;
        this.showVideo(null);
      },
      videoDelayMs: (ptsUs) => this.audio.delayMs(ptsUs),
    });
  }

  configure(config: MediaConfig): void {
    if (this.closed) return;
    this.player.setConfig(config.epoch, config.video);
    this.audio.setConfig(config.epoch, config.audio);
    if (config.audio && !this.soundEnabled && this.preference.enabled) void this.audio.enable();
  }

  packet(data: ArrayBuffer): void {
    if (this.closed) return;
    this.audio.onPacket(data);
    this.player.onPacket(data);
  }

  slow(): void {
    if (!this.closed) this.slowNotice.show(SLOW_MESSAGE, 4000);
  }

  tick(): void {
    if (this.closed) return;
    const s = this.player.takeStats(1000);
    this.stats.textContent = formatTileStats(s);
    this.showVideo(s.decoderError);
    this.samples.push(s);
    if (this.samples.length === STATS_EVERY) {
      this.options.send(summarizeStats(this.broadcast.slot, this.samples));
      this.samples = [];
    }
  }

  place(role: TileRole, index: number): void {
    this.element.dataset.role = role;
    this.element.style.order = String(index);
    this.view.disabled = role === 'single';
    this.view.setAttribute('aria-pressed', String(role === 'focus'));
  }

  close(): void {
    if (this.closed) return;
    this.slowNotice.clear();
    this.closed = true;
    this.player.reset();
    this.audio.close();
    this.samples = [];
    this.element.remove();
  }

  private showVideo(error: string | null): void {
    this.canvas.hidden = !this.ready || !!error;
    this.message.hidden = this.ready && !error;
    this.message.textContent = error ? 'Não foi possível reproduzir o vídeo.' : 'Conectando ao vídeo…';
    this.retry.hidden = !error;
  }

  private showNotice(): void {
    const text = this.slowText ?? this.audioProblem;
    this.notice.hidden = !text;
    this.notice.textContent = text ?? '';
  }
}
```

- [ ] **Passo 12: rodar e ver passar**

Rode: `npx vitest run apps/web/test/stream-tile.test.ts apps/web/test/tile-stats.test.ts apps/web/test/audio-player.test.ts`
Esperado: todos aprovados (4 do quadro, 2 das estatísticas e os do áudio).

- [ ] **Passo 13: checkpoint, sem commit**

Rode o comando de tipos fora do `main.ts`. Esperado: nenhuma linha.

---

### Tarefa 5: tela da Activity (`view.ts`, `index.html` e CSS)

**Arquivos:**
- Reescrever: `apps/web/src/activity/view.ts` e `apps/web/test/view.test.ts`
- Modificar: `apps/web/index.html` e `apps/web/src/activity/style.css`

**Interfaces:**
- Consome: `SocketStatus` de `../net/room-socket.ts`; `MAX_SLOTS`, `BroadcasterInfo` e `PublicUser` de
  `@telao/protocol`. As classes CSS vêm do `StreamTile` (Tarefa 4): `tile`, `tile-view`, `tile-video`,
  `tile-message`, `tile-stats`, `tile-notice`, `tile-retry`, `tile-bar`, `tile-controls`, `tile-sound`,
  `tile-volume`, `tile-close`, `name` e `data-role`.
- Produz (usado na Tarefa 6):

  ```ts
  export interface ViewState {
    me: PublicUser | null; roomId: string | null; status: SocketStatus | 'login' | 'error'; detail?: string;
    rttMs: number | null; viewers: PublicUser[]; broadcasters: BroadcasterInfo[];
    openSlots: number[]; sharing: boolean; shareHint: string | null;
  }
  export interface StageMessage { title: string; sub: string }
  export function stageMessage(s: ViewState): StageMessage | null;
  export function render(s: ViewState): void;
  ```

  No HTML: `#tiles` (com `data-layout` e `data-count`), `#stage-message`, `#stage-message-title` e
  `#stage-message-sub`.

- [ ] **Passo 1: escrever os testes que falham**

Substitua todo o conteúdo de `apps/web/test/view.test.ts` por:

```ts
import { afterEach, expect, it, vi } from 'vitest';
import type { BroadcasterInfo } from '@telao/protocol';
import { render, stageMessage, type ViewState } from '../src/activity/view.ts';

afterEach(() => vi.unstubAllGlobals());

const tx = (slot: number, id: string): BroadcasterInfo => ({ slot, user: { id, name: id.toUpperCase(), avatar: null }, config: null, since: 0 });
const state = (over: Partial<ViewState> = {}): ViewState => ({ me: { id: 'eu', name: 'Eu', avatar: null }, roomId: 'g:c',
  status: 'open', rttMs: 18, viewers: [], broadcasters: [], openSlots: [], sharing: false, shareHint: null, ...over });

it('mensagem do palco segue a prioridade da spec', () => {
  expect(stageMessage(state({ status: 'reconnecting', broadcasters: [tx(1, 'ana')] }))?.title).toBe('Reconectando…');
  expect(stageMessage(state({ status: 'connecting' }))?.title).toBe('Conectando…');
  expect(stageMessage(state())).toEqual({ title: 'Ninguém está transmitindo', sub: 'Quando alguém compartilhar a tela, ela aparece aqui.' });
  expect(stageMessage(state({ status: 'login' }))?.title).toBe('Ninguém está transmitindo');
  expect(stageMessage(state({ broadcasters: [tx(0, 'eu')] }))?.title).toBe('Você está transmitindo pela aba do navegador.');
  expect(stageMessage(state({ broadcasters: [tx(0, 'eu'), tx(1, 'ana')] }))?.title).toBe('Escolha uma transmissão na lista');
  expect(stageMessage(state({ broadcasters: [tx(1, 'ana')], openSlots: [1] }))).toBeNull();
});

it('lista marca várias abertas com rótulo fixo, e o palco alterna entre quadros e mensagem', () => {
  const elements = new Map<string, any>();
  const element = () => ({ hidden: false, disabled: false, textContent: '', dataset: {} as Record<string, string>,
    children: [] as any[], attributes: {} as Record<string, string>, style: { setProperty() {} },
    append(...items: any[]) { this.children.push(...items); },
    replaceChildren(...items: any[]) { this.children = items; },
    setAttribute(name: string, value: string) { this.attributes[name] = value; },
    querySelectorAll() { return this.children.map((child: any) => child.children[0]); } });
  vi.stubGlobal('document', { createElement: element, getElementById: (id: string) => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  } });
  const s = state({ broadcasters: [tx(0, 'eu'), tx(1, 'ana'), tx(2, 'bia')], openSlots: [2, 1] });
  render(s);
  const buttons = elements.get('streams').children.map((li: any) => li.children[0]);
  expect(buttons.map((b: any) => b.attributes['aria-pressed'])).toEqual(['false', 'true', 'true']);
  expect(buttons.map((b: any) => b.attributes['aria-label'])).toEqual(['Sua transmissão', 'Assistir ANA', 'Assistir BIA']);
  expect(buttons[0].disabled).toBe(true);
  expect(elements.get('tiles').hidden).toBe(false);
  expect(elements.get('stage-message').hidden).toBe(true);
  expect(elements.get('share').textContent).toBe('Reabrir página de transmissão');
  render({ ...s, openSlots: [] });
  expect(buttons.map((b: any) => b.attributes['aria-pressed'])).toEqual(['false', 'false', 'false']);
  expect(elements.get('tiles').hidden).toBe(true);
  expect(elements.get('stage-message-title').textContent).toBe('Escolha uma transmissão na lista');
  render({ ...s, me: { id: 'outra', name: 'Outra', avatar: null }, broadcasters: [...s.broadcasters, tx(3, 'caio')] });
  expect(elements.get('share').disabled).toBe(true);
  expect(elements.get('share').textContent).toBe('Sala com 4 transmissões');
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rode: `npx vitest run apps/web/test/view.test.ts`
Esperado: os 2 testes falham (`stageMessage is not a function` e `aria-pressed` errado, porque a versão atual
lê `selectedSlot`).

- [ ] **Passo 3: implementar a renderização**

Substitua todo o conteúdo de `apps/web/src/activity/view.ts` por:

```ts
// Renderização da Activity. Nomes vêm do Discord (texto livre): tudo entra via textContent, nunca como HTML.
// Os quadros do palco (#tiles) são do TileBoard/StreamTile; aqui só a lista, a mensagem do palco e a barra.
import { MAX_SLOTS, type BroadcasterInfo, type PublicUser } from '@telao/protocol';
import type { SocketStatus } from '../net/room-socket.ts';

export interface ViewState {
  me: PublicUser | null;
  roomId: string | null;
  status: SocketStatus | 'login' | 'error';
  detail?: string;
  rttMs: number | null;
  viewers: PublicUser[];
  broadcasters: BroadcasterInfo[];
  /** Slots com quadro aberto no palco, na ordem de abertura. */
  openSlots: number[];
  /** Pedindo o link de transmissão. */
  sharing: boolean;
  /** Retorno do botão "Compartilhar tela" (sucesso ou erro) ou falha ao abrir um quadro. */
  shareHint: string | null;
}

export interface StageMessage { title: string; sub: string }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function statusText(s: ViewState): string {
  switch (s.status) {
    case 'login':
      return s.detail ?? 'Entrando…';
    case 'connecting':
      return 'Conectando…';
    case 'open':
      return s.rttMs === null ? 'Conectado' : `Conectado · ${Math.round(s.rttMs)} ms`;
    case 'reconnecting':
      return 'Reconectando…';
    case 'stopped':
    case 'error':
      return s.detail ?? 'Desconectado';
  }
}

/** Cor estável por pessoa, derivada do id. */
function hue(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function personItem(user: PublicUser, isMe: boolean): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'person';
  const avatar = document.createElement('span');
  avatar.className = 'avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.style.setProperty('--hue', String(hue(user.id)));
  avatar.textContent = (user.name.trim()[0] ?? '?').toUpperCase();
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = user.name;
  li.append(avatar, name);
  if (isMe) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = 'você';
    li.append(tag);
  }
  return li;
}

/** Mensagem do palco quando não há quadro aberto, na ordem de prioridade da spec. */
export function stageMessage(s: ViewState): StageMessage | null {
  if (s.openSlots.length > 0) return null;
  if (s.status === 'connecting') return { title: 'Conectando…', sub: '' };
  if (s.status === 'reconnecting') return { title: 'Reconectando…', sub: '' };
  if (s.broadcasters.length === 0) return { title: 'Ninguém está transmitindo', sub: 'Quando alguém compartilhar a tela, ela aparece aqui.' };
  if (s.broadcasters.every((b) => b.user.id === s.me?.id)) return { title: 'Você está transmitindo pela aba do navegador.', sub: '' };
  return { title: 'Escolha uma transmissão na lista', sub: '' };
}

export function render(s: ViewState): void {
  const status = $('status');
  status.textContent = statusText(s);
  status.dataset.state = s.status;

  const problem = s.status === 'error' || (s.status === 'stopped' && s.detail);
  $('problem').hidden = !problem;
  $('problem-text').textContent = problem ? (s.detail ?? '') : '';

  const people = $('people');
  people.replaceChildren(...s.viewers.map((u) => personItem(u, u.id === s.me?.id)));
  $('count').textContent = s.viewers.length ? String(s.viewers.length) : '';
  $('people-empty').hidden = s.viewers.length > 0;

  renderStreams(s);
  const message = stageMessage(s);
  $('tiles').hidden = !!message;
  $('stage-message').hidden = !message;
  $('stage-message-title').textContent = message?.title ?? '';
  $('stage-message-sub').textContent = message?.sub ?? '';
  $('stage-message-sub').hidden = !message?.sub;

  const own = s.broadcasters.find((b) => b.user.id === s.me?.id);
  const share = $<HTMLButtonElement>('share');
  const full = !own && s.broadcasters.length >= MAX_SLOTS;
  share.hidden = s.status !== 'open';
  share.disabled = s.sharing || full;
  share.textContent = own ? 'Reabrir página de transmissão' : full ? 'Sala com 4 transmissões' : 'Compartilhar tela';
  $('share-hint').hidden = !s.shareHint;
  $('share-hint').textContent = s.shareHint ?? '';
}

const streamSignatures = new WeakMap<HTMLElement, string>();
function renderStreams(s: ViewState): void {
  const list = $('streams');
  $('streams-section').hidden = s.broadcasters.length === 0;
  $('stream-count').textContent = String(s.broadcasters.length);
  const signature = JSON.stringify([s.me?.id, s.broadcasters.map((b) => [b.slot, b.user.id, b.user.name])]);
  // Só recria a lista quando ela muda, para não perder o foco do teclado.
  if (streamSignatures.get(list) !== signature) {
    streamSignatures.set(list, signature);
    list.replaceChildren(...s.broadcasters.map((b) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'stream-choice';
      button.dataset.slot = String(b.slot);
      const own = b.user.id === s.me?.id;
      button.disabled = own;
      // Rótulo fixo: aberto ou fechado vai só em aria-pressed.
      button.setAttribute('aria-label', own ? 'Sua transmissão' : 'Assistir ' + b.user.name);
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = b.user.name;
      const tag = document.createElement('span');
      tag.className = 'stream-tag';
      tag.textContent = own ? 'VOCÊ' : 'AO VIVO';
      button.append(name, tag);
      item.append(button);
      return item;
    }));
  }
  for (const button of list.querySelectorAll<HTMLButtonElement>('button[data-slot]')) {
    button.setAttribute('aria-pressed', String(s.openSlots.includes(Number(button.dataset.slot))));
  }
}
```

- [ ] **Passo 4: rodar e ver passar**

Rode: `npx vitest run apps/web/test/view.test.ts`
Esperado: 2 aprovados.

- [ ] **Passo 5: palco no `index.html`**

Em `apps/web/index.html`, troque todo o bloco `<main class="stage" ...> ... </main>` por:

```html
      <main class="stage" aria-label="Palco">
        <div id="tiles" class="tiles" data-layout="empty" data-count="0" hidden></div>
        <div id="stage-message" class="stage-empty">
          <p id="stage-message-title" class="stage-title">Ninguém está transmitindo</p>
          <p id="stage-message-sub" class="muted">Quando alguém compartilhar a tela, ela aparece aqui.</p>
        </div>
        <p id="share-hint" class="share-hint" role="status" hidden></p>
      </main>
```

E apague o bloco de som da lateral (os quatro elementos dentro de `#audio-controls`):

```html
        <div id="audio-controls" class="audio-controls" hidden>
          <button id="audio-toggle" type="button">Ativar som</button>
          <label for="audio-volume">Volume <input id="audio-volume" type="range" min="0" max="100" value="100" /></label>
          <p id="audio-status" class="muted small" role="status"></p>
        </div>
```

- [ ] **Passo 6: CSS**

Em `apps/web/src/activity/style.css`:

1. Na regra de `[hidden]` do topo, troque as linhas `.video[hidden],` e `.video-stats[hidden] {` por
   `.tiles[hidden] {`, ficando:

   ```css
   .share-hint[hidden],
   .stage-empty[hidden],
   .bar-right button[hidden],
   .tiles[hidden] {
     display: none;
   }
   ```

2. Troque o comentário `/* Tudo do palco na mesma célula; o canvas encolhe mantendo a proporção. */` por
   `/* Tudo do palco na mesma célula: quadros, mensagem e aviso. */`.
3. Apague as regras `.video { ... }`, `.video-stats { ... }` e `#video-retry { margin-top: 16px; }`.
4. Na regra `.stage` que tem `grid-area: stage;`, acrescente `container-type: size;` logo abaixo de
   `grid-area: stage;`.
5. Apague as cinco linhas que começam com `.audio-controls`.
6. Acrescente no fim do arquivo:

```css
/* Quadros do palco: grade com foco, como no Discord (docs/varias-telas-design.md). */
.tiles {
  width: 100%;
  height: 100%;
  display: grid;
  gap: 4px;
  padding: 4px;
  background: var(--panel-2);
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}
.tiles[data-layout='grid'] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.tiles[data-layout='grid'][data-count='3'],
.tiles[data-layout='grid'][data-count='4'] { grid-template-rows: repeat(2, minmax(0, 1fr)); }
/* Palco mais alto que largo (celular): dois quadros empilham. */
@container (orientation: portrait) {
  .tiles[data-layout='grid'][data-count='2'] {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: repeat(2, minmax(0, 1fr));
  }
}
.tiles[data-layout='focus'] {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: minmax(0, 1fr) minmax(64px, 22%);
}

.tile {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: 6px;
  background: #000;
}
.tile[data-role='focus'] { grid-column: 1 / -1; }
.tile-view {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 0;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
}
.tile-view:disabled { cursor: default; }
.tile-view:focus-visible { outline-offset: -2px; }
.tile-view > * { grid-area: 1 / 1; }
.tile-video {
  display: block;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
}
.tile-message { margin: 0; padding: 12px; text-align: center; }
.tile-video[hidden],
.tile-message[hidden],
.tile-notice[hidden],
.tile-retry[hidden],
.tile-sound[hidden],
.tile-volume[hidden] { display: none; }
.tile-stats {
  position: absolute;
  left: 6px;
  top: 6px;
  max-width: calc(100% - 12px);
  margin: 0;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgb(0 0 0 / 0.55);
  color: var(--muted);
  font: 0.75rem/1.4 ui-monospace, 'Cascadia Mono', Consolas, monospace;
  overflow-wrap: anywhere;
  pointer-events: none;
}
/* Na faixa, o quadro é só miniatura: clicar põe em foco. Som, volume e × ficam na grade e no foco. */
.tile-stats:empty,
.tile[data-role='strip'] .tile-stats,
.tile[data-role='strip'] .tile-notice,
.tile[data-role='strip'] .tile-controls { display: none; }
.tile-notice {
  position: absolute;
  left: 50%;
  bottom: 40px;
  translate: -50% 0;
  width: max-content;
  max-width: calc(100% - 16px);
  margin: 0;
  padding: 4px 8px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--panel);
  font-size: 0.8rem;
}
.tile-retry {
  position: absolute;
  left: 50%;
  top: calc(50% + 24px);
  translate: -50% 0;
}
.tile-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 6px;
  background: linear-gradient(transparent, rgb(0 0 0 / 0.7));
  pointer-events: none;
}
.tile-bar .name { font-size: 0.85rem; font-weight: 600; }
/* Controles aparecem com o mouse ou o teclado; em tela de toque ficam sempre visíveis. */
.tile-controls { display: flex; align-items: center; gap: 6px; opacity: 0; pointer-events: auto; }
.tile:hover .tile-controls,
.tile:focus-within .tile-controls { opacity: 1; }
@media (hover: none) { .tile-controls { opacity: 1; } }
@media (prefers-reduced-motion: no-preference) { .tile-controls { transition: opacity 0.15s; } }
.tile-controls button { min-height: 28px; padding: 2px 8px; font-size: 0.8rem; }
.tile-close { background: rgb(0 0 0 / 0.55); }
.tile-volume { flex: none; width: 80px; padding: 0; border: 0; background: transparent; }
```

Confira que não sobrou referência antiga:
`grep -n -E "\.video|video-stats|video-retry|audio-controls" apps/web/src/activity/style.css apps/web/index.html`
Esperado: nenhuma linha.

- [ ] **Passo 7: checkpoint, sem commit**

Rode `npm run build` (o Vite não checa tipos, então o build já passa) e o comando de tipos fora do `main.ts`.
Esperado: build aprovado e nenhuma linha de erro fora do `main.ts`.

---

### Tarefa 6: ligar as peças no `main.ts` e criar o `npm run check`

**Arquivos:**
- Reescrever: `apps/web/src/activity/main.ts`
- Modificar: `package.json`, `README.md` e `CLAUDE.md`

**Interfaces:**
- Consome: tudo das Tarefas 1 a 5, com as assinaturas registradas nelas.
- Produz: a Activity funcionando e o script `npm run check`.

- [ ] **Passo 1: ver o typecheck falhar**

Rode: `npm run typecheck`
Esperado: falha, com erros só em `apps/web/src/activity/main.ts`. É o problema do incidente.

- [ ] **Passo 2: reescrever o `main.ts`**

Substitua todo o conteúdo de `apps/web/src/activity/main.ts` por:

```ts
// Activity do Telão: login e sala (T9), botão de compartilhar (T12) e os quadros das transmissões (v0.3.1).
import type { ServerMessage } from '@telao/protocol';
import { ApiError, postJson } from '../net/api.ts';
import { RoomSocket } from '../net/room-socket.ts';
import { type Login, loginDev, loginWithDiscord } from './login.ts';
import { render, type ViewState } from './view.ts';
import './style.css';
import { TransientNotice } from './notice.ts';
import { StreamTile } from './stream-tile.ts';
import { TileBoard } from './tile-board.ts';
import { WatchSelection } from './watch-selection.ts';

const inDiscord = new URLSearchParams(location.search).has('frame_id');
const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

const state: ViewState = {
  me: null,
  roomId: null,
  status: 'login',
  rttMs: null,
  viewers: [],
  broadcasters: [],
  openSlots: [],
  sharing: false,
  shareHint: null,
};
function update(patch: Partial<ViewState>): void {
  Object.assign(state, patch);
  render(state);
}
const notice = new TransientNotice((shareHint) => update({ shareHint }));

const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

function errorText(e: unknown): string {
  if (e instanceof ApiError || e instanceof Error) return e.message;
  return String(e);
}

/** Formulário de login de teste (só no próprio PC, com DEV_AUTH=1). */
function askDevLogin(): Promise<Login> {
  const form = document.getElementById('dev-login') as HTMLFormElement;
  const input = form.elements.namedItem('name') as HTMLInputElement;
  try {
    input.value = localStorage.getItem('telao-dev-name') ?? '';
  } catch {
    /* armazenamento indisponível */
  }
  form.hidden = false;
  input.focus();
  update({ status: 'login', detail: 'Login de teste (fora do Discord)' });

  return new Promise((resolve) => {
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      try {
        const login = await loginDev(name);
        try {
          localStorage.setItem('telao-dev-name', name);
        } catch {
          /* ignora */
        }
        form.hidden = true;
        resolve(login);
      } catch (e) {
        const off = e instanceof ApiError && e.status === 404;
        update({ status: 'error', detail: off ? 'Login de teste desligado: rode o servidor com DEV_AUTH=1.' : errorText(e) });
      }
    });
  });
}

async function boot(): Promise<void> {
  let login: Login;
  try {
    if (inDiscord) login = await loginWithDiscord((detail) => update({ status: 'login', detail }));
    else if (isLocal) login = await askDevLogin();
    else {
      update({ status: 'error', detail: 'Abra o Telão pelo Discord: entre numa call → 🚀 → Telão.' });
      return;
    }
  } catch (e) {
    update({ status: 'error', detail: errorText(e) });
    return;
  }

  update({ me: login.user });
  document.getElementById('share')!.addEventListener('click', () => void share(login));

  const tiles = document.getElementById('tiles')!;
  const board = new TileBoard({
    create: (broadcast, preference) => {
      const tile = new StreamTile(broadcast, preference, {
        send: (message) => socket.send(message),
        serverNow: () => socket.serverNow(),
        close: () => watch.toggle(broadcast.slot),
        focus: () => watch.focus(broadcast.slot),
      });
      tiles.append(tile.element);
      return tile;
    },
    layout: (layout, count) => {
      tiles.dataset.layout = layout;
      tiles.dataset.count = String(count);
    },
    failed: (broadcast, error) => {
      console.error(`[telão] quadro de ${broadcast.user.name}:`, error);
      notice.show(`Não foi possível abrir a transmissão de ${broadcast.user.name}.`, 10_000);
    },
  });
  const watch = new WatchSelection(login.user.id, {
    send: (message) => socket.send(message),
    added: (broadcast) => board.add(broadcast),
    removed: (slot) => board.remove(slot),
    changed: (open, focused) => {
      board.arrange(open, focused);
      update({ openSlots: open.map((b) => b.slot) });
    },
    configure: (slot, config) => board.configure(slot, config),
    packet: (slot, data) => board.packet(slot, data),
  });
  document.getElementById('streams')!.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-slot]');
    if (button && !button.disabled) watch.toggle(Number(button.dataset.slot));
  });

  const onMessage = (msg: ServerMessage) => {
    switch (msg.t) {
      case 'welcome':
        watch.reconnect();
        update({ roomId: msg.roomId });
        break;
      case 'room':
        update({ viewers: msg.viewers, broadcasters: msg.broadcasters });
        watch.room(msg.broadcasters);
        break;
      case 'config':
        watch.config(msg);
        break;
      case 'ended':
        watch.ended(msg.slot);
        break;
      case 'slow':
        board.slow(msg.slot);
        break;
      case 'pong':
        update({ rttMs: socket.rttMs });
        break;
    }
  };

  const socket = new RoomSocket({
    url: wsUrl(),
    getPass: login.getPass,
    onStatus: (status, detail) => {
      if (status !== 'open') watch.reconnect();
      update({ status, detail });
    },
    onMessage,
    onBinary: (data) => watch.media(data),
  });
  socket.start();
  addEventListener('pagehide', () => { notice.clear(); watch.reconnect(); socket.stop(); });

  // Cada quadro atualiza seus números a cada 1 s e os envia ao transmissor a cada 5 s, com o slot.
  setInterval(() => board.tick(), 1000);
}

/** Pede um link de uso único e abre a página de transmissão no navegador (o iframe da Activity não captura tela). */
async function share(login: Login): Promise<void> {
  if (!state.roomId || state.sharing) return;
  notice.clear();
  update({ sharing: true });
  try {
    const { url } = await postJson<{ url: string }>(
      `/api/rooms/${encodeURIComponent(state.roomId)}/share-ticket`,
      {},
      login.session,
    );
    if (login.sdk) {
      const { opened } = await login.sdk.commands.openExternalLink({ url });
      notice.show(opened === false
            ? 'O link não foi aberto. Clique em "Compartilhar tela" de novo.'
            : 'A página de transmissão abriu no seu navegador: escolha a tela lá.');
    } else {
      window.open(url, '_blank', 'noopener');
      notice.show('A página de transmissão abriu em outra aba.');
    }
  } catch (e) {
    notice.show(errorText(e), 10_000);
  } finally {
    update({ sharing: false });
  }
}

document.getElementById('retry')!.addEventListener('click', () => location.reload());
render(state);
void boot();
```

- [ ] **Passo 3: script `check`**

Em `package.json`, na seção `scripts`, acrescente depois da linha `"typecheck": ...` (com vírgula no fim da
linha anterior):

```json
    "check": "npm run typecheck && npm test && npm run build"
```

- [ ] **Passo 4: rodar tudo**

Rode: `npm run check`
Esperado: tipos dos três projetos aprovados, todos os testes aprovados e build de produção concluído.
Anote a linha `Tests  N passed (N)` e a linha `Test Files  M passed (M)`; os números vão para a documentação.

- [ ] **Passo 5: registrar o comando**

Em `README.md`, na tabela de comandos, acrescente depois da linha do `npm run typecheck`:

```markdown
| `npm run check` | Tipos, testes e build juntos; rode antes de dar uma tarefa por encerrada |
```

Em `CLAUDE.md`, troque a linha
`` - `npm test` · `npm run typecheck` · `npm run build` · `npm run dev` `` por
`` - `npm test` · `npm run typecheck` · `npm run build` · `npm run dev` · `npm run check` (tipos, testes e build juntos) ``.

- [ ] **Passo 6: regressão no navegador**

1. Crie no diretório de rascunho da sessão o arquivo `teste-8788.env` com três linhas: `PORT=8788`,
   `DEV_AUTH=1` e `LAB=0`.
2. Crie `.claude/launch.json` na raiz do projeto, trocando `CAMINHO` pelo caminho absoluto desse arquivo
   (barras invertidas dobradas no JSON):

   ```json
   {
     "version": "0.0.1",
     "configurations": [
       {
         "name": "telao-teste-8788",
         "runtimeExecutable": "node",
         "runtimeArgs": ["--env-file=CAMINHO", "--import", "tsx", "apps/server/src/main.ts"],
         "port": 8788
       }
     ]
   }
   ```

3. Suba com `preview_start` (nome `telao-teste-8788`). Nos logs deve aparecer
   `DEV_AUTH=1: POST /api/auth/dev habilitado` e `Sem PUBLIC_URL (só local)`.
4. Em `http://localhost:8788`, entre como `Ana`. Esperado: status `Conectado`, "Na sala" com Ana, palco com
   "Ninguém está transmitindo" e botão "Compartilhar tela" visível.
5. `read_console_messages` com `onlyErrors`: nenhum erro. Antes da correção, aqui aparecia
   `Cannot read properties of undefined (reading 'id')`.
6. Deixe o servidor rodando para a Tarefa 7. Sem commit.

---

### Tarefa 7: validação no navegador

**Arquivos:** nenhum código. Resultados anotados para a Tarefa 8.

**Interfaces:** usa o servidor de teste da Tarefa 6 e o navegador embutido (`mcp__Claude_Browser__*`).

Para ler o estado de um espectador, use `javascript_tool` com:

```js
(() => {
  const tiles = document.getElementById('tiles');
  const text = (el) => (el && !el.hidden ? el.textContent : '');
  return {
    layout: tiles.dataset.layout, count: tiles.dataset.count, hidden: tiles.hidden,
    columns: getComputedStyle(tiles).gridTemplateColumns, rows: getComputedStyle(tiles).gridTemplateRows,
    tiles: [...tiles.querySelectorAll('.tile')].map((t) => ({
      name: t.querySelector('.name').textContent, slot: t.dataset.slot, role: t.dataset.role, order: t.style.order,
      pressed: t.querySelector('.tile-view').getAttribute('aria-pressed'), sound: text(t.querySelector('.tile-sound')),
      volume: t.querySelector('.tile-volume').value, notice: text(t.querySelector('.tile-notice')),
      controls: getComputedStyle(t.querySelector('.tile-controls')).opacity })),
    list: [...document.querySelectorAll('#streams button')].map((b) => [b.textContent, b.getAttribute('aria-pressed')]),
    stage: text(document.getElementById('stage-message')) && document.getElementById('stage-message-title').textContent,
  };
})()
```

Para clicar, prefira `find` (por exemplo, "Assistir Tx2", "Foco em Tx3", "Fechar a transmissão de Tx4",
"Ativar som de Tx1", "Volume de Tx1") e `computer` com o `ref`. Use JavaScript só para ler o estado.

Notas da execução (29/09/2026):

- O navegador embutido abre a página de transmissão na mesma aba, e ela consome o link de uso único sem o
  `?teste`. Antes de clicar em "Compartilhar tela", guarde a URL com
  `window.open = (url) => { window.__shareUrl = String(url); return null; }` e navegue para ela com `?teste`
  antes do `#`.
- Cliques por `ref` só funcionam na aba que está na frente (`tabs_select`); para preencher campos, `form_input`
  funciona em segundo plano.
- O `preview_start` recarrega a aba "seed". Faça o Passo 7 numa aba criada com `tabs_create`.
- A validação achou um defeito na faixa do foco: com 64 px de altura, os controles invisíveis cobriam o centro
  da miniatura, e o clique para trocar o foco caía em "Ativar som". Corrigido escondendo os controles na faixa.

- [ ] **Passo 1: quatro transmissões sintéticas**

Para cada nome `Tx1`, `Tx2`, `Tx3` e `Tx4`, nessa ordem:

1. Abra uma aba em `http://localhost:8788` e entre com o nome.
2. Clique em "Compartilhar tela". Abre uma aba com `http://localhost:8788/share.html#t=...`.
3. Em até 60 s, navegue nessa aba para a mesma URL com `?teste` antes do `#`
   (`http://localhost:8788/share.html?teste#t=...`).
4. Escolha "720p · 30 fps" e clique em "Começar a transmitir". A nota deve dizer
   "Modo de teste: imagem sintética e tom de 440 Hz."
5. Feche a aba da Activity desse transmissor. A transmissão continua pela página.

- [ ] **Passo 2: dois espectadores**

Abra duas abas em `http://localhost:8788` e entre como `Ana` e `Bia`. Em cada uma, confira: um quadro, do
`Tx1`, com `layout` igual a `single`, e só o `Tx1` com `aria-pressed` igual a `true` na lista.

- [ ] **Passo 3: abrir, fechar e arranjos (aba da Ana)**

1. Clique em "Assistir Tx2", "Assistir Tx3" e "Assistir Tx4", conferindo o estado depois de cada um: `grid`
   com `count` 2, 3 e 4, e `order` de 0 a 3 na ordem de abertura.
2. Clique em "Foco em Tx3": `layout` `focus`, Tx3 com `role` `focus` e `pressed` `true`, os outros com `strip`.
3. Clique em "Foco em Tx2" (na faixa): o foco passa para o Tx2. Clique de novo em "Foco em Tx2": volta a `grid`.
4. Clique em "Fechar a transmissão de Tx4": `count` 3 e Tx4 com `aria-pressed` `false` na lista. Clique em
   "Assistir Tx4": volta com `count` 4.
5. Só com o teclado: use Tab até "Foco em Tx3" e aperte Enter: `focus` no Tx3. Enter de novo: volta a `grid`.
   Confira também que o foco visível do teclado aparece no quadro.
6. Na aba da Bia, confira que nada mudou: continua só com o `Tx1`.

- [ ] **Passo 4: som por quadro (aba da Ana)**

1. Clique em "Ativar som de Tx1" e em "Ativar som de Tx2": os dois ficam com `sound` igual a `Silenciar` e
   sem `notice`.
2. Com `form_input` no "Volume de Tx1", ponha `30`.
3. Feche o Tx1 pelo × e abra de novo pela lista: `volume` `30` e `sound` `Silenciar` (reativado sozinho).
   O navegador embutido pode exigir um clique para retomar o som; se `notice` mostrar essa mensagem, anote.

- [ ] **Passo 5: tela de celular (aba da Bia)**

1. Na Bia, clique em "Assistir Tx2" (2 quadros).
2. `resize_window` com largura 390 e altura 740 e recarregue a aba; entre de novo como `Bia` se pedir.
   Abra de novo o Tx2 se preciso.
3. Confira: `columns` com um valor só e `rows` com dois (empilhados) e `controls` igual a `1` (tela de toque).
4. Documento sem rolagem horizontal: `document.documentElement.scrollWidth <= innerWidth` deve dar `true`.
5. Volte com `resize_window` no preset `desktop`.

- [ ] **Passo 6: fim de transmissão**

1. Na Ana, ponha o foco no Tx2. Na página de transmissão do Tx2, clique em "Parar". Na Ana: `grid`, sem o Tx2,
   e nenhum quadro em foco.
2. Na Bia, deixe aberto só o Tx1 (feche os outros pelo ×). Na página do Tx1, clique em "Parar". Na Bia: abre
   sozinho a primeira transmissão disponível.
3. Na Bia, feche esse quadro pelo ×: palco com "Escolha uma transmissão na lista". Recarregue a aba da Ana e
   entre de novo como `Ana` (isso manda um retrato novo da sala para todos): na Bia, nada abre sozinho.

- [ ] **Passo 7: reinício do servidor**

1. Na Ana, deixe abertos Tx3 e Tx4, com foco no Tx4. Anote a ordem.
2. `preview_stop` e `preview_start` com o mesmo nome.
3. Espere até 20 s. Na Ana: os mesmos quadros, na mesma ordem, com o Tx4 em foco, mesmo que os slots tenham
   mudado.

- [ ] **Passo 8: console**

`read_console_messages` com `onlyErrors` nas abas da Ana e da Bia. Aceitável: falhas de conexão do WebSocket
durante o reinício do Passo 7. Qualquer outro erro precisa ser investigado antes de seguir.

- [ ] **Passo 9: encerrar**

`preview_stop`, apague `.claude/launch.json` e a pasta `.claude` que você criou, e confira com
`git status --short` que só aparecem os arquivos deste plano. Anote o resultado de cada passo para a
Tarefa 8.

---

### Tarefa 8: documentação da v0.3.1

**Arquivos:** `docs/varias-telas-design.md`, `docs/protocolo.md`, `docs/guia-amigos.md`,
`docs/multitransmissao-v03.md`, `docs/estado-do-projeto.md` e `CLAUDE.md`.

**Interfaces:** usa os números da Tarefa 6 (Passo 4) e os resultados da Tarefa 7. Não invente valores: se algo
não foi conferido, escreva que não foi.

- [ ] **Passo 1: spec vira referência**

Em `docs/varias-telas-design.md`, troque o primeiro parágrafo por (com a data do dia, no formato DD/MM/2026):

```markdown
Design aprovado em seções pelo dono em 29/09/2026 e implementado em DD/MM/2026. Aceite real no Discord adiado
pelo dono, como na v0.3. Este documento é a referência da v0.3.1, como `multitransmissao-v03.md` é para a v0.3.
```

E acrescente a seção abaixo logo antes do título `## Decisões`, preenchida com os resultados reais:

```markdown
## Validação local

- `npm run check` aprovado: N testes em M arquivos, tipos dos três projetos e build de produção.
- Mutações detectadas pelos testes e depois restauradas: avisos sem proteção no `RoomSocket`, foco que não
  some no × e roteamento sem filtro de slot no `TileBoard`.
- Navegador local (porta 8788, login de teste), quatro transmissões sintéticas em 720p30 com tom de 440 Hz e
  dois espectadores: (um item por passo da Tarefa 7, com o resultado).
- Não houve teste no Discord, escuta humana, captura real, medição de banda com vários quadros nem soak.
```

- [ ] **Passo 2: protocolo**

Em `docs/protocolo.md`:

1. No fim do parágrafo que começa com "A v0.3 leva vídeo H.264", acrescente:
   ` Desde a v0.3.1, cada espectador pode assistir várias transmissões ao mesmo tempo.`
2. Troque a linha da tabela `` | `watch` / `unwatch` | `slot` (0–3) | espectador | `` por duas linhas:

   ```markdown
   | `watch` | `slot` (0 a 3), `additive?` (booleano) | espectador |
   | `unwatch` | `slot` (0 a 3) | espectador |
   ```

3. Troque `` | `stats` | `fps`, `latencyMs`, `dropped` | espectador | `` por
   `` | `stats` | `slot?`, `fps`, `latencyMs`, `dropped` | espectador | ``.
4. Troque "A Activity envia `stats` a cada 5 s:" por "Cada quadro da Activity envia `stats` com o seu `slot` a
   cada 5 s:".
5. Troque o título `## Seleção e isolamento na v0.3` por `## Seleção e isolamento` e, na mesma seção, troque o
   parágrafo que começa com "Cada conexão de espectador mantém um único `watch`" (cinco linhas, até "sem
   alterar o schema.") por:

   ```markdown
   Desde a v0.3.1, cada conexão de espectador pode manter vários `watch`. Com `additive: true`, o slot é somado
   às inscrições; sem `additive`, o `watch` substitui todas, como na v0.3, e clientes antigos continuam
   funcionando. `unwatch` remove só aquele slot. O servidor reenvia a config da escolha antes de solicitar um
   keyframe. Áudio e vídeo só são enviados para os inscritos naquele slot; os players também filtram o slot.
   Configuração, pedidos de keyframe, fallback, término e congestionamento não resetam outros slots. `stats`
   com `slot` vai para o transmissor daquele slot; sem `slot`, só é encaminhado quando o espectador assiste
   exatamente uma transmissão.
   ```

- [ ] **Passo 3: guia dos amigos**

Em `docs/guia-amigos.md`:

1. Troque "Cada espectador escolhe uma transmissão para assistir." por "Cada espectador pode assistir várias
   transmissões ao mesmo tempo, cada uma num quadro do palco."
2. Troque "Após atualizar para a v0.3," por "Após atualizar para a v0.3.1,".
3. Troque o passo 3 de "Entrar para assistir" por:

   ```markdown
   3. Autorize o app se o Discord pedir. A primeira transmissão de outra pessoa aparece automaticamente. Na lista **Transmissões**, clique em outra pessoa para abrir mais um quadro, ou clique de novo para fechá-lo; o **×** no quadro também fecha. Clique no vídeo de um quadro para colocá-lo em foco, grande, com os outros embaixo; clique de novo para voltar à grade.
   ```

4. Troque o passo 4 por:

   ```markdown
   4. Se houver áudio, passe o mouse sobre o quadro e clique em **Ativar som**. Cada quadro tem seu volume e seu **Silenciar**, e dá para ouvir mais de um ao mesmo tempo. O volume e a escolha de ativar som ficam guardados por pessoa enquanto a Activity estiver aberta.
   ```

5. Na tabela "Se algo der errado", troque "Use Tentar vídeo novamente e anote o erro." por "Use Tentar vídeo
   novamente no quadro afetado e anote o erro." e acrescente depois dessa linha:

   ```markdown
   | PC ou vídeo fica lento com vários quadros | Feche alguns quadros pelo ×. Cada quadro recebe a transmissão inteira e usa um decodificador de vídeo |
   ```

- [ ] **Passo 4: v0.3, estado do projeto e CLAUDE.md**

1. Em `docs/multitransmissao-v03.md`, depois da linha "Implementada em 25/09/2026. Aceite real no Discord
   adiado pelo dono.", acrescente um parágrafo:
   `A v0.3.1 (varias-telas-design.md) passou a permitir vários quadros por espectador; "um watch por espectador", abaixo, descreve a v0.3.`
2. Em `docs/estado-do-projeto.md`, depois do parágrafo que começa com "**v0.3 implementada (25/09/2026):**",
   acrescente, com os números reais:

   ```markdown
   **v0.3.1 implementada (DD/MM/2026):** cada espectador assiste até quatro transmissões ao mesmo tempo, em grade com foco como no Discord, com som independente por quadro. Corrige a Activity que o commit inicial de 26/09 deixou sem entrar na sala (integração pela metade). N testes em M arquivos; `npm run check` aprovado; validação no navegador com quatro fontes sintéticas; aceite real no Discord e banda com vários quadros pendentes. Detalhes em docs/varias-telas-design.md.
   ```

   E, na seção 11, depois do item "**v0.3 implementada:**", acrescente:
   `- **v0.3.1 implementada:** várias telas por espectador, grade com foco e som por quadro. Validação local concluída; teste real adiado. Veja varias-telas-design.md.`
3. Em `CLAUDE.md`, depois do parágrafo "**v0.3 implementada (25/09/2026):** ...", acrescente o mesmo
   parágrafo do item 2.

- [ ] **Passo 5: conferência final**

1. `npm run check` de novo: tudo aprovado.
2. Travessões em texto novo: `grep -n $'\xe2\x80\x94' docs/varias-telas-design.md` e
   `git diff -U0 | grep "^+" | grep $'\xe2\x80\x94'` não devem mostrar nada.
3. `git status --short` e `git diff --stat`: só os arquivos do mapa deste plano.
4. Pergunte ao dono se quer commit. Não faça commit sem a resposta.
