import { describe, expect, it } from 'vitest';
import { parseClientMessage } from '../src/control.ts';
import { ProtocolError } from '../src/header.ts';
import { MAX_CONTROL_CHARS } from '../src/limits.ts';

function reasonOf(text: string): string | undefined {
  try {
    parseClientMessage(text);
  } catch (e) {
    if (e instanceof ProtocolError) return e.reason;
    throw e;
  }
  return undefined;
}

const VIDEO = { codec: 'avc1.4d0028', width: 1920, height: 1080, fps: 30, bitrate: 4_500_000 };
const AUDIO = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 2, bitrate: 96_000 };

describe('configuração opcional de áudio', () => {
  it('preserva Opus em config sem exigir áudio em clientes só com vídeo', () => {
    const msg = { t: 'config', epoch: 4, video: VIDEO, audio: AUDIO };
    expect(parseClientMessage(JSON.stringify(msg))).toEqual(msg);
    expect(parseClientMessage(JSON.stringify({ t: 'config', epoch: 4, video: VIDEO }))).toEqual({ t: 'config', epoch: 4, video: VIDEO });
  });

  it.each([{ codec: 'aac' }, { sampleRate: 44_100 }, { numberOfChannels: 0 }, { numberOfChannels: 3 }, { bitrate: 999_999 }])('recusa áudio fora do contrato: %j', (over) => {
    expect(reasonOf(JSON.stringify({ t: 'config', epoch: 4, video: VIDEO, audio: { ...AUDIO, ...over } }))).toBe('schema');
  });
});

describe('parseClientMessage aceita', () => {
  it.each([
    [{ t: 'hello', v: 1, pass: 'abc.def' }],
    [{ t: 'ping', c: 1234.5 }],
    [{ t: 'config', epoch: 7, video: VIDEO }],
    [{ t: 'config', epoch: 8, video: { ...VIDEO, codec: 'vp8' } }],
    [{ t: 'video-fallback', slot: 0, epoch: 7 }],
    [{ t: 'watch', slot: 0 }],
    [{ t: 'unwatch', slot: 3 }],
    [{ t: 'need-key', slot: 1 }],
    [{ t: 'stats', fps: 29.8, latencyMs: 142, dropped: 3 }],
    [{ t: 'stop' }],
  ])('%j', (msg) => {
    expect(parseClientMessage(JSON.stringify(msg))).toEqual(msg);
  });

  it('e descarta campos extras em vez de repassá-los', () => {
    const parsed = parseClientMessage(JSON.stringify({ t: 'watch', slot: 0, role: 'broadcaster' }));
    expect(parsed).toEqual({ t: 'watch', slot: 0 });
  });

  it('com exatamente o tamanho máximo', () => {
    const base = JSON.stringify({ t: 'stop' });
    const padded = base + ' '.repeat(MAX_CONTROL_CHARS - base.length);
    expect(padded.length).toBe(MAX_CONTROL_CHARS);
    expect(parseClientMessage(padded)).toEqual({ t: 'stop' });
  });
});

describe('parseClientMessage recusa', () => {
  it('texto maior que o limite, antes de fazer parse', () => {
    const base = JSON.stringify({ t: 'stop' });
    expect(reasonOf(base + ' '.repeat(MAX_CONTROL_CHARS - base.length + 1))).toBe('too-large');
  });

  it.each([['{'], ['olá'], ['']])('JSON inválido: %j', (text) => {
    expect(reasonOf(text)).toBe('json');
  });

  it.each([
    ['JSON que não é objeto', 'null'],
    ['array', '[]'],
    ['tipo desconhecido', JSON.stringify({ t: 'admin' })],
    ['sem tipo', JSON.stringify({ slot: 0 })],
    ['hello com versão 2', JSON.stringify({ t: 'hello', v: 2, pass: 'x' })],
    ['hello com pass vazio', JSON.stringify({ t: 'hello', v: 1, pass: '' })],
    ['hello com pass enorme', JSON.stringify({ t: 'hello', v: 1, pass: 'x'.repeat(2049) })],
    ['ping com c em texto', JSON.stringify({ t: 'ping', c: '1' })],
    ['watch com slot 4', JSON.stringify({ t: 'watch', slot: 4 })],
    ['watch com slot negativo', JSON.stringify({ t: 'watch', slot: -1 })],
    ['watch com slot fracionário', JSON.stringify({ t: 'watch', slot: 1.5 })],
    ['watch com slot em texto', JSON.stringify({ t: 'watch', slot: '0' })],
    ['config com epoch acima de u16', JSON.stringify({ t: 'config', epoch: 65536, video: VIDEO })],
    ['config com codec arbitrário', JSON.stringify({ t: 'config', epoch: 0, video: { ...VIDEO, codec: '<img src=x>' } })],
    ['config com largura zero', JSON.stringify({ t: 'config', epoch: 0, video: { ...VIDEO, width: 0 } })],
    ['config com 61 fps', JSON.stringify({ t: 'config', epoch: 0, video: { ...VIDEO, fps: 61 } })],
    ['config com 50 Mbps', JSON.stringify({ t: 'config', epoch: 0, video: { ...VIDEO, bitrate: 50_000_000 } })],
    ['config sem video', JSON.stringify({ t: 'config', epoch: 0 })],
    ['stats com dropped negativo', JSON.stringify({ t: 'stats', fps: 30, latencyMs: 100, dropped: -1 })],
  ])('%s', (_name, text) => {
    expect(reasonOf(text)).toBe('schema');
  });
});

it('preserva inscrição adicional e slot das métricas; recusa valores inválidos', () => {
  for (const message of [{t:'watch',slot:2,additive:true},{t:'stats',slot:3,fps:30,latencyMs:5,dropped:0}]) {
    expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  }
  expect(reasonOf(JSON.stringify({t:'watch',slot:1,additive:'true'}))).toBe('schema');
  expect(reasonOf(JSON.stringify({t:'stats',slot:4,fps:30,latencyMs:5,dropped:0}))).toBe('schema');
});
