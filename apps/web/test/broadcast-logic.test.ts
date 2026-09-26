import { decodeHeader, PRESETS } from '@telao/protocol';
import { describe, expect, it } from 'vitest';
import { chooseEncoderConfig, fitVideoSize, FramePolicy, VideoPacketizer } from '../src/media/broadcast-logic.ts';

const MiB = 1024 * 1024;

describe('chooseEncoderConfig', () => {
  it('modo compatível usa VP8 sem opções de H.264, permitindo encoder sem hardware', async () => {
    const choice = await chooseEncoderConfig(PRESETS['720p30'], 1280, 720, async (c) => c.hardwareAcceleration === 'no-preference', 'vp8');
    expect(choice?.config).toMatchObject({ codec: 'vp8', width: 1280, height: 720, hardwareAcceleration: 'no-preference' });
    expect(choice?.config).not.toHaveProperty('avc');
  });
  it('limita tamanho real ao preset, preservando proporção e dimensões pares', () => {
    expect(fitVideoSize(3840, 2160, PRESETS['720p30'])).toEqual({ width: 1280, height: 720 });
    expect(fitVideoSize(1920, 872, PRESETS['720p30'])).toEqual({ width: 1280, height: 580 });
    expect(fitVideoSize(640, 480, PRESETS['1080p30'])).toEqual({ width: 640, height: 480 });
  });
  const preset = PRESETS['1080p30'];

  function probe(supported: (c: VideoEncoderConfig) => boolean) {
    const asked: string[] = [];
    const isSupported = async (c: VideoEncoderConfig) => {
      asked.push(`${c.codec}/${c.hardwareAcceleration}`);
      return supported(c);
    };
    return { asked, isSupported };
  }

  it('prefere Main por hardware, com a configuração de baixa latência', async () => {
    const { asked, isSupported } = probe(() => true);
    const choice = await chooseEncoderConfig(preset, 1920, 1080, isSupported);
    expect(choice).toEqual({
      profile: 'main',
      config: {
        codec: 'avc1.4d0028',
        width: 1920,
        height: 1080,
        bitrate: 4_500_000,
        framerate: 30,
        bitrateMode: 'variable',
        latencyMode: 'realtime',
        hardwareAcceleration: 'prefer-hardware',
        avc: { format: 'annexb' },
      },
    });
    expect(asked).toEqual(['avc1.4d0028/prefer-hardware']);
  });

  it('cai para Main sem preferência, depois Baseline, na ordem', async () => {
    const { asked, isSupported } = probe((c) => c.codec === 'avc1.42e028' && c.hardwareAcceleration === 'no-preference');
    const choice = await chooseEncoderConfig(preset, 1920, 1080, isSupported);
    expect(choice?.profile).toBe('baseline');
    expect(asked).toEqual([
      'avc1.4d0028/prefer-hardware',
      'avc1.4d0028/no-preference',
      'avc1.42e028/prefer-hardware',
      'avc1.42e028/no-preference',
    ]);
  });

  it('nada suportado → null', async () => {
    expect(await chooseEncoderConfig(preset, 1920, 1080, probe(() => false).isSupported)).toBeNull();
  });

  // Nível H.264 (último byte do codec) pelo tamanho REAL do quadro × fps, não pela tabela do preset:
  // se a captura não reduzir para 720p, um nível 3.1 num quadro 1080p seria recusado por decoders rígidos.
  it.each([
    ['720p30', 1280, 720, 'avc1.4d001f', 'avc1.42e01f'],
    ['720p30', 1920, 1080, 'avc1.4d0028', 'avc1.42e028'],
    ['1080p30', 1920, 1080, 'avc1.4d0028', 'avc1.42e028'],
    ['1080p60', 1920, 1080, 'avc1.4d002a', 'avc1.42e02a'],
    ['1080p60', 1280, 720, 'avc1.4d0020', 'avc1.42e020'],
  ] as const)('%s com quadros %ix%i → %s / %s', async (id, w, h, main, baseline) => {
    const mainChoice = await chooseEncoderConfig(PRESETS[id], w, h, async () => true);
    const baseChoice = await chooseEncoderConfig(PRESETS[id], w, h, async (c) => c.codec.startsWith('avc1.42'));
    expect(mainChoice?.config.codec).toBe(main);
    expect(baseChoice?.config.codec).toBe(baseline);
  });

  it('arredonda largura e altura para números pares (exigência do H.264 4:2:0)', async () => {
    const choice = await chooseEncoderConfig(preset, 1919, 803, probe(() => true).isSupported);
    expect(choice?.config.width).toBe(1918);
    expect(choice?.config.height).toBe(802);
  });
});

describe('FramePolicy', () => {
  const frame = (over: Partial<Parameters<FramePolicy['decide']>[0]> = {}) => ({
    width: 1920,
    height: 1080,
    encodeQueueSize: 0,
    bufferedAmount: 0,
    now: 0,
    ...over,
  });

  it('o primeiro quadro configura o encoder e sai como keyframe', () => {
    const p = new FramePolicy();
    expect(p.decide(frame())).toEqual({ action: 'encode', keyFrame: true, reconfigure: { width: 1920, height: 1080 } });
    expect(p.decide(frame())).toEqual({ action: 'encode', keyFrame: false, reconfigure: null });
  });

  it('pedido de keyframe vale para o próximo quadro codificado, uma vez', () => {
    const p = new FramePolicy();
    p.decide(frame());
    expect(p.keyPending).toBe(false);
    p.requestKey();
    expect(p.keyPending).toBe(true); // o Worker usa isto para reenviar o último quadro com a tela parada
    expect(p.decide(frame())).toMatchObject({ keyFrame: true });
    expect(p.keyPending).toBe(false);
    expect(p.decide(frame())).toMatchObject({ keyFrame: false });
  });

  it('encoder com fila cheia (> 2) → descarta antes de codificar; o pedido de keyframe espera', () => {
    const p = new FramePolicy();
    p.decide(frame());
    p.requestKey();
    expect(p.decide(frame({ encodeQueueSize: 3 }))).toEqual({ action: 'drop', reason: 'encoder' });
    expect(p.decide(frame({ encodeQueueSize: 2 }))).toMatchObject({ action: 'encode', keyFrame: true });
  });

  it('rede entupida (> 1 MiB esperando no WebSocket) → descarta antes de codificar', () => {
    const p = new FramePolicy();
    p.decide(frame());
    expect(p.decide(frame({ bufferedAmount: MiB + 1 }))).toEqual({ action: 'drop', reason: 'network' });
    expect(p.decide(frame({ bufferedAmount: MiB }))).toMatchObject({ action: 'encode' });
  });

  it('mudou o tamanho da captura → reconfigura e manda keyframe, mesmo com o encoder atrasado', () => {
    const p = new FramePolicy();
    p.decide(frame());
    expect(p.decide(frame({ width: 1281, height: 721, encodeQueueSize: 5 }))).toEqual({
      action: 'encode',
      keyFrame: true,
      reconfigure: { width: 1280, height: 720 },
    });
  });

  it('diferença só no pixel ímpar não reconfigura', () => {
    const p = new FramePolicy();
    p.decide(frame({ width: 1280, height: 720 }));
    expect(p.decide(frame({ width: 1281, height: 721 }))).toMatchObject({ reconfigure: null });
  });

  describe('sobrecarga (encoder não acompanha)', () => {
    /** Simula 30 fps por `seconds`, com o encoder atrasado em `dropEvery` quadros. */
    function run(p: FramePolicy, seconds: number, dropEvery: number, start = 0) {
      for (let i = 0; i < seconds * 30; i++) {
        const now = start + i * 33;
        p.decide(frame({ now, encodeQueueSize: dropEvery && i % dropEvery === 0 ? 3 : 0 }));
      }
      return start + seconds * 30 * 33;
    }

    it('liga quando 1/4 ou mais dos quadros dos últimos 3 s foram descartados pelo encoder', () => {
      const p = new FramePolicy();
      run(p, 3, 2);
      expect(p.overloaded).toBe(true);
    });

    it('não liga com descartes raros', () => {
      const p = new FramePolicy();
      run(p, 3, 10);
      expect(p.overloaded).toBe(false);
    });

    it('desliga depois de 3 s sem descartes', () => {
      const p = new FramePolicy();
      const t = run(p, 3, 2);
      run(p, 3.1, 0, t);
      expect(p.overloaded).toBe(false);
    });

    it('descartes por rede não contam como sobrecarga do PC', () => {
      const p = new FramePolicy();
      for (let i = 0; i < 90; i++) p.decide(frame({ now: i * 33, bufferedAmount: i % 2 ? 2 * MiB : 0 }));
      expect(p.overloaded).toBe(false);
    });
  });
});

describe('VideoPacketizer', () => {
  const chunk = (type: 'key' | 'delta', timestamp: number, bytes: number[]) => ({
    type,
    timestamp,
    byteLength: bytes.length,
    copyTo: (dest: Uint8Array) => dest.set(bytes),
  });

  it('numera em sequência, mede o tempo desde o primeiro quadro e marca keyframes', () => {
    const p = new VideoPacketizer();
    p.setEpoch(4);
    const a = decodeHeader(p.packet(chunk('key', 5_000_000, [1, 2]), 1790131979475));
    const b = decodeHeader(p.packet(chunk('delta', 5_033_333, [3]), 1790131979508));
    expect(a).toEqual({ kind: 1, key: true, slot: 0, epoch: 4, seq: 0, ptsUs: 0, captureMs: 3425584339 });
    expect(b).toEqual({ kind: 1, key: false, slot: 0, epoch: 4, seq: 1, ptsUs: 33_333, captureMs: 3425584372 });
  });

  it('o payload é o chunk codificado, depois do cabeçalho', () => {
    const p = new VideoPacketizer();
    const packet = p.packet(chunk('key', 0, [9, 8, 7]), 0);
    expect([...packet.subarray(24)]).toEqual([9, 8, 7]);
  });

  it('timestamp que volta no tempo (quadro reenviado) não fica negativo', () => {
    const p = new VideoPacketizer();
    p.packet(chunk('key', 1_000_000, [1]), 0);
    expect(decodeHeader(p.packet(chunk('delta', 900_000, [1]), 0)).ptsUs).toBe(0);
  });
});
