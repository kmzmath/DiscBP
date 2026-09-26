// PCM estéreo em blocos de 20 ms. A porta é transferida ao Worker: não depende de timers da aba.
// No máximo três blocos em trânsito; um Worker travado não acumula áudio indefinidamente.
class TabAudioCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.originMs = options.processorOptions.originMs;
    this.frames = 960;
    this.used = 0;
    this.credits = 3;
    this.buffer = new Float32Array(this.frames * 2);
    this.port.onmessage = () => { this.credits = Math.min(3, this.credits + 1); };
  }
  process(inputs) {
    const channels = inputs[0];
    if (!channels?.[0]) return true;
    for (let i = 0; i < channels[0].length; i++) {
      if (this.used === 0) this.capturedAtMs = this.originMs + (currentFrame + i) * 1000 / sampleRate;
      this.buffer[this.used] = channels[0][i];
      this.buffer[this.frames + this.used] = (channels[1] ?? channels[0])[i];
      if (++this.used === this.frames) {
        if (this.credits > 0) {
          this.credits--;
          this.port.postMessage({ data: this.buffer.buffer, capturedAtMs: this.capturedAtMs }, [this.buffer.buffer]);
          this.buffer = new Float32Array(this.frames * 2);
        }
        this.used = 0;
      }
    }
    // Saída permanece silenciosa: não reproduzir a captura de novo no PC do transmissor.
    return true;
  }
}
registerProcessor('telao-tab-audio', TabAudioCapture);
