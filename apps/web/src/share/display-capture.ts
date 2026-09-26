import { PRESETS, type PresetId } from '@telao/protocol';

/** Sugestões ao seletor; a permissão e as trilhas retornadas continuam sendo do navegador. */
export function displayCaptureOptions(preset: PresetId): DisplayMediaStreamOptions {
  const p = PRESETS[preset];
  return {
    video: { width: { max: p.width }, height: { max: p.height }, frameRate: { ideal: p.fps, max: p.fps } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    // O seletor oferece som do sistema na tela inteira e pede som do aplicativo na janela.
    systemAudio: 'include',
    windowAudio: 'window',
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'exclude',
  };
}
