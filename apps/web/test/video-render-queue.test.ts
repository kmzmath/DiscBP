import { describe, expect, it, vi } from 'vitest';
import { VideoRenderQueue } from '../src/media/video-render-queue.ts';
const frame = (timestamp: number) => ({ timestamp, close: vi.fn() });
describe('fila de vídeo sincronizado ao áudio', () => {
  it('entrada contínua e descarte por limite não renovam o prazo; recuperação usa o quadro mais recente', () => {
    let now = 0;
    const queue = new VideoRenderQueue(() => now);
    const frames = Array.from({ length: 33 }, (_, i) => frame(i * 10_000));
    for (let i = 0; i < 32; i++) {
      now = i * 10;
      queue.push(frames[i]!);
      expect(queue.take(() => 80)).toBeNull();
    }
    now = 320; queue.push(frames[32]!);
    expect(queue.take(() => 80)).toBe(frames[32]);
    expect(frames.slice(0, 32).every((f) => f.close.mock.calls.length === 1)).toBe(true);
    expect(queue.hasFrames).toBe(false);
    queue.push(frame(330_000));
    expect(queue.take(() => 80)).toBeNull(); // Novo prazo após recuperar.
    queue.clear();
    now = 1000; queue.push(frame(0));
    expect(queue.take(() => 80)).toBeNull(); // Nova transmissão não herda o prazo antigo.
    queue.clear();
  });
  it('relógio que sempre adia o vídeo não pode segurar o primeiro quadro indefinidamente', () => {
    let now = 0;
    const queue = new VideoRenderQueue(() => now);
    const a = frame(0);
    queue.push(a);
    expect(queue.take(() => 80)).toBeNull();
    now = 319;
    expect(queue.take(() => 80)).toBeNull();
    now = 320;
    expect(queue.take(() => 80)).toBe(a);
    expect(a.close).not.toHaveBeenCalled();
  });
  it('timestamp fora da janela de sincronismo não paralisa vídeo que continua chegando', () => {
    const queue = new VideoRenderQueue();
    const frames = Array.from({ length: 90 }, (_, i) => frame(i * 33_333));
    for (const f of frames) {
      queue.push(f);
      expect(queue.take(() => 5000)).toBe(f);
      f.close();
    }
    expect(queue.hasFrames).toBe(false);
  });
  it('delay inválido não bloqueia a fila', () => {
    const queue = new VideoRenderQueue();
    const a = frame(0); queue.push(a);
    expect(queue.take(() => NaN)).toBe(a);
  });
  it('espera o horário do pts e fecha quadros antigos que não serão desenhados', () => {
    const queue = new VideoRenderQueue();
    const a = frame(0), b = frame(33_333), c = frame(66_666);
    queue.push(a); queue.push(b); queue.push(c);
    expect(queue.take(() => 80)).toBeNull();
    expect(a.close).not.toHaveBeenCalled();
    expect(queue.take((pts) => (pts - 40_000) / 1000)).toBe(b);
    expect(a.close).toHaveBeenCalledOnce();
    expect(c.close).not.toHaveBeenCalled();
    queue.clear();
    expect(c.close).toHaveBeenCalledOnce();
  });
  it('limita frames retidos com a aba oculta; sem áudio escolhe o mais recente', () => {
    const queue = new VideoRenderQueue();
    const frames = Array.from({ length: 100 }, (_, i) => frame(i));
    frames.forEach((f) => queue.push(f));
    expect(frames.filter((f) => !f.close.mock.calls.length)).toHaveLength(24);
    expect(queue.take(() => 0)).toBe(frames[99]);
    expect(frames.slice(0, 99).every((f) => f.close.mock.calls.length === 1)).toBe(true);
    expect(queue.hasFrames).toBe(false);
  });
});
