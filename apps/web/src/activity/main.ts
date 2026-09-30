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
