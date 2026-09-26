// Fonte de vídeo sintética (só em dev, com ?teste na URL no próprio PC): substitui a captura de tela para testar
// o caminho inteiro sem o seletor de tela do navegador. Mostra o relógio do PC para medir atraso de olho.
// Com `still`, desenha uma vez só: simula tela parada (a captura não gera quadros novos).

export function testPatternStream(width: number, height: number, fps: number, still = false): MediaStream {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  let n = 0;

  const draw = () => {
    ctx.fillStyle = '#1e1f22';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#5865f2';
    const x = (n * 8) % (width - 200);
    ctx.fillRect(x, height / 2 - 100, 200, 200);
    ctx.fillStyle = '#f2f3f5';
    ctx.font = `${Math.round(height / 12)}px monospace`;
    const now = new Date();
    ctx.fillText(`${now.toLocaleTimeString()}.${String(now.getMilliseconds()).padStart(3, '0')}`, 40, height / 6);
    ctx.font = `${Math.round(height / 24)}px monospace`;
    ctx.fillText(`quadro ${n} · ${width}x${height} @ ${fps} fps`, 40, height / 6 + height / 12);
    n++;
  };

  draw();
  const timer = still ? undefined : setInterval(draw, 1000 / fps);
  const stream = canvas.captureStream(fps);
  stream.getVideoTracks()[0]!.addEventListener('ended', () => clearInterval(timer));
  return stream;
}
