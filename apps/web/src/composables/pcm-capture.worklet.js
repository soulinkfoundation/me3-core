// Runs on the audio thread: batches microphone samples and posts them to the
// page, which downsamples them and streams them for live dictation. Loaded by
// URL as an AudioWorklet module, so it cannot import anything.
const BATCH_FRAMES = 1024;

class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.batch = new Float32Array(BATCH_FRAMES);
    this.filled = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let index = 0; index < channel.length; index += 1) {
      this.batch[this.filled] = channel[index];
      this.filled += 1;
      if (this.filled === BATCH_FRAMES) {
        this.port.postMessage(this.batch, [this.batch.buffer]);
        this.batch = new Float32Array(BATCH_FRAMES);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor("pcm-capture", PcmCapture);
