// Activity do Telão: login e sala (T9), botão de compartilhar (T12) e o vídeo de quem está transmitindo (T14).
import type { ServerMessage } from '@telao/protocol';
import { Player, type PlayerStats } from '../media/player.ts';
import { AudioPlayer } from '../media/audio-player.ts';
import { ApiError, postJson } from '../net/api.ts';
import { RoomSocket } from '../net/room-socket.ts';
import { type Login, loginDev, loginWithDiscord } from './login.ts';
import { render, type ViewState } from './view.ts';
import './style.css';
import { TransientNotice } from './notice.ts';
import { WatchSelection } from './watch-selection.ts';

const inDiscord = new URLSearchParams(location.search).has('frame_id');
const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
/** Estatísticas para o transmissor a cada tantos segundos. */
const STATS_EVERY_S = 5;

const state: ViewState = {
  me: null,
  roomId: null,
  status: 'login',
  rttMs: null,
  viewers: [],
  broadcasters: [],
  selectedSlot: null,
  sharing: false,
  shareHint: null,
  videoReady: false,
  videoStats: null,
  videoError: null,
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

  let soundEnabled = false;
  let audio: AudioPlayer | null = null;
  let player: Player | null = null;
  let playbackGeneration = 0;
  let tick = 0;
  let window5s: PlayerStats[] = [];
  const volumes = new Map<string, number>();
  const enabledAudio = new Set<string>();
  const volumeInput = document.getElementById('audio-volume') as HTMLInputElement;
  const watch = new WatchSelection(login.user.id, {
    send: (message) => socket.send(message),
    changed: (live) => {
      const generation = ++playbackGeneration;
      player?.reset();
      audio?.close();
      player = null;
      audio = null;
      soundEnabled = false;
      tick = 0;
      window5s = [];
      document.getElementById('audio-controls')!.hidden = true;
      update({ selectedSlot: live?.slot ?? null, videoReady: false, videoStats: null, videoError: null });
      if (!live) return;
      notice.clear();
      const volume = volumes.get(live.user.id) ?? 1;
      volumeInput.value = String(Math.round(volume * 100));
      audio = new AudioPlayer((status) => {
        if (generation !== playbackGeneration) return;
        soundEnabled = status.enabled;
        document.getElementById('audio-controls')!.hidden = !status.available;
        document.getElementById('audio-toggle')!.textContent = status.enabled ? 'Silenciar' : 'Ativar som';
        document.getElementById('audio-toggle')!.setAttribute('aria-pressed', String(status.enabled));
        document.getElementById('audio-status')!.textContent = status.message;
      }, live.slot);
      audio.setVolume(volume);
      player = new Player(document.getElementById('video') as HTMLCanvasElement, {
        slot: live.slot,
        send: (message) => { if (generation === playbackGeneration) socket.send(message); },
        serverNow: () => socket.serverNow(),
        onFirstFrame: () => { if (generation === playbackGeneration) update({ videoReady: true }); },
        videoDelayMs: (ptsUs) => audio?.delayMs(ptsUs) ?? 0,
      });
    },
    configure: (config) => {
      player?.setConfig(config.epoch, config.video);
      audio?.setConfig(config.epoch, config.audio);
      if (config.audio && !soundEnabled && enabledAudio.has(watch.current!.user.id)) void audio?.enable();
    },
    packet: (data) => { audio?.onPacket(data); player?.onPacket(data); },
  });
  document.getElementById('streams')!.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-slot]');
    if (button && !button.disabled) watch.select(Number(button.dataset.slot));
  });
  document.getElementById('audio-toggle')!.addEventListener('click', () => {
    const live = watch.current;
    if (!live || !audio) return;
    if (soundEnabled) { enabledAudio.delete(live.user.id); audio.mute(); }
    else { enabledAudio.add(live.user.id); void audio.enable(); }
  });
  volumeInput.addEventListener('input', () => {
    const volume = Number(volumeInput.value) / 100;
    if (watch.current) volumes.set(watch.current.user.id, volume);
    audio?.setVolume(volume);
  });
  document.getElementById('video-retry')!.addEventListener('click', () => {
    player?.retry();
    update({ videoError: null, videoStats: null });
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
        if (msg.slot === watch.current?.slot) notice.show('Sua conexão está atrasando: pulando para o quadro mais recente.', 4000);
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
    onBinary: (data) => {
      watch.media(data);
    },
  });
  socket.start();
  addEventListener('pagehide', () => { notice.clear(); watch.reconnect(); socket.stop(); });

  // Números do vídeo na tela (a cada 1 s) e para o transmissor (a cada 5 s).
  setInterval(() => {
    if (!player || !watch.current) return;
    const s = player.takeStats(1000);
    update({ videoStats: formatStats(s), videoError: s.decoderError });
    window5s.push(s);
    if (++tick % STATS_EVERY_S === 0) {
      const lat = window5s.map((w) => w.latencyMs).filter((l): l is number => l !== null);
      socket.send({
        t: 'stats',
        fps: Math.round(window5s.reduce((a, w) => a + w.fps, 0) / window5s.length),
        latencyMs: lat.length ? Math.round(lat.reduce((a, l) => a + l, 0) / lat.length) : 0,
        dropped: s.dropped,
      });
      window5s = [];
    }
  }, 1000);
}

function formatStats(s: PlayerStats): string {
  if (s.decoderError) return `erro no decoder: ${s.decoderError}`;
  const fps = s.decodedFps > s.fps + 2 ? `${s.fps}/${s.decodedFps} fps` : `${s.fps} fps`;
  const parts = [`${s.width}x${s.height}`, fps, `${s.mbps} Mbps`];
  if (s.latencyMs !== null) parts.push(`${s.latencyMs} ms`);
  if (s.dropped) parts.push(`${s.dropped} descartados`);
  return parts.join(' · ');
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
