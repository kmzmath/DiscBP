// Página de transmissão (aba normal do Chrome/Edge, aberta pela Activity com um ticket de uso único).
// A página resgata o ticket e captura a tela; codificar e enviar fica no Worker (broadcaster.worker.ts).
import { PRESETS, type PresetId, type PublicUser } from '@telao/protocol';
import type { BroadcastStats, FromWorker, ToWorker } from '../media/broadcaster-messages.ts';
import { testPatternStream } from '../media/test-source.ts';
import { captureDisplayAudio, type AudioCapture } from '../media/audio-capture.ts';
import { keepDisplayAudio } from '../media/audio-logic.ts';
import { postJson } from '../net/api.ts';
import { missingBroadcastApis, ticketFromHash } from './helpers.ts';
import { displayCaptureOptions } from './display-capture.ts';
import { BroadcastDiagnostics } from './diagnostics.ts';
import '../activity/style.css';
import './style.css';

interface ShareSession {
  session: string;
  roomId: string;
  user: PublicUser;
}

const STORAGE_KEY = 'telao-share';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function setStatus(text: string, state: string): void {
  $('status').textContent = text;
  $('status').dataset.state = state;
}

function showProblem(text: string): void {
  $('problem').hidden = false;
  $('problem-text').textContent = text;
  setStatus('Sem conexão', 'error');
}

function loadStored(): ShareSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ShareSession) : null;
  } catch {
    return null;
  }
}

function store(s: ShareSession): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* sem armazenamento: recarregar a página vai pedir um link novo */
  }
}

/** Resgata o ticket da URL (ou reaproveita a sessão desta aba, se a página foi recarregada). */
async function obtainSession(): Promise<{ share: ShareSession; firstPass: string | null } | null> {
  const fullUrl = location.href;
  const ticket = ticketFromHash(location.hash);
  // Tira o ticket da barra de endereço e do histórico.
  if (location.hash) history.replaceState(null, '', location.pathname);

  const missing = missingBroadcastApis(globalThis);
  if (missing.length > 0) {
    // Não gasta o ticket: a pessoa ainda pode colar o link no Chrome dentro dos 60 s.
    $('unsupported').hidden = false;
    $<HTMLInputElement>('unsupported-link').value = ticket ? fullUrl : '';
    $('unsupported-detail').textContent = `Faltando neste navegador: ${missing.join(', ')}.`;
    setStatus('Navegador sem suporte', 'error');
    return null;
  }

  if (ticket) {
    try {
      const r = await postJson<ShareSession & { pass: string }>('/api/share/redeem', { ticket });
      const share = { session: r.session, roomId: r.roomId, user: r.user };
      store(share);
      return { share, firstPass: r.pass };
    } catch (e) {
      showProblem(e instanceof Error ? e.message : String(e));
      return null;
    }
  }

  const stored = loadStored();
  if (stored) return { share: stored, firstPass: null };
  showProblem('Abra esta página pelo botão "Compartilhar tela" do Telão, dentro do Discord.');
  return null;
}

const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
/**
 * Fonte sintética no lugar da tela, só no próprio PC: ?teste (animada) ou ?teste=parado (tela parada).
 * Lido já no carregamento, porque obtainSession() limpa a URL.
 */
const testMode = isLocal ? new URLSearchParams(location.search).get('teste') : null;
const useTestSource = testMode !== null;

async function capture(presetId: PresetId, context: AudioContext | null): Promise<MediaStream> {
  const p = PRESETS[presetId];
  if (useTestSource) {
    const stream = testPatternStream(p.width, p.height, p.fps, testMode === 'parado');
    if (context) {
      // Fonte local explícita: tom sintético, sem capturar áudio do computador.
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const destination = context.createMediaStreamDestination();
      oscillator.frequency.value = 440;
      gain.gain.value = 0.08;
      oscillator.connect(gain).connect(destination);
      oscillator.start();
      stream.addTrack(destination.stream.getAudioTracks()[0]!);
    }
    return stream;
  }
  return navigator.mediaDevices.getDisplayMedia(displayCaptureOptions(presetId));
}

function trackConstraints(presetId: PresetId): MediaTrackConstraints {
  const p = PRESETS[presetId];
  return { width: { max: p.width }, height: { max: p.height }, frameRate: { ideal: p.fps, max: p.fps } };
}

function renderStats(s: BroadcastStats): void {
  const drops = s.droppedEncoder + s.droppedNetwork;
  $('stats').textContent =
    `${s.width}x${s.height} · ${s.fps} fps · ${s.mbps} Mbps` +
    ` · captura ${s.captureFps} fps · ${s.codec === 'vp8' ? 'VP8' : 'H.264'}` +
    (drops ? ` · descartados: ${s.droppedEncoder} PC, ${s.droppedNetwork} rede` : '') +
    (s.rttMs !== null ? ` · ${Math.round(s.rttMs)} ms` : '') +
    (s.audioKbps ? ` · áudio ${s.audioKbps} kbps` : '');
  const warning = $('warning');
  const target = PRESETS[$<HTMLSelectElement>('preset').value as PresetId].fps;
  const belowTarget = s.captureFps >= 10 && s.fps < target * 0.8;
  warning.hidden = !s.overloaded && !belowTarget;
  warning.textContent = s.overloaded
    ? 'O PC está descartando quadros antes de codificar. Experimente 720p/30 fps e limite o FPS do jogo para deixar recursos para a transmissão.'
    : belowTarget ? 'A transmissão está abaixo do FPS escolhido. Em jogos pesados, experimente 720p e limite o FPS do jogo. O alvo de FPS não é uma garantia.' : '';
}

async function boot(): Promise<void> {
  const obtained = await obtainSession();
  if (!obtained) return;
  const { share } = obtained;
  let firstPass = obtained.firstPass;

  $('panel').hidden = false;
  $('who').textContent = share.user.name;
  setStatus('Pronto para transmitir', 'login');
  if (useTestSource) $('note').textContent = 'Modo de teste: imagem sintética e tom de 440 Hz.';

  const startBtn = $<HTMLButtonElement>('start');
  const stopBtn = $<HTMLButtonElement>('stop');
  const presetSelect = $<HTMLSelectElement>('preset');
  const preview = $<HTMLVideoElement>('preview');
  const compatibilityCheck = $<HTMLInputElement>('compatibility');
  const diagnostics = new BroadcastDiagnostics();
  const diagnosticsText = $<HTMLTextAreaElement>('diagnostics-text');
  let diagnosticsGeneration = 0;
  $('copy-diagnostics').addEventListener('click', async () => {
    const report = diagnostics.serialize();
    const generation = diagnosticsGeneration;
    try {
      await navigator.clipboard.writeText(report);
      if (generation !== diagnosticsGeneration) return;
      diagnosticsText.hidden = true;
      $('diagnostics-note').textContent = 'Diagnóstico copiado.';
    } catch {
      if (generation !== diagnosticsGeneration) return;
      diagnosticsText.value = report;
      diagnosticsText.hidden = false;
      diagnosticsText.focus();
      diagnosticsText.select();
      $('diagnostics-note').textContent = 'Selecione e copie o texto abaixo com Ctrl+C.';
    }
  });
  let worker: Worker | null = null;
  let stream: MediaStream | null = null;
  let audioCapture: AudioCapture | null = null;
  let audioContext: AudioContext | null = null;

  function releaseAudio(): void {
    audioCapture?.stop();
    audioCapture = null;
    if (audioContext && audioContext.state !== 'closed') void audioContext.close().catch(() => {});
    audioContext = null;
    stream?.getAudioTracks().forEach((t) => t.stop());
  }

  const toWorker = (msg: ToWorker, transfer: Transferable[] = []) => worker?.postMessage(msg, transfer);

  function finish(): void {
    releaseAudio();
    $('audio-note').textContent = '';
    $('stats').textContent = '';
    $('warning').hidden = true;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    preview.srcObject = null;
    preview.hidden = true;
    worker?.terminate();
    worker = null;
    startBtn.hidden = false;
    stopBtn.hidden = true;
    presetSelect.disabled = false;
    compatibilityCheck.disabled = false;
    startBtn.disabled = false;
  }

  function onWorker(msg: FromWorker): void {
    switch (msg.type) {
      case 'status':
        if (msg.status === 'open') setStatus('Transmitindo', 'open');
        else if (msg.status === 'connecting' || msg.status === 'reconnecting') setStatus('Conectando…', 'connecting');
        break;
      case 'stats':
        diagnostics.add(msg.stats);
        $('diagnostics').hidden = false;
        renderStats(msg.stats);
        break;
      case 'viewers':
        $('viewers').textContent = msg.count === 1 ? '· 1 pessoa na sala' : `· ${msg.count} pessoas na sala`;
        break;
      case 'error':
        $('note').textContent = msg.message;
        break;
      case 'audio':
        $('audio-note').textContent = msg.message;
        if (!msg.enabled) releaseAudio();
        break;
      case 'compatibility':
        compatibilityCheck.checked = true;
        compatibilityCheck.disabled = true;
        presetSelect.value = '720p30';
        void stream?.getVideoTracks()[0]?.applyConstraints(trackConstraints('720p30')).catch(() => {});
        $('note').textContent = msg.message;
        break;
      case 'ended':
        diagnostics.ended(msg.reason);
        $('diagnostics').hidden = false;
        if (msg.reason === 'capture-ended') {
          $('note').textContent = 'O navegador encerrou a captura. Clique em Começar a transmitir para selecionar a fonte novamente. O motivo foi registrado no diagnóstico.';
        } else if (msg.reason === 'capture-read-error') {
          $('note').textContent = 'Falha ao ler os quadros da captura. Copie o diagnóstico e clique em Começar a transmitir para tentar novamente.';
        }
        setStatus('Transmissão encerrada', 'stopped');
        finish();
        break;
    }
  }

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    if (compatibilityCheck.checked) presetSelect.value = '720p30';
    const presetId = presetSelect.value as PresetId;
    try {
      if (typeof AudioContext !== 'undefined') {
        audioContext = new AudioContext({ sampleRate: 48_000, latencyHint: 'interactive' });
        void audioContext.resume().catch(() => {});
      }
      stream = await capture(presetId, audioContext);
    } catch (e) {
      releaseAudio();
      startBtn.disabled = false;
      // Cancelou o seletor de tela, ou o navegador recusou.
      $('note').textContent = e instanceof DOMException && e.name === 'NotAllowedError' ? 'Compartilhamento cancelado.' : `Não deu para capturar a tela: ${e}`;
      return;
    }
    const track = stream.getVideoTracks()[0]!;
    const startedAtMs = performance.timeOrigin + performance.now();
    const hasAudio = useTestSource && stream.getAudioTracks().length > 0
      ? true : keepDisplayAudio(stream);
    $('audio-note').textContent = 'Transmitindo sem som. Para incluir áudio, pare e ative o som no seletor do navegador, quando disponível.';
    if (hasAudio && audioContext) {
      try {
        const audioTrack = stream.getAudioTracks()[0]!;
        audioCapture = await captureDisplayAudio(audioTrack, audioContext);
        audioTrack.addEventListener('ended', () => { toWorker({ type: 'audio-stop' }); releaseAudio(); });
        $('audio-note').textContent = 'Preparando áudio compartilhado…';
      } catch (error) {
        releaseAudio();
        $('audio-note').textContent = `O vídeo continua sem áudio: ${String(error)}`;
      }
    } else {
      if (hasAudio) $('audio-note').textContent = 'Este navegador não conseguiu preparar o áudio. O vídeo continua sem som.';
      releaseAudio();
    }
    // Texto nítido nas qualidades de 30 fps; movimento fluido no 60 fps.
    track.contentHint = PRESETS[presetId].fps >= 60 ? 'motion' : 'detail';
    const settings = track.getSettings();
    diagnostics.reset({
      displaySurface: settings.displaySurface ?? null,
      width: settings.width ?? null, height: settings.height ?? null, frameRate: settings.frameRate ?? null,
      audioMode: 'browser-picker', audioRequested: true, audioTrackProvided: !!audioCapture,
    });
    diagnosticsGeneration++;
    $('diagnostics').hidden = true;
    $('diagnostics-note').textContent = '';
    diagnosticsText.value = '';
    diagnosticsText.hidden = true;
    // O Chrome mostra "Parar de compartilhar": isso encerra a transmissão.
    track.addEventListener('ended', () => toWorker({ type: 'stop', reason: 'capture-ended' }));

    preview.srcObject = stream;
    preview.hidden = false;
    void preview.play().catch(() => {});

    worker = new Worker(new URL('../media/broadcaster.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<FromWorker>) => onWorker(ev.data);
    const processor = new MediaStreamTrackProcessor({ track });
    toWorker(
      {
        type: 'start',
        readable: processor.readable,
        ...(audioCapture ? { audioPort: audioCapture.port } : {}),
        startedAtMs,
        preset: presetId,
        compatibility: compatibilityCheck.checked,
        wsUrl: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
        roomId: share.roomId,
        session: share.session,
        firstPass,
      },
      [processor.readable as unknown as Transferable, ...(audioCapture ? [audioCapture.port] : [])],
    );
    firstPass = null;
    startBtn.hidden = true;
    stopBtn.hidden = false;
    compatibilityCheck.disabled = compatibilityCheck.checked;
    // Limpa avisos de uma tentativa anterior (ex.: "Compartilhamento cancelado.").
    $('note').textContent = useTestSource ? 'Modo de teste: imagem sintética e tom de 440 Hz.' : '';
    setStatus('Conectando…', 'connecting');
  });

  presetSelect.addEventListener('change', async () => {
    const presetId = presetSelect.value as PresetId;
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    track.contentHint = PRESETS[presetId].fps >= 60 ? 'motion' : 'detail';
    await track.applyConstraints(trackConstraints(presetId)).catch(() => {});
    toWorker({ type: 'preset', preset: presetId });
  });
  compatibilityCheck.addEventListener('change', () => {
    if (worker && compatibilityCheck.checked) toWorker({ type: 'compatibility' });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) preview.pause();
    else if (stream) void preview.play().catch(() => {});
  });

  stopBtn.addEventListener('click', () => toWorker({ type: 'stop' }));

  // Fechar a aba encerra a transmissão na hora, sem esperar os 10 s de reconexão.
  addEventListener('pagehide', () => { toWorker({ type: 'stop' }); releaseAudio(); });
}

$('copy-link').addEventListener('click', async () => {
  const input = $<HTMLInputElement>('unsupported-link');
  try {
    await navigator.clipboard.writeText(input.value);
    $('copy-link').textContent = 'Copiado';
  } catch {
    input.select();
  }
});

void boot();
