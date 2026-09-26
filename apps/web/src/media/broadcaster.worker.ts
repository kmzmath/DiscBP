// Worker de transmissão: quadros da captura → VideoEncoder → pacotes → WebSocket.
// Fica fora da thread da página para não sofrer o throttling de aba em segundo plano (você vai estar no jogo).
import { type ClientMessage, PRESETS, type Preset, type MediaConfig } from '@telao/protocol';
import { ApiError, postJson } from '../net/api.ts';
import { FatalError, RoomSocket } from '../net/room-socket.ts';
import { chooseEncoderConfig, fitVideoSize, FramePolicy, VideoPacketizer } from './broadcast-logic.ts';
import type { BroadcastEndReason, BroadcastStats, FromWorker, ToWorker } from './broadcaster-messages.ts';
import { CaptureTimeline } from './audio-logic.ts';
import { AudioBroadcaster } from './audio-broadcaster.ts';
import { BroadcastMeter } from './broadcast-meter.ts';
import type { SocketStatus } from '../net/room-socket.ts';

const ctx = self as unknown as {
  postMessage(msg: FromWorker): void;
  onmessage: ((ev: MessageEvent<ToWorker>) => void) | null;
};
const post = (msg: FromWorker) => ctx.postMessage(msg);

/** Tela parada não gera quadros: se um keyframe foi pedido e nada chegou nesse tempo, reenvia o último quadro. */
const STATIC_KEYFRAME_AFTER_MS = 150;

let preset: Preset = PRESETS['1080p30'];
let socket: RoomSocket | null = null;
let encoder: VideoEncoder | null = null;
let policy = new FramePolicy();
const packetizer = new VideoPacketizer();
let epoch = 0;
let config: MediaConfig | null = null;
let timeline: CaptureTimeline;
let audio: AudioBroadcaster | null = null;
let reconfiguring = false;
let compatibility = false;
let meter: BroadcastMeter;
let encoderPreference: HardwareAcceleration | null = null;
let connection: SocketStatus = 'connecting';
let reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
let stopped = false;

let lastFrame: VideoFrame | null = null;
let lastFrameAt = 0;
/** Serializa o tratamento de quadros (captura e reenvio de tela parada não podem se cruzar). */
let queue: Promise<void> = Promise.resolve();

/** Relógio do servidor na chegada de cada quadro (por timestamp), para a latência medida incluir a codificação. */
const capturedAt = new Map<number, { captureMs: number; ptsUs: number }>();
const counters = { droppedEncoder: 0, droppedNetwork: 0 };
const timers: Array<ReturnType<typeof setInterval>> = [];

function send(msg: ClientMessage): void {
  socket?.send(msg);
}

function sendConfig(): void {
  if (config) send({ t: 'config', ...config });
}

async function reconfigure(width: number, height: number): Promise<boolean> {
  reconfiguring = true;
  audio?.invalidate();
  const choice = await chooseEncoderConfig(preset, width, height, async (c) => (await VideoEncoder.isConfigSupported(c)).supported === true, compatibility ? 'vp8' : 'h264');
  if (!choice) {
    post({ type: 'error', message: 'Este PC/navegador não consegue codificar o vídeo neste modo. Tente outra qualidade ou navegador.' });
    reconfiguring = false;
    return false;
  }
  if (!encoder || encoder.state === 'closed') {
    encoder = new VideoEncoder({ output: onChunk, error: onEncoderError });
  } else {
    // Quadros ainda na fila são do epoch antigo: termina de codificá-los antes de trocar.
    await encoder.flush().catch(() => {});
  }
  encoder.configure(choice.config);
  encoderPreference = choice.config.hardwareAcceleration ?? 'no-preference';
  epoch = (epoch + 1) & 0xffff;
  packetizer.setEpoch(epoch);
  config = {
    epoch,
    video: {
      codec: choice.config.codec,
      width: choice.config.width,
      height: choice.config.height,
      fps: preset.fps,
      bitrate: preset.bitrate,
    },
    ...(audio?.config ? { audio: audio.config } : {}),
  };
  sendConfig();
  reconfiguring = false;
  return true;
}

function onChunk(chunk: EncodedVideoChunk): void {
  meter.output(performance.now());
  if (!socket) return;
  const at = capturedAt.get(chunk.timestamp);
  capturedAt.delete(chunk.timestamp);
  const packet = packetizer.packet(chunk, at?.captureMs ?? socket.serverNow(), at?.ptsUs);
  if (socket.sendBinary(packet as Uint8Array<ArrayBuffer>)) {
    meter.sent(packet.byteLength);
  }
}

function onEncoderError(e: DOMException): void {
  post({ type: 'error', message: `Encoder falhou (${e.message}); reiniciando.` });
  encoder = null;
  policy = new FramePolicy(); // próximo quadro reconfigura e sai como keyframe
}

async function handleFrame(frame: VideoFrame): Promise<void> {
  if (stopped) {
    frame.close();
    return;
  }
  // Guarda uma cópia do último quadro para reenviar como keyframe se a tela ficar parada.
  if (frame !== lastFrame) {
    lastFrame?.close();
    lastFrame = frame.clone();
    lastFrameAt = performance.now();
  }
  const decision = policy.decide({
    ...fitVideoSize(frame.displayWidth, frame.displayHeight, preset),
    encodeQueueSize: encoder?.encodeQueueSize ?? 0,
    bufferedAmount: socket?.bufferedAmount ?? 0,
    now: performance.now(),
  });
  try {
    if (decision.action === 'drop') {
      if (decision.reason === 'encoder') counters.droppedEncoder++;
      else counters.droppedNetwork++;
      return;
    }
    if (decision.reconfigure && !(await reconfigure(decision.reconfigure.width, decision.reconfigure.height))) return;
    if (encoder?.state === 'configured') {
      capturedAt.set(frame.timestamp, { captureMs: socket?.serverNow() ?? Date.now(),
        ptsUs: timeline.video(frame.timestamp, performance.timeOrigin + performance.now()) });
      // O encoder em tempo real pode pular quadros sem avisar: não deixa o mapa crescer.
      if (capturedAt.size > 120) capturedAt.delete(capturedAt.keys().next().value!);
      encoder.encode(frame, { keyFrame: decision.keyFrame });
    }
  } finally {
    frame.close();
  }
}

function enqueue(frame: VideoFrame): Promise<void> {
  queue = queue.then(() => handleFrame(frame));
  return queue;
}

async function pump(readable: ReadableStream<VideoFrame>): Promise<void> {
  reader = readable.getReader();
  for (;;) {
    let result: ReadableStreamReadResult<VideoFrame>;
    try {
      result = await reader.read();
    } catch {
      if (!stopped) stop(undefined, 'capture-read-error');
      return;
    }
    const { value, done } = result;
    if (done || !value) break;
    meter.capture(performance.now());
    await enqueue(value);
  }
  if (!stopped) stop(undefined, 'capture-ended');
}

/** Tela parada: reencoda o último quadro (com timestamp novo) quando há keyframe pendente. */
function staticKeyframeTick(): void {
  if (!lastFrame || !policy.keyPending || performance.now() - lastFrameAt < STATIC_KEYFRAME_AFTER_MS) return;
  const elapsedUs = Math.round((performance.now() - lastFrameAt) * 1000);
  const frame = new VideoFrame(lastFrame, { timestamp: lastFrame.timestamp + elapsedUs });
  void enqueue(frame);
}

function reportStats(): void {
  const stats: BroadcastStats = {
    ...meter.sample(performance.now(), audio?.takeKbps() ?? 0),
    droppedEncoder: counters.droppedEncoder,
    droppedNetwork: counters.droppedNetwork,
    encodeQueue: encoder?.encodeQueueSize ?? 0,
    bufferedKiB: Math.round((socket?.bufferedAmount ?? 0) / 1024),
    overloaded: policy.overloaded,
    width: config?.video.width ?? 0,
    height: config?.video.height ?? 0,
    codec: config?.video.codec ?? null,
    rttMs: socket?.rttMs ?? null,
    targetFps: preset.fps,
    encoderPreference,
    reconfiguring,
    connection,
  };
  counters.droppedEncoder = counters.droppedNetwork = 0;
  post({ type: 'stats', stats });
}

function start(msg: Extract<ToWorker, { type: 'start' }>): void {
  meter = new BroadcastMeter(performance.now());
  timeline = new CaptureTimeline(msg.startedAtMs);
  compatibility = msg.compatibility ?? false;
  preset = PRESETS[compatibility ? '720p30' : msg.preset];
  let firstPass = msg.firstPass;
  socket = new RoomSocket({
    url: msg.wsUrl,
    getPass: async () => {
      if (firstPass) {
        const pass = firstPass;
        firstPass = null;
        return pass;
      }
      try {
        const r = await postJson<{ pass: string }>(`/api/rooms/${encodeURIComponent(msg.roomId)}/pass`, { role: 'broadcaster' }, msg.session);
        return r.pass;
      } catch (e) {
        if (e instanceof ApiError && e.fatal) throw new FatalError(e.message);
        throw e;
      }
    },
    onStatus: (status, detail) => {
      connection = status;
      post({ type: 'status', status, detail });
      if (status === 'stopped' && !stopped) stop(detail ?? 'Conexão encerrada.', 'connection-ended');
    },
    onMessage: (m) => {
      if (m.t === 'welcome') {
        // Conexão nova (ou reconexão, ou servidor reiniciado): reenvia a config e manda um keyframe.
        sendConfig();
        policy.requestKey();
      } else if (m.t === 'key-request') {
        policy.requestKey();
      } else if (m.t === 'video-fallback' && m.epoch === epoch) {
        useCompatibility();
      } else if (m.t === 'room') {
        post({ type: 'viewers', count: m.viewers.length });
      }
    },
  });
  socket.start();
  if (msg.audioPort) {
    audio = new AudioBroadcaster(msg.audioPort, () => ({ epoch, ready: !stopped && !reconfiguring && !!config?.audio, socket, timeline }),
      (enabled, message) => {
        if (stopped) return;
        policy = new FramePolicy();
        policy.requestKey();
        post({ type: 'audio', enabled, message });
      });
    void audio.start();
  }
  timers.push(setInterval(staticKeyframeTick, 50), setInterval(reportStats, 1000));
  void pump(msg.readable);
}

function useCompatibility(): void {
  if (compatibility) return;
  compatibility = true;
  preset = PRESETS['720p30'];
  policy = new FramePolicy();
  policy.requestKey();
  post({ type: 'compatibility', message: 'Modo compatível ativado: VP8 em 720p/30 fps para quem não conseguiu abrir H.264.' });
}

function stop(message?: string, reason: BroadcastEndReason = 'user-stop'): void {
  if (stopped) return;
  stopped = true;
  timers.splice(0).forEach(clearInterval);
  audio?.stop();
  audio = null;
  void reader?.cancel().catch(() => {});
  send({ t: 'stop' });
  socket?.stop();
  socket = null;
  if (encoder && encoder.state !== 'closed') encoder.close();
  lastFrame?.close();
  lastFrame = null;
  if (message) post({ type: 'error', message });
  post({ type: 'ended', reason });
}

ctx.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === 'start') start(msg);
  else if (msg.type === 'preset') {
    preset = PRESETS[msg.preset];
    policy = new FramePolicy(); // mesmo tamanho também precisa reconfigurar (fps, bitrate, nível H.264)
    policy.requestKey();
  } else if (msg.type === 'stop') stop(undefined, msg.reason ?? 'user-stop');
  else if (msg.type === 'compatibility') useCompatibility();
  else if (msg.type === 'audio-stop') audio?.stop();
};
