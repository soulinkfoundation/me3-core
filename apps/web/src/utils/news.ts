import type { NewsFollowPick } from "./news-follow";
// News on web (me3-6ptk.5): the shapes the worker sends for the owner's morning paper and its
// settings, and the small helpers the Home card, the reader and the setup chat share.
export const NEWS_SETTINGS_TOOL = "core_news_settings_update";
export const NEWS_SETTINGS_READ_TOOL = "core_news_settings_read";
export const NEWS_PAPER_TOOL = "core_news_paper";

export type NewsStory = {
  id: string;
  headline: string;
  summary: string;
  url: string;
  source: string;
  image?: string;
  publishedAt?: string;
  tag?: string;
  note?: string;
  action?: { label: string; prompt: string };
  medium: "read" | "watch" | "listen";
  minutes?: number;
  embedUrl?: string;
  /** A listen's own audio file, played in the paper. */
  audioUrl?: string;
  /** Trusted accounts that shared it on X. */
  sharedBy?: { count: number; handles: string[] };
  /** Which of the owner's feelings it serves. */
  feeling?: NewsFeelingId;
  /** What's on: when it starts and where (me3-6ptk.25). */
  event?: { startsAt: string; venue?: string; price?: string };
};
export type NewsFeelingId = "hopeful" | "motivated" | "know" | "connected";
/** The four feelings as the setup sheet names them. */
export const NEWS_FEELING_TAGS: Record<NewsFeelingId, { emoji: string; name: string }> = {
  hopeful: { emoji: "🌱", name: "Hopeful" },
  motivated: { emoji: "⚡", name: "Motivated" },
  know: { emoji: "📡", name: "In the know" },
  connected: { emoji: "🤝", name: "Connected" },
};
export function newsFeelingTag(story: Pick<NewsStory, "feeling">): string {
  const tag = story.feeling ? NEWS_FEELING_TAGS[story.feeling] : null;
  return tag ? `${tag.emoji} ${tag.name}` : "";
}
/** "What's in today's bowl": the paper's food label (me3-6ptk.16). Missing on older papers. */
export type NewsBowl = {
  sources: number; voices: number; fromVoices: number; base: NewsFeelingId[]; bigStories: boolean;
  sauce: string[]; fromSauce: number; stories: number; episodes: number; videos: number;
  feelings: Partial<Record<NewsFeelingId, number>>;
  skimmed: { fearOutrage: number; sponsored: number; aiFiller: number; total: number } | null;
};
export type NewsWeather = {
  emoji: string; temp: string; text: string;
  /** Morning, afternoon and evening, sunset and a line for the day (me3-6ptk.25). Missing on older papers. */
  periods?: Array<{ label: string; emoji: string; temp: string }>; sunset?: string; summary?: string;
};
export type NewsPages = {
  front: { lead: NewsStory; briefs: NewsStory[] };
  work: { topics: string[]; stories: NewsStory[] } | null;
  /** `listens`: the Listen strip, new episodes from people the owner follows. */
  media: { video: NewsStory | null; listen: NewsStory | null; more?: NewsStory[]; listens?: NewsStory[] } | null;
  topics: { stories: NewsStory[] } | null;
  /** `more`: up to two more local stories. `whatsOn`: up to three things on in town. */
  near: { city: string | null; weather: NewsWeather | null; local: NewsStory | null; more?: NewsStory[]; whatsOn?: NewsStory[]; good: NewsStory | null } | null;
  /** The pages in reading order, the end aside (me3-6ptk.25). Missing on older papers. */
  order?: Array<Exclude<NewsPageKind, "end">>;
};
export type NewsRating = "fire" | "ok" | "sleepy";
export type NewsPaper = {
  id: string;
  dateKey: string;
  time: string;
  deliverAt: string;
  readyAt: string;
  readAt: string | null;
  hiddenAt: string | null;
  rating: NewsRating | null;
  frontOnly: boolean;
  pages: NewsPages;
  counts: { pages: number; stories: number; videos: number; minutes: number; considered: number };
  bowl?: NewsBowl;
};
export type NewsToday = { setUp: boolean; paused: boolean; paper: NewsPaper | null; time: string; nextTime: string };
export type NewsTopicChip = { word: string; label: string; on: boolean };
export type NewsSettings = {
  setUp: boolean;
  paused: boolean;
  work: NewsTopicChip[];
  mine: NewsTopicChip[];
  lessOf: string[];
  city: string | null;
  country: string | null;
  time: string;
  weekendOffsetMinutes: number;
  notify: boolean;
  /** Voices the owner follows (me3-6ptk.10). Older installs leave it out. */
  follows?: NewsFollowPick[];
  /** The owner's YouTube subscriptions from their last import, kept on their install (me3-6ptk.26). */
  youtube?: { channels: Array<{ id: string; title: string; image: string | null }>; importedAt: string } | null;
};
export type NewsPaperAction = "read" | "hide" | "unhide" | "rate";

export type NewsPageKind = "front" | "work" | "media" | "topics" | "near" | "end";
export const NEWS_PAGE_TITLES: Record<NewsPageKind, string> = { front: "The big stories", work: "Your work", media: "Watch & listen", topics: "Your topics", near: "Near you", end: "The end" };

/**
 * The pages this paper has, in reading order. Core sends the order (me3-6ptk.25): the lead feeling
 * picks page one. Older papers read front, work, media, topics, near. A paper always ends with its last page.
 */
export function newsPageKinds(paper: Pick<NewsPaper, "pages">): NewsPageKind[] {
  const { pages } = paper;
  const has = (kind: Exclude<NewsPageKind, "end">) => kind === "front" || Boolean(pages[kind]);
  const sent = (pages.order || []).filter((kind, index, all) => kind in NEWS_PAGE_TITLES && kind !== ("end" as NewsPageKind) && all.indexOf(kind) === index && has(kind));
  const order = sent.length ? sent : (["front", "work", "media", "topics", "near"] as const).filter(has);
  return [...order, "end"];
}

/**
 * The Home card's stories (me3-6ptk.26): one from each of the first pages, in the paper's own order
 * (Near you's local story, the Picture House's first video, then the first story of the rest), each
 * with the page it lives on so a tap opens the paper there.
 */
export type NewsCardItem = { story: NewsStory; page: Exclude<NewsPageKind, "end"> };
export function newsCardItems(paper: Pick<NewsPaper, "pages">, count = 3): NewsCardItem[] {
  const { pages } = paper;
  const first: Record<Exclude<NewsPageKind, "end">, () => NewsStory | null | undefined> = {
    near: () => pages.near?.local ?? pages.near?.good,
    media: () => pages.media?.video ?? pages.media?.listen,
    work: () => pages.work?.stories[0],
    topics: () => pages.topics?.stories[0],
    front: () => pages.front.lead,
  };
  const items: NewsCardItem[] = [];
  for (const kind of newsPageKinds(paper)) {
    if (kind === "end") continue;
    const story = first[kind]();
    if (story && !items.some(item => item.story.id === story.id)) items.push({ story, page: kind });
    if (items.length >= count) break;
  }
  return items;
}

/** The card shows one of them, a different one each time it loads, turn by turn. */
export function newsCardPick(items: NewsCardItem[], turn: number): NewsCardItem | null {
  return items.length ? items[((Math.floor(turn) % items.length) + items.length) % items.length] : null;
}

/** "Limerick · 🌧️ 14°" for the Home card's header, or just the town, or nothing. */
export function newsCardPlace(paper: Pick<NewsPaper, "pages">): string {
  const near = paper.pages.near;
  if (!near) return "";
  const weather = near.weather ? `${near.weather.emoji} ${near.weather.temp}` : "";
  return [near.city, weather].filter(Boolean).join(" · ");
}

/** "Tonight", "Sat" or "Sun" above the time or the day of the month, for a date block on What's on. */
export function newsEventWhen(startsAt: string, now = new Date(), timeZone?: string): { day: string; big: string } | null {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return null;
  const key = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(start);
  if (key(start) === key(now)) return { day: Number(time.slice(0, 2)) >= 17 ? "Tonight" : "Today", big: time };
  return { day: new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" }).format(start), big: new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric" }).format(start) };
}

export type NewsBillLine = { label: string; value: string; quiet?: boolean };
/**
 * Today's bowl as the kitchen's bill (me3-6ptk.25), to match the order receipt from setup: what was
 * served, then what was skimmed off. Counts only.
 */
export function newsBillLines(bowl: NewsBowl, minutes: number): NewsBillLine[] {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const feelings = (Object.keys(NEWS_FEELING_TAGS) as NewsFeelingId[]).filter(id => bowl.feelings[id]).map(id => `${NEWS_FEELING_TAGS[id].emoji}${bowl.feelings[id]}`).join(" ");
  const watch = [bowl.episodes ? plural(bowl.episodes, "episode", "episodes") : "", bowl.videos ? plural(bowl.videos, "video", "videos") : ""].filter(Boolean).join(" · ");
  const lines: NewsBillLine[] = [{ label: plural(bowl.stories, "story", "stories"), value: feelings }];
  lines.push({ label: watch || "Reading time", value: `~${minutes} min` });
  if (bowl.fromSauce) lines.push({ label: "Your sauce", value: String(bowl.fromSauce) });
  if (bowl.fromVoices) lines.push({ label: "People you follow", value: String(bowl.fromVoices) });
  if (bowl.skimmed) {
    lines.push({ label: "Skimmed: fear, outrage", value: `−${bowl.skimmed.fearOutrage}`, quiet: true });
    lines.push({ label: "Skimmed: AI filler, ads", value: `−${bowl.skimmed.aiFiller + bowl.skimmed.sponsored}`, quiet: true });
  }
  return lines;
}

/** The paper's own day, from its date key, so it never shifts with the browser's timezone. */
export function newsDate(dateKey: string, style: "long" | "short", locale?: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  if (!year || !month || !day) return "";
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: style, day: "numeric", month: style }).format(date).replace(/,/g, "");
}

/** "17:02" for a video, "12 min" for something to listen to. */
export function newsLength(story: Pick<NewsStory, "minutes" | "medium">): string {
  return story.minutes ? `${story.minutes} min` : "";
}

/** Only video players ME3 knows are embedded; anything else opens at the source. */
export function newsEmbedUrl(story: Pick<NewsStory, "embedUrl">): string | null {
  if (!story.embedUrl) return null;
  try {
    const url = new URL(story.embedUrl);
    if (url.protocol !== "https:" || !["www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com"].includes(url.hostname)) return null;
    if (url.hostname !== "player.vimeo.com") { url.hostname = "www.youtube-nocookie.com"; url.searchParams.set("autoplay", "1"); }
    return url.toString();
  } catch { return null; }
}

/** A soft paper tint for a story without a picture, steady for that story. */
const TINTS = ["#C9D6DE", "#CBD3E6", "#E3D3B8", "#BFD9DA", "#E2D9C7", "#D8CFE3", "#E6CFC4", "#D9E2CF", "#CFE0C8"];
export function newsTint(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TINTS[hash % TINTS.length];
}

export const NEWS_TIME_CHOICES = ["06:30", "06:45", "07:00", "07:30", "08:00"];

/** What a news tool result asks the chat to draw under the reply. */
export type NewsChatCard = { kind: "topics" | "time" | "ready" | "paper"; time: string; considered: number; stories: number; pages: number };
export function newsChatCardFromTool(data: unknown): NewsChatCard | null {
  const row = data && typeof data === "object" ? data as { card?: unknown; time?: unknown; paper?: { counts?: NewsPaper["counts"] } | null; counts?: NewsPaper["counts"] } : null;
  if (!row || !["topics", "time", "ready", "paper"].includes(String(row.card))) return null;
  const counts = row.paper?.counts || row.counts;
  if (row.card === "ready" && !counts) return null;
  return { kind: row.card as NewsChatCard["kind"], time: typeof row.time === "string" ? row.time : "", considered: counts?.considered || 0, stories: (counts?.stories || 0) + (counts?.videos || 0), pages: counts?.pages || 0 };
}

/** "Shared on X by @rtenews and 3 others", or null when no trusted account shared the story. */
export function newsSharedLine(story: Pick<NewsStory, "sharedBy">): string | null {
  const shared = story.sharedBy;
  if (!shared || shared.count < 1) return null;
  const first = shared.handles[0];
  if (!first) return `Shared on X by ${shared.count} ${shared.count === 1 ? "account" : "accounts"} you trust`;
  const others = shared.count - 1;
  return `Shared on X by @${first}${others > 0 ? ` and ${others} ${others === 1 ? "other" : "others"}` : ""}`;
}
