import type { BroadcasterInfo, ClientMessage, MediaConfig } from '@telao/protocol';
import { Player, type PlayerStats } from '../media/player.ts';
import { AudioPlayer } from '../media/audio-player.ts';

export interface SoundPreference { volume: number; enabled: boolean }
interface TileOptions {
  send(message: ClientMessage): void;
  serverNow(): number;
  remove(): void;
  promote(): void;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Todos os recursos de áudio/vídeo pertencem a esta live e são liberados ao removê-la. */
export class StreamTile {
  readonly element = element('section', 'stream-tile');
  private readonly canvas = element('canvas', 'tile-video');
  private readonly message = element('p', 'tile-message', 'Conectando ao vídeo…');
  private readonly retry = element('button', 'tile-retry', 'Tentar vídeo novamente');
  private readonly stats = element('p', 'tile-stats');
  private readonly audioControls = element('div', 'tile-audio');
  private readonly audioToggle = element('button', 'tile-sound', 'Ativar som');
  private readonly audioStatus = element('p', 'tile-audio-status muted');
  private readonly promoteButton = element('button', 'tile-action', 'Primeiro');
  private readonly player: Player;
  private readonly audio: AudioPlayer;
  private ready = false;
  private soundEnabled = false;
  private closed = false;
  private window5s: PlayerStats[] = [];

  constructor(readonly broadcast: BroadcasterInfo, private readonly preference: SoundPreference, private readonly options: TileOptions) {
    const name = broadcast.user.name;
    this.element.dataset.slot = String(broadcast.slot);
    this.element.setAttribute('aria-label', 'Transmissão de ' + name);
    const header = element('header', 'tile-header');
    const title = element('span', 'name', name);
    const remove = element('button', 'tile-action', '×');
    remove.type = this.promoteButton.type = this.retry.type = this.audioToggle.type = 'button';
    remove.setAttribute('aria-label', 'Remover ' + name + ' do telão');
    this.promoteButton.setAttribute('aria-label', 'Colocar ' + name + ' primeiro');
    remove.addEventListener('click', options.remove);
    this.promoteButton.addEventListener('click', options.promote);
    header.append(title, this.promoteButton, remove);
    const picture = element('div', 'tile-picture');
    this.canvas.setAttribute('aria-label', 'Tela de ' + name);
    this.canvas.hidden = true;
    this.retry.hidden = true;
    picture.append(this.canvas, this.message, this.retry);
    const volume = element('input', 'tile-volume');
    volume.type = 'range'; volume.min = '0'; volume.max = '100'; volume.value = String(Math.round(preference.volume * 100));
    volume.setAttribute('aria-label', 'Volume de ' + name);
    this.audioToggle.setAttribute('aria-label', 'Ativar som de ' + name);
    this.audioStatus.setAttribute('role', 'status');
    this.audioControls.append(this.audioToggle, volume, this.audioStatus);
    this.audioControls.hidden = true;
    this.element.append(header, picture, this.audioControls, this.stats);
    this.audio = new AudioPlayer((status) => {
      if (this.closed) return;
      this.soundEnabled = status.enabled;
      this.audioControls.hidden = !status.available;
      this.audioToggle.textContent = status.enabled ? 'Silenciar' : 'Ativar som';
      this.audioToggle.setAttribute('aria-label', (status.enabled ? 'Silenciar ' : 'Ativar som de ') + name);
      this.audioToggle.setAttribute('aria-pressed', String(status.enabled));
      this.audioStatus.textContent = status.message;
    }, broadcast.slot);
    this.audio.setVolume(preference.volume);
    this.player = new Player(this.canvas, {
      slot: broadcast.slot,
      send: (message) => { if (!this.closed) options.send(message); },
      serverNow: options.serverNow,
      onFirstFrame: () => { if (!this.closed) { this.ready = true; this.showVideo(null); } },
      videoDelayMs: (ptsUs) => this.audio.delayMs(ptsUs),
    });
    this.retry.addEventListener('click', () => { this.player.retry(); this.showVideo(null); });
    this.audioToggle.addEventListener('click', () => {
      preference.enabled = !this.soundEnabled;
      if (preference.enabled) void this.audio.enable(); else this.audio.mute();
    });
    volume.addEventListener('input', () => {
      preference.volume = Number(volume.value) / 100;
      this.audio.setVolume(preference.volume);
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

  position(index: number, count: number): void {
    this.element.style.order = String(index);
    this.element.dataset.primary = String(index === 0);
    this.promoteButton.hidden = count < 2;
    this.promoteButton.disabled = index === 0;
  }

  tick(): void {
    if (this.closed) return;
    const s = this.player.takeStats(1000);
    this.stats.textContent = s.decoderError ? 'Erro no vídeo: ' + s.decoderError
      : s.width + 'x' + s.height + ' · ' + s.fps + ' fps' + (s.latencyMs === null ? '' : ' · ' + s.latencyMs + ' ms');
    this.showVideo(s.decoderError);
    this.window5s.push(s);
    if (this.window5s.length === 5) {
      const latencies = this.window5s.flatMap((sample) => sample.latencyMs === null ? [] : [sample.latencyMs]);
      this.options.send({ t: 'stats', slot: this.broadcast.slot,
        fps: Math.round(this.window5s.reduce((sum, sample) => sum + sample.fps, 0) / 5),
        latencyMs: latencies.length ? Math.round(latencies.reduce((sum, latency) => sum + latency, 0) / latencies.length) : 0,
        dropped: s.dropped });
      this.window5s = [];
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.player.reset();
    this.audio.close();
    this.window5s = [];
    this.element.remove();
  }

  private showVideo(error: string | null): void {
    this.canvas.hidden = !this.ready || !!error;
    this.message.hidden = this.ready && !error;
    this.message.textContent = error ? 'Não foi possível reproduzir esta live.' : 'Conectando ao vídeo…';
    this.retry.hidden = !error;
  }
}
