import { describe, expect, it, vi } from "vitest";
import type { Env } from "./types";
import {
  VoiceDictationInputError,
  openVoiceDictationStream,
  transcribeVoiceDictation,
} from "./voice-dictation";

describe("voice dictation", () => {
  it("transcribes with the Cloudflare Whisper provider", async () => {
    const run = vi.fn().mockResolvedValue({
      text: "  Draft a launch note.  ",
      word_count: 4,
      language: "en",
    });
    const env = {
      AI: { run },
    } as unknown as Env;

    const result = await transcribeVoiceDictation(env, new Blob(["audio"], { type: "audio/webm" }));

    expect(run).toHaveBeenCalledWith(
      "@cf/openai/whisper-large-v3-turbo",
      expect.objectContaining({ audio: expect.any(String) }),
      { gateway: { id: "default" } },
    );
    expect(result).toEqual({
      providerId: "cloudflare-whisper",
      model: "@cf/openai/whisper-large-v3-turbo",
      text: "Draft a launch note.",
      wordCount: 4,
      language: "en",
    });
  });

  it("routes Cloudflare Whisper through AI Gateway when configured", async () => {
    const run = vi.fn().mockResolvedValue({
      text: "Gateway transcript.",
      word_count: 2,
      language: "en",
    });
    const env = {
      AI: { run },
      CLOUDFLARE_ACCOUNT_ID: "cf-account",
      CLOUDFLARE_API_TOKEN: "cf-token",
      DB: {
        prepare: () => ({
          bind: () => ({
            first: async () => null,
          }),
        }),
      },
    } as unknown as Env;

    const result = await transcribeVoiceDictation(env, new Blob(["audio"], { type: "audio/webm" }), {
      ownerId: "owner",
    });

    expect(run).toHaveBeenCalledWith(
      "@cf/openai/whisper-large-v3-turbo",
      expect.objectContaining({ audio: expect.any(String) }),
      {
        gateway: {
          id: "default",
        },
      },
    );
    expect(result.text).toBe("Gateway transcript.");
  });

  it("reports setup required when Workers AI is unavailable", async () => {
    await expect(
      transcribeVoiceDictation({} as Env, new Blob(["audio"], { type: "audio/webm" })),
    ).rejects.toMatchObject({
      name: "VoiceDictationInputError",
      message: "Cloudflare Workers AI is not configured",
      status: 503,
    });
  });

  it("keeps future providers explicit instead of silently falling back", async () => {
    await expect(
      transcribeVoiceDictation(
        { ME3_VOICE_TRANSCRIPTION_PROVIDER: "qwen3-asr" } as Env,
        new Blob(["audio"], { type: "audio/webm" }),
      ),
    ).rejects.toBeInstanceOf(VoiceDictationInputError);
  });

  describe("live stream", () => {
    const upgraded = () => ({ status: 101, webSocket: {} }) as unknown as Response;

    it("opens a live 16 kHz PCM session with interim results", async () => {
      const response = upgraded();
      const run = vi.fn().mockResolvedValue(response);

      const result = await openVoiceDictationStream({ AI: { run } } as unknown as Env, { language: "en-GB" });

      expect(result).toBe(response);
      expect(run).toHaveBeenCalledWith(
        "@cf/deepgram/nova-3",
        {
          encoding: "linear16",
          sample_rate: "16000",
          interim_results: "true",
          punctuate: "true",
          language: "en-GB",
        },
        { websocket: true, gateway: { id: "default" } },
      );
    });

    it("uses the configured streaming model", async () => {
      const run = vi.fn().mockResolvedValue(upgraded());
      await openVoiceDictationStream({ AI: { run }, ME3_VOICE_STREAMING_MODEL: "@cf/example/live" } as unknown as Env);
      expect(run.mock.calls[0][0]).toBe("@cf/example/live");
      expect(run.mock.calls[0][1]).not.toHaveProperty("language");
    });

    it("reports setup required when Workers AI is unavailable", async () => {
      await expect(openVoiceDictationStream({} as Env)).rejects.toMatchObject({ status: 503 });
    });

    it("does not stream for a provider that is not Cloudflare", async () => {
      await expect(
        openVoiceDictationStream({ AI: { run: vi.fn() }, ME3_VOICE_TRANSCRIPTION_PROVIDER: "local-whisper" } as unknown as Env),
      ).rejects.toMatchObject({ status: 501 });
    });

    it("tries once more when the provider is briefly at capacity", async () => {
      const response = upgraded();
      const run = vi.fn()
        .mockResolvedValueOnce(new Response("busy", { status: 429 }))
        .mockResolvedValueOnce(response);
      await expect(openVoiceDictationStream({ AI: { run } } as unknown as Env)).resolves.toBe(response);
      expect(run).toHaveBeenCalledTimes(2);

      run.mockReset().mockResolvedValue(new Response("busy", { status: 429 }));
      await expect(openVoiceDictationStream({ AI: { run } } as unknown as Env)).rejects.toMatchObject({ status: 502 });
      expect(run).toHaveBeenCalledTimes(2);
    });

    it("fails clearly when the provider does not open a socket", async () => {
      const run = vi.fn().mockResolvedValue(new Response("nope", { status: 400 }));
      await expect(openVoiceDictationStream({ AI: { run } } as unknown as Env)).rejects.toMatchObject({ status: 502 });
      run.mockRejectedValue(new Error("model unavailable"));
      await expect(openVoiceDictationStream({ AI: { run } } as unknown as Env)).rejects.toMatchObject({ status: 502 });
    });
  });
});
