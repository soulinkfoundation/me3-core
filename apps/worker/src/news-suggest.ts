// Dishes for an empty sauce step (me3-6ptk.22). A new owner has no projects or saved interests yet,
// so setup asks here once the profile is saved: what they do becomes topics for their work, and
// their mission and what ME3 knows of them becomes topics just for them. The owner's own fast model
// does it; without one, what they do is the one work topic. Only topic words come back, and nothing
// leaves the install: Soup sees these only if the owner keeps them.
import type { AgentModel, AgentTool } from "../../../packages/agent/src/types";
import { JournalInputError } from "./journal";
import { cleanSoupTopic } from "./soup-client";
import { runWithFastModel } from "./soup-servings";
import { isRecord } from "./workspace-input";
import type { Env } from "./types";

export type NewsSuggestion = { work: string[]; mine: string[] };

/** Enough to fill a course without crowding it. */
const PER_LANE = 4;
const MAX_INPUT = 160;

const suggestTool: AgentTool = {
  name: "core_news_suggest_topics",
  description: "Suggest news topics for the owner's morning paper from what they do and their mission.",
  parameters: {
    type: "object",
    properties: {
      work: { type: "array", maxItems: PER_LANE, items: { type: "string" }, description: "Up to four topics for their work: the trade itself, its business side, the industry. One to three plain words each, as someone would search news." },
      mine: { type: "array", maxItems: PER_LANE, items: { type: "string" }, description: "Up to four topics just for them, from their mission and what you know of them. One to three plain words each." },
    },
    required: ["work", "mine"],
    additionalProperties: false,
  },
  effect: "read",
  approval: "none",
  async execute() { throw Error("News topic suggestions never execute."); },
};

const SUGGEST_PROMPT = `You suggest topics for a person's morning paper. You get what they do for work and, if they gave one, their mission, plus a snapshot of what their assistant knows of them.
Work topics: the trade in its news-searchable form (a hairdresser -> hairdressing), its business side (salon business, small business) and its industry. Topics just for them: what the mission is about in plain topic words (financial freedom -> personal finance, investing), and clear interests from the snapshot.
Each topic is one to three lowercase plain words, the kind a news search finds. No names of people, employers or projects, nothing private, nothing that only makes sense to them. Never repeat a topic across the two lists.`;

/** Plain topic words, at most four a lane, none twice. */
export function readSuggestion(value: unknown): NewsSuggestion | null {
  if (!isRecord(value)) return null;
  const seen = new Set<string>();
  const lane = (entry: unknown) => (Array.isArray(entry) ? entry : []).flatMap(item => {
    const topic = cleanSoupTopic(item);
    if (!topic || topic.split(" ").length > 3 || seen.has(topic)) return [];
    seen.add(topic);
    return [topic];
  }).slice(0, PER_LANE);
  const work = lane(value.work), mine = lane(value.mine);
  return work.length || mine.length ? { work, mine } : null;
}

/** Without a model: what they do, as they wrote it, if it works as a topic. */
export function wordsSuggestion(work: string | null): NewsSuggestion {
  const topic = cleanSoupTopic(work ?? "");
  return { work: topic ? [topic] : [], mine: [] };
}

function text(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new JournalInputError(`${label} must be a few words`);
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_INPUT) || null;
}

export async function suggestNewsTopics(
  env: Env, ownerId: string, input: unknown,
  ask: typeof askModel = askModel,
): Promise<NewsSuggestion> {
  const body = isRecord(input) ? input : {};
  const work = text(body.work, "work"), mission = text(body.mission, "mission");
  if (!work && !mission) return { work: [], mine: [] };
  return (await ask(env, ownerId, { work, mission }).catch(() => null)) ?? wordsSuggestion(work);
}

async function askModel(env: Env, ownerId: string, input: { work: string | null; mission: string | null }): Promise<NewsSuggestion | null> {
  return runWithFastModel(env, ownerId, "News topics", (model: AgentModel, ownerSnapshot: string, timeoutMs: number) =>
    askWith(model, { ...input, ownerSnapshot }, AbortSignal.timeout(Math.min(timeoutMs, 15_000))));
}

export async function askWith(model: AgentModel, input: { work: string | null; mission: string | null; ownerSnapshot: string }, signal: AbortSignal): Promise<NewsSuggestion | null> {
  const response = await model.step({
    messages: [
      { role: "system", content: SUGGEST_PROMPT },
      { role: "user", content: JSON.stringify({ work: input.work ?? undefined, mission: input.mission ?? undefined, ownerSnapshot: input.ownerSnapshot.slice(0, 4_000) }) },
    ],
    tools: [suggestTool],
    toolChoice: suggestTool.name,
    signal,
    onDelta: async () => {},
  });
  return readSuggestion(response.toolCalls.find(item => item.name === suggestTool.name)?.arguments);
}
