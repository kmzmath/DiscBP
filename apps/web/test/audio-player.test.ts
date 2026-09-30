import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePacket, Kind } from '@telao/protocol';
import { AudioPlayer } from '../src/media/audio-player.ts';
import { TAB_AUDIO } from '../src/media/audio-logic.ts';

const frames: Array<{ close: ReturnType<typeof vi.fn> }> = [];
const sources: Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
let decoder: FakeDecoder;
let context: FakeContext;
class FakeDecoder {
  state = 'unconfigured';
  decodeQueueSize = 0;
  constructor(public init: { output: (frame: any) => void; error: (error: Error) => void }) { decoder = this; }
  configure() { this.state = 'configured'; }
  close = vi.fn(() => { this.state = 'closed'; });
  decode = vi.fn((chunk: any) => {
    const frame = { timestamp: chunk.timestamp, numberOfFrames: 960, numberOfChannels: 2, sampleRate: 48_000,
      copyTo: (dest: Float32Array) => dest.fill(0.1), close: vi.fn() };
    frames.push(frame);
    this.init.output(frame);
  });
}
class FakeContext {
  state = 'suspended';
  currentTime = 10;
  destination = {};
  onstatechange: (() => void) | null = null;
  constructor() { context = this; }
  resume = vi.fn(async () => { this.state = 'running'; });
  suspend = vi.fn(async () => { this.state = 'suspended'; });
  close = vi.fn(async () => { this.state = 'closed'; });
  createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
  createBuffer(channels: number, count: number) {
    const planes = Array.from({ length: channels }, () => new Float32Array(count));
    return { getChannelData: (channel: number) => planes[channel], duration: count / 48_000 };
  }
  createBufferSource() {
    const source = { buffer: null, connect() {}, disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
    sources.push(source);
    return source;
  }
}
function packet(seq = 0, ptsUs = 100_000, epoch = 1, kind = Kind.Audio as Kind): ArrayBuffer {
  return encodePacket({ kind, key: true, slot: 0, seq, ptsUs, epoch, captureMs: 0 }, new Uint8Array([1])).buffer as ArrayBuffer;
}
beforeEach(() => {
  frames.length = sources.length = 0;
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioDecoder', FakeDecoder);
  vi.stubGlobal('EncodedAudioChunk', class { constructor(init: object) { Object.assign(this, init); } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('AudioPlayer', () => {
  it('preserva a falha de configuração até uma nova tentativa', async () => {
    const changed = vi.fn();
    const player = new AudioPlayer(changed);
    player.setConfig(1, TAB_AUDIO);
    const configure = vi.spyOn(FakeDecoder.prototype, 'configure').mockImplementation(() => { throw new Error('codec recusado'); });
    await player.enable();
    context.onstatechange?.();
    expect(changed.mock.calls.at(-1)?.[0]).toMatchObject({ enabled: false, failed: true, message: expect.stringContaining('codec recusado') });
    configure.mockRestore();
    await player.enable();
    expect(changed.mock.calls.at(-1)?.[0]).toMatchObject({ enabled: true, failed: false, message: 'Som ativo' });
    player.close();
  });
  it('não ativa som se a transmissão terminar durante resume', async () => {
    let resume!: () => void;
    vi.spyOn(FakeContext.prototype, 'createGain').mockImplementation(function (this: FakeContext) {
      this.resume = vi.fn(() => new Promise<void>((resolve) => { resume = () => { this.state = 'running'; resolve(); }; }));
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    });
    const changed = vi.fn();
    const player = new AudioPlayer(changed);
    player.setConfig(1, TAB_AUDIO);
    const enabling = player.enable();
    player.reset();
    resume();
    await enabling;
    player.onPacket(packet());
    expect(sources).toHaveLength(0);
    expect(changed.mock.calls.at(-1)?.[0]).toMatchObject({ available: false, enabled: false });
    player.close();
  });
  it('não decodifica antes do clique; depois agenda e fecha cada AudioData', async () => {
    const player = new AudioPlayer(() => {});
    player.setConfig(1, TAB_AUDIO);
    player.onPacket(packet());
    expect(sources).toHaveLength(0);
    await player.enable();
    player.onPacket(packet());
    expect(sources[0]!.start).toHaveBeenCalledWith(10.08);
    expect(frames[0]!.close).toHaveBeenCalledOnce();
    expect(player.delayMs(120_000)).toBeCloseTo(100);
    player.close();
  });
  it('silenciar e encerrar cancelam sons agendados e zeram a sincronia', async () => {
    const player = new AudioPlayer(() => {});
    player.setConfig(1, TAB_AUDIO);
    await player.enable();
    player.onPacket(packet());
    player.mute();
    expect(sources[0]!.stop).toHaveBeenCalledOnce();
    expect(player.delayMs(120_000)).toBe(0);
    player.onPacket(packet(1));
    expect(sources).toHaveLength(1);
    player.close();
    expect(context.close).toHaveBeenCalledOnce();
  });
  it('não mistura vídeo nem áudio de outro epoch; troca de config limpa o som anterior', async () => {
    const player = new AudioPlayer(() => {});
    player.setConfig(1, TAB_AUDIO);
    await player.enable();
    player.onPacket(packet());
    player.setConfig(2, TAB_AUDIO);
    expect(sources[0]!.stop).toHaveBeenCalledOnce();
    player.onPacket(packet(1, 120_000, 1));
    player.onPacket(packet(2, 140_000, 2, Kind.Video));
    expect(sources).toHaveLength(1);
    player.onPacket(packet(3, 160_000, 2));
    expect(sources).toHaveLength(2);
    player.setConfig(3);
    expect(sources[1]!.stop).toHaveBeenCalledOnce();
    player.close();
  });
  it('buraco de sequência e excesso de buffer cancelam o áudio velho', async () => {
    const player = new AudioPlayer(() => {});
    player.setConfig(1, TAB_AUDIO);
    await player.enable();
    player.onPacket(packet(0, 0));
    player.onPacket(packet(2, 40_000));
    expect(sources[0]!.stop).toHaveBeenCalledOnce();
    player.onPacket(packet(3, 800_000));
    expect(sources[1]!.stop).toHaveBeenCalledOnce();
    expect(sources[2]!.start).toHaveBeenCalledWith(10.08);
    player.close();
  });
  it('fecha outputs atrasados de um decoder antigo depois de reset', async () => {
    const player = new AudioPlayer(() => {});
    player.setConfig(1, TAB_AUDIO);
    await player.enable();
    const previous = decoder;
    player.reset();
    const frame = { close: vi.fn() };
    previous.init.output(frame);
    expect(frame.close).toHaveBeenCalledOnce();
    expect(sources).toHaveLength(0);
    player.close();
  });
  it('sem AudioDecoder, informa indisponibilidade sem impedir o vídeo', async () => {
    vi.stubGlobal('AudioDecoder', undefined);
    const changed = vi.fn();
    const player = new AudioPlayer(changed);
    player.setConfig(1, TAB_AUDIO);
    await player.enable();
    expect(changed.mock.calls.at(-1)?.[0]).toMatchObject({ enabled: false });
    expect(sources).toHaveLength(0);
    player.close();
  });
});

it('reproduz áudio do slot selecionado e descarta o anterior mesmo com epoch igual',async()=>{
 const player=new AudioPlayer(()=>{},2);player.setConfig(1,TAB_AUDIO);await player.enable();
 player.onPacket(packet());expect(sources).toHaveLength(0);
 player.onPacket(encodePacket({kind:Kind.Audio,key:true,slot:2,epoch:1,seq:0,ptsUs:100000,captureMs:0},new Uint8Array([1])).buffer as ArrayBuffer);
 expect(sources).toHaveLength(1);player.close();expect(sources[0]!.stop).toHaveBeenCalled();
});
