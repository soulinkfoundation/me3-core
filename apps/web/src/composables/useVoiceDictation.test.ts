import { describe, expect, it } from "vitest";
import {
  createPcmDownsampler,
  extensionForVoiceMimeType,
  formatVoiceRecordingElapsed,
  readLiveTranscript,
} from "./useVoiceDictation";

describe("voice dictation helpers", () => {
  it("formats elapsed recording time", () => {
    expect(formatVoiceRecordingElapsed(0)).toBe("0:00");
    expect(formatVoiceRecordingElapsed(65)).toBe("1:05");
    expect(formatVoiceRecordingElapsed(-4)).toBe("0:00");
  });

  it("uses browser-friendly audio extensions", () => {
    expect(extensionForVoiceMimeType("audio/mp4")).toBe("m4a");
    expect(extensionForVoiceMimeType("audio/ogg;codecs=opus")).toBe("ogg");
    expect(extensionForVoiceMimeType("audio/webm;codecs=opus")).toBe("webm");
  });

  it("downsamples microphone audio to 16 kHz across chunk boundaries", () => {
    const downsample = createPcmDownsampler(48_000);
    const first = downsample(new Float32Array(100).fill(0.5));
    const second = downsample(new Float32Array(200).fill(0.5));
    // 300 input samples at 3:1 are exactly 100 output samples, however the chunks fall.
    expect(first.length + second.length).toBe(100);
    expect(first[0]).toBe(Math.round(0.5 * 32767));
    expect(second[second.length - 1]).toBe(Math.round(0.5 * 32767));
  });

  it("handles a microphone rate that is not a multiple of 16 kHz", () => {
    const downsample = createPcmDownsampler(44_100);
    let total = 0;
    for (let index = 0; index < 10; index += 1) total += downsample(new Float32Array(4410)).length;
    expect(total).toBe(16_000);
  });

  it("clips loud samples instead of wrapping", () => {
    const pcm = createPcmDownsampler(16_000)(new Float32Array([2, -2, 0]));
    expect([...pcm]).toEqual([32767, -32768, 0]);
  });

  it("reads final and interim live transcripts", () => {
    const message = (transcript: string, isFinal: boolean) =>
      JSON.stringify({ type: "Results", is_final: isFinal, channel: { alternatives: [{ transcript }] } });
    expect(readLiveTranscript(message("Hello there.", true))).toEqual({ text: "Hello there.", final: true });
    expect(readLiveTranscript(message("Hello th", false))).toEqual({ text: "Hello th", final: false });
  });

  it("ignores live messages that carry no transcript", () => {
    expect(readLiveTranscript(JSON.stringify({ type: "Metadata" }))).toBeNull();
    expect(readLiveTranscript("not json")).toBeNull();
    expect(readLiveTranscript(new ArrayBuffer(4))).toBeNull();
  });
});
