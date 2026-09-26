import { describe, expect, it } from 'vitest';
import { displayCaptureOptions } from '../src/share/display-capture.ts';
describe('imagem e som escolhidos no seletor nativo', () => {
  it('pede áudio do aplicativo para janela e oferece áudio do sistema para tela inteira', () => {
    expect(displayCaptureOptions('720p30')).toMatchObject({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include', windowAudio: 'window', surfaceSwitching: 'exclude',
    });
  });
  it('não pré-seleciona imagem e preserva qualidade', () => {
    const options = displayCaptureOptions('720p30');
    expect(options.video).toEqual({width: {max: 1280}, height: {max: 720}, frameRate: {ideal: 30, max: 30}});
    expect(options.selfBrowserSurface).toBe('exclude');
  });
});
