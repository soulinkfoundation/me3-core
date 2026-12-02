import { describe, expect, it } from "vitest";
import { DEFAULT_WORKERS_AI_TEXT_MODEL, getAiSettings } from "./ai-providers";
import type { Env } from "./types";

function envWithStoredChatModel(model: string): Env {
  const row = { user_id: "owner", use_case: "chat", provider_id: "workers-ai", model, created_at: "", updated_at: "" };
  const DB = {
    prepare: (sql: string) => ({
      bind: () => ({
        all: async () => ({ results: sql.includes("FROM ai_model_defaults") ? [row] : [] }),
        first: async () => null,
      }),
    }),
  };
  return { DB, TOKEN_ENCRYPTION_KEY: "test-key" } as unknown as Env;
}

describe("retired chat models", () => {
  it("moves an owner who saved GLM 4.7 Flash to the recommended Workers AI model", async () => {
    const settings = await getAiSettings(envWithStoredChatModel("@cf/zai-org/glm-4.7-flash"), "owner");
    expect(settings.defaults.chat).toMatchObject({ providerId: "workers-ai", model: DEFAULT_WORKERS_AI_TEXT_MODEL });
  });

  it("keeps a saved model that is still offered", async () => {
    const settings = await getAiSettings(envWithStoredChatModel("@cf/zai-org/glm-5.2"), "owner");
    expect(settings.defaults.chat.model).toBe("@cf/zai-org/glm-5.2");
  });
});
