// SPIKE T5 — o que este cliente consegue codificar/decodificar via WebCodecs.
import { loadSamples, type Sample } from './samples.ts';

type Hw = 'prefer-hardware' | 'prefer-software';
const HW_MODES: Hw[] = ['prefer-hardware', 'prefer-software'];

export const H264 = [
  { name: 'Baseline 3.1', codec: 'avc1.42e01f' },
  { name: 'Baseline 4.0', codec: 'avc1.42e028' },
  { name: 'Baseline 4.2', codec: 'avc1.42e02a' },
  { name: 'Main 3.1', codec: 'avc1.4d001f' },
  { name: 'Main 4.0', codec: 'avc1.4d0028' },
  { name: 'Main 4.2', codec: 'avc1.4d002a' },
  { name: 'High 4.0', codec: 'avc1.640028' },
  { name: 'High 4.2', codec: 'avc1.64002a' },
];
const OTHER_VIDEO = [
  { name: 'VP8', codec: 'vp8' },
  { name: 'VP9 p0', codec: 'vp09.00.40.08' },
  { name: 'AV1 main', codec: 'av01.0.08M.08' },
];

export const PRESETS = [
  { name: '720p30', width: 1280, height: 720, fps: 30, bitrate: 2_500_000, main: 'avc1.4d001f', baseline: 'avc1.42e01f' },
  { name: '1080p30', width: 1920, height: 1080, fps: 30, bitrate: 4_500_000, main: 'avc1.4d0028', baseline: 'avc1.42e028' },
  { name: '1080p60', width: 1920, height: 1080, fps: 60, bitrate: 7_000_000, main: 'avc1.4d002a', baseline: 'avc1.42e02a' },
];

type Log = (line: string) => void;

export interface CodecResults {
  features: Record<string, boolean>;
  videoDecode: Array<{ name: string; codec: string; hw: boolean | null; sw: boolean | null }>;
  audioDecodeOpus: boolean | null;
  videoEncode: Array<{ preset: string; profile: string; codec: string; hw: boolean | null; sw: boolean | null }>;
  audioEncodeOpus: boolean | null;
  realDecode: Array<{ sample: string; hw: Hw; ok: boolean; ms: number | null; error?: string }>;
  realEncode: EncodeBench | { error: string } | null;
}

export interface EncodeBench {
  preset: string;
  codec: string;
  hw: Hw;
  frames: number;
  keyframeBytes: number[];
  avgDeltaBytes: number;
  maxDeltaBytes: number;
  avgEncodeMs: number;
  maxEncodeMs: number;
  effectiveMbps: number;
}

function features(): Record<string, boolean> {
  return {
    VideoDecoder: 'VideoDecoder' in globalThis,
    VideoEncoder: 'VideoEncoder' in globalThis,
    AudioDecoder: 'AudioDecoder' in globalThis,
    AudioEncoder: 'AudioEncoder' in globalThis,
    MediaStreamTrackProcessor: 'MediaStreamTrackProcessor' in globalThis,
    getDisplayMedia: typeof navigator.mediaDevices?.getDisplayMedia === 'function',
    OffscreenCanvas: 'OffscreenCanvas' in globalThis,
    Worker: 'Worker' in globalThis,
    secureContext: globalThis.isSecureContext,
  };
}

async function supported(check: () => Promise<{ supported?: boolean }>): Promise<boolean | null> {
  try {
    return (await check()).supported === true;
  } catch {
    return null; // lançou exceção: config inválida para este navegador
  }
}

function encoderConfig(p: (typeof PRESETS)[number], codec: string, hw: Hw): VideoEncoderConfig {
  return {
    codec,
    width: p.width,
    height: p.height,
    bitrate: p.bitrate,
    framerate: p.fps,
    bitrateMode: 'variable',
    latencyMode: 'realtime',
    hardwareAcceleration: hw,
    avc: { format: 'annexb' },
  };
}

/** Quadro sintético parecido com tela de trabalho: texto, barras e um bloco em movimento. */
function drawScreen(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number, i: number): void {
  ctx.fillStyle = '#1e1f22';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#2b2d31';
  ctx.fillRect(0, 0, w, 48);
  ctx.fillStyle = '#5865f2';
  ctx.fillRect(40 + ((i * 12) % (w - 400)), 120, 320, 180);
  ctx.font = '22px monospace';
  for (let line = 0; line < Math.floor((h - 340) / 30); line++) {
    ctx.fillStyle = line % 3 === 0 ? '#f2f3f5' : line % 3 === 1 ? '#b5bac1' : '#23a55a';
    ctx.fillText(`${String(line + 1).padStart(3, ' ')}  const quadro${line} = transmitir(tela, { fps: ${i % 60} });`, 40, 340 + line * 30);
  }
}

async function encodeFrames(
  preset: (typeof PRESETS)[number],
  codec: string,
  hw: Hw,
  count: number,
  keyEvery: number,
): Promise<{ chunks: EncodedVideoChunk[]; latencies: number[] }> {
  const canvas = new OffscreenCanvas(preset.width, preset.height);
  const ctx = canvas.getContext('2d')!;
  const chunks: EncodedVideoChunk[] = [];
  const latencies: number[] = [];
  const startedAt = new Map<number, number>();
  let failure: unknown = null;

  const encoder = new VideoEncoder({
    output: (chunk) => {
      chunks.push(chunk);
      const t0 = startedAt.get(chunk.timestamp);
      if (t0 !== undefined) latencies.push(performance.now() - t0);
    },
    error: (e) => {
      failure = e;
    },
  });
  encoder.configure(encoderConfig(preset, codec, hw));
  const frameUs = Math.round(1e6 / preset.fps);
  for (let i = 0; i < count; i++) {
    drawScreen(ctx, preset.width, preset.height, i);
    const frame = new VideoFrame(canvas, { timestamp: i * frameUs });
    startedAt.set(frame.timestamp, performance.now());
    encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
    frame.close();
    // Ritmo aproximado de tempo real, para o modo 'realtime' se comportar como numa captura.
    await new Promise((r) => setTimeout(r, 1000 / preset.fps));
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  return { chunks, latencies };
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Um keyframe 1080p por perfil. Prefere o encoder de hardware: é o que gera CABAC de verdade no Main. */
export async function generateSamples(): Promise<Record<string, Sample>> {
  const preset = PRESETS[1]!;
  const out: Record<string, Sample> = {};
  for (const [name, codec] of [['baseline', preset.baseline], ['main', preset.main]] as const) {
    for (const hw of HW_MODES) {
      if (!(await supported(() => VideoEncoder.isConfigSupported(encoderConfig(preset, codec, hw))))) continue;
      const { chunks } = await encodeFrames(preset, codec, hw, 1, 1);
      const key = chunks[0]!;
      const data = new Uint8Array(key.byteLength);
      key.copyTo(data);
      out[name] = { codec, width: preset.width, height: preset.height, data };
      break;
    }
  }
  return out;
}

/** Para regenerar public/lab-samples/: no console, `await __gerarAmostras()` devolve base64. */
export async function exportSamples(): Promise<Record<string, { codec: string; base64: string }>> {
  const samples = await generateSamples();
  return Object.fromEntries(Object.entries(samples).map(([k, s]) => [k, { codec: s.codec, base64: toBase64(s.data) }]));
}

async function decodeOnce(sample: Sample, hw: Hw): Promise<number> {
  const t0 = performance.now();
  return new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => {
      decoder.close();
      reject(new Error('sem quadro em 5 s'));
    }, 5000);
    const decoder = new VideoDecoder({
      output: (frame) => {
        clearTimeout(timer);
        const ok = frame.displayWidth === sample.width && frame.displayHeight === sample.height;
        frame.close();
        decoder.close();
        if (ok) resolve(performance.now() - t0);
        else reject(new Error(`tamanho inesperado ${frame.displayWidth}x${frame.displayHeight}`));
      },
      error: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    decoder.configure({ codec: sample.codec, hardwareAcceleration: hw, optimizeForLatency: true });
    decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp: 0, data: sample.data }));
    decoder.flush().catch(() => {});
  });
}

async function benchEncode(log: Log): Promise<EncodeBench | { error: string }> {
  const preset = PRESETS[1]!;
  for (const hw of HW_MODES) {
    for (const codec of [preset.main, preset.baseline]) {
      if (!(await supported(() => VideoEncoder.isConfigSupported(encoderConfig(preset, codec, hw))))) continue;
      log(`Codificando 90 quadros ${preset.name} ${codec} (${hw})…`);
      try {
        const { chunks, latencies } = await encodeFrames(preset, codec, hw, 90, 45);
        const keys = chunks.filter((c) => c.type === 'key').map((c) => c.byteLength);
        const deltas = chunks.filter((c) => c.type === 'delta').map((c) => c.byteLength);
        const total = chunks.reduce((s, c) => s + c.byteLength, 0);
        return {
          preset: preset.name,
          codec,
          hw,
          frames: chunks.length,
          keyframeBytes: keys,
          avgDeltaBytes: Math.round(deltas.reduce((s, b) => s + b, 0) / Math.max(1, deltas.length)),
          maxDeltaBytes: Math.max(0, ...deltas),
          avgEncodeMs: +(latencies.reduce((s, v) => s + v, 0) / Math.max(1, latencies.length)).toFixed(1),
          maxEncodeMs: +Math.max(0, ...latencies).toFixed(1),
          effectiveMbps: +((total * 8) / (chunks.length / preset.fps) / 1e6).toFixed(2),
        };
      } catch (e) {
        return { error: `${codec} ${hw}: ${String(e)}` };
      }
    }
  }
  return { error: 'nenhuma configuração H.264 de encoder suportada' };
}

export async function runCodecMatrix(log: Log): Promise<CodecResults> {
  const f = features();
  const results: CodecResults = {
    features: f,
    videoDecode: [],
    audioDecodeOpus: null,
    videoEncode: [],
    audioEncodeOpus: null,
    realDecode: [],
    realEncode: null,
  };

  if (f.VideoDecoder) {
    for (const { name, codec } of [...H264, ...OTHER_VIDEO]) {
      const check = (hw: Hw) =>
        supported(() =>
          VideoDecoder.isConfigSupported({ codec, codedWidth: 1920, codedHeight: 1080, hardwareAcceleration: hw, optimizeForLatency: true }),
        );
      results.videoDecode.push({ name, codec, hw: await check('prefer-hardware'), sw: await check('prefer-software') });
    }
    log('Matriz de decodificação pronta.');
  } else {
    log('Sem VideoDecoder: este cliente não consegue assistir.');
  }

  if (f.AudioDecoder) {
    results.audioDecodeOpus = await supported(() =>
      AudioDecoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 }),
    );
  }

  if (f.VideoEncoder) {
    for (const p of PRESETS) {
      for (const [profile, codec] of [['Main', p.main], ['Baseline', p.baseline]] as const) {
        const check = (hw: Hw) => supported(() => VideoEncoder.isConfigSupported(encoderConfig(p, codec, hw)));
        results.videoEncode.push({ preset: p.name, profile, codec, hw: await check('prefer-hardware'), sw: await check('prefer-software') });
      }
    }
    log('Matriz de codificação pronta.');
  }

  if (f.AudioEncoder) {
    results.audioEncodeOpus = await supported(() =>
      AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 96_000 }),
    );
  }

  // isConfigSupported pode dizer "sim" e o decode real falhar; por isso decodificamos amostras de verdade.
  if (f.VideoDecoder) {
    let samples = await loadSamples().catch(() => ({}));
    if (Object.keys(samples).length === 0 && f.VideoEncoder) {
      log('Amostras não encontradas no servidor; gerando localmente…');
      samples = await generateSamples().catch(() => ({}));
    }
    for (const [name, sample] of Object.entries(samples)) {
      for (const hw of HW_MODES) {
        try {
          const ms = await decodeOnce(sample, hw);
          results.realDecode.push({ sample: name, hw, ok: true, ms: +ms.toFixed(1) });
        } catch (e) {
          results.realDecode.push({ sample: name, hw, ok: false, ms: null, error: String(e) });
        }
      }
    }
    log(`Decodificação real: ${results.realDecode.filter((r) => r.ok).length}/${results.realDecode.length} ok.`);
  }

  if (f.VideoEncoder && f.OffscreenCanvas) {
    results.realEncode = await benchEncode(log);
    log('Benchmark de codificação pronto.');
  }

  return results;
}
