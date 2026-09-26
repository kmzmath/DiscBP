// Presets de qualidade do transmissor. O encoder tenta `main` e cai para `baseline` (docs/medicoes.md, D6).
// O último byte do codec é o nível H.264, que precisa comportar resolução × fps (ver test/presets.test.ts).

export type PresetId = '720p30' | '720p60' | '1080p30' | '1080p60';

export interface Preset {
  id: PresetId;
  width: number;
  height: number;
  fps: number;
  /** Alvo em bits/s (VBR). */
  bitrate: number;
  codecs: { main: string; baseline: string };
}

export const PRESETS: Record<PresetId, Preset> = {
  '720p30': {
    id: '720p30',
    width: 1280,
    height: 720,
    fps: 30,
    bitrate: 2_500_000,
    codecs: { main: 'avc1.4d001f', baseline: 'avc1.42e01f' }, // nível 3.1
  },
  '1080p30': {
    id: '1080p30',
    width: 1920,
    height: 1080,
    fps: 30,
    bitrate: 4_500_000,
    codecs: { main: 'avc1.4d0028', baseline: 'avc1.42e028' }, // nível 4.0
  },
  '720p60': {
    id: '720p60', width: 1280, height: 720, fps: 60, bitrate: 4_500_000,
    codecs: { main: 'avc1.4d0020', baseline: 'avc1.42e020' },
  },
  '1080p60': {
    id: '1080p60',
    width: 1920,
    height: 1080,
    fps: 60,
    bitrate: 7_000_000,
    codecs: { main: 'avc1.4d002a', baseline: 'avc1.42e02a' }, // nível 4.2
  },
};

export const DEFAULT_PRESET: PresetId = '1080p30';
