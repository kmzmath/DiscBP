// SPIKE T3/T4/T5 — página de laboratório. Descartável: vira a Activity de verdade na T9.
import { type CodecResults, exportSamples, runCodecMatrix } from './codecs.ts';
import { type ProxyResults, runProxyTests } from './proxy.ts';
import './style.css';

interface SdkInfo {
  instanceId: string;
  guildId: string | null;
  channelId: string | null;
  platform: string;
  sdkVersion: string;
  mobileAppVersion: string | null;
}

interface Report {
  label: string;
  when: string;
  env: { inDiscord: boolean; host: string; userAgent: string; sdk: SdkInfo | null; sdkError: string | null };
  codecs: CodecResults | null;
  proxy: ProxyResults | null;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const inDiscord = new URLSearchParams(location.search).has('frame_id');

const report: Report = {
  label: '',
  when: new Date().toISOString(),
  env: { inDiscord, host: location.host, userAgent: navigator.userAgent, sdk: null, sdkError: null },
  codecs: null,
  proxy: null,
};

function log(line: string): void {
  const pre = $('log');
  pre.textContent += `${new Date().toLocaleTimeString()}  ${line}\n`;
  pre.scrollTop = pre.scrollHeight;
}

function el(tag: string, text?: string, cls?: string): HTMLElement {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

function mark(v: boolean | null): HTMLElement {
  return v === null ? el('td', '–', 'na') : el('td', v ? '✓' : '✗', v ? 'ok' : 'bad');
}

function table(head: string[], rows: HTMLElement[][]): HTMLTableElement {
  const t = document.createElement('table');
  const tr = document.createElement('tr');
  for (const h of head) tr.append(el('th', h));
  t.append(tr);
  for (const cells of rows) {
    const row = document.createElement('tr');
    row.append(...cells);
    t.append(row);
  }
  return t;
}

async function initDiscord(): Promise<void> {
  const box = $('sdk');
  if (!inDiscord) {
    box.textContent = 'Fora do Discord (sem frame_id na URL). Os testes de rede medem o caminho direto até o servidor.';
    return;
  }
  const clientId = import.meta.env.VITE_DISCORD_CLIENT_ID as string | undefined;
  try {
    if (!clientId) throw new Error('VITE_DISCORD_CLIENT_ID vazio no .env — preencha e rode o build de novo.');
    const { DiscordSDK } = await import('@discord/embedded-app-sdk');
    const sdk = new DiscordSDK(clientId);
    await Promise.race([
      sdk.ready(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('sdk.ready() não respondeu em 10 s')), 10_000)),
    ]);
    report.env.sdk = {
      instanceId: sdk.instanceId,
      guildId: sdk.guildId,
      channelId: sdk.channelId,
      platform: sdk.platform,
      sdkVersion: sdk.sdkVersion,
      mobileAppVersion: sdk.mobileAppVersion,
    };
    const dl = document.createElement('dl');
    for (const [k, v] of Object.entries(report.env.sdk)) dl.append(el('dt', k), el('dd', String(v ?? '—')));
    box.replaceChildren(el('p', 'SDK pronto ✓', 'ok'), dl);
  } catch (e) {
    report.env.sdkError = String(e instanceof Error ? e.message : e);
    box.replaceChildren(el('p', `SDK falhou: ${report.env.sdkError}`, 'bad'));
  }
}

function renderCodecs(r: CodecResults): void {
  const box = $('codec-out');
  box.replaceChildren();
  const missing = Object.entries(r.features).filter(([, v]) => !v).map(([k]) => k);
  box.append(el('p', missing.length ? `Ausente: ${missing.join(', ')}` : 'Todas as APIs presentes ✓'));
  if (r.videoDecode.length) {
    box.append(el('h3', 'Decodificar (assistir)'));
    box.append(table(['Codec', 'String', 'HW', 'SW'], r.videoDecode.map((d) => [el('td', d.name), el('td', d.codec, 'mono'), mark(d.hw), mark(d.sw)])));
    box.append(el('p', `Áudio Opus: ${r.audioDecodeOpus === null ? '–' : r.audioDecodeOpus ? '✓' : '✗'}`));
  }
  if (r.realDecode.length) {
    box.append(el('h3', 'Decodificação real de keyframe 1080p'));
    box.append(table(['Amostra', 'Modo', 'Resultado'], r.realDecode.map((d) => [
      el('td', d.sample), el('td', d.hw), el('td', d.ok ? `✓ ${d.ms} ms` : `✗ ${d.error}`, d.ok ? 'ok' : 'bad'),
    ])));
  }
  if (r.videoEncode.length) {
    box.append(el('h3', 'Codificar (transmitir)'));
    box.append(table(['Preset', 'Perfil', 'HW', 'SW'], r.videoEncode.map((e) => [el('td', e.preset), el('td', e.profile), mark(e.hw), mark(e.sw)])));
  }
  if (r.realEncode) {
    box.append(el('h3', 'Benchmark de codificação'));
    box.append(el('pre', JSON.stringify(r.realEncode, null, 2), 'mono'));
  }
}

function renderProxy(r: ProxyResults): void {
  const box = $('proxy-out');
  box.replaceChildren();
  if (r.rtt) box.append(el('p', `Conexão ${r.connectMs} ms · RTT mediana ${r.rtt.medianMs} ms, p95 ${r.rtt.p95Ms} ms`));
  const sizes = r.upload.map((u) => u.size);
  box.append(table(['Tamanho', '↑ upload', '↓ download'], sizes.map((size, i) => {
    const cell = (t: (typeof r.upload)[number] | undefined) =>
      el('td', t?.ok ? `✓ ${t.ms} ms` : `✗ ${t?.error ?? ''}`, t?.ok ? 'ok' : 'bad');
    return [el('td', size >= 1048576 ? `${size / 1048576} MiB` : `${size / 1024} KiB`), cell(r.upload[i]), cell(r.download[i])];
  })));
  box.append(el('h3', 'Vazão sustentada'));
  box.append(el('pre', JSON.stringify(r.stream, null, 2), 'mono'));
  box.append(el('h3', 'Ociosidade'));
  box.append(el('pre', JSON.stringify(r.idle, null, 2), 'mono'));
}

function refreshJson(): void {
  report.label = ($('label') as HTMLInputElement).value.trim();
  ($('json') as HTMLTextAreaElement).value = JSON.stringify(report, null, 2);
}

async function sendReport(): Promise<void> {
  refreshJson();
  if (!report.label) {
    log('Preencha o rótulo (ex.: "matheus-desktop") antes de enviar.');
    $('label').focus();
    return;
  }
  try {
    const res = await fetch('/lab/results', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(report),
    });
    const body = await res.json();
    log(res.ok ? `Resultado salvo no servidor: ${body.file}` : `Servidor recusou: ${JSON.stringify(body)}`);
  } catch (e) {
    log(`Falha ao enviar: ${e}. Copie o JSON abaixo e mande manualmente.`);
  }
}

async function withButtons<T>(fn: () => Promise<T>): Promise<T | undefined> {
  const buttons = document.querySelectorAll<HTMLButtonElement>('button[data-run]');
  buttons.forEach((b) => (b.disabled = true));
  try {
    return await fn();
  } catch (e) {
    log(`Erro: ${e instanceof Error ? e.message : e}`);
    return undefined;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
    refreshJson();
  }
}

async function runCodecs(): Promise<void> {
  log('Codecs: iniciando…');
  report.codecs = await runCodecMatrix(log);
  renderCodecs(report.codecs);
}

async function runProxy(): Promise<void> {
  const opts = {
    streamMbps: Number(($('mbps') as HTMLSelectElement).value),
    streamSeconds: Number(($('seconds') as HTMLSelectElement).value),
    idleSeconds: 130,
  };
  log(`Rede: iniciando (≈ ${Math.max(opts.streamSeconds, opts.idleSeconds) + 20} s; mantenha esta tela aberta)…`);
  report.proxy = await runProxyTests(opts, log);
  renderProxy(report.proxy);
}

function bind(): void {
  const label = $('label') as HTMLInputElement;
  try {
    label.value = localStorage.getItem('lab-label') ?? '';
  } catch {
    /* armazenamento indisponível */
  }
  label.addEventListener('change', () => {
    try {
      localStorage.setItem('lab-label', label.value.trim());
    } catch {
      /* ignora */
    }
    refreshJson();
  });

  $('run-all').addEventListener('click', () =>
    withButtons(async () => {
      await runCodecs();
      await runProxy();
      await sendReport();
    }),
  );
  $('run-codecs').addEventListener('click', () => withButtons(async () => { await runCodecs(); await sendReport(); }));
  $('run-proxy').addEventListener('click', () => withButtons(async () => { await runProxy(); await sendReport(); }));
  $('send').addEventListener('click', () => sendReport());
  $('copy').addEventListener('click', async () => {
    refreshJson();
    const area = $('json') as HTMLTextAreaElement;
    try {
      await navigator.clipboard.writeText(area.value);
      log('JSON copiado.');
    } catch {
      area.select();
      log('Sem acesso à área de transferência: o JSON foi selecionado, copie manualmente.');
    }
  });
}

$('env').textContent = `${inDiscord ? 'Dentro do Discord' : 'Navegador comum'} · ${location.host}`;
(globalThis as any).__gerarAmostras = exportSamples;
bind();
refreshJson();
void initDiscord().then(refreshJson);
