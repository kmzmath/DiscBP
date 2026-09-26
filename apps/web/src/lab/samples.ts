// Keyframes H.264 Annex-B 1920x1080 usados no teste de decodificação real (spike T5).
// Arquivos em public/lab-samples/, gerados com `await __gerarAmostras()` num Chrome/Edge com encoder de hardware.
export interface Sample {
  codec: string;
  width: number;
  height: number;
  /** EncodedVideoChunk (Annex-B, com SPS/PPS). */
  data: Uint8Array;
}

const FILES = [
  { name: 'baseline', codec: 'avc1.42e028', url: '/lab-samples/baseline-1080p.h264' },
  { name: 'main', codec: 'avc1.4d0028', url: '/lab-samples/main-1080p.h264' },
];

export async function loadSamples(): Promise<Record<string, Sample>> {
  const out: Record<string, Sample> = {};
  for (const f of FILES) {
    const res = await fetch(f.url);
    if (!res.ok) continue;
    out[f.name] = { codec: f.codec, width: 1920, height: 1080, data: new Uint8Array(await res.arrayBuffer()) };
  }
  return out;
}
