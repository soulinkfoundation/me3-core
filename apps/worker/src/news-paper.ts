// The daily paper (me3-6ptk.3). About thirty minutes before the owner's time a cron asks The
// Human Soup once for today's candidate stories (topic words and a region, nothing else), makes
// one small model call to pick the stories and write ME3's notes, lays them out as pages and
// stores the paper so it can be read all day. If the picks fail the owner still gets a front
// page on time; if Soup cannot be reached there is no paper at all rather than an empty one.
import type { AgentModel, AgentTool } from "../../../packages/agent/src/types";
import { addDaysToDateString, normalizeTimeZone } from "./calendar";
import { JournalInputError } from "./journal";
import { publicTrade } from "@me3-core/site-renderer";
import { moveSoupSetupsToNews } from "./news-migrate";
import { ownerMeJson } from "./news-place";
import { describeNewsSettings, newsIsSetUp, newsTopicLabel, settleOwnerTown } from "./news-settings";
import { countryFromTimezone, fetchWeather, type NewsWeather } from "./news-weather";
import { isCorePluginEnabled } from "./plugins";
import { getOwnerProfile } from "./sites";
import { SoupUnavailableError, soupMinutes, type NewsSkimmed, type NewsStory, type NewsToday, type SoupBowlItem, type SoupClient, type SoupMedium } from "./soup-client";
import { localInstant, localParts, runWithFastModel, soupClientFor } from "./soup-servings";
import { SOUP_PLUGIN_ID, getSoupTaste, parseSoupTaste, type NewsFeeling, type NewsPrefs, type SoupTaste } from "./soup-taste";
import { newsFixtureFor, newsFixtureGood, newsFixturePicks } from "./testing/news-today.fixture";
import { parseJsonRecord } from "./workspace-input";
import type { Env } from "./types";

// ── The stored paper ────────────────────────────────────────

export type PaperStory = {
  id: string;
  headline: string;
  summary: string;
  url: string;
  source: string;
  /** The publisher's own image URL. Never proxied or stored. */
  image?: string;
  publishedAt?: string;
  /** The topic it was picked for, as the owner wrote it ("Surfing"). */
  tag?: string;
  /** ME3's note: only where the story touches the owner's work, calendar or projects. */
  note?: string;
  /** A next step that opens chat with ME3; the paper itself never writes anything. */
  action?: { label: string; prompt: string };
  medium: SoupMedium;
  minutes?: number;
  embedUrl?: string;
  /** A listen's own audio file, played in the paper. Without it the listen opens at its source. */
  audioUrl?: string;
  /** Trusted accounts that shared it on X, shown as "Shared on X by @handle and N others". */
  sharedBy?: { count: number; handles: string[] };
  /** Which of the owner's feelings it serves, shown as a small tag. */
  feeling?: NewsFeeling;
  /** What's on: when it starts and where. Only then does the page print a date block. */
  event?: { startsAt: string; venue?: string; price?: string };
};
/** The pages a paper can have, the end page aside. */
export type NewsPageKind = "near" | "media" | "work" | "topics" | "front";
export type NewsPaperPages = {
  front: { lead: PaperStory; briefs: PaperStory[] };
  work: { topics: string[]; stories: PaperStory[] } | null;
  /** `more`: up to two further videos that play in place, after the one ME3 picked. */
  /** `listens`: the Listen strip, new episodes from voices the owner follows, after the one ME3 picked. */
  media: { video: PaperStory | null; listen: PaperStory | null; more?: PaperStory[]; listens?: PaperStory[] } | null;
  topics: { stories: PaperStory[] } | null;
  /** `more`: up to two more local stories after `local`. `whatsOn`: up to three things on in town. */
  near: { city: string | null; weather: NewsWeather | null; local: PaperStory | null; more?: PaperStory[]; whatsOn?: PaperStory[]; good: PaperStory | null } | null;
  /**
   * The pages in reading order, the end page aside (me3-6ptk.25). The owner's lead feeling picks page
   * one; the Picture House is always first or second and the big stories (front) come last unless
   * In the know leads. Missing on papers made before, which read in the old order.
   */
  order?: NewsPageKind[];
};
export type NewsRating = "fire" | "ok" | "sleepy";
export type NewsPaperCounts = { pages: number; stories: number; videos: number; minutes: number; considered: number };
/**
 * "What's in today's bowl": the paper's food label, and the real numbers the cooking screen ticks
 * through while the first paper is built (me3-6ptk.16). Counts only.
 */
export type NewsBowl = {
  /** Sources Soup looked at, or the distinct sources among today's candidates when Soup doesn't say. */
  sources: number;
  /** How many voices the owner follows went into the order. */
  voices: number;
  /** Pieces in the paper from voices the owner follows. */
  fromVoices: number;
  /** The base, first leading. */
  base: NewsFeeling[];
  bigStories: boolean;
  /** The owner's topics as they wrote them, work first. */
  sauce: string[];
  /** Stories in the paper picked for those topics (For your work and Just for you). */
  fromSauce: number;
  stories: number;
  episodes: number;
  videos: number;
  /** Stories in the paper per feeling, for the ones Soup tagged. */
  feelings: Partial<Record<NewsFeeling, number>>;
  /** What Soup skimmed off; null until Soup reports it (thehumansoup-lnf.40.20). */
  skimmed: { fearOutrage: number; sponsored: number; aiFiller: number; total: number } | null;
};
export type NewsPaper = {
  id: string;
  dateKey: string;
  /** The local time it was due, HH:MM. */
  time: string;
  deliverAt: string;
  readyAt: string;
  readAt: string | null;
  hiddenAt: string | null;
  rating: NewsRating | null;
  /** True when the picks failed and only the front page could be laid out. */
  frontOnly: boolean;
  pages: NewsPaperPages;
  counts: NewsPaperCounts;
  /** Missing on papers made before the bowl label. */
  bowl?: NewsBowl;
};

type PaperRow = {
  id: string; user_id: string; date_key: string; status: "pending" | "ready" | "failed"; paper_json: string; deliver_at: string;
  ready_at: string | null; attempts: number; claimed_at: number; read_at: string | null; hidden_at: string | null; rating: NewsRating | null;
};

/** Build this long before the owner's time, so the paper is ready when they look. */
export const NEWS_LEAD_MINUTES = 30;
/** A missed paper still builds within this window, then the morning has passed. */
export const NEWS_CATCH_UP_MINUTES = 180;
const STALE_CLAIM_MS = 5 * 60_000;
const FRESH_WINDOW_MS = 36 * 3_600_000;
const EXCLUDE_WINDOW_DAYS = 7;
const NOTE_MAX = 140;
const WORK_STORIES = 3;
const TOPIC_STORIES = 4;
const BRIEFS = 4;
/** Local stories on Near you: a lead and two more. */
const LOCAL_STORIES = 3;
const WHATS_ON = 3;
/** Videos after the one ME3 picked, each short enough for a morning. */
const MORE_VIDEOS = 2;
const MORE_VIDEO_MAX_SECONDS = 30 * 60;
/** Episodes from followed voices in the Listen strip, after ME3's pick. */
const LISTEN_STRIP = 3;
const BOWL_SAUCE = 8;

// ── Candidates ──────────────────────────────────────────────

export type NewsCandidates = {
  front: NewsStory[];
  work: Array<{ topic: string; stories: NewsStory[] }>;
  mine: Array<{ topic: string; stories: NewsStory[] }>;
  local: NewsStory[];
  whatsOn: NewsStory[];
  media: NewsStory[];
  considered: number;
  /** Ids of pieces from voices the owner follows. */
  followed?: string[];
};

/** Sorts Soup's answer into the paper's lanes and drops anything the owner wants less of. */
/** The topic name the paper gives to pieces from voices the owner follows. */
export const FOLLOWED_LANE = "from voices you follow";

export function toNewsCandidates(news: NewsToday, taste: Pick<SoupTaste, "workTopics" | "interests" | "lessOf">): NewsCandidates {
  const lessOf = taste.lessOf;
  const keep = (story: NewsStory) => !lessOf.length || !lessOf.some(topic => [story.headline, ...story.topics].join(" ").toLowerCase().includes(topic));
  const lane = (words: string[]) => words.flatMap(word => {
    const stories = (news.byTopic.find(entry => entry.topic === word)?.stories || []).filter(keep);
    return stories.length ? [{ topic: word, stories }] : [];
  });
  // Pieces from the voices the owner follows: reading joins their own topics, first in line;
  // episodes and videos go to the front of the media queue.
  const followed = (news.followed || []).filter(keep);
  const followedRead = followed.filter(story => story.medium === "read");
  const followedIds = new Set(followed.map(story => story.id));
  return {
    front: news.frontPage.filter(keep),
    work: lane(taste.workTopics.map(topic => topic.topic)),
    mine: [...(followedRead.length ? [{ topic: FOLLOWED_LANE, stories: followedRead }] : []), ...lane(taste.interests)],
    local: news.local.filter(keep),
    whatsOn: (news.whatsOn || []).filter(keep),
    media: [...followed.filter(story => story.medium !== "read"), ...news.media.filter(story => keep(story) && !followedIds.has(story.id))],
    considered: news.meta.considered,
    followed: [...followedIds],
  };
}

function bowlToStory(row: SoupBowlItem): NewsStory {
  const medium: SoupMedium = row.item.kind === "audio" ? "listen" : row.item.kind === "video" ? "watch" : "read";
  return {
    id: row.item.id, headline: row.headline || row.item.title, summary: (row.card.summary || "").slice(0, 500), url: row.item.url,
    sources: [{ name: row.item.creator?.name || row.soup.title || "The Human Soup", url: row.item.creator?.url || row.item.url }],
    topics: row.card.topics || [], medium,
    ...(row.item.thumbnailUrl && /^https:\/\//i.test(row.item.thumbnailUrl) ? { image: { url: row.item.thumbnailUrl } } : {}),
    ...(row.item.publishedAt ? { publishedAt: row.item.publishedAt } : {}),
    ...(row.item.durationSeconds ? { durationSeconds: row.item.durationSeconds } : {}),
    ...(row.item.embedUrl ? { embedUrl: row.item.embedUrl } : {}),
  };
}

/**
 * Where Soup has no news API yet, the paper is made from its existing search: fresh headlines per
 * topic word. There is no general front page or local news in that case, so the lead comes from
 * the owner's work topics.
 */
export async function newsFromSearch(client: SoupClient, topics: string[], options: { exclude: string[]; since: string }): Promise<NewsToday> {
  const results = await Promise.allSettled(topics.map(q => client.find({ q, style: "headlines", limit: 5, since: options.since, exclude: options.exclude })));
  if (results.length && results.every(result => result.status === "rejected")) throw (results[0] as PromiseRejectedResult).reason;
  const seen = new Set<string>();
  const media: NewsStory[] = [];
  const byTopic = topics.map((topic, index) => {
    const result = results[index];
    const stories: NewsStory[] = [];
    for (const row of result.status === "fulfilled" ? result.value.items : []) {
      if (seen.has(row.item.id)) continue;
      seen.add(row.item.id);
      const story = bowlToStory(row);
      (story.medium === "read" ? stories : media).push(story);
    }
    return { topic, stories };
  });
  return { contractVersion: null, frontPage: [], byTopic, local: [], whatsOn: [], media, meta: { considered: seen.size, grouped: false } };
}

async function gatherNews(env: Env, client: SoupClient, taste: SoupTaste, prefs: NewsPrefs, exclude: string[], now: Date, timezone: string | null): Promise<NewsToday> {
  const topics = [...taste.workTopics.map(topic => topic.topic), ...taste.interests].slice(0, 12);
  // Soup requires a country. `since` is left to Soup: its own windows keep a week of videos and
  // podcasts and top a quiet topic up from the last three days, which a fixed cut-off would lose.
  const request = {
    topics, country: prefs.country || countryFromTimezone(timezone), city: prefs.city, exclude,
    base: prefs.base, ...(prefs.bigStories === false ? { bigStories: false } : {}),
    ...(prefs.follows.length ? { follows: prefs.follows.map(follow => follow.id) } : {}),
  };
  if (env.ME3_SOUP_NEWS_FIXTURE) return newsFixtureFor(request);
  try { return await client.newsToday(request, AbortSignal.timeout(12_000)); }
  catch (error) {
    // 404 or 405: this Soup deployment has no news API yet. Anything else is Soup being unreachable.
    if (!(error instanceof SoupUnavailableError) || (error.status !== 404 && error.status !== 405)) throw error;
    return newsFromSearch(client, topics, { exclude, since: new Date(now.getTime() - FRESH_WINDOW_MS).toISOString() });
  }
}

// ── Picks: one small model call ─────────────────────────────

export type PaperPicks = {
  lead?: { id: string; note?: string };
  briefs?: string[];
  work?: Array<{ id: string; note?: string; action?: { label: string; prompt: string } }>;
  video?: { id: string; note?: string };
  listen?: { id: string };
  topics?: string[];
  local?: string[];
};

const idNote = { type: "object", properties: { id: { type: "string" }, note: { type: "string", description: `Only when the story touches the owner's work, calendar or projects: one plain sentence of at most ${NOTE_MAX} characters. Leave out otherwise.` } }, required: ["id"], additionalProperties: false } as const;
const layoutTool: AgentTool = {
  name: "core_news_layout",
  description: "Choose the stories for each page of the owner's morning paper and write a note only where one is earned.",
  parameters: {
    type: "object",
    properties: {
      lead: idNote,
      briefs: { type: "array", maxItems: BRIEFS, items: { type: "string" }, description: "Four more front-page stories, by id." },
      work: {
        type: "array", maxItems: WORK_STORIES,
        items: { type: "object", properties: { ...idNote.properties, actionLabel: { type: "string", description: "Optional next step in two to four words, e.g. Add a task, Draft the consent line." }, actionPrompt: { type: "string", description: "What the owner would say to ME3 to do that step, one sentence." } }, required: ["id"], additionalProperties: false },
      },
      video: idNote,
      listen: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
      topics: { type: "array", maxItems: TOPIC_STORIES, items: { type: "string" }, description: "Stories for the owner's own topics, by id: one from each topic before a second from any, two per topic at most." },
      local: { type: "array", maxItems: LOCAL_STORIES, items: { type: "string" }, description: "Up to three stories from the owner's town, by id, the one that matters most first." },
    },
    required: ["lead"],
    additionalProperties: false,
  },
  effect: "read",
  approval: "none",
  async execute() { throw Error("News layout never executes."); },
};

const LAYOUT_PROMPT = [
  "You lay out the morning paper for the owner of a personal assistant called ME3.",
  "You are given today's candidate stories in sections (front, work, mine, local, media), the owner's topics, their coming week (calendar and open tasks) and the owner snapshot (mission, goals, projects, memories).",
  "Pick by id only, each story once: a front-page lead and four more front-page stories that matter most today; up to three work stories; one video and one thing to listen to from media; up to four stories for the owner's own topics, one from each topic before a second from any; up to three local stories.",
  "Different outlets often report the same event: pick it once and never place two stories about the same event.",
  "The paper is calm and constructive by design. Give the real news that matters, in proportion, but leave out what only frightens or enrages: crime of the day, freak deaths, celebrity misfortune, culture-war rows. Prefer stories that explain, show progress or help the owner act. A story under a topic must really be about that topic, not share a word with it. Weigh the owner's life situation and mission from the snapshot when choosing.",
  "Most stories get no note. A note that only says the story matches one of the owner's topics or interests is not a note: leave it out. Write a note only when a story clearly touches something specific in the snapshot, calendar or tasks (a named project, a trip, a session, a blocked task), and say what it changes for the owner in one plain sentence. Never invent facts that are not given. No emoji, no hype, no advice about feelings or health, and never mention the Wheel of Life, scores or areas.",
  "A work story may carry one next step (actionLabel and actionPrompt) when there is an obvious thing to do; most have none.",
  "The owner chose how they would like to feel after reading (base, first one leads): hopeful means progress, solutions and good people; motivated means ideas for their work and goals; know means the big stories told straight, explainers before live blogs; connected means their town, community and what's on. Lead with a story that serves the first feeling and lean the rest of the picks towards both. When bigStories is false, leave out national news unless it is widely covered and changes the owner's day.",
  "If the owner found yesterday's paper dull, vary the mix of topics and sources.",
  "Call core_news_layout exactly once with no prose.",
].join(" ");

/** A note has to say something about the owner's own work or week; "relevant to your interests" says nothing. */
const EMPTY_NOTE = /^(?:relevant|related|relates|this (?:is|relates|matches|aligns)|matches|aligns|connected)\b|\byour (?:\w+ )*(?:interests?|topics?)\b/i;
function cleanNote(value: unknown): string | undefined {
  const note = typeof value === "string" ? value.replace(/\s+/g, " ").replace(/^ME3\s*[·:-]\s*/i, "").trim() : "";
  return note && note.length <= NOTE_MAX && !/wheel of life/i.test(note) && !EMPTY_NOTE.test(note) ? note : undefined;
}

/** Keeps only what the model was allowed to say: real ids, short notes, short actions. */
export function readPaperPicks(value: unknown, candidateIds: Iterable<string>): PaperPicks | null {
  if (!value || typeof value !== "object") return null;
  const allowed = new Set(candidateIds);
  const raw = value as Record<string, unknown>;
  const id = (entry: unknown) => { const found = entry && typeof entry === "object" ? (entry as { id?: unknown }).id : entry; return typeof found === "string" && allowed.has(found) ? found : null; };
  const one = (entry: unknown) => { const found = id(entry); if (!found) return undefined; const note = cleanNote((entry as { note?: unknown }).note); return { id: found, ...(note ? { note } : {}) }; };
  const ids = (entry: unknown, max: number) => (Array.isArray(entry) ? entry : []).map(id).filter((found): found is string => !!found).slice(0, max);
  const picks: PaperPicks = {};
  const lead = one(raw.lead); if (lead) picks.lead = lead;
  picks.briefs = ids(raw.briefs, BRIEFS);
  picks.work = (Array.isArray(raw.work) ? raw.work : []).flatMap(entry => {
    const pick = one(entry);
    if (!pick) return [];
    const { actionLabel, actionPrompt } = entry as Record<string, unknown>;
    const label = typeof actionLabel === "string" ? actionLabel.replace(/\s+/g, " ").trim() : "";
    const prompt = typeof actionPrompt === "string" ? actionPrompt.replace(/\s+/g, " ").trim() : "";
    // A next step only stands on a story with a real note: without one there is no reason for it.
    return [{ ...pick, ...(pick.note && label && label.length <= 32 && prompt && prompt.length <= 240 ? { action: { label, prompt } } : {}) }];
  }).slice(0, WORK_STORIES);
  const video = one(raw.video); if (video) picks.video = video;
  const listen = id(raw.listen); if (listen) picks.listen = { id: listen };
  picks.topics = ids(raw.topics, TOPIC_STORIES);
  // Older answers name one local story as an object.
  picks.local = Array.isArray(raw.local) ? ids(raw.local, LOCAL_STORIES) : [id(raw.local)].filter((found): found is string => !!found);
  return picks.lead || picks.work.length || picks.briefs.length ? picks : null;
}

export type NewsWeek = { calendar: string[]; tasks: string[] };

export async function writeNewsPicks(
  model: AgentModel,
  input: { candidates: NewsCandidates; taste: Pick<SoupTaste, "workTopics" | "interests" | "lessOf">; ownerSnapshot: string; week: NewsWeek; date: string; city: string | null; lastRating: NewsRating | null; base?: NewsFeeling[]; bigStories?: boolean; occupation?: string | null },
  signal: AbortSignal,
): Promise<PaperPicks | null> {
  const brief = (story: NewsStory) => ({ id: story.id, headline: story.headline, summary: story.summary.slice(0, 220), source: story.sources[0]?.name, ...(story.medium !== "read" ? { medium: story.medium, minutes: soupMinutes(story) } : {}) });
  const lane = (entries: NewsCandidates["work"]) => entries.map(entry => ({ topic: entry.topic, stories: entry.stories.slice(0, 4).map(brief) }));
  const response = await model.step({
    messages: [
      { role: "system", content: LAYOUT_PROMPT },
      { role: "user", content: JSON.stringify({
        today: input.date,
        city: input.city,
        base: input.base?.length ? input.base : undefined,
        bigStories: input.bigStories === false ? false : undefined,
        ownerWork: input.occupation || undefined,
        topics: { work: input.taste.workTopics.map(topic => topic.topic), mine: input.taste.interests, lessOf: input.taste.lessOf },
        yesterday: input.lastRating === "sleepy" ? "The owner found yesterday's paper dull." : input.lastRating === "fire" ? "The owner loved yesterday's paper." : undefined,
        candidates: { front: input.candidates.front.slice(0, 10).map(brief), work: lane(input.candidates.work), mine: lane(input.candidates.mine), local: input.candidates.local.slice(0, 8).map(brief), media: input.candidates.media.slice(0, 8).map(brief) },
        comingWeek: input.week,
        ownerSnapshot: input.ownerSnapshot.slice(0, 6_000),
      }) },
    ],
    tools: [layoutTool],
    toolChoice: layoutTool.name,
    signal,
    onDelta: async () => {},
  });
  const call = response.toolCalls.find(item => item.name === layoutTool.name);
  const picks = readPaperPicks(call?.arguments, allCandidateIds(input.candidates));
  if (!picks) console.warn("News picks: the model returned nothing usable", JSON.stringify(call?.arguments ?? response.text ?? null).slice(0, 400));
  return picks;
}

function allCandidateIds(candidates: NewsCandidates): string[] {
  return [...candidates.front, ...candidates.work.flatMap(entry => entry.stories), ...candidates.mine.flatMap(entry => entry.stories), ...candidates.local, ...candidates.media].map(story => story.id);
}

// ── Layout ──────────────────────────────────────────────────

const words = (headline: string) => new Set(headline.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(word => word.length > 3).map(word => word.replace(/s$/, "")));
/** Two outlets on one event share most of their headline words. Soup groups these later; until then ME3 does. */
export function sameEvent(a: string, b: string): boolean {
  const left = words(a), right = words(b);
  if (left.size < 3 || right.size < 3) return false;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared) >= 0.5;
}

/** A note that mostly repeats the story's own words adds nothing, so it is not printed. */
export function noteAddsSomething(note: string, story: Pick<NewsStory, "headline" | "summary">): boolean {
  const said = [...words(note)];
  if (said.length < 3) return true;
  const printed = words(`${story.headline} ${story.summary}`);
  return said.filter(word => printed.has(word)).length / said.length < 0.6;
}

/**
 * Feed summaries often repeat the headline behind a label ("Release: …") and end in a tag list.
 * Neither is the story, so neither is printed.
 */
export function cleanSummary(summary: string, headline: string): string {
  let text = summary.replace(/\s*\bTags?:\s[^\n]*$/i, "").trim();
  const head = headline.trim();
  const lead = text.match(/^(?:[\p{L} ]{1,24}:\s*)?/u)?.[0] || "";
  if (head && text.slice(lead.length).toLowerCase().startsWith(head.toLowerCase())) text = text.slice(lead.length + head.length).replace(/^[\s:.,–—-]+/, "");
  return text;
}

function toPaperStory(story: NewsStory, given: { tag?: string; note?: string; action?: PaperStory["action"] } = {}): PaperStory {
  const minutes = soupMinutes(story);
  const note = given.note && noteAddsSomething(given.note, story) ? given.note : undefined;
  // A next step only stands beside a real note.
  const extra = { tag: given.tag, note, action: note ? given.action : undefined };
  return {
    id: story.id, headline: story.headline, summary: cleanSummary(story.summary, story.headline), url: story.url, source: story.sources[0]?.name || "", medium: story.medium,
    ...(story.image ? { image: story.image.url } : {}), ...(story.publishedAt ? { publishedAt: story.publishedAt } : {}),
    ...(extra.tag ? { tag: extra.tag } : {}), ...(extra.note ? { note: extra.note } : {}), ...(extra.action ? { action: extra.action } : {}),
    ...(minutes ? { minutes } : {}), ...(story.embedUrl ? { embedUrl: story.embedUrl } : {}),
    ...(story.audioUrl ? { audioUrl: story.audioUrl } : {}), ...(story.sharedBy ? { sharedBy: story.sharedBy } : {}),
    ...(story.feeling ? { feeling: story.feeling } : {}), ...(story.event ? { event: story.event } : {}),
  };
}

/** One story from each topic in turn, so no topic gets a second before every topic had a first. */
function roundRobin(entries: Array<{ topic: string; stories: NewsStory[] }>): Array<{ topic: string; story: NewsStory }> {
  const out: Array<{ topic: string; story: NewsStory }> = [];
  const longest = Math.max(0, ...entries.map(entry => entry.stories.length));
  for (let rank = 0; rank < longest; rank++) for (const entry of entries) if (entry.stories[rank]) out.push({ topic: entry.topic, story: entry.stories[rank] });
  return out;
}

export type LayoutExtras = { labels: Record<string, string>; city: string | null; weather: NewsWeather | null; good: NewsStory | null; base?: NewsFeeling[] };

const LEAD_PAGE: Record<NewsFeeling, NewsPageKind> = { connected: "near", hopeful: "media", motivated: "work", know: "front" };
/**
 * Reading order (me3-6ptk.25): the lead feeling picks page one, then the Picture House, Near you,
 * work and topics, with the big stories last. Only pages the paper has.
 */
export function newsPageOrder(pages: Omit<NewsPaperPages, "order">, base: NewsFeeling[] = []): NewsPageKind[] {
  const first = base[0] ? LEAD_PAGE[base[0]] : "media";
  const has = (kind: NewsPageKind) => kind === "front" || Boolean(pages[kind]);
  return [first, ...(["media", "near", "work", "topics", "front"] as const).filter(kind => kind !== first)].filter(has);
}

/**
 * Turns candidates and the model's picks into pages. Picks that are missing, repeated or about an
 * event already placed are replaced from Soup's own order. With no picks at all (the model
 * failed) only the front page is laid out. Returns null when there is nothing to lead with.
 */
export function layoutPaper(candidates: NewsCandidates, picks: PaperPicks | null, extras: LayoutExtras): { pages: NewsPaperPages; frontOnly: boolean } | null {
  const placed: NewsStory[] = [];
  const free = (story: NewsStory) => !placed.some(other => other.id === story.id || sameEvent(other.headline, story.headline));
  const take = (pool: NewsStory[], wanted?: string | null): NewsStory | null => {
    const story = (wanted ? pool.find(item => item.id === wanted && free(item)) : undefined) || pool.find(free) || null;
    if (story) placed.push(story);
    return story;
  };
  const work = roundRobin(candidates.work);
  const mine = roundRobin(candidates.mine);
  const readable = (entries: Array<{ story: NewsStory }>) => entries.map(entry => entry.story).filter(story => story.medium === "read");
  const frontPool = candidates.front.length ? candidates.front : [...readable(work), ...readable(mine)];

  const lead = take(frontPool, picks?.lead?.id);
  if (!lead) return null;
  const briefs: PaperStory[] = [];
  for (let index = 0; index < BRIEFS; index++) { const story = take(frontPool, picks?.briefs?.[index]); if (story) briefs.push(toPaperStory(story)); }
  const front = { lead: toPaperStory(lead, { note: picks?.lead?.id === lead.id ? picks.lead.note : undefined }), briefs };
  if (!picks) return { pages: { front, work: null, media: null, topics: null, near: null, order: ["front"] }, frontOnly: true };

  const label = (topic: string) => newsTopicLabel(topic, extras.labels);
  const workPool = readable(work);
  const workStories: PaperStory[] = [];
  for (let index = 0; index < WORK_STORIES; index++) {
    const pick = picks.work?.[index];
    const story = take(workPool, pick?.id);
    if (story) workStories.push(toPaperStory(story, pick && pick.id === story.id ? { note: pick.note, action: pick.action } : {}));
  }

  const watch = candidates.media.filter(story => story.medium === "watch");
  const listenPool = candidates.media.filter(story => story.medium === "listen");
  const video = take(watch, picks.video?.id);
  // A listen that plays in the paper comes before one that only opens a web page.
  const listen = take(listenPool.filter(story => story.audioUrl), picks.listen?.id) || take(listenPool, picks.listen?.id);
  // More to watch: short videos that play in place, in Soup's order.
  const moreVideos: NewsStory[] = [];
  // Ones that play in place come first; a short one that only opens at its source still beats none.
  const short = watch.filter(story => !story.durationSeconds || story.durationSeconds <= MORE_VIDEO_MAX_SECONDS);
  const playable = short.filter(story => story.embedUrl);
  while (video && moreVideos.length < MORE_VIDEOS) { const next = take(playable) || take(short); if (!next) break; moreVideos.push(next); }
  // The Listen strip: new episodes from voices the owner follows, ones that play here first.
  const followedSet = new Set(candidates.followed || []);
  const followedListens = listenPool.filter(story => followedSet.has(story.id));
  const listens: NewsStory[] = [];
  while (listens.length < LISTEN_STRIP) { const next = take(followedListens.filter(story => story.audioUrl)) || take(followedListens); if (!next) break; listens.push(next); }

  const minePool = readable(mine);
  const topicOf = new Map(mine.map(entry => [entry.story.id, entry.topic]));
  const topicStories: PaperStory[] = [];
  const usedTopics = new Set<string>();
  for (let index = 0; index < TOPIC_STORIES; index++) {
    // A second story from a new topic before a second from the same one.
    const story = take(minePool.filter(item => !usedTopics.has(topicOf.get(item.id)!)), picks.topics?.[index]) || take(minePool, picks.topics?.[index]);
    if (!story) continue;
    usedTopics.add(topicOf.get(story.id)!);
    topicStories.push(toPaperStory(story, { tag: label(topicOf.get(story.id)!) }));
  }

  const locals: NewsStory[] = [];
  for (let index = 0; index < LOCAL_STORIES; index++) { const story = take(candidates.local, picks.local?.[index]); if (story) locals.push(story); }
  const whatsOn: NewsStory[] = [];
  // What's on in date order when Soup gives dates, else in Soup's order.
  const startOf = (story: NewsStory) => story.event ? Date.parse(story.event.startsAt) : Number.MAX_SAFE_INTEGER;
  const onPool = [...candidates.whatsOn].sort((a, b) => startOf(a) - startOf(b));
  while (whatsOn.length < WHATS_ON) { const story = take(onPool); if (!story) break; whatsOn.push(story); }
  // One good thing from the owner's own town first: a hopeful or community story still unplaced.
  const goodHere = candidates.local.find(story => free(story) && (story.feeling === "hopeful" || story.feeling === "connected"));
  const good = goodHere || (extras.good && free(extras.good) ? extras.good : null);
  if (good) placed.push(good);
  const [local, ...moreLocal] = locals;
  const near = local || good || whatsOn.length || extras.weather ? {
    city: extras.city, weather: extras.weather, local: local ? toPaperStory(local) : null,
    ...(moreLocal.length ? { more: moreLocal.map(story => toPaperStory(story)) } : {}),
    ...(whatsOn.length ? { whatsOn: whatsOn.map(story => toPaperStory(story)) } : {}),
    good: good ? toPaperStory(good) : null,
  } : null;

  const sections = {
    front,
    work: workStories.length ? { topics: candidates.work.map(entry => label(entry.topic)), stories: workStories } : null,
    media: video || listen || listens.length ? {
      video: video ? toPaperStory(video, { note: picks.video?.id === video.id ? picks.video.note : undefined }) : null, listen: listen ? toPaperStory(listen) : null,
      ...(moreVideos.length ? { more: moreVideos.map(story => toPaperStory(story)) } : {}), ...(listens.length ? { listens: listens.map(story => toPaperStory(story)) } : {}),
    } : null,
    topics: topicStories.length ? { stories: topicStories } : null,
    near,
  };
  return { frontOnly: false, pages: { ...sections, order: newsPageOrder(sections, extras.base) } };
}

export function countPaper(pages: NewsPaperPages, considered: number): NewsPaperCounts {
  const stories = 1 + pages.front.briefs.length + (pages.work?.stories.length || 0) + (pages.topics?.stories.length || 0) + (pages.near?.local ? 1 : 0) + (pages.near?.more?.length || 0) + (pages.near?.whatsOn?.length || 0) + (pages.near?.good ? 1 : 0);
  const sections = 1 + [pages.work, pages.media, pages.topics, pages.near].filter(Boolean).length;
  // Every paper ends with its own last page.
  return { pages: sections + 1, stories, videos: (pages.media?.video ? 1 : 0) + (pages.media?.more?.length || 0), minutes: Math.max(1, Math.round(stories * 0.6 + (pages.media ? 1 : 0))), considered };
}

/** Every piece printed in the paper, once each. */
export function paperPieces(pages: NewsPaperPages): PaperStory[] {
  const all = [pages.front.lead, ...pages.front.briefs, ...(pages.work?.stories || []), pages.media?.video, pages.media?.listen, ...(pages.media?.more || []), ...(pages.media?.listens || []), ...(pages.topics?.stories || []), pages.near?.local, ...(pages.near?.more || []), ...(pages.near?.whatsOn || []), pages.near?.good];
  const seen = new Set<string>();
  return all.filter((story): story is PaperStory => !!story && !seen.has(story.id) && !!seen.add(story.id));
}

/** The food label for a laid-out paper: what went in, what came out, and what Soup skimmed off. */
export function bowlFor(pages: NewsPaperPages, candidates: NewsCandidates, input: { skimmed: NewsSkimmed | null | undefined; prefs: Pick<NewsPrefs, "base" | "bigStories" | "follows" | "labels">; sauce: string[] }): NewsBowl {
  const pieces = paperPieces(pages);
  const gathered = [...candidates.front, ...candidates.work.flatMap(entry => entry.stories), ...candidates.mine.flatMap(entry => entry.stories), ...candidates.local, ...candidates.whatsOn, ...candidates.media];
  const sourceNames = new Set(gathered.map(story => story.sources[0]?.name?.toLowerCase()).filter(Boolean));
  const followed = new Set(candidates.followed || []);
  const feelings: Partial<Record<NewsFeeling, number>> = {};
  for (const piece of pieces) if (piece.feeling) feelings[piece.feeling] = (feelings[piece.feeling] || 0) + 1;
  const skimmed = input.skimmed ? { fearOutrage: input.skimmed.fearOutrage, sponsored: input.skimmed.sponsored, aiFiller: input.skimmed.aiFiller, total: input.skimmed.fearOutrage + input.skimmed.sponsored + input.skimmed.aiFiller } : null;
  const sauce = [...new Set(input.sauce.map(topic => newsTopicLabel(topic, input.prefs.labels)))].slice(0, BOWL_SAUCE);
  return {
    sources: input.skimmed?.sourcesLookedAt || sourceNames.size,
    voices: input.prefs.follows.length,
    fromVoices: pieces.filter(piece => followed.has(piece.id)).length,
    base: [...input.prefs.base],
    bigStories: input.prefs.bigStories !== false,
    sauce,
    fromSauce: (pages.work?.stories.length || 0) + (pages.topics?.stories || []).filter(story => !followed.has(story.id)).length,
    stories: pieces.filter(piece => piece.medium === "read").length,
    episodes: pieces.filter(piece => piece.medium === "listen").length,
    videos: pieces.filter(piece => piece.medium === "watch").length,
    feelings,
    skimmed,
  };
}

// ── When ────────────────────────────────────────────────────

/** The owner's time today in minutes after local midnight. A paper saved before the weekend hour was dropped reads as zero. */
export function newsDueMinutes(prefs: Pick<NewsPrefs, "time" | "weekendOffsetMinutes">, weekday: number): number {
  const [hour, minute] = prefs.time.split(":").map(Number);
  const weekend = weekday === 0 || weekday === 6;
  return Math.min(23 * 60 + 45, hour * 60 + minute + (weekend ? prefs.weekendOffsetMinutes : 0));
}

export const clockTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** In the build window: from thirty minutes before the owner's time until the catch-up closes. */
export function newsBuildDue(prefs: Pick<NewsPrefs, "time" | "weekendOffsetMinutes" | "paused" | "setUpAt">, local: { minutes: number; weekday: number }): boolean {
  if (!prefs.setUpAt || prefs.paused) return false;
  const due = newsDueMinutes(prefs, local.weekday);
  return local.minutes >= due - NEWS_LEAD_MINUTES && local.minutes < due + NEWS_CATCH_UP_MINUTES;
}

/** A tick builds when there is no paper yet, the last attempt failed, or a claim went stale mid-build. */
export function shouldBuildPaper(existing: { status: string; claimed_at: number } | null, nowMs: number): boolean {
  if (!existing) return true;
  if (existing.status === "failed") return true;
  return existing.status === "pending" && existing.claimed_at < nowMs - STALE_CLAIM_MS;
}

// ── Composing ───────────────────────────────────────────────

function serialize(row: PaperRow, time: string): NewsPaper | null {
  if (row.status !== "ready") return null;
  const saved = parseJsonRecord(row.paper_json) as { pages?: NewsPaperPages; counts?: NewsPaperCounts; bowl?: NewsBowl; frontOnly?: boolean; time?: string };
  if (!saved.pages?.front?.lead || !saved.counts) return null;
  return { id: row.id, dateKey: row.date_key, time: saved.time || time, deliverAt: row.deliver_at, readyAt: row.ready_at || row.deliver_at, readAt: row.read_at, hiddenAt: row.hidden_at, rating: row.rating, frontOnly: saved.frontOnly === true, pages: saved.pages, counts: saved.counts, ...(saved.bowl ? { bowl: saved.bowl } : {}) };
}

async function claimPaper(env: Env, ownerId: string, dateKey: string, deliverAt: Date, now: Date, force: boolean): Promise<string | null> {
  const result = await env.DB.prepare(`INSERT INTO news_papers (id, user_id, date_key, status, paper_json, deliver_at, attempts, claimed_at, created_at, updated_at)
    VALUES (?, ?, ?, 'pending', '{}', ?, 1, ?, ?, ?)
    ON CONFLICT(user_id, date_key) DO UPDATE SET status = 'pending', attempts = news_papers.attempts + 1, claimed_at = excluded.claimed_at, updated_at = excluded.updated_at
    WHERE ? = 1 OR news_papers.status = 'failed' OR (news_papers.status = 'pending' AND news_papers.claimed_at < ?)`)
    .bind(crypto.randomUUID(), ownerId, dateKey, deliverAt.toISOString(), now.getTime(), now.toISOString(), now.toISOString(), force ? 1 : 0, now.getTime() - STALE_CLAIM_MS).run();
  if (!result.meta?.changes) return null;
  const row = await env.DB.prepare("SELECT id FROM news_papers WHERE user_id = ? AND date_key = ?").bind(ownerId, dateKey).first<{ id: string }>();
  return row?.id ?? null;
}

async function shownStoryIds(env: Env, ownerId: string, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - EXCLUDE_WINDOW_DAYS * 86_400_000).toISOString();
  const rows = await env.DB.prepare("SELECT paper_json FROM news_papers WHERE user_id = ? AND status = 'ready' AND created_at >= ? ORDER BY created_at DESC LIMIT 10").bind(ownerId, since).all<{ paper_json: string }>();
  const ids = new Set<string>();
  for (const row of rows.results || []) {
    const pages = (parseJsonRecord(row.paper_json) as { pages?: NewsPaperPages }).pages;
    if (!pages?.front?.lead) continue;
    for (const story of paperPieces(pages)) ids.add(story.id);
  }
  return [...ids];
}

/** The owner's coming week in plain titles, for ME3's notes. It goes to the model, never to Soup. */
async function loadWeek(env: Env, ownerId: string, now: Date): Promise<NewsWeek> {
  const until = new Date(now.getTime() + 7 * 86_400_000).toISOString();
  const [events, tasks] = await Promise.all([
    env.DB.prepare("SELECT title, starts_at, location FROM user_calendar_events WHERE user_id = ? AND kind = 'event' AND recurrence_rule IS NULL AND starts_at >= ? AND starts_at < ? ORDER BY starts_at ASC LIMIT 20").bind(ownerId, now.toISOString(), until).all<{ title: string; starts_at: string; location: string | null }>().catch(() => ({ results: [] })),
    env.DB.prepare("SELECT title FROM mission_tasks WHERE user_id = ? AND archived_at IS NULL AND status NOT IN ('done', 'cancelled') ORDER BY priority ASC, updated_at DESC LIMIT 20").bind(ownerId).all<{ title: string }>().catch(() => ({ results: [] })),
  ]);
  return {
    calendar: (events.results || []).map(event => `${event.starts_at.slice(0, 16)} ${event.title}${event.location ? ` (${event.location})` : ""}`.slice(0, 160)),
    tasks: (tasks.results || []).map(task => task.title.slice(0, 120)),
  };
}

/** One wholesome thing for the Near you page, from Soup's existing search. Best effort. */
async function findGoodThing(client: SoupClient, exclude: string[]): Promise<NewsStory | null> {
  try {
    const result = await client.find({ q: "kindness community", limit: 4, mode: "fresh", exclude }, AbortSignal.timeout(8_000));
    const row = result.items.find(item => item.item.kind === "article" || item.item.kind === "note") || result.items[0];
    return row ? bowlToStory(row) : null;
  } catch { return null; }
}

export type ComposeOptions = { dateKey: string; time: string; deliverAt: Date; now?: Date; force?: boolean };

/**
 * Builds today's paper end to end and stores it. Returns the ready paper, or null when another
 * run holds the claim or there was nothing to print (the row is then marked failed and the next
 * tick tries again).
 */
export async function composeNewsPaper(env: Env, ownerId: string, options: ComposeOptions): Promise<NewsPaper | null> {
  const now = options.now || new Date();
  const id = await claimPaper(env, ownerId, options.dateKey, options.deliverAt, now, options.force === true);
  if (!id) return null;
  const fail = async (reason: unknown) => {
    console.warn("News paper failed", { ownerId, dateKey: options.dateKey, error: reason instanceof Error ? reason.message : reason });
    await env.DB.prepare("UPDATE news_papers SET status = 'failed', updated_at = ? WHERE id = ? AND user_id = ?").bind(now.toISOString(), id, ownerId).run();
    return null;
  };
  try {
    await settleOwnerTown(env, ownerId).catch(() => undefined);
    const { taste } = await getSoupTaste(env, ownerId);
    const prefs = taste.news;
    if (!prefs) return fail("News is not set up");
    const client = soupClientFor(env);
    const exclude = await shownStoryIds(env, ownerId, now);
    // The site's trade first, as setup shows it; News's own copy for an owner without a site.
    const meJson = await ownerMeJson(env, ownerId);
    const occupation = (meJson && publicTrade(meJson)) || prefs.occupation;
    const owner = await getOwnerProfile(env, ownerId);
    const news = await gatherNews(env, client, taste, prefs, exclude, now, owner?.timezone ?? null);
    const candidates = toNewsCandidates(news, taste);
    if (!allCandidateIds(candidates).length) return fail("Soup had no stories");
    const [modelPicks, weather, good] = await Promise.all([
      loadWeek(env, ownerId, now).then(week => runWithFastModel(env, ownerId, "News picks", (model, ownerSnapshot, timeoutMs) =>
        writeNewsPicks(model, { candidates, taste, ownerSnapshot, week, date: options.dateKey, city: prefs.city, lastRating: prefs.lastRating, base: prefs.base, bigStories: prefs.bigStories, occupation }, AbortSignal.timeout(timeoutMs)))),
      prefs.lat !== null && prefs.lon !== null ? fetchWeather({ lat: prefs.lat, lon: prefs.lon }) : Promise.resolve(null),
      env.ME3_SOUP_NEWS_FIXTURE ? Promise.resolve(newsFixtureGood({ city: prefs.city })) : findGoodThing(client, exclude),
    ]);
    // Local development on the fixture has no model to ask, so the fixture brings the mockup's picks.
    const picks = modelPicks ?? (env.ME3_SOUP_NEWS_FIXTURE && news.frontPage.length ? readPaperPicks(newsFixturePicks(news, { city: prefs.city }), allCandidateIds(candidates)) : null);
    const laidOut = layoutPaper(candidates, picks, { labels: prefs.labels, city: prefs.city, weather, good, base: prefs.base });
    if (!laidOut) return fail("Nothing to lead with");
    const counts = countPaper(laidOut.pages, candidates.considered);
    const bowl = bowlFor(laidOut.pages, candidates, { skimmed: news.skimmed, prefs, sauce: [...taste.workTopics.map(topic => topic.topic), ...taste.interests] });
    await env.DB.prepare("UPDATE news_papers SET status = 'ready', paper_json = ?, ready_at = ?, read_at = NULL, hidden_at = NULL, rating = NULL, updated_at = ? WHERE id = ? AND user_id = ?")
      .bind(JSON.stringify({ pages: laidOut.pages, counts, bowl, frontOnly: laidOut.frontOnly, time: options.time }), now.toISOString(), now.toISOString(), id, ownerId).run();
    const row = await env.DB.prepare("SELECT * FROM news_papers WHERE id = ?").bind(id).first<PaperRow>();
    return row ? serialize(row, options.time) : null;
  } catch (error) {
    return fail(error);
  }
}

// ── Scheduling ──────────────────────────────────────────────

/** Quarter-hour step: build the paper for every owner whose time is near, once per owner and day. */
export async function dispatchDueNewsPapers(env: Env, now = new Date()) {
  if (!await isCorePluginEnabled(env, SOUP_PLUGIN_ID)) return { skipped: "plugin disabled" };
  // Owners who had set up Soup are carried over first, so their paper is built on the same tick.
  await moveSoupSetupsToNews(env, now).catch(error => console.warn("Moving Soup setups to News failed", error instanceof Error ? error.message : error));
  const owners = await env.DB.prepare("SELECT o.id, o.timezone, t.taste_json FROM soup_taste t JOIN owner_profile o ON o.id = t.user_id ORDER BY o.created_at ASC").all<{ id: string; timezone: string | null; taste_json: string }>();
  let built = 0;
  let failed = 0;
  for (const owner of owners.results || []) {
    const prefs = parseSoupTaste(parseJsonRecord(owner.taste_json)).news;
    if (!prefs) continue;
    const timezone = normalizeTimeZone(owner.timezone) || "UTC";
    const local = localParts(timezone, now);
    if (!newsBuildDue(prefs, local)) continue;
    const existing = await env.DB.prepare("SELECT status, claimed_at FROM news_papers WHERE user_id = ? AND date_key = ?").bind(owner.id, local.dateKey).first<{ status: string; claimed_at: number }>();
    if (!shouldBuildPaper(existing, now.getTime())) continue;
    const time = clockTime(newsDueMinutes(prefs, local.weekday));
    const paper = await composeNewsPaper(env, owner.id, { dateKey: local.dateKey, time, deliverAt: localInstant(local.dateKey, time, timezone), now });
    if (paper) built++; else failed++;
  }
  return { checkedAt: now.toISOString(), built, failed };
}

// ── Reading and acting ──────────────────────────────────────

async function ownerLocal(env: Env, ownerId: string, now: Date) {
  const owner = await getOwnerProfile(env, ownerId);
  if (!owner) throw new JournalInputError("Owner not found", 404);
  const timezone = normalizeTimeZone(owner.timezone) || "UTC";
  return { timezone, local: localParts(timezone, now) };
}

export type NewsTodayView = {
  setUp: boolean;
  paused: boolean;
  /** Today's paper once it is ready; null before that and on days nothing could be built. */
  paper: NewsPaper | null;
  /** The owner's time today and tomorrow, HH:MM. */
  time: string;
  nextTime: string;
};

/** What Home shows: the intro until News is set up, then today's paper once it is ready. */
export async function getNewsToday(env: Env, ownerId: string, now = new Date()): Promise<NewsTodayView> {
  const [state, { local }] = await Promise.all([getSoupTaste(env, ownerId), ownerLocal(env, ownerId, now)]);
  const settings = describeNewsSettings(state);
  const prefs = state.taste.news;
  const time = prefs ? clockTime(newsDueMinutes(prefs, local.weekday)) : settings.time;
  const nextTime = prefs ? clockTime(newsDueMinutes(prefs, (local.weekday + 1) % 7)) : settings.time;
  if (!newsIsSetUp(state)) return { setUp: false, paused: false, paper: null, time, nextTime };
  const row = await env.DB.prepare("SELECT * FROM news_papers WHERE user_id = ? AND date_key = ?").bind(ownerId, local.dateKey).first<PaperRow>();
  return { setUp: true, paused: settings.paused, paper: row && !settings.paused ? serialize(row, time) : null, time, nextTime };
}

/** Builds today's paper now: right after setup, when News is added back to Home, or when the owner asks. An existing paper is returned as it is unless `fresh`, or unless the owner changed their order after it was made. */
export async function buildNewsNow(env: Env, ownerId: string, options: { fresh?: boolean; now?: Date } = {}): Promise<NewsPaper | null> {
  const now = options.now || new Date();
  const [state, { timezone, local }] = await Promise.all([getSoupTaste(env, ownerId), ownerLocal(env, ownerId, now)]);
  if (!newsIsSetUp(state) || !state.taste.news) throw new JournalInputError("Set up your news with ME3 first");
  const time = clockTime(newsDueMinutes(state.taste.news, local.weekday));
  if (!options.fresh) {
    const row = await env.DB.prepare("SELECT * FROM news_papers WHERE user_id = ? AND date_key = ?").bind(ownerId, local.dateKey).first<PaperRow>();
    const paper = row ? serialize(row, time) : null;
    // A paper made before the owner last changed their order (setup run again, new follows) is rebuilt.
    const ordered = state.taste.news.orderedAt;
    if (paper && !(ordered && row!.ready_at && row!.ready_at < ordered)) return paper;
  }
  const due = localInstant(local.dateKey, time, timezone);
  // Built by hand before the usual time, it is simply ready now.
  return composeNewsPaper(env, ownerId, { dateKey: local.dateKey, time, deliverAt: due.getTime() < now.getTime() ? due : now, now, force: true });
}

export async function getNewsPaper(env: Env, ownerId: string, id: string): Promise<NewsPaper | null> {
  const row = await env.DB.prepare("SELECT * FROM news_papers WHERE id = ? AND user_id = ?").bind(id, ownerId).first<PaperRow>();
  return row ? serialize(row, "") : null;
}

const RATINGS = new Set<NewsRating>(["fire", "ok", "sleepy"]);

/**
 * What the owner did with the paper: read it, hid the card until tomorrow, brought it back, or
 * rated it on the last page. The rating also steers the next paper. Everything stays in ME3.
 */
export async function actOnNewsPaper(env: Env, ownerId: string, id: string, input: unknown, now = new Date()): Promise<NewsPaper> {
  const action = (input as { action?: unknown })?.action;
  const paper = await getNewsPaper(env, ownerId, id);
  if (!paper) throw new JournalInputError("Paper not found", 404);
  const stamp = now.toISOString();
  if (action === "read") await env.DB.prepare("UPDATE news_papers SET read_at = coalesce(read_at, ?), updated_at = ? WHERE id = ? AND user_id = ?").bind(stamp, stamp, id, ownerId).run();
  else if (action === "hide") await env.DB.prepare("UPDATE news_papers SET hidden_at = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(stamp, stamp, id, ownerId).run();
  else if (action === "unhide") await env.DB.prepare("UPDATE news_papers SET hidden_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?").bind(stamp, id, ownerId).run();
  else if (action === "rate") {
    const rating = (input as { rating?: unknown }).rating;
    if (typeof rating !== "string" || !RATINGS.has(rating as NewsRating)) throw new JournalInputError("rating must be fire, ok or sleepy");
    await env.DB.prepare("UPDATE news_papers SET rating = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(rating, stamp, id, ownerId).run();
    const { taste } = await getSoupTaste(env, ownerId);
    if (taste.news) await env.DB.prepare("UPDATE soup_taste SET taste_json = ?, updated_at = ? WHERE user_id = ?").bind(JSON.stringify({ ...taste, news: { ...taste.news, lastRating: rating } }), stamp, ownerId).run();
  } else throw new JournalInputError("action must be read, hide, unhide or rate");
  return (await getNewsPaper(env, ownerId, id))!;
}
