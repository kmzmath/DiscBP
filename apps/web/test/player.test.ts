import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePacket, Kind, type VideoConfig } from '@telao/protocol';
import { Player } from '../src/media/player.ts';

const video: VideoConfig = { codec: 'avc1.4d0028', width: 1920, height: 1080, fps: 30, bitrate: 4_500_000 };
const decoders: FakeDecoder[] = [];
let raf: (() => void) | undefined;
class FakeDecoder {
  state = 'unconfigured';
  decodeQueueSize = 0;
  constructor(public init: { output(frame: any): void; error(error: DOMException): void }) { decoders.push(this); }
  configure = vi.fn((_config: VideoDecoderConfig) => { this.state = 'configured'; });
  decode = vi.fn();
  reset = vi.fn(() => { this.state = 'unconfigured'; });
  close = vi.fn(() => { this.state = 'closed'; });
}
beforeEach(() => {
  decoders.length = 0; raf = undefined;
  vi.stubGlobal('VideoDecoder', FakeDecoder);
  vi.stubGlobal('EncodedVideoChunk', class { constructor(init: object) { Object.assign(this, init); } });
  vi.stubGlobal('requestAnimationFrame', vi.fn((cb: () => void) => { raf = cb; return 1; }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function setup(slot = 0) {
  const ctx = { clearRect: vi.fn(), drawImage: vi.fn() };
  const canvas = { width: 300, height: 150, getContext: () => ctx } as unknown as HTMLCanvasElement;
  const send = vi.fn(); const onFirstFrame = vi.fn();
  const player = new Player(canvas, { slot, send, serverNow: () => 1000, onFirstFrame });
  return { player, send, onFirstFrame, ctx };
}
const packet = (seq: number, key = true) => encodePacket({ kind: Kind.Video, key, slot: 0, epoch: 1, seq,
  ptsUs: seq * 33_333, captureMs: 990 }, new Uint8Array([1])).buffer as ArrayBuffer;
const frame = () => ({ timestamp: 0, displayWidth: 1920, displayHeight: 1080, close: vi.fn() });

describe('Player e falhas antes do primeiro quadro', () => {
  it('desenha mesmo quando RAF não responde, sem duplicar desenho se o callback atrasado chegar', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const t = setup(); t.player.setConfig(1, video);
    const first = frame(); decoders[0]!.init.output(first);
    const delayed = raf;
    vi.advanceTimersByTime(100);
    expect(t.ctx.drawImage).toHaveBeenCalledOnce();
    const second = frame(); decoders[0]!.init.output(second);
    delayed?.();
    expect(t.ctx.drawImage).toHaveBeenCalledOnce();
    raf?.();
    vi.advanceTimersByTime(100);
    expect(t.ctx.drawImage).toHaveBeenCalledTimes(2);
    expect(first.close).toHaveBeenCalledOnce();
    expect(second.close).toHaveBeenCalledOnce();
    t.player.reset();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('reset cancela recuperação pendente e fecha o quadro sem desenhá-lo', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const t = setup(); t.player.setConfig(1, video);
    const f = frame(); decoders[0]!.init.output(f);
    const delayed = raf;
    t.player.reset();
    delayed?.(); vi.advanceTimersByTime(1000);
    expect(t.ctx.drawImage).not.toHaveBeenCalled();
    expect(f.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('nova tentativa explícita recupera sem herdar bloqueio e reset aceita outra transmissão', () => {
    const t = setup(); t.player.setConfig(1, video);
    decoders[0]!.init.error(new DOMException('primeira falha'));
    decoders[1]!.init.error(new DOMException('segunda falha'));
    t.player.retry();
    expect(decoders).toHaveLength(3);
    t.player.onPacket(packet(0));
    expect(decoders[2]!.decode).toHaveBeenCalledOnce();
    decoders[2]!.init.output(frame()); raf?.();
    expect(t.onFirstFrame).toHaveBeenCalledTimes(1);
    t.player.reset();
    t.player.setConfig(1, video); t.player.onPacket(packet(0));
    decoders[3]!.init.output(frame()); raf?.();
    expect(t.onFirstFrame).toHaveBeenCalledTimes(2);
    t.player.reset();
  });
  it('captura erro síncrono de configuração sem interromper o processamento da sala', () => {
    vi.stubGlobal('VideoDecoder', class extends FakeDecoder {
      override configure = vi.fn(() => { throw new DOMException('Unsupported configuration', 'NotSupportedError'); });
    });
    const t = setup();
    expect(() => t.player.setConfig(1, video)).not.toThrow();
    expect(t.player.takeStats(1000).decoderError).toContain('Unsupported configuration');
    t.player.reset();
  });
  it('erro assíncrono pede keyframe imediatamente e tenta hardware uma vez', () => {
    const t = setup(); t.player.setConfig(1, video);
    const first = decoders[0]!;
    first.state = 'closed'; first.init.error(new DOMException('decoder falhou'));
    expect(t.send).toHaveBeenCalledWith({ t: 'need-key', slot: 0 });
    expect(decoders[1]!.configure).toHaveBeenCalledWith(expect.objectContaining({ hardwareAcceleration: 'prefer-hardware' }));
    const second = decoders[1]!;
    second.state = 'closed'; second.init.error(new DOMException('hardware indisponível'));
    for (let i = 0; i < 30; i++) t.player.onPacket(packet(i));
    expect(t.send.mock.calls.filter(([m]) => m.t === 'video-fallback')).toEqual([[{ t: 'video-fallback', slot: 0, epoch: 1 }]]);
    expect(decoders).toHaveLength(2); // Falha persistente não cria decoder em cada pacote.
    expect(t.player.takeStats(1000).decoderError).toContain('hardware indisponível');
    t.player.reset();
  });
  it('falha de VP8 não solicita novas trocas de codec em loop', () => {
    const t = setup(); t.player.setConfig(1, { ...video, codec: 'vp8' });
    decoders[0]!.init.error(new DOMException('falha VP8'));
    decoders[1]!.init.error(new DOMException('falha VP8 hardware'));
    expect(t.send.mock.calls.filter(([m]) => m.t === 'video-fallback')).toHaveLength(0);
    t.player.reset();
  });
  it('captura exceção síncrona do decode e descarta deltas até novo keyframe', () => {
    const t = setup(); t.player.setConfig(1, video);
    decoders[0]!.decode.mockImplementation(() => { throw new DOMException('chunk inválido'); });
    expect(() => t.player.onPacket(packet(0))).not.toThrow();
    t.player.onPacket(packet(1, false));
    expect(decoders[1]!.decode).not.toHaveBeenCalled();
    t.player.onPacket(packet(2));
    expect(decoders[1]!.decode).toHaveBeenCalledOnce();
    t.player.reset();
  });
  it('ignora e fecha outputs do decoder substituído; primeiro quadro recuperado libera a tela', () => {
    const t = setup(); t.player.setConfig(1, video);
    const first = decoders[0]!;
    first.state = 'closed'; first.init.error(new DOMException('falhou'));
    const old = frame(); first.init.output(old);
    expect(old.close).toHaveBeenCalledOnce();
    const fresh = frame(); decoders[1]!.init.output(fresh); raf?.();
    expect(t.ctx.drawImage).toHaveBeenCalledOnce();
    expect(t.onFirstFrame).toHaveBeenCalledOnce();
    expect(fresh.close).toHaveBeenCalledOnce();
    expect(t.player.takeStats(1000).decoderError).toBeNull();
    t.player.reset();
  });
  it('sem VideoDecoder fornece diagnóstico em vez de lançar ReferenceError', () => {
    vi.stubGlobal('VideoDecoder', undefined);
    const t = setup();
    expect(() => t.player.setConfig(1, video)).not.toThrow();
    expect(t.player.takeStats(1000).decoderError).toContain('VideoDecoder');
    t.player.reset();
  });
});


it('filtra slot e envia recuperação e fallback para a transmissão selecionada',()=>{
 const t=setup(2);t.player.setConfig(1,video);
 t.player.onPacket(packet(0));expect(decoders[0]!.decode).not.toHaveBeenCalled();
 const selected=encodePacket({kind:Kind.Video,key:true,slot:2,epoch:1,seq:0,ptsUs:0,captureMs:0},new Uint8Array([1]));
 t.player.onPacket(selected.buffer as ArrayBuffer);expect(decoders[0]!.decode).toHaveBeenCalledOnce();
 decoders[0]!.init.error(new DOMException('falha'));decoders[1]!.init.error(new DOMException('falha'));
 expect(t.send).toHaveBeenCalledWith({t:'need-key',slot:2});expect(t.send).toHaveBeenCalledWith({t:'video-fallback',slot:2,epoch:1});t.player.reset();
});
