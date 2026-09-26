import { TAB_AUDIO } from './audio-logic.ts';

export interface AudioCapture { port: MessagePort; stop(): void }

/** Conecta somente a trilha de áudio já aprovada por keepDisplayAudio. Sem microfone e sem saída audível. */
export async function captureDisplayAudio(track: MediaStreamTrack, context: AudioContext): Promise<AudioCapture> {
  try {
    await context.resume();
    if (context.state !== 'running' || context.sampleRate !== TAB_AUDIO.sampleRate) throw new Error('Não foi possível iniciar áudio a 48 kHz.');
    await context.audioWorklet.addModule(new URL('./audio-capture.worklet.js', import.meta.url).href);
    const node = new AudioWorkletNode(context, 'telao-tab-audio', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit',
      processorOptions: { originMs: performance.timeOrigin + performance.now() - context.currentTime * 1000 },
    });
    const source = context.createMediaStreamSource(new MediaStream([track]));
    source.connect(node);
    node.connect(context.destination);
    return { port: node.port, stop: () => { source.disconnect(); node.disconnect(); void context.close().catch(() => {}); } };
  } catch (error) {
    track.stop();
    void context.close().catch(() => {});
    throw error;
  }
}
