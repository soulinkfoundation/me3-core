import { describe, expect, it } from "vitest";
import { newsPatchFromAgent } from "./agent-soup";
import { bowlFor, cleanSummary, clockTime, countPaper, layoutPaper, newsPageOrder, paperPieces, noteAddsSomething, newsBuildDue, newsDueMinutes, newsFromSearch, readPaperPicks, sameEvent, shouldBuildPaper, toNewsCandidates, writeNewsPicks } from "./news-paper";
import { applyNewsPatch, defaultNewsPrefs, describeNewsSettings, goalsFromMission, newsIsSetUp } from "./news-settings";
import { newsPrefsFromSoup } from "./news-migrate";
import { NEWS_PUSH_TITLE, newsPushBody, newsPushDue } from "./news-push";
import { cityFromTimezone, cleanCityName, countryFromTimezone, describeDay, describeWeather, geocodeCity } from "./news-weather";
import { SoupUnavailableError, newsTodayQuery, readNewsToday, type SoupClient } from "./soup-client";
import { emptySoupTaste, readNewsPrefs, snapNewsTime, type SoupTaste } from "./soup-taste";
import { NEWS_FIXTURE_COACH, NEWS_FIXTURE_FOUNDER, newsFixtureFor } from "./testing/news-today.fixture";
import type { AgentModel } from "../../../packages/agent/src/types";

// Failure modes: a paper built twice or outside its window, a failed build that is never retried,
// a model that fails leaving the owner with nothing, a pick for a story Soup never offered, the
// same event printed twice from two outlets, a note that leaks the Wheel of Life or runs long,
// and anything but topic words and a region reaching Soup.

const founderTaste = (): SoupTaste => ({
  ...emptySoupTaste(),
  workTopics: ["ai agents", "cloudflare", "online payments", "running a small business"].map(topic => ({ topic, projectId: null, source: "owner" as const })),
  interests: ["surfing", "poetry"],
  news: { ...defaultNewsPrefs("06:45"), city: "Dublin", country: "IE", lat: 53.35, lon: -6.26, labels: { "ai agents": "AI agents" }, setUpAt: "2026-11-12T20:00:00.000Z" },
});
const coachTaste = (): SoupTaste => ({
  ...emptySoupTaste(),
  workTopics: ["coaching", "wellbeing", "instagram marketing", "running a small business"].map(topic => ({ topic, projectId: null, source: "owner" as const })),
  interests: ["yoga", "gardening"],
  news: { ...defaultNewsPrefs("06:30"), city: "Galway", country: "IE", lat: 53.27, lon: -9.05, setUpAt: "2026-11-12T20:00:00.000Z" },
});
const extras = { labels: { "ai agents": "AI agents" }, city: "Dublin", weather: { emoji: "🌥️", temp: "11°", text: "Cloudy" }, good: null };

describe("news build window", () => {
  const prefs = founderTaste().news!;
  it("comes at the same time every day, weekends too", () => {
    expect(clockTime(newsDueMinutes(prefs, 5))).toBe("06:45");
    expect(clockTime(newsDueMinutes(prefs, 6))).toBe("06:45");
    expect(clockTime(newsDueMinutes(prefs, 0))).toBe("06:45");
    expect(clockTime(newsDueMinutes({ time: "23:30", weekendOffsetMinutes: 60 }, 6))).toBe("23:45");
  });
  it("opens thirty minutes before the owner's time and closes after the catch-up", () => {
    const at = (time: string, weekday = 5) => { const [h, m] = time.split(":").map(Number); return newsBuildDue(prefs, { minutes: h * 60 + m, weekday }); };
    expect(at("06:00")).toBe(false);
    expect(at("06:15")).toBe(true);
    expect(at("06:45")).toBe(true);
    expect(at("09:30")).toBe(true);
    expect(at("09:45")).toBe(false);
    expect(at("06:00", 6)).toBe(false);
    expect(at("06:15", 6)).toBe(true);
  });
  it("never builds while paused or before setup", () => {
    expect(newsBuildDue({ ...prefs, paused: true }, { minutes: 6 * 60 + 30, weekday: 5 })).toBe(false);
    expect(newsBuildDue({ ...prefs, setUpAt: null }, { minutes: 6 * 60 + 30, weekday: 5 })).toBe(false);
  });
  it("builds once, retries a failure and takes over a stale claim", () => {
    const now = Date.UTC(2026, 10, 13, 6, 30);
    expect(shouldBuildPaper(null, now)).toBe(true);
    expect(shouldBuildPaper({ status: "ready", claimed_at: now - 900_000 }, now)).toBe(false);
    expect(shouldBuildPaper({ status: "failed", claimed_at: now - 900_000 }, now)).toBe(true);
    expect(shouldBuildPaper({ status: "pending", claimed_at: now - 60_000 }, now)).toBe(false);
    expect(shouldBuildPaper({ status: "pending", claimed_at: now - 900_000 }, now)).toBe(true);
  });
});

describe("news layout", () => {
  it("lays out six pages for the founder and the coach from the contract fixture", () => {
    for (const [fixture, taste, workLead, local, stories] of [
      [NEWS_FIXTURE_FOUNDER, founderTaste(), "EU agrees first rules for AI agents that spend money for people", "Luas Green line closed this weekend for works", 10],
      [NEWS_FIXTURE_COACH, coachTaste(), "ICF asks coaches to get consent before using AI note-takers", "Salthill promenade works finish early, with the new swim steps open this week", 16],
    ] as const) {
      const candidates = toNewsCandidates(fixture, taste);
      const result = layoutPaper(candidates, {}, extras)!;
      expect(result.frontOnly).toBe(false);
      expect(result.pages.front.lead.headline).toMatch(/^Storm Bram/);
      expect(result.pages.front.briefs).toHaveLength(3);
      expect(result.pages.work!.stories).toHaveLength(3);
      expect(result.pages.work!.stories[0].headline).toBe(workLead);
      expect(result.pages.media!.video!.medium).toBe("watch");
      expect(result.pages.media!.listen!.medium).toBe("listen");
      expect(result.pages.topics!.stories).toHaveLength(2);
      expect(new Set(result.pages.topics!.stories.map(story => story.tag)).size).toBe(2);
      expect(result.pages.near!.local!.headline).toBe(local);
      expect(countPaper(result.pages, fixture.meta.considered)).toMatchObject({ pages: 6, stories });
    }
  });

  it("fills Near you: three local stories, what's on by start time, and a good thing from town (me3-6ptk.25)", () => {
    const candidates = toNewsCandidates(NEWS_FIXTURE_COACH, coachTaste());
    const ids = candidates.local.map(story => story.id);
    const near = layoutPaper(candidates, { local: [ids[2], ids[0]] }, { ...extras, good: null })!.pages.near!;
    expect(near.local!.headline).toMatch(/^Two new cafés/);
    expect(near.more!.map(story => story.headline)).toEqual(["Salthill promenade works finish early, with the new swim steps open this week", "Bus Éireann adds late buses on the 401 to Knocknacarra"]);
    expect(near.whatsOn!.map(story => story.headline)).toEqual(["Trad session at Tig Cóilí", "Galway Film Society: Sunday matinee", "Galway Christmas market opens next Friday in Eyre Square"]);
    expect(near.whatsOn![0].event).toEqual({ startsAt: "2026-11-13T20:00:00Z", venue: "Mainguard Street", price: "Free" });
    expect(near.good!.headline).toBe("Claddagh neighbours knit 300 hats for the RNLI crew");
  });

  it("orders the pages by the lead feeling, the Picture House early and the big stories last (me3-6ptk.25)", () => {
    const candidates = toNewsCandidates(NEWS_FIXTURE_COACH, coachTaste());
    const order = (base: Array<"hopeful" | "motivated" | "know" | "connected">) => layoutPaper(candidates, {}, { ...extras, base })!.pages.order;
    expect(order(["connected", "hopeful"])).toEqual(["near", "media", "work", "topics", "front"]);
    expect(order(["hopeful"])).toEqual(["media", "near", "work", "topics", "front"]);
    expect(order(["motivated"])).toEqual(["work", "media", "near", "topics", "front"]);
    expect(order(["know"])).toEqual(["front", "media", "near", "work", "topics"]);
    expect(order([])).toEqual(["media", "near", "work", "topics", "front"]);
    // Only pages the paper has; a front-only paper is just the front.
    expect(newsPageOrder({ front: { lead: {} as never, briefs: [] }, work: null, media: null, topics: null, near: null }, ["connected"])).toEqual(["front"]);
    expect(layoutPaper(candidates, null, extras)!.pages.order).toEqual(["front"]);
  });

  it("still delivers a front page when the picks fail", () => {
    const result = layoutPaper(toNewsCandidates(NEWS_FIXTURE_FOUNDER, founderTaste()), null, extras)!;
    expect(result.frontOnly).toBe(true);
    expect(result.pages.front.briefs).toHaveLength(3);
    expect(result.pages).toMatchObject({ work: null, media: null, topics: null, near: null });
    expect(countPaper(result.pages, 214)).toMatchObject({ pages: 2, stories: 4, videos: 0 });
  });

  it("has nothing to print when Soup offered nothing", () => {
    expect(layoutPaper({ front: [], work: [], mine: [], local: [], whatsOn: [], media: [], considered: 0 }, null, extras)).toBeNull();
  });

  it("never prints the same event twice, even when the model picks both outlets", () => {
    const candidates = toNewsCandidates(NEWS_FIXTURE_FOUNDER, founderTaste());
    const [storm, , , stormAgain] = candidates.front;
    expect(sameEvent(storm.headline, stormAgain.headline)).toBe(true);
    expect(sameEvent(storm.headline, candidates.front[1].headline)).toBe(false);
    const result = layoutPaper(candidates, { lead: { id: storm.id }, briefs: [stormAgain.id, storm.id] }, extras)!;
    const front = [result.pages.front.lead, ...result.pages.front.briefs].map(story => story.headline);
    expect(front.filter(headline => /Storm Bram/.test(headline))).toHaveLength(1);
    expect(front).toHaveLength(4);
  });

  it("drops a repeated headline and a trailing tag list from a feed summary", () => {
    expect(cleanSummary("Release: datasette-agent 0.6a0 Accumulated small fixes for Datasette Agent. Tags: datasette-agent, llm, ai", "datasette-agent 0.6a0")).toBe("Accumulated small fixes for Datasette Agent.");
    expect(cleanSummary("Ministers met on Monday to agree the plan.", "Ministers agree plan")).toBe("Ministers met on Monday to agree the plan.");
  });

  it("keeps the model's notes and actions only on the stories it picked", () => {
    const candidates = toNewsCandidates(NEWS_FIXTURE_FOUNDER, founderTaste());
    const eu = candidates.work[0].stories[0];
    const result = layoutPaper(candidates, { lead: { id: candidates.front[0].id, note: "You're in Galway on Sunday." }, work: [{ id: eu.id, note: "Touches ME3 payments.", action: { label: "Add a task", prompt: "Add a task: spending limits for agent payments" } }] }, extras)!;
    expect(result.pages.front.lead.note).toBe("You're in Galway on Sunday.");
    expect(result.pages.work!.stories[0]).toMatchObject({ id: eu.id, note: "Touches ME3 payments.", action: { label: "Add a task" } });
    expect(result.pages.work!.stories.slice(1).every(story => !story.note && !story.action)).toBe(true);
    expect(result.pages.topics!.stories.map(story => story.tag)).toEqual(["Surfing", "Poetry"]);
  });

  it("does not print a note that only repeats the story", () => {
    const storm = { headline: "Storm Bram brings orange wind warnings to the west coast", summary: "Gusts up to 130 km/h from Saturday afternoon. Ferries to the islands are cancelled." };
    expect(noteAddsSomething("Ferries to the islands are cancelled, so plan any travel to or from the west coast around the storm.", storm)).toBe(false);
    expect(noteAddsSomething("You’re in Galway on Sunday. I’ll check the train times.", storm)).toBe(true);
    expect(noteAddsSomething("Touches ME3 payments. You keep receipts already; limits are the gap.", { headline: "EU agrees first rules for AI agents that spend money for people", summary: "Agents need a named human, a spending limit and a receipt trail by 2028." })).toBe(true);
    const candidates = toNewsCandidates(NEWS_FIXTURE_FOUNDER, founderTaste());
    const result = layoutPaper(candidates, { lead: { id: candidates.front[0].id, note: "Ferries to the islands are cancelled and wind warnings cover the west coast." } }, extras)!;
    expect(result.pages.front.lead.note).toBeUndefined();
  });

  it("drops what the owner wants less of", () => {
    const candidates = toNewsCandidates(NEWS_FIXTURE_FOUNDER, { ...founderTaste(), lessOf: ["storm"] });
    expect(candidates.front.some(story => /storm/i.test(story.headline))).toBe(false);
  });

  it("makes a paper from search headlines where Soup has no news API, leading with work", async () => {
    const item = (id: string, title: string, kind: "article" | "video" = "article") => ({ item: { id, kind, url: `https://example.com/${id}`, title, creator: { name: "Source" } }, card: { summary: "s", why: "", format: "news", topics: [] }, reason: { kind: "match", text: "" }, soup: { handle: "h", title: "H" } });
    const client = { find: async (request: { q?: string }) => ({ items: request.q === "ai agents" ? [item("a", "Agents get wallets"), item("v", "A talk", "video")] : [item("a", "Agents get wallets"), item("b", "Poems for winter")], fallback: false, contractVersion: null }) } as unknown as SoupClient;
    const news = await newsFromSearch(client, ["ai agents", "poetry"], { exclude: [], since: "2026-11-12T00:00:00.000Z" });
    expect(news.frontPage).toEqual([]);
    expect(news.byTopic.map(entry => entry.stories.map(story => story.id))).toEqual([["a"], ["b"]]);
    expect(news.media.map(story => story.id)).toEqual(["v"]);
    const taste = { ...emptySoupTaste(), workTopics: [{ topic: "ai agents", projectId: null, source: "owner" as const }], interests: ["poetry"] };
    const result = layoutPaper(toNewsCandidates(news, taste), null, extras)!;
    expect(result.pages.front.lead.headline).toBe("Agents get wallets");
    const failing = { find: async () => { throw new SoupUnavailableError("down", 503); } } as unknown as SoupClient;
    await expect(newsFromSearch(failing, ["ai agents"], { exclude: [], since: "2026-11-12T00:00:00.000Z" })).rejects.toThrow("down");
  });
});

describe("news picks", () => {
  const ids = ["a", "b", "c"];
  it("keeps only real ids, short plain notes and short actions", () => {
    const picks = readPaperPicks({
      lead: { id: "a", note: "ME3 · You're in Galway on Sunday." },
      briefs: ["b", "nope", "c", "a"],
      work: [{ id: "b", note: "This was the blocker on your payments task.", actionLabel: "Add a task", actionPrompt: "Add a task: check limits" }, { id: "c", note: "Your Wheel of Life says work is low.", actionLabel: "Add a task", actionPrompt: "Add a task" }, { id: "zzz" }],
      video: { id: "nope" }, listen: { id: "c" }, topics: "none", local: { id: "a" },
    }, ids)!;
    expect(picks.lead).toEqual({ id: "a", note: "You're in Galway on Sunday." });
    expect(picks.briefs).toEqual(["b", "c", "a"]);
    expect(picks.work).toEqual([{ id: "b", note: "This was the blocker on your payments task.", action: { label: "Add a task", prompt: "Add a task: check limits" } }, { id: "c" }]);
    // A note that only says "this matches your topics", or runs long, is dropped, and its action with it.
    for (const note of ["Relevant to your AI agents and online payments interests: limits and receipts.", "This relates to running a small business.", "Good for your poetry interest.", "x".repeat(141)]) {
      expect(readPaperPicks({ lead: { id: "a" }, work: [{ id: "b", note, actionLabel: "Add a task", actionPrompt: "Add a task" }] }, ids)!.work).toEqual([{ id: "b" }]);
    }
    expect(picks.video).toBeUndefined();
    expect(picks.listen).toEqual({ id: "c" });
    expect(picks.topics).toEqual([]);
    // Older answers name one local story as an object; newer ones up to three ids.
    expect(picks.local).toEqual(["a"]);
    expect(readPaperPicks({ lead: { id: "a" }, local: ["c", "nope", "b", "a", "b"] }, ids)!.local).toEqual(["c", "b", "a"]);
    expect(readPaperPicks({ lead: { id: "nope" } }, ids)).toBeNull();
    expect(readPaperPicks("nope", ids)).toBeNull();
  });

  it("forces the layout tool and gives the model the week and the snapshot, which never go to Soup", async () => {
    let seen: Parameters<AgentModel["step"]>[0] | null = null;
    const candidates = toNewsCandidates(NEWS_FIXTURE_FOUNDER, founderTaste());
    const model = { id: "fast", async step(step) { seen = step; return { text: "", toolCalls: [{ id: "1", name: "core_news_layout", arguments: { lead: { id: candidates.front[0].id } } }] }; } } as AgentModel;
    const picks = await writeNewsPicks(model, { candidates, taste: founderTaste(), ownerSnapshot: "Mission: ship ME3 payments", week: { calendar: ["2026-11-15T10:00 Galway trip"], tasks: ["Stripe Link wallets"] }, date: "2026-11-13", city: "Dublin", lastRating: "sleepy", base: ["connected", "hopeful"], bigStories: false }, AbortSignal.timeout(1000));
    expect(picks?.lead?.id).toBe(candidates.front[0].id);
    expect(seen!.toolChoice).toBe("core_news_layout");
    const sent = JSON.parse(String(seen!.messages[1].content));
    expect(sent.comingWeek.calendar).toEqual(["2026-11-15T10:00 Galway trip"]);
    expect(sent.yesterday).toMatch(/dull/);
    expect(sent.candidates.media[0]).toMatchObject({ medium: "watch", minutes: 17 });
    expect(sent.base).toEqual(["connected", "hopeful"]);
    expect(sent.bigStories).toBe(false);
    expect(String(seen!.messages[0].content)).toMatch(/first one leads/);
  });
});

describe("what reaches Soup for news", () => {
  it("sends topic words, a country, a city and shown story ids only", () => {
    const params = newsTodayQuery({ topics: ["AI agents", "kieran@example.com", "https://x.test", "Poetry"], country: "ie", city: "Galway", since: "2026-11-12T00:00:00Z", exclude: ["news:a", "bad id"] });
    expect(Object.fromEntries(params)).toEqual({ topics: "ai agents,poetry", country: "IE", city: "Galway", since: "2026-11-12T00:00:00.000Z", exclude: "news:a", agent: "me3", scheduled: "1" });
    expect(() => newsTodayQuery({ topics: [], ownerName: "Kieran" } as never)).toThrow(/never carry ownerName/);
    expect(newsTodayQuery({ topics: ["x"], city: "12 Main St" }).has("city")).toBe(false);
  });

  it("reads a response defensively and keeps summaries short", () => {
    const news = readNewsToday({ frontPage: [{ id: "1", headline: " Hi ", url: "https://a.test/1", summary: "x".repeat(900), image: { url: "http://insecure.test/a.jpg" }, sources: [{ name: "A", url: "https://a.test" }, { name: 1 }], medium: "odd" }, { id: "2", headline: "No link", url: "javascript:alert(1)" }, null], byTopic: [{ topic: "AI Agents", stories: [] }, "bad"], meta: { considered: "many" } });
    expect(news.frontPage).toHaveLength(1);
    expect(news.frontPage[0]).toMatchObject({ headline: "Hi", medium: "read", sources: [{ name: "A", url: "https://a.test" }] });
    expect(news.frontPage[0].summary).toHaveLength(500);
    expect(news.frontPage[0].image).toBeUndefined();
    expect(news.byTopic).toEqual([{ topic: "ai agents", stories: [] }]);
    expect(news.meta).toEqual({ considered: 0, grouped: false });
    expect(newsFixtureFor({ city: "Galway" }).local[0].topics).toContain("galway");
    const read = readNewsToday({ whatsOn: [{ id: "e", headline: "Gig", url: "https://example.com/e", event: { startsAt: "2026-12-01T20:00:00Z", venue: "  Róisín   Dubh ", price: 7 } }, { id: "f", headline: "Bad date", url: "https://example.com/f", event: { startsAt: "soon" } }] });
    expect(read.whatsOn!.map(story => story.event)).toEqual([{ startsAt: "2026-12-01T20:00:00Z", venue: "Róisín Dubh" }, undefined]);
    expect(readNewsToday({}).whatsOn).toEqual([]);
  });
});

describe("news settings", () => {
  const context = { projectIds: new Set(["p1"]), defaultTime: "07:30", now: new Date("2026-11-13T08:00:00Z") };
  it("keeps labels for the chips and sends lower-case words", () => {
    const taste = applyNewsPatch(emptySoupTaste(), { work: [{ label: "AI agents", on: true, projectId: "p1" }, { label: "Cloudflare", on: true, projectId: "gone" }, { label: "Marketing", on: false }], mine: ["Surfing", { label: "Irish history", on: false }] }, context);
    expect(taste.workTopics).toEqual([{ topic: "ai agents", projectId: "p1", source: "project" }, { topic: "cloudflare", projectId: null, source: "owner" }]);
    expect(taste.interests).toEqual(["surfing"]);
    expect(taste.news).toMatchObject({ time: "07:30", moreWork: ["marketing"], moreMine: ["irish history"], setUpAt: null });
    const settings = describeNewsSettings({ taste, setUp: false, setUpAt: null, projects: [] });
    expect(settings.setUp).toBe(false);
    expect(settings.work).toEqual([{ word: "ai agents", label: "AI agents", on: true }, { word: "cloudflare", label: "Cloudflare", on: true }, { word: "marketing", label: "Marketing", on: false }]);
    expect(settings.mine.map(chip => chip.label)).toEqual(["Surfing", "Irish history"]);
    // A lower-case topic from a model still reads as a title on its chip.
    expect(describeNewsSettings({ taste: applyNewsPatch(emptySoupTaste(), { work: ["coaching", "Instagram marketing"] }, context), setUp: false, setUpAt: null, projects: [] }).work.map(chip => chip.label)).toEqual(["Coaching", "Instagram marketing"]);
  });

  it("never makes a project's own name a work topic", () => {
    const projects = [{ id: "p1", name: "Soulink", description: null }, { id: "p2", name: "ME3", description: null }];
    const taste = applyNewsPatch(emptySoupTaste(), { work: ["Soulink", "Coaching", { label: "ME3", on: false }, { label: "AI agents", on: false }] }, { ...context, projectNames: new Set(["soulink", "me3"]) });
    expect(taste.workTopics.map(topic => topic.topic)).toEqual(["coaching"]);
    expect(taste.news?.moreWork).toEqual(["ai agents"]);
    // Topics saved before this rule stay hidden from the chips.
    const old = applyNewsPatch(emptySoupTaste(), { work: ["Soulink", "ME3", "Coaching"] }, context);
    expect(describeNewsSettings({ taste: old, setUp: true, setUpAt: null, projects }).work.map(chip => chip.label)).toEqual(["Coaching"]);
  });

  it("keeps the base: one or two feelings in order, hopeful and know by default", () => {
    expect(readNewsPrefs({})?.base).toEqual(["hopeful", "know"]);
    expect(readNewsPrefs({ base: ["nonsense"] })?.base).toEqual(["hopeful", "know"]);
    expect(readNewsPrefs({})?.bigStories).toBe(true);
    const taste = applyNewsPatch(emptySoupTaste(), { base: ["connected", "hopeful"], bigStories: false }, context);
    expect(taste.news).toMatchObject({ base: ["connected", "hopeful"], bigStories: false });
    expect(describeNewsSettings({ taste, setUp: false, setUpAt: null, projects: [] })).toMatchObject({ base: ["connected", "hopeful"], bigStories: false });
    expect(() => applyNewsPatch(taste, { base: [] }, context)).toThrow(/one or two/);
    expect(() => applyNewsPatch(taste, { base: ["hopeful", "know", "connected"] }, context)).toThrow(/one or two/);
    expect(() => applyNewsPatch(taste, { base: ["calm"] }, context)).toThrow(/one or two/);
    expect(() => applyNewsPatch(taste, { base: ["know", "know"] }, context)).toThrow(/one or two/);
    expect(() => applyNewsPatch(taste, { bigStories: "yes" }, context)).toThrow(/true or false/);
    expect(applyNewsPatch(taste, { occupation: "  Product   designer " }, context).news?.occupation).toBe("Product designer");
    expect(applyNewsPatch(taste, { occupation: "" }, context).news?.occupation).toBeNull();
    expect(() => applyNewsPatch(taste, { occupation: 4 }, context)).toThrow(/nurse or founder/);
  });

  it("lists open goals for the setup sheet, or the older main goal", () => {
    expect(goalsFromMission(JSON.stringify({ goals: [{ title: "Run a half marathon" }, { title: "Done one", status: "completed" }, { title: "  Learn   Irish " }] }))).toEqual(["Run a half marathon", "Learn Irish"]);
    expect(goalsFromMission(JSON.stringify({ mainGoal: "Ship ME3" }))).toEqual(["Ship ME3"]);
    expect(goalsFromMission("not json")).toEqual([]);
    expect(goalsFromMission(null)).toEqual([]);
  });

  it("is set up only once confirmed with at least one topic, and snaps the time to a quarter hour", () => {
    expect(() => applyNewsPatch(emptySoupTaste(), { setUp: true }, context)).toThrow(/at least one topic/);
    const taste = applyNewsPatch(emptySoupTaste(), { mine: ["Yoga"], time: "06:40", setUp: true }, { ...context, place: { city: "Galway", country: "IE", lat: 53.27, lon: -9.05 } });
    expect(taste.news).toMatchObject({ time: "06:45", city: "Galway", country: "IE", setUpAt: "2026-11-13T08:00:00.000Z", paused: false });
    expect(newsIsSetUp({ taste })).toBe(true);
    // A Soup setup from before News is not a News setup.
    expect(newsIsSetUp({ taste: emptySoupTaste() })).toBe(false);
    expect(snapNewsTime("23:59")).toBe("23:45");
    expect(snapNewsTime("7am")).toBeNull();
    expect(() => applyNewsPatch(taste, { time: "soon" }, context)).toThrow(/06:45/);
  });

  it("notes when the order changed, but not for the time, notifications or a pause", () => {
    expect(applyNewsPatch(founderTaste(), { follows: [] }, context).news?.orderedAt).toBe("2026-11-13T08:00:00.000Z");
    expect(applyNewsPatch(founderTaste(), { mine: ["Yoga"] }, context).news?.orderedAt).toBe("2026-11-13T08:00:00.000Z");
    expect(applyNewsPatch(founderTaste(), { time: "07:00", notify: false, paused: true }, context).news?.orderedAt).toBeNull();
  });

  it("keeps a city the lookup did not know and drops the old coordinates", () => {
    const taste = applyNewsPatch(founderTaste(), {}, { ...context, city: "Inis Meáin" });
    expect(taste.news).toMatchObject({ city: "Inis Meáin", country: "IE", lat: null, lon: null });
  });

  // Failure mode: an owner in Europe/Dublin picks Dublin, it matches the timezone's city, and the next
  // paper swaps it for the town on their profile. Only a town the owner sends counts as chosen.
  it("marks a town the owner picked as chosen, and nothing else does", () => {
    const dublin = { city: "Dublin", country: "IE", lat: 53.35, lon: -6.26 };
    expect(applyNewsPatch(emptySoupTaste(), { city: "Dublin" }, { ...context, place: dublin }).news).toMatchObject({ ...dublin, cityChosen: true });
    expect(applyNewsPatch(emptySoupTaste(), {}, { ...context, place: dublin }).news?.cityChosen).toBe(false);
  });

  it("turns the agent's plain lines into chips and keeps suggestions it did not mention", () => {
    const current = describeNewsSettings({ taste: applyNewsPatch(emptySoupTaste(), { mine: ["Surfing", { label: "Music", on: false }] }, context), setUp: false, setUpAt: null, projects: [] });
    const patch = newsPatchFromAgent({ workTopics: ["AI agents @ ME3"], interests: ["Surfing", "Poetry"], city: "Dublin", time: "06:45", setUp: true, headsUp: true }, current, new Map([["p1", "ME3"]]));
    expect(patch).toEqual({ work: [{ label: "AI agents", on: true, projectId: "p1" }], mine: [{ label: "Surfing", on: true }, { label: "Poetry", on: true }, { label: "Music", on: false }], city: "Dublin", time: "06:45", setUp: true });
  });
});

describe("news place and weather", () => {
  it("takes a place name only", () => {
    expect(cleanCityName("Galway, Ireland")).toBe("Galway");
    expect(cleanCityName("12 Shop Street")).toBeNull();
    expect(cleanCityName("me@example.com")).toBeNull();
    expect(cityFromTimezone("Europe/Dublin")).toBe("Dublin");
    expect(cityFromTimezone("America/New_York")).toBe("New York");
    expect(cityFromTimezone("UTC")).toBeNull();
    // Soup needs a country even when the town was never looked up.
    expect([countryFromTimezone("Europe/Dublin"), countryFromTimezone("Europe/London"), countryFromTimezone("America/New_York"), countryFromTimezone("Asia/Tokyo"), countryFromTimezone(null)]).toEqual(["IE", "GB", "US", "ZZ", "ZZ"]);
    expect(newsTodayQuery({ topics: ["yoga"], country: countryFromTimezone("Asia/Tokyo") }).get("country")).toBe("ZZ");
  });
  it("looks a city up with nothing but its name, and survives a failed lookup", async () => {
    let url = "";
    const place = await geocodeCity("Galway", { fetch: async input => { url = input; return Response.json({ results: [{ name: "Galway", latitude: 53.2719, longitude: -9.0489, country_code: "ie" }] }); } });
    expect(place).toEqual({ city: "Galway", country: "IE", lat: 53.27, lon: -9.05 });
    expect(new URL(url).searchParams.get("name")).toBe("Galway");
    expect([...new URL(url).searchParams.keys()].sort()).toEqual(["count", "format", "language", "name"]);
    expect(await geocodeCity("Galway", { fetch: async () => { throw new Error("offline"); } })).toBeNull();
  });
  it("says the weather the way a person would", () => {
    expect(describeWeather({ code: 3, temp: 10.6, windMax: 55, tomorrowCode: 61 })).toEqual({ emoji: "🌥️", temp: "11°", text: "Cloudy, strong wind, rain tomorrow" });
    expect(describeWeather({ code: 999, temp: 4 }).text).toBe("Cloudy");
    // The day in three parts for Near you (me3-6ptk.25): the wettest hour speaks for each part.
    const times = Array.from({ length: 48 }, (_, hour) => `2026-11-30T${String(hour % 24).padStart(2, "0")}:00`).map((time, index) => index >= 24 ? time.replace("11-30", "12-01") : time);
    const codes = times.map((_, index) => index % 24 < 12 ? (index % 24 === 9 ? 80 : 3) : index % 24 < 18 ? 2 : 0);
    const temps = times.map((_, index) => index % 24 < 12 ? 8 : index % 24 < 18 ? 10 : 6);
    expect(describeDay({ times, temps, codes, date: "2026-11-30", sunset: "2026-11-30T16:31", windMax: 12 })).toEqual({
      periods: [{ label: "Morning", emoji: "🌧️", temp: "8°" }, { label: "Afternoon", emoji: "🌤️", temp: "10°" }, { label: "Evening", emoji: "🌙", temp: "6°" }],
      sunset: "16:31",
      summary: "Showers this morning, mostly clear by the afternoon, clear by evening.",
    });
    expect(describeDay({ times, temps, codes: times.map(() => 61), date: "2026-11-30" }).summary).toBe("Rain all day.");
    expect(describeDay({ times: [], temps: [], codes: [], date: "2026-11-30" })).toEqual({});
  });
});

describe("your news is ready", () => {
  const prefs = { notify: true, paused: false, setUpAt: "2026-11-12T20:00:00.000Z" };
  const paper = { status: "ready", deliver_at: "2026-11-13T06:45:00.000Z", read_at: null, hidden_at: null };
  const at = (time: string) => new Date(`2026-11-13T${time}:00.000Z`);
  it("is announced at the owner's time, not when the build finishes, and a late paper when it is ready", () => {
    expect(newsPushDue(prefs, paper, at("06:20"))).toBe(false);
    expect(newsPushDue(prefs, paper, at("06:45"))).toBe(true);
    expect(newsPushDue(prefs, paper, at("09:10"))).toBe(true);
    expect(newsPushDue(prefs, paper, at("10:45"))).toBe(false);
  });
  it("stays quiet when paused, switched off, not built, or already read or hidden", () => {
    expect(newsPushDue({ ...prefs, notify: false }, paper, at("06:45"))).toBe(false);
    expect(newsPushDue({ ...prefs, paused: true }, paper, at("06:45"))).toBe(false);
    expect(newsPushDue({ ...prefs, setUpAt: null }, paper, at("06:45"))).toBe(false);
    expect(newsPushDue(null, paper, at("06:45"))).toBe(false);
    expect(newsPushDue(prefs, { ...paper, status: "failed" }, at("06:45"))).toBe(false);
    expect(newsPushDue(prefs, { ...paper, read_at: "2026-11-13T06:30:00.000Z" }, at("06:45"))).toBe(false);
    expect(newsPushDue(prefs, { ...paper, hidden_at: "2026-11-13T06:30:00.000Z" }, at("06:45"))).toBe(false);
    expect(NEWS_PUSH_TITLE).toBe("🗞️ Your news is ready");
  });
});

describe("moving a Soup setup to News", () => {
  const now = new Date("2026-11-13T05:00:00.000Z");
  const soup = (servings: SoupTaste["servings"]): SoupTaste => ({ ...emptySoupTaste(), workTopics: [{ topic: "agent payments", projectId: "p1", source: "project" }], interests: ["poetry"], lessOf: ["crypto"], servings });
  const headlines = { id: "morning", name: "Morning headlines", time: "07:20", days: [], kind: "headlines" as const };
  const evening = { id: "evening", name: "Something longer", time: "20:00", days: [], kind: "pick" as const };
  it("takes the morning headlines time as the paper's time and keeps the topics", () => {
    const prefs = newsPrefsFromSoup(soup([evening, headlines]), { briefingTime: "08:00", removedFromHome: false, place: { city: "Dublin", country: "IE", lat: 53.35, lon: -6.26 }, now })!;
    expect(prefs).toMatchObject({ time: "07:15", weekendOffsetMinutes: 0, notify: true, paused: false, city: "Dublin", country: "IE", setUpAt: now.toISOString() });
    expect(newsBuildDue(prefs, { minutes: 7 * 60, weekday: 5 })).toBe(true);
  });
  it("falls back to the briefing time, and stays paused when the Soup card was taken off Home", () => {
    expect(newsPrefsFromSoup(soup([evening]), { briefingTime: "08:00", removedFromHome: true, now })).toMatchObject({ time: "08:00", paused: true, city: null });
    expect(newsPrefsFromSoup(soup([evening]), { briefingTime: null, removedFromHome: false, now })!.time).toBe("07:00");
  });
  it("leaves News off for an owner who only wanted soup when they asked, has no topics, or is already on News", () => {
    expect(newsPrefsFromSoup(soup([]), { briefingTime: "08:00", removedFromHome: false, now })).toBeNull();
    expect(newsPrefsFromSoup({ ...emptySoupTaste(), servings: [headlines] }, { briefingTime: null, removedFromHome: false, now })).toBeNull();
    expect(newsPrefsFromSoup({ ...soup([headlines]), news: defaultNewsPrefs() }, { briefingTime: null, removedFromHome: false, now })).toBeNull();
  });
});

describe("the news notification's second line", () => {
  const paper = (headline: string, counts: Record<string, number>) => ({ pages: { front: { lead: { headline } } }, counts });
  it("is the lead headline and how much more there is", () => {
    expect(newsPushBody(paper("Storm Bram brings orange wind warnings to the west coast", { stories: 10, videos: 1, minutes: 7 })))
      .toBe("Storm Bram brings orange wind warnings to the west coast. Plus 10 more, about 7 min.");
    expect(newsPushBody(paper("Is this the end of the office?", { stories: 2, videos: 0, minutes: 0 }))).toBe("Is this the end of the office? Plus 1 more.");
  });
  it("is just the headline when it is the only story, and nothing without one", () => {
    expect(newsPushBody(paper("One story today", { stories: 1, videos: 0, minutes: 2 }))).toBe("One story today");
    expect(newsPushBody(paper("", { stories: 4 }))).toBeUndefined();
    expect(newsPushBody(null)).toBeUndefined();
  });
  it("keeps a long headline to one readable line", () => {
    const body = newsPushBody(paper("A".repeat(300), { stories: 3, videos: 0, minutes: 4 }))!;
    expect(body.length).toBeLessThan(150);
    expect(body).toContain("… Plus 2 more, about 4 min.");
  });
});

describe("watch and listen", () => {
  const laidOut = () => layoutPaper(toNewsCandidates(NEWS_FIXTURE_FOUNDER, founderTaste()), {}, extras)!;
  it("prefers a listen that plays in the paper, and carries its audio file", () => {
    const listen = laidOut().pages.media!.listen!;
    expect(listen.headline).toBe("How solo founders price a done-for-you tier");
    expect(listen.audioUrl).toBe("https://example.com/audio/done-for-you.mp3");
  });
  it("adds up to two more short videos that play in place, and counts them", () => {
    const { pages } = laidOut();
    expect(pages.media!.video!.headline).toMatch(/^Working backwards/);
    // The 96-minute keynote and the video with no player are left out.
    expect(pages.media!.more!.map(story => story.headline)).toEqual(["Agent wallets explained in six minutes", "A landing page reviewed live"]);
    expect(pages.media!.more!.every(story => story.embedUrl)).toBe(true);
    expect(countPaper(pages, 0).videos).toBe(3);
  });
  it("keeps the picked listen when none has an audio file", () => {
    const pages = layoutPaper(toNewsCandidates(NEWS_FIXTURE_COACH, coachTaste()), {}, extras)!.pages;
    expect(pages.media!.listen!.audioUrl).toBeUndefined();
    expect(pages.media!.more).toBeUndefined();
  });
});

describe("shared on X", () => {
  it("carries who shared a story into the paper", () => {
    const pages = layoutPaper(toNewsCandidates(NEWS_FIXTURE_FOUNDER, founderTaste()), {}, extras)!.pages;
    expect(pages.front.lead.sharedBy).toEqual({ count: 4, handles: ["rtenews", "IrishTimes", "MetEireann"] });
    expect(pages.work!.stories[0].sharedBy).toBeUndefined();
  });
  it("reads the field defensively", () => {
    const read = (sharedBy: unknown) => readNewsToday({ frontPage: [{ id: "a", headline: "A", url: "https://example.com/a", sources: [{ name: "S", url: "https://example.com" }], sharedBy }] }).frontPage[0].sharedBy;
    expect(read({ count: 3, handles: ["ok_handle", "bad handle!", 7, "a", "b", "c"] })).toEqual({ count: 3, handles: ["ok_handle", "a", "b"] });
    expect(read({ count: 0, handles: ["x"] })).toBeUndefined();
    expect(read({ count: 2 })).toEqual({ count: 2, handles: [] });
    expect(read("many")).toBeUndefined();
  });
});

describe("today's bowl (me3-6ptk.16)", () => {
  const piece = (id: string, medium: "read" | "listen" | "watch", extra: Record<string, unknown> = {}) => ({ id, headline: `Story ${id}`, url: `https://example.com/${id}`, sources: [{ name: `Outlet ${id}`, url: "https://example.com" }], medium, ...extra });
  const raw = {
    frontPage: [piece("f1", "read", { feeling: "know" }), piece("f2", "read", { feeling: "hopeful" }), piece("f3", "read", { feeling: "hopeful" }), piece("f4", "read")],
    byTopic: [{ topic: "surfing", stories: [piece("s1", "read", { feeling: "hopeful" })] }],
    local: [], media: [],
    followed: [piece("v1", "listen", { audioUrl: "https://example.com/v1.mp3" }), piece("v2", "listen"), piece("v3", "listen", { audioUrl: "https://example.com/v3.mp3" }), piece("v4", "listen", { audioUrl: "https://example.com/v4.mp3" }), piece("v5", "listen")],
    skimmed: { fearOutrage: 7, sponsored: 2, aiFiller: 3, sourcesLookedAt: 140 },
    meta: { considered: 60 },
  };
  const taste = (): SoupTaste => ({ ...founderTaste(), news: { ...founderTaste().news!, follows: [{ id: "a" }, { id: "b" }] as never } });
  const build = (data: unknown = raw) => {
    const news = readNewsToday(data);
    const candidates = toNewsCandidates(news, taste());
    const pages = layoutPaper(candidates, {}, extras)!.pages;
    return { news, candidates, pages, bowl: bowlFor(pages, candidates, { skimmed: news.skimmed, prefs: taste().news!, sauce: ["ai agents", "surfing"] }) };
  };

  it("reads Soup's feeling on each story and carries it into the paper", () => {
    const { news, pages } = build();
    expect(news.frontPage.map(story => story.feeling)).toEqual(["know", "hopeful", "hopeful", undefined]);
    expect(pages.front.lead.feeling).toBe("know");
    expect(readNewsToday({ frontPage: [piece("x", "read", { feeling: "angry" })] }).frontPage[0].feeling).toBeUndefined();
  });

  it("puts new episodes from followed voices in a Listen strip, ones that play here first", () => {
    const { pages } = build();
    expect(pages.media!.listen!.id).toBe("v1");
    expect(pages.media!.listens!.map(story => story.id)).toEqual(["v3", "v4", "v2"]);
  });

  it("labels the bowl with real counts", () => {
    const { pages, bowl } = build();
    expect(bowl).toMatchObject({ sources: 140, voices: 2, base: ["hopeful", "know"], bigStories: true, sauce: ["AI agents", "Surfing"], videos: 0 });
    expect(bowl.episodes).toBe(4);
    expect(bowl.fromSauce).toBe((pages.work?.stories.length || 0) + (pages.topics?.stories.length || 0));
    expect(bowl.fromVoices).toBe(4);
    expect(bowl.stories).toBe(paperPieces(pages).filter(story => story.medium === "read").length);
    expect(bowl.feelings).toEqual({ know: 1, hopeful: 3 });
    expect(bowl.skimmed).toEqual({ fearOutrage: 7, sponsored: 2, aiFiller: 3, total: 12 });
  });

  it("says nothing was reported when Soup doesn't send skimmed counts, and counts sources itself", () => {
    const { bowl } = build({ ...raw, skimmed: undefined });
    expect(bowl.skimmed).toBeNull();
    expect(bowl.sources).toBe(10);
    expect(readNewsToday({ skimmed: { fearOutrage: "lots" } }).skimmed).toBeNull();
  });
});
