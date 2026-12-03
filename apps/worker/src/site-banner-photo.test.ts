import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { BANNER_PHOTOS_PER_DAY, bannerPhotoPrompt, makeBannerPhoto, takeBannerPhoto } from "./site-banner-photo";
import type { Env } from "./types";

// Failure modes, written before the code: the photo ignores what the owner does or where; the prompt
// asks the model for lettering it garbles; an owner who said nothing gets a meaningless photo; one owner
// can generate without end, or one owner's use blocks another; the limit never resets; a failed or
// non-image answer reaches the wizard as a banner.
const fixtures: DatabaseSync[] = [];
afterEach(() => { fixtures.splice(0).forEach((raw) => raw.close()); });

function db() {
  const raw = new DatabaseSync(":memory:");
  fixtures.push(raw);
  const dir = new URL("../migrations/", import.meta.url);
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".sql")).sort()) raw.exec(readFileSync(new URL(name, dir), "utf8"));
  return { prepare(sql: string) {
    let values: unknown[] = [];
    const statement = {
      bind(...args: unknown[]) { values = args; return statement; },
      async first<T>() { return (raw.prepare(sql).get(...values as never[]) ?? null) as T | null; },
      async run() { return { meta: { changes: Number(raw.prepare(sql).run(...values as never[]).changes) } }; },
    };
    return statement;
  } };
}

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("the banner photo prompt", () => {
  it("pictures the owner's trade in their town and asks for no lettering", () => {
    const prompt = bannerPhotoPrompt({ trade: "Hairdresser", location: "Galway, Ireland" })!;
    expect(prompt).toContain("Hairdresser");
    expect(prompt).toContain("Galway");
    expect(prompt.toLowerCase()).toContain("no text");
  });

  it("falls back to the bio, and has nothing to picture without either", () => {
    expect(bannerPhotoPrompt({ trade: " ", bio: "I fix bikes and sell second-hand ones from my shed." })).toContain("fix bikes");
    expect(bannerPhotoPrompt({ trade: "", bio: "" })).toBeNull();
  });
});

describe("generating a banner photo", () => {
  it("returns the image, or nothing when the model fails or answers with something else", async () => {
    const env = (run: () => Promise<unknown>) => ({ AI: { run } }) as unknown as Env;
    expect((await makeBannerPhoto(env(async () => ({ image: PNG })), "a salon"))?.type).toBe("png");
    expect(await makeBannerPhoto(env(async () => { throw new Error("capacity"); }), "a salon")).toBeNull();
    expect(await makeBannerPhoto(env(async () => ({ image: btoa("not an image") })), "a salon")).toBeNull();
    expect(await makeBannerPhoto({} as Env, "a salon")).toBeNull();
  });
});

describe("the daily limit", () => {
  it(`allows ${BANNER_PHOTOS_PER_DAY} a day per owner and starts again the next day`, async () => {
    const env = { DB: db() } as unknown as Env;
    const day = new Date("2026-12-03T10:00:00Z");
    for (let i = 0; i < BANNER_PHOTOS_PER_DAY; i += 1) expect(await takeBannerPhoto(env, "owner-a", day)).toBe(true);
    expect(await takeBannerPhoto(env, "owner-a", day)).toBe(false);
    expect(await takeBannerPhoto(env, "owner-b", day)).toBe(true);
    expect(await takeBannerPhoto(env, "owner-a", new Date("2026-12-04T00:05:00Z"))).toBe(true);
  });
});
