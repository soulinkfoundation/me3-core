import type { Env } from "./types";
import { getAiGatewayRuntimeConfig } from "./ai-gateway";

export type VoiceTranscriptionProviderId =
  | "cloudflare-whisper"
  | "browser-speech"
  | "local-whisper"
  | "qwen3-asr";

export type VoiceTranscriptionResult = {
  providerId: VoiceTranscriptionProviderId;
  model: string;
  text: string;
  wordCount: number | null;
  language: string | null;
};

type CloudflareWhisperResponse = {
  text?: unknown;
  word_count?: unknown;
  language?: unknown;
};

const DEFAULT_PROVIDER_ID: VoiceTranscriptionProviderId = "cloudflare-whisper";
const DEFAULT_CLOUDFLARE_WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
const DEFAULT_CLOUDFLARE_STREAMING_MODEL = "@cf/deepgram/nova-3";
/** The web app sends 16 kHz mono signed 16-bit PCM; keep both ends in step. */
export const VOICE_DICTATION_STREAM_SAMPLE_RATE = 16_000;
const LIVE_SESSION_RETRY_DELAY_MS = 400;
export const VOICE_DICTATION_MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export class VoiceDictationInputError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "VoiceDictationInputError";
  }
}

export async function transcribeVoiceDictation(
  env: Env,
  audio: Blob,
  options: { language?: string | null; ownerId?: string | null } = {},
): Promise<VoiceTranscriptionResult> {
  if (!(audio instanceof Blob)) {
    throw new VoiceDictationInputError("Audio file is required");
  }
  if (audio.size <= 0) {
    throw new VoiceDictationInputError("Audio file is empty");
  }
  if (audio.size > VOICE_DICTATION_MAX_AUDIO_BYTES) {
    throw new VoiceDictationInputError("Audio file is too large", 413);
  }

  const providerId = normalizeProviderId(env.ME3_VOICE_TRANSCRIPTION_PROVIDER);
  if (providerId !== "cloudflare-whisper") {
    throw new VoiceDictationInputError(
      `${providerId} voice transcription is not available in this Core build yet`,
      501,
    );
  }

  return transcribeWithCloudflareWhisper(env, audio, options);
}

/**
 * Opens a live transcription session and returns the provider's WebSocket
 * upgrade response for the Worker to hand straight to the browser: PCM frames
 * go up, transcript events come down as the owner speaks.
 */
export async function openVoiceDictationStream(
  env: Env,
  options: { language?: string | null; ownerId?: string | null } = {},
): Promise<Response> {
  const providerId = normalizeProviderId(env.ME3_VOICE_TRANSCRIPTION_PROVIDER);
  if (providerId !== "cloudflare-whisper") {
    throw new VoiceDictationInputError(
      `${providerId} live voice transcription is not available in this Core build yet`,
      501,
    );
  }
  if (!env.AI) {
    throw new VoiceDictationInputError("Cloudflare Workers AI is not configured", 503);
  }

  const model =
    typeof env.ME3_VOICE_STREAMING_MODEL === "string" && env.ME3_VOICE_STREAMING_MODEL.trim()
      ? env.ME3_VOICE_STREAMING_MODEL.trim()
      : DEFAULT_CLOUDFLARE_STREAMING_MODEL;
  // A live session's settings travel as query values, so every one is a string.
  const input = {
    encoding: "linear16",
    sample_rate: String(VOICE_DICTATION_STREAM_SAMPLE_RATE),
    interim_results: "true",
    // Punctuation only: smart_format rewrites spoken times and numbers ("three o'clock" became "03:00").
    punctuate: "true",
    ...(options.language ? { language: options.language } : {}),
  };

  const gatewayId = await resolveGatewayId(env, options.ownerId);
  // The binding's types describe the batch call; a live session takes only the stream settings.
  const ai = env.AI as unknown as {
    run(model: string, input: unknown, options: unknown): Promise<Response>;
  };

  // Cloudflare answers 429 when it is briefly at capacity; a second try usually
  // gets through, and the browser holds the audio while it waits.
  for (let attempt = 1; ; attempt += 1) {
    let response: Response;
    try {
      response = await ai.run(model, input, { websocket: true, gateway: { id: gatewayId } });
    } catch (error) {
      console.error("[voice-dictation] live session failed to open", error);
      throw new VoiceDictationInputError("Live transcription is unavailable", 502);
    }
    if (response?.status === 101 && response.webSocket) return response;

    const detail = response instanceof Response ? await response.text().catch(() => "") : "";
    console.error("[voice-dictation] live session refused", response?.status, detail.slice(0, 300));
    if (response?.status !== 429 || attempt >= 2) {
      throw new VoiceDictationInputError("Live transcription is unavailable", 502);
    }
    await new Promise((resolve) => setTimeout(resolve, LIVE_SESSION_RETRY_DELAY_MS));
  }
}

async function resolveGatewayId(env: Env, ownerId?: string | null): Promise<string> {
  if (env.ME3_DEPLOYMENT_MODE?.trim().toLowerCase() === "managed") {
    return env.CLOUDFLARE_AI_GATEWAY_ID?.trim() || "default";
  }
  const aiGateway = ownerId
    ? await getAiGatewayRuntimeConfig(env, ownerId).catch(() => null)
    : null;
  return aiGateway?.gatewayId || "default";
}

function normalizeProviderId(value: unknown): VoiceTranscriptionProviderId {
  if (typeof value !== "string" || !value.trim()) return DEFAULT_PROVIDER_ID;
  const normalized = value.trim().toLowerCase();
  if (
    normalized === "cloudflare-whisper" ||
    normalized === "browser-speech" ||
    normalized === "local-whisper" ||
    normalized === "qwen3-asr"
  ) {
    return normalized;
  }
  return DEFAULT_PROVIDER_ID;
}

async function transcribeWithCloudflareWhisper(
  env: Env,
  audio: Blob,
  options: { language?: string | null; ownerId?: string | null },
): Promise<VoiceTranscriptionResult> {
  if (!env.AI) {
    throw new VoiceDictationInputError("Cloudflare Workers AI is not configured", 503);
  }

  const model = normalizeModel(env.ME3_VOICE_TRANSCRIPTION_MODEL);
  const audioBytes = new Uint8Array(await audio.arrayBuffer());
  const input =
    model === "@cf/openai/whisper"
      ? { audio: [...audioBytes] }
      : {
          audio: bytesToBase64(audioBytes),
          ...(options.language ? { language: options.language } : {}),
        };

  const response = await env.AI.run(model, input, {
    gateway: { id: await resolveGatewayId(env, options.ownerId) },
  }) as CloudflareWhisperResponse;
  const text = normalizeTranscriptText(response.text);
  if (!text) {
    throw new VoiceDictationInputError("Transcription returned no text", 502);
  }

  return {
    providerId: "cloudflare-whisper",
    model,
    text,
    wordCount: typeof response.word_count === "number" ? response.word_count : null,
    language: typeof response.language === "string" ? response.language : null,
  };
}

function normalizeModel(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return DEFAULT_CLOUDFLARE_WHISPER_MODEL;
  return value.trim();
}

function normalizeTranscriptText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim();
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}
