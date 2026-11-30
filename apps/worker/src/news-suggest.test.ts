import { describe, expect, it } from "vitest";
import { askWith, readSuggestion, suggestNewsTopics, wordsSuggestion } from "./news-suggest";
import type { AgentModel } from "../../../packages/agent/src/types";
import type { Env } from "./types";

// Failure modes: a new owner's sauce step is empty; the model's answer smuggles in a name, a link or
// a sentence; the same topic lands in both courses; no model leaves nothing at all.
describe("dishes from what you do and your mission (me3-6ptk.22)", () => {
  it("keeps plain topic words, four a course, none twice", () => {
    expect(readSuggestion({ work: ["Hairdressing", "salon business", "small business", "beauty industry", "barbering"], mine: ["personal finance", "Salon Business", "investing"] }))
      .toEqual({ work: ["hairdressing", "salon business", "small business", "beauty industry"], mine: ["personal finance", "investing"] });
    expect(readSuggestion({ work: ["https://x.com", "me@here.ie", "how to grow a salon business fast"], mine: [] })).toBeNull();
    expect(readSuggestion("nope")).toBeNull();
  });

  it("falls back to what they do when there is no model", async () => {
    expect(wordsSuggestion("Hairdresser")).toEqual({ work: ["hairdresser"], mine: [] });
    const none = async () => null;
    expect(await suggestNewsTopics({} as Env, "owner", { work: "Hairdresser", mission: "Financial freedom" }, none)).toEqual({ work: ["hairdresser"], mine: [] });
    const broken = async () => { throw new Error("down"); };
    expect(await suggestNewsTopics({} as Env, "owner", { work: "Hairdresser" }, broken)).toEqual({ work: ["hairdresser"], mine: [] });
    expect(await suggestNewsTopics({} as Env, "owner", {}, none)).toEqual({ work: [], mine: [] });
  });

  it("asks the model with only what you do, the mission and the snapshot", async () => {
    let sent = "";
    const model = { id: "fast", step: async (request: { messages: { content: string }[] }) => {
      sent = request.messages[1]!.content;
      return { text: "", toolCalls: [{ name: "core_news_suggest_topics", arguments: { work: ["hairdressing", "salon business"], mine: ["personal finance"] } }] };
    } } as unknown as AgentModel;
    expect(await askWith(model, { work: "Hairdresser", mission: "Financial freedom", ownerSnapshot: "Likes sea swimming." }, AbortSignal.timeout(1000)))
      .toEqual({ work: ["hairdressing", "salon business"], mine: ["personal finance"] });
    expect(JSON.parse(sent)).toEqual({ work: "Hairdresser", mission: "Financial freedom", ownerSnapshot: "Likes sea swimming." });
  });
});
