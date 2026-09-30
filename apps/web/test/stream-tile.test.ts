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
