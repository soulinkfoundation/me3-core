import { describe, expect, it } from "vitest";
import { newsBillLines, newsCardItems, newsCardPick, newsCardPlace, newsEventWhen, newsFeelingTag, newsPageKinds, type NewsBowl, type NewsPaper } from "./news";

const bowl: NewsBowl = {
  sources: 212, voices: 3, fromVoices: 2, base: ["hopeful", "know"], bigStories: true, sauce: ["Coaching", "Yoga"], fromSauce: 4,
  stories: 14, episodes: 2, videos: 1, feelings: { know: 3, hopeful: 6 }, skimmed: { fearOutrage: 38, sponsored: 2, aiFiller: 4, total: 44 },
};

describe("today's bowl, as the bill (me3-6ptk.25)", () => {
  it("lists what was served, then what was skimmed off", () => {
    expect(newsBillLines(bowl, 9)).toEqual([
      { label: "14 stories", value: "🌱6 📡3" },
      { label: "2 episodes · 1 video", value: "~9 min" },
      { label: "Your sauce", value: "4" },
      { label: "People you follow", value: "2" },
      { label: "Skimmed: fear, outrage", value: "−38", quiet: true },
      { label: "Skimmed: AI filler, ads", value: "−6", quiet: true },
    ]);
  });
  it("leaves out what Soup didn't report", () => {
    const lines = newsBillLines({ ...bowl, skimmed: null, fromVoices: 0, episodes: 0, videos: 0, stories: 1, feelings: {} }, 1);
    expect(lines).toEqual([{ label: "1 story", value: "" }, { label: "Reading time", value: "~1 min" }, { label: "Your sauce", value: "4" }]);
  });
  it("tags a story with its feeling", () => {
    expect(newsFeelingTag({ feeling: "connected" })).toBe("🤝 Connected");
    expect(newsFeelingTag({})).toBe("");
  });
});

describe("reading order (me3-6ptk.25)", () => {
  const story = { id: "x", headline: "X", summary: "", url: "https://example.com", source: "S", medium: "read" as const };
  const pages = (extra: Partial<NewsPaper["pages"]> = {}) => ({ pages: { front: { lead: story, briefs: [] }, work: null, media: { video: null, listen: null }, topics: null, near: { city: "Galway", weather: null, local: story, good: null }, ...extra } });
  it("follows the order the paper sends, keeping only pages it has", () => {
    expect(newsPageKinds(pages({ order: ["near", "media", "work", "front"] }))).toEqual(["near", "media", "front", "end"]);
  });
  it("reads an older paper in the old order", () => {
    expect(newsPageKinds(pages())).toEqual(["front", "media", "near", "end"]);
  });
});

describe("what's on date block", () => {
  const now = new Date("2026-11-30T09:00:00Z");
  it("says tonight with the time on the day, else the weekday and date", () => {
    expect(newsEventWhen("2026-11-30T20:00:00Z", now, "Europe/Dublin")).toEqual({ day: "Tonight", big: "20:00" });
    expect(newsEventWhen("2026-12-05T11:00:00Z", now, "Europe/Dublin")).toEqual({ day: "Sat", big: "5" });
    expect(newsEventWhen("soon", now)).toBeNull();
  });
});

describe("the Home card (me3-6ptk.26)", () => {
  const story = (id: string, medium: "read" | "watch" = "read") => ({ id, headline: id, summary: "", url: `https://example.com/${id}`, source: "S", medium });
  const paper = { pages: {
    order: ["near", "media", "work", "front"] as Array<"near" | "media" | "work" | "front">,
    front: { lead: story("world"), briefs: [] }, work: { topics: [], stories: [story("work")] }, topics: null,
    media: { video: story("reel", "watch"), listen: null },
    near: { city: "Limerick", weather: { emoji: "🌧️", temp: "14°", text: "Drizzle" }, local: story("local"), good: null },
  } };
  it("takes one story from each of the first pages, in the paper's order", () => {
    expect(newsCardItems(paper).map(item => [item.story.id, item.page])).toEqual([["local", "near"], ["reel", "media"], ["work", "work"]]);
  });
  it("shows one at a time, turn by turn", () => {
    const items = newsCardItems(paper);
    expect([0, 1, 2, 3].map(turn => newsCardPick(items, turn)?.story.id)).toEqual(["local", "reel", "work", "local"]);
    expect(newsCardPick([], 4)).toBeNull();
  });
  it("puts the town and the weather in the header", () => {
    expect(newsCardPlace(paper)).toBe("Limerick · 🌧️ 14°");
    expect(newsCardPlace({ pages: { ...paper.pages, near: null } })).toBe("");
  });
});
