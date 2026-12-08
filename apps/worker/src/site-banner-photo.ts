// Banner photos of the owner's work, made with Workers AI: for the first site draft (from the scene the
// agent writes) and for the wizard's Generate button (from what the owner said they do). They are free
// to the owner, about $0.002 each, and not counted against any image allowance; the wizard is limited
// to a few a day so one owner cannot run up the bill.
import { imageDimensions } from "./site-images";
import type { Env } from "./types";

const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
export const BANNER_PHOTOS_PER_DAY = 5;
const LIMIT_ROUTE = "site_banner_photo";

/** A wide photo prompt for a scene. The model garbles any lettering, so it asks for none; an empty room keeps faces out. */
export function bannerScenePrompt(scene: string): string {
  return `Wide photograph: ${scene}. Nobody in frame, natural light, photorealistic, editorial. No text, no lettering, no signs, no logos.`;
}

/** The prompt for what the owner said they do and where, or null when they have said nothing to picture. */
export function bannerPhotoPrompt(input: { trade?: string; bio?: string; location?: string }): string | null {
  const clean = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
  const trade = clean(input.trade, 60);
  const bio = clean(input.bio, 240);
  const town = clean(input.location, 80);
  const where = town ? ` in ${town}` : "";
  if (trade) return bannerScenePrompt(`the place where a ${trade} works${where}, with the space, tools and things of that work`);
  if (bio) return bannerScenePrompt(`the place and things of this work${where}: ${bio}`);
  return null;
}

/** A 1536×768 photo for the prompt, or null when there is no image service or it gives no image. */
export async function makeBannerPhoto(env: Env, prompt: string): Promise<{ bytes: Uint8Array; type: "png" | "jpeg" } | null> {
  if (!env.AI) return null;
  try {
    const form = new FormData();
    form.set("prompt", prompt);
    form.set("width", "1536");
    form.set("height", "768");
    const request = new Request("https://banner-photo.invalid", { method: "POST", body: form });
    const ai = env.AI as unknown as { run(model: string, input: unknown, options?: unknown): Promise<unknown> };
    const output = await ai.run(MODEL, { multipart: { body: request.body, contentType: request.headers.get("content-type") } }, { signal: AbortSignal.timeout(30_000) });
    const image = output && typeof output === "object" ? (output as { image?: unknown }).image : null;
    if (typeof image !== "string") return null;
    const bytes = Uint8Array.from(atob(image), (char) => char.charCodeAt(0));
    const type = bytes[0] === 0x89 && bytes[1] === 0x50 ? "png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpeg" : null;
    if (!type || !imageDimensions(bytes.slice().buffer)) return null;
    return { bytes, type };
  } catch (error) {
    console.warn("Banner photo skipped:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Counts one wizard banner photo for the owner today (UTC). False once today's are used up. */
export async function takeBannerPhoto(env: Env, ownerId: string, now = new Date()): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  const row = await env.DB.prepare(
    `INSERT INTO auth_rate_limits (key, route, subject_hash, attempt_count, window_started_at)
     VALUES (?, ?, ?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET attempt_count = attempt_count + 1, updated_at = CURRENT_TIMESTAMP
     WHERE attempt_count < ?
     RETURNING attempt_count`,
  ).bind(`${LIMIT_ROUTE}:${ownerId}:${day}`, LIMIT_ROUTE, ownerId, day, BANNER_PHOTOS_PER_DAY).first<{ attempt_count: number }>();
  return Boolean(row);
}
