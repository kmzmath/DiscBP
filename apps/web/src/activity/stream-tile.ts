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
