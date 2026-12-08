import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { API_BASE, api } from "../api";
// A real file, not an inlined data: URL, which not every browser loads as a worklet.
import pcmCaptureWorkletUrl from "./pcm-capture.worklet.js?url&no-inline";

export type VoiceDictationState =
  | "idle"
  | "listening"
  | "processing"
  | "unsupported";

type VoiceTranscriptionResponse = {
  text: string;
};

type UseVoiceDictationOptions = {
  disabled?: () => boolean;
  filenamePrefix?: string;
  onStart?: () => void;
  /**
   * Receives finished text. With live dictation it is called once per phrase
   * while the owner is still speaking; on the recorded fallback, once at the end.
   */
  onTranscript: (text: string) => void;
};

type LiveSession = {
  socket: WebSocket;
  context: AudioContext;
  /** Audio captured before the socket opened, so the first words are not lost. */
  queued: ArrayBuffer[];
  delivered: boolean;
  closing: boolean;
  onClosed: (() => void) | null;
};

/** Must match VOICE_DICTATION_STREAM_SAMPLE_RATE in the Worker. */
const LIVE_SAMPLE_RATE = 16_000;
/** How long to wait for the last words after the owner presses stop. */
const LIVE_FINISH_TIMEOUT_MS = 2_000;

export function formatVoiceRecordingElapsed(seconds: number) {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

export function extensionForVoiceMimeType(mimeType: string) {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("wav")) return "wav";
  return "webm";
}

/**
 * Turns microphone audio at the device's rate into 16 kHz signed 16-bit PCM.
 * It averages the input samples behind each output sample and carries its
 * position across calls, so chunk boundaries never drop or repeat audio.
 */
export function createPcmDownsampler(inputRate: number) {
  let sum = 0;
  let count = 0;
  let position = 0;

  return (input: Float32Array): Int16Array => {
    const output = new Int16Array(
      Math.ceil((input.length * LIVE_SAMPLE_RATE) / inputRate) + 1,
    );
    let written = 0;
    for (let index = 0; index < input.length; index += 1) {
      sum += input[index];
      count += 1;
      position += LIVE_SAMPLE_RATE;
      if (position < inputRate) continue;
      position -= inputRate;
      const sample = Math.max(-1, Math.min(1, sum / count));
      output[written] = Math.round(sample < 0 ? sample * 32768 : sample * 32767);
      written += 1;
      sum = 0;
      count = 0;
    }
    return output.subarray(0, written);
  };
}

/** Reads one live transcription event; null when it carries no words. */
export function readLiveTranscript(
  data: unknown,
): { text: string; final: boolean } | null {
  if (typeof data !== "string") return null;
  try {
    const message = JSON.parse(data) as {
      is_final?: unknown;
      channel?: { alternatives?: Array<{ transcript?: unknown }> };
    };
    const transcript = message.channel?.alternatives?.[0]?.transcript;
    if (typeof transcript !== "string") return null;
    const text = transcript.replace(/\s+/g, " ").trim();
    if (!text) return null;
    return { text, final: message.is_final === true };
  } catch {
    return null;
  }
}

export function useVoiceDictation(options: UseVoiceDictationOptions) {
  const state = ref<VoiceDictationState>("idle");
  const error = ref<string | null>(null);
  /** Words heard so far in the current phrase; they may still change. */
  const interimText = ref("");
  const mediaRecorder = ref<MediaRecorder | null>(null);
  const mediaStream = ref<MediaStream | null>(null);
  const elapsedSeconds = ref(0);
  const audioChunks: Blob[] = [];
  let stopTimeout: number | null = null;
  let recordingTimer: number | null = null;
  let discardRecording = false;
  let live: LiveSession | null = null;
  // Each start() gets a number so a slow setup cannot act on a later session.
  let sessionId = 0;

  const canUse = computed(
    () =>
      state.value === "listening" ||
      (!options.disabled?.() &&
        state.value !== "processing" &&
        state.value !== "unsupported"),
  );
  const statusText = computed(() => error.value || "");
  const elapsedLabel = computed(() =>
    formatVoiceRecordingElapsed(elapsedSeconds.value),
  );

  async function toggle() {
    if (state.value === "listening") {
      stop();
      return;
    }
    if (!canUse.value) return;
    await start();
  }

  async function start() {
    if (!supportsDictation()) {
      state.value = "unsupported";
      error.value = "Voice dictation is not available in this browser.";
      return;
    }
    if (state.value !== "idle") return;

    error.value = null;
    interimText.value = "";
    options.onStart?.();
    audioChunks.splice(0);
    discardRecording = false;
    sessionId += 1;
    const session = sessionId;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session !== sessionId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStream.value = stream;

      // The recording is the backup: it is only uploaded when live
      // transcription never produced anything.
      const recording = startBackupRecording(stream);
      state.value = "listening";
      startRecordingTimer();
      stopTimeout = window.setTimeout(() => {
        stop();
      }, 120_000);

      const streaming = await startLive(stream, session).catch(() => false);
      if (session !== sessionId) return;
      if (!streaming && !recording) {
        throw new Error("Could not start voice dictation.");
      }
    } catch (err) {
      if (session !== sessionId) return;
      closeLive();
      cleanupRecorder();
      state.value = "idle";
      error.value = messageFromUnknown(err, "Could not start voice dictation.");
    }
  }

  function startBackupRecording(stream: MediaStream) {
    if (typeof MediaRecorder === "undefined") return false;
    try {
      const mimeType = getPreferredVoiceMimeType();
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      mediaRecorder.value = recorder;
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) audioChunks.push(event.data);
      });
      recorder.addEventListener("stop", () => {
        void transcribeRecordedVoice(
          recorder.mimeType || mimeType || "audio/webm",
        );
      });
      recorder.start();
      return true;
    } catch {
      mediaRecorder.value = null;
      return false;
    }
  }

  async function startLive(stream: MediaStream, session: number) {
    if (
      typeof AudioContext === "undefined" ||
      typeof AudioWorkletNode === "undefined" ||
      typeof WebSocket === "undefined"
    ) {
      return false;
    }

    const context = new AudioContext();
    const socket = new WebSocket(liveDictationUrl());
    socket.binaryType = "arraybuffer";
    const current: LiveSession = {
      socket,
      context,
      queued: [],
      delivered: false,
      closing: false,
      onClosed: null,
    };
    live = current;

    socket.addEventListener("open", () => {
      for (const frame of current.queued.splice(0)) socket.send(frame);
    });
    socket.addEventListener("message", (event) => {
      if (live !== current) return;
      const transcript = readLiveTranscript(event.data);
      if (!transcript) return;
      if (transcript.final) {
        interimText.value = "";
        current.delivered = true;
        options.onTranscript(transcript.text);
      } else {
        interimText.value = transcript.text;
      }
    });
    socket.addEventListener("close", () => {
      if (live !== current) return;
      if (current.closing) {
        current.onClosed?.();
        return;
      }
      liveDropped(current);
    });

    try {
      await context.audioWorklet.addModule(pcmCaptureWorkletUrl);
      if (session !== sessionId || live !== current) return false;
      await context.resume().catch(() => {});
      const source = context.createMediaStreamSource(stream);
      const capture = new AudioWorkletNode(context, "pcm-capture", {
        numberOfOutputs: 0,
      });
      const downsample = createPcmDownsampler(context.sampleRate);
      capture.port.onmessage = (event: MessageEvent<Float32Array>) => {
        if (live !== current || current.closing) return;
        const pcm = downsample(event.data);
        if (pcm.length === 0) return;
        const frame = pcm.buffer.slice(
          pcm.byteOffset,
          pcm.byteOffset + pcm.byteLength,
        ) as ArrayBuffer;
        if (socket.readyState === WebSocket.OPEN) socket.send(frame);
        else if (socket.readyState === WebSocket.CONNECTING) {
          current.queued.push(frame);
        }
      };
      source.connect(capture);
      return true;
    } catch {
      if (live === current) closeLive();
      return false;
    }
  }

  /** The live connection ended before the owner pressed stop. */
  function liveDropped(session: LiveSession) {
    const hadWords = session.delivered || Boolean(interimText.value);
    commitInterim();
    closeLive();
    // Nothing was written yet: carry on recording and transcribe at the end.
    if (!hadWords && mediaRecorder.value) return;
    stop({ discard: true });
    error.value = hadWords
      ? "Dictation stopped early. What you said so far is kept."
      : "Could not start voice dictation.";
  }

  function commitInterim() {
    const text = interimText.value.trim();
    interimText.value = "";
    if (text) options.onTranscript(text);
  }

  function closeLive() {
    const session = live;
    live = null;
    if (!session) return;
    session.queued.splice(0);
    void session.context.close().catch(() => {});
    if (session.socket.readyState <= WebSocket.OPEN) session.socket.close();
  }

  function stop(stopOptions: { discard?: boolean } = {}) {
    if (stopTimeout !== null) {
      window.clearTimeout(stopTimeout);
      stopTimeout = null;
    }

    if (stopOptions.discard) {
      sessionId += 1;
      interimText.value = "";
      closeLive();
      stopRecorder(true);
      state.value = state.value === "unsupported" ? "unsupported" : "idle";
      return;
    }

    const session = live;
    // Live transcription is working once its socket is open; the words are
    // already in place, so the recording is not needed.
    if (session && session.socket.readyState === WebSocket.OPEN) {
      stopRecorder(true);
      void finishLive(session);
      return;
    }

    closeLive();
    stopRecorder(false);
  }

  function stopRecorder(discard: boolean) {
    const recorder = mediaRecorder.value;
    if (discard) {
      discardRecording = true;
      audioChunks.splice(0);
    }
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    } else {
      cleanupRecorder();
      if (!discard && state.value === "listening") state.value = "idle";
    }
  }

  /** Lets the last words arrive, then writes whatever is still pending. */
  async function finishLive(session: LiveSession) {
    session.closing = true;
    state.value = "processing";
    stopRecordingTimer();
    mediaStream.value?.getTracks().forEach((track) => track.stop());
    void session.context.close().catch(() => {});

    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, LIVE_FINISH_TIMEOUT_MS);
      session.onClosed = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      try {
        session.socket.send(JSON.stringify({ type: "CloseStream" }));
      } catch {
        resolve();
      }
    });

    if (live !== session) return;
    commitInterim();
    closeLive();
    state.value = "idle";
  }

  async function transcribeRecordedVoice(mimeType: string) {
    if (discardRecording) {
      discardRecording = false;
      audioChunks.splice(0);
      cleanupRecorder();
      if (state.value === "listening") state.value = "idle";
      return;
    }

    const chunks = audioChunks.splice(0);
    cleanupRecorder();
    if (chunks.length === 0) {
      state.value = "idle";
      return;
    }

    state.value = "processing";
    error.value = null;

    try {
      const formData = new FormData();
      const audio = new Blob(chunks, { type: mimeType });
      const filename = `${options.filenamePrefix || "voice-dictation"}.${extensionForVoiceMimeType(
        mimeType,
      )}`;
      formData.append("audio", audio, filename);
      const result = await api.upload<VoiceTranscriptionResponse>(
        "/assistant/voice/transcribe",
        formData,
      );
      options.onTranscript(result.text);
      state.value = "idle";
    } catch (err) {
      state.value = "idle";
      error.value = messageFromUnknown(err, "Voice transcription failed.");
    }
  }

  function cleanupRecorder() {
    stopRecordingTimer();
    mediaRecorder.value = null;
    mediaStream.value?.getTracks().forEach((track) => track.stop());
    mediaStream.value = null;
  }

  function startRecordingTimer() {
    stopRecordingTimer();
    elapsedSeconds.value = 0;
    recordingTimer = window.setInterval(() => {
      elapsedSeconds.value += 1;
    }, 1000);
  }

  function stopRecordingTimer() {
    if (recordingTimer !== null) {
      window.clearInterval(recordingTimer);
      recordingTimer = null;
    }
  }

  onMounted(() => {
    if (!supportsDictation()) {
      state.value = "unsupported";
    }
  });

  onBeforeUnmount(() => {
    stop({ discard: true });
  });

  return {
    canUse,
    elapsedLabel,
    elapsedSeconds,
    error,
    interimText,
    start,
    state,
    statusText,
    stop,
    toggle,
  };
}

function supportsDictation() {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    (typeof MediaRecorder !== "undefined" ||
      typeof AudioWorkletNode !== "undefined")
  );
}

function liveDictationUrl() {
  const url = new URL(`${API_BASE}/assistant/voice/stream`, window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

function getPreferredVoiceMimeType() {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return (
    candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) ||
    ""
  );
}

function messageFromUnknown(err: unknown, fallback: string) {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err.trim();
  return fallback;
}
