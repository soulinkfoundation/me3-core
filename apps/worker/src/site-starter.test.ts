import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { draftStarterSite, getOwnerProfileSite, inlineDraftImages, publishStarterSite, renderDraftPreviewHtml, setDraftTheme, setSiteTrade, starterSearchQuery } from "./site-starter";
import { getSiteFileText } from "./sites";
import type { Env } from "./types";

vi.mock("./network-directory", () => ({
  syncPublishedProfileToSoulinkDirectory: vi.fn(async () => {}),
  removePublishedProfileFromSoulinkDirectory: vi.fn(async () => {}),
}));

// Failure modes, written before the service: drafting publishes by accident (published_at or
// public/index.html change); the existing photo is dropped; a custom Mission is overwritten, or
// the fill-in-the-blanks template counts as a Mission; a second draft duplicates the clarity call
// or the About page; a non-link is kept; the chosen look is not saved or not previewed; the live
// site lacks the bio, the bookable call or the signup, or shows the draft-only testimonials block.
const fixtures: DatabaseSync[] = [];
afterEach(() => { fixtures.splice(0).forEach((raw) => raw.close()); vi.clearAllMocks(); });

function fixture(options: { mission?: string | null; avatar?: boolean } = {}) {
  const raw = new DatabaseSync(":memory:");
  fixtures.push(raw);
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".sql")).sort()) raw.exec(readFileSync(new URL(name, dir), "utf8"));
  raw.prepare("INSERT INTO owner_profile(id, name, username, timezone) VALUES('owner', 'Sam Rivera', 'samrivera', 'Europe/London')").run();
  raw.prepare("INSERT INTO sites(id, user_id, username, site_type, site_role) VALUES('site-1', 'owner', 'samrivera', 'profile', 'profile')").run();
  if (options.avatar !== false) {
    const seed = JSON.stringify({ version: "0.1", name: "Sam Rivera", handle: "samrivera", avatar: "files/avatar.png", visibility: "public" });
    raw.prepare("INSERT INTO site_files(site_id, path, content, content_type, size) VALUES('site-1', 'src/me.json', ?, 'application/json', ?)").run(Buffer.from(seed), seed.length);
  }
  if (options.mission) raw.prepare("INSERT INTO mission_dashboard_settings(user_id, settings_json, mission_statement) VALUES('owner', '{}', ?)").run(options.mission);
  const db = { prepare(sql: string) {
    let values: unknown[] = [];
    const statement = {
      bind(...args: unknown[]) { values = args.map((value) => value instanceof ArrayBuffer ? Buffer.from(value) : value); return statement; },
      async first<T>() { return (raw.prepare(sql).get(...values as never[]) ?? null) as T | null; },
      async all<T>() { return { results: raw.prepare(sql).all(...values as never[]) as T[] }; },
      async run() { return { meta: { changes: Number(raw.prepare(sql).run(...values as never[]).changes) } }; },
    };
    return statement;
  }, async batch() { throw new Error("batch unused"); } };
  return { raw, env: { DB: db, CORE_WEB_ORIGIN: "http://localhost:4000" } as unknown as Env };
}

const answer = {
  headline: "Career coach · Leeds and online",
  bio: "I help people in their 30s and 40s who've outgrown their jobs work out what's next.",
  location: "Leeds, UK",
  links: ["samrivera.co.uk", "https://instagram.com/samrivera.coach", "not a link"],
  about: "I spent twelve years in marketing before retraining as a coach.",
  services: ["6-week programme: six weekly video calls to plan and make your move", "Free 30-minute clarity call"],
  missionWho: "people who've outgrown their job", missionChange: "work out what's next", missionHow: "1:1 coaching over video",
};

describe("the search someone would type to find the owner", () => {
  it("keeps the headline's first clause and the town", () => {
    expect(starterSearchQuery("Career coach · Leeds and online", "Leeds, UK", [])).toBe("Career coach in Leeds");
    expect(starterSearchQuery("Career coach helping growth-focused professionals in their 30s", "Leeds, UK", [])).toBe("Career coach in Leeds");
    expect(starterSearchQuery("", "", [{ title: "Wedding cakes" }])).toBe("Wedding cakes");
    expect(starterSearchQuery("", "Cork, Ireland", [])).toBe("Cork");
  });
});

describe("the chat-drafted first site", () => {
  it("writes the source without publishing and keeps the photo", async () => {
    const f = fixture();
    const draft = await draftStarterSite(f.env, "owner", answer);
    expect(draft).toMatchObject({ username: "samrivera", theme: "warm", newsletter: true, previewPath: "/api/sites/samrivera/draft-preview-html", searchQuery: "Career coach in Leeds", hasPhoto: true });
    expect(draft.services).toEqual([{ title: "Free 30-minute clarity call", bookable: true }, { title: "6-week programme", bookable: false }]);
    const site = (await getOwnerProfileSite(f.env, "owner"))!;
    expect(site.published_at).toBeNull();
    expect(await getSiteFileText(f.env, "site-1", "public/index.html")).toBeNull();
    const profile = JSON.parse((await getSiteFileText(f.env, "site-1", "src/me.json"))!);
    expect(profile.avatar).toBe("files/avatar.png");
    expect(profile.bio).toContain(answer.bio);
    expect(profile.links).toEqual({ website: "https://samrivera.co.uk", instagram: "https://instagram.com/samrivera.coach" });
    expect(profile.intents.book.offers.map((offer: { id: string }) => offer.id)).toEqual(["clarity-call"]);
    expect(profile.intents.book.availability.timezone).toBe("Europe/London");
    expect(profile.intents.subscribe.enabled).toBe(true);
    expect(profile.services).toEqual([{ id: "offer-6-week-programme", title: "6-week programme", description: "six weekly video calls to plan and make your move" }]);
    expect(await getSiteFileText(f.env, "site-1", "src/about.md")).toContain("## Ways to work together");
    // A second draft replaces, never duplicates.
    await draftStarterSite(f.env, "owner", { ...answer, theme: "paper" });
    const again = JSON.parse((await getSiteFileText(f.env, "site-1", "src/me.json"))!);
    expect(again.intents.book.offers).toHaveLength(1);
    expect(again.pages.filter((page: { slug: string }) => page.slug === "about")).toHaveLength(1);
    expect(again.extensions["me3.app/site"].theme).toBe("paper");
  });

  it("keeps the name the owner typed over one guessed from their email", async () => {
    const f = fixture();
    f.raw.prepare("UPDATE owner_profile SET name = 'Samrivera' WHERE id = 'owner'").run();
    expect((await draftStarterSite(f.env, "owner", answer)).name).toBe("Sam Rivera");
    const bare = fixture({ avatar: false });
    expect((await draftStarterSite(bare.env, "owner", answer)).name).toBe("Sam Rivera");
  });

  it("fills an unset or template Mission and leaves a written one alone", async () => {
    const template = fixture({ mission: "I help [who] [the change you want for them] by [how you help]." });
    await draftStarterSite(template.env, "owner", answer);
    expect(template.raw.prepare("SELECT mission_statement FROM mission_dashboard_settings WHERE user_id='owner'").get()).toEqual({ mission_statement: "I help people who've outgrown their job work out what's next by 1:1 coaching over video." });
    const written = fixture({ mission: "I help founders ship, because shipping matters." });
    await draftStarterSite(written.env, "owner", answer);
    expect(written.raw.prepare("SELECT mission_statement FROM mission_dashboard_settings WHERE user_id='owner'").get()).toEqual({ mission_statement: "I help founders ship, because shipping matters." });
  });

  it("saves the chosen look, previews a look without saving it, and publishes through the real pipeline", async () => {
    const f = fixture();
    await draftStarterSite(f.env, "owner", answer);
    const site = (await getOwnerProfileSite(f.env, "owner"))!;
    expect(await setDraftTheme(f.env, site, "meadow")).toBe("meadow");
    expect(JSON.parse((await getSiteFileText(f.env, "site-1", "src/me.json"))!).extensions["me3.app/site"].theme).toBe("meadow");
    const preview = (await renderDraftPreviewHtml(f.env, site, "paper"))!;
    expect(preview).toContain('data-vibe="paper"');
    expect(preview).toContain("Only you see this");
    expect(JSON.parse((await getSiteFileText(f.env, "site-1", "src/me.json"))!).extensions["me3.app/site"].theme).toBe("meadow");

    const published = await publishStarterSite(f.env, "owner");
    expect(published.publishedAt).toBeTruthy();
    expect(published.searchQuery).toBe("Career coach in Leeds");
    expect((await getOwnerProfileSite(f.env, "owner"))!.published_at).toBeTruthy();
    const html = (await getSiteFileText(f.env, "site-1", "public/index.html"))!;
    expect(html).toContain('data-vibe="meadow"');
    expect(html).toContain("outgrown their jobs");
    expect(html).toContain("Free 30-minute clarity call");
    expect(html).toContain("data-newsletter-form");
    expect(html).not.toContain("Only you see this");
    const meJson = JSON.parse((await getSiteFileText(f.env, "site-1", "public/me.json"))!);
    expect(meJson.services).toEqual([
      expect.objectContaining({ id: "service:clarity-call", durationMinutes: 30, availability: "calendar", status: "active" }),
      expect.objectContaining({ id: "service:offer-6-week-programme", title: "6-week programme", availability: "manual" }),
    ]);
    expect(meJson.services.some((service: { price?: unknown }) => service.price)).toBe(false);
  });
});

describe("the draft's banner photo (made free, with Workers AI)", () => {
  // Failure modes, written before the change: the draft has no photo even though the owner said what
  // they do; the picture is the wrong shape or asks the model for lettering it garbles; the owner's
  // own banner is replaced; a failed or missing image service stops the draft; the image is charged
  // to the owner; a second draft keeps a stale ME3 banner for a different trade.
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  function withAi(f: ReturnType<typeof fixture>, run: (model: string, input: { multipart: { body: ReadableStream; contentType: string } }) => Promise<unknown>) {
    const calls: Array<{ model: string; form: FormData }> = [];
    (f.env as unknown as { AI: unknown }).AI = { run: async (model: string, input: { multipart: { body: ReadableStream; contentType: string } }) => {
      calls.push({ model, form: await new Response(input.multipart.body, { headers: { "Content-Type": input.multipart.contentType } }).formData() });
      return run(model, input);
    } };
    return calls;
  }
  const scene = "a bright modern hair salon in Galway, styling chairs and round mirrors";

  it("makes a wide photo of the owner's work, sets it as the banner and shows it full width", async () => {
    const f = fixture();
    const calls = withAi(f, async () => ({ image: PNG }));
    await draftStarterSite(f.env, "owner", { ...answer, bannerScene: scene });
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe("@cf/black-forest-labs/flux-2-klein-4b");
    expect([calls[0].form.get("width"), calls[0].form.get("height")]).toEqual(["1536", "768"]);
    const prompt = String(calls[0].form.get("prompt"));
    expect(prompt).toContain(scene);
    expect(prompt.toLowerCase()).toContain("no text");
    const profile = JSON.parse((await getSiteFileText(f.env, "site-1", "src/me.json"))!);
    expect(profile.banner).toBe("files/draft-banner.png");
    expect(profile.extensions["me3.app/site"].layout).toBe("cover");
    expect(f.raw.prepare("SELECT content_type FROM site_files WHERE site_id='site-1' AND path='public/files/draft-banner.png'").get()).toEqual({ content_type: "image/png" });
    expect(f.raw.prepare("SELECT COUNT(*) AS n FROM ai_usage_events").get()).toEqual({ n: 0 });
    // A second draft makes a fresh one for what the owner now says they do.
    await draftStarterSite(f.env, "owner", { ...answer, bannerScene: "a small bakery counter in Cork" });
    expect(calls).toHaveLength(2);
    expect(String(calls[1].form.get("prompt"))).toContain("bakery");
  });

  it("keeps a banner the owner chose and never asks for a new one", async () => {
    const f = fixture();
    const seed = JSON.stringify({ version: "0.1", name: "Sam Rivera", handle: "samrivera", avatar: "files/avatar.png", banner: "files/my-shop.jpg", visibility: "public" });
    f.raw.prepare("UPDATE site_files SET content = ? WHERE site_id='site-1' AND path='src/me.json'").run(Buffer.from(seed));
    const calls = withAi(f, async () => ({ image: PNG }));
    await draftStarterSite(f.env, "owner", { ...answer, bannerScene: scene });
    expect(calls).toHaveLength(0);
    expect(JSON.parse((await getSiteFileText(f.env, "site-1", "src/me.json"))!).banner).toBe("files/my-shop.jpg");
  });

  it("still drafts, without a banner, when the image fails, is not an image, or there is no image service or scene", async () => {
    for (const run of [async () => { throw new Error("capacity"); }, async () => ({ image: btoa("not an image") })]) {
      const f = fixture();
      withAi(f, run);
      const draft = await draftStarterSite(f.env, "owner", { ...answer, bannerScene: scene });
      expect(draft.username).toBe("samrivera");
      const profile = JSON.parse((await getSiteFileText(f.env, "site-1", "src/me.json"))!);
      expect(profile.banner).toBeUndefined();
      expect(profile.extensions["me3.app/site"].layout).toBeUndefined();
    }
    const noAi = fixture();
    await draftStarterSite(noAi.env, "owner", { ...answer, bannerScene: scene });
    expect(JSON.parse((await getSiteFileText(noAi.env, "site-1", "src/me.json"))!).banner).toBeUndefined();
    const noScene = fixture();
    const calls = withAi(noScene, async () => ({ image: PNG }));
    await draftStarterSite(noScene.env, "owner", answer);
    expect(calls).toHaveLength(0);
  });
});

describe("inlineDraftImages", () => {
  // Failure modes: an unpublished site's photo shows broken in the app's draft card;
  // remote, missing or non-image files get swapped; oversized files bloat the page.
  it("inlines the site's own images and leaves everything else alone", async () => {
    const html = '<img class="site-hero__avatar" src="https://me.example/media/a.png"><img src="media/b.png"><img src="https://cdn.example/x.png"><img src="media/missing.png"><img src="media/page.html">';
    const read = async (path: string) => path === "media/a.png" || path === "media/b.png"
      ? new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/png" } })
      : path === "media/page.html" ? new Response("<p>", { headers: { "Content-Type": "text/html" } }) : new Response(null, { status: 404 });
    const out = await inlineDraftImages(html, "https://me.example/", read);
    expect(out).toContain('class="site-hero__avatar" src="data:image/png;base64,AQID"');
    expect(out).toContain('<img src="data:image/png;base64,AQID">');
    expect(out).toContain('src="https://cdn.example/x.png"');
    expect(out).toContain('src="media/missing.png"');
    expect(out).toContain('src="media/page.html"');
  });
});

describe("what you do, kept as the site's trade (me3-6ptk.15)", () => {
  // Failure modes: News setup's answer never reaches me.json; a draft site is published by it; a live
  // site keeps the old trade on its public me.json; clearing the answer leaves the old trade behind.
  it("writes the draft's source and leaves it unpublished", async () => {
    const f = fixture();
    expect(await setSiteTrade(f.env, "owner", "  Career   coach ")).toBe(true);
    expect(JSON.parse(await getSiteFileText(f.env, "site-1", "src/me.json") || "{}").trade).toBe("Career coach");
    expect(await getSiteFileText(f.env, "site-1", "public/me.json")).toBeNull();
    expect(f.raw.prepare("SELECT published_at FROM sites WHERE id = 'site-1'").get()).toEqual({ published_at: null });
  });

  it("publishes a live site again so its public me.json says it, and clears it when emptied", async () => {
    const f = fixture();
    f.raw.prepare("UPDATE sites SET published_at = datetime('now') WHERE id = 'site-1'").run();
    await setSiteTrade(f.env, "owner", "Nurse");
    expect(JSON.parse(await getSiteFileText(f.env, "site-1", "public/me.json") || "{}").trade).toBe("Nurse");
    await setSiteTrade(f.env, "owner", null);
    expect(JSON.parse(await getSiteFileText(f.env, "site-1", "src/me.json") || "{}")).not.toHaveProperty("trade");
  });

  it("has nothing to write without a site source", async () => {
    const f = fixture({ avatar: false });
    expect(await setSiteTrade(f.env, "owner", "Nurse")).toBe(false);
  });
});
