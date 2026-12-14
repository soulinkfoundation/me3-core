import { readCachedManagedPlanTier } from "./managed-ai-billing";
import type { Env } from "./types";

// Managed storage follows the plan: Free 10 GB, Starter 30 GB, Business 50 GB. Self-hosted installs pay
// Cloudflare directly, so no limit. Until Cloud reports a plan, the Business amount applies so nobody is blocked.
const GB = 1024 ** 3;
export const MANAGED_STORAGE_LIMIT_BYTES = 50 * GB;
const PLAN_STORAGE_BYTES: Record<string, number> = { free: 10 * GB, starter: 30 * GB, pro: 30 * GB, business: 50 * GB };
const CACHE_MS = 5 * 60 * 1000;
const MAX_LIST_PAGES = 2000;

export type StorageUsage = { usedBytes: number; limitBytes: number | null; objectCount: number; measuredAt: string };

let cached: { usage: StorageUsage; at: number } | null = null;

export async function storageLimitBytes(env: Env): Promise<number | null> {
  if (env.ME3_DEPLOYMENT_MODE?.trim().toLowerCase() !== "managed") return null;
  const tier = await readCachedManagedPlanTier(env).catch(() => null);
  return (tier && PLAN_STORAGE_BYTES[tier]) || MANAGED_STORAGE_LIMIT_BYTES;
}

// Counts everything in the bucket (files, email, images, site media), so the number matches the bill.
// Listing is cached for a few minutes; writes made through noteStorageWrite keep the cached total current.
export async function getStorageUsage(env: Env, options: { fresh?: boolean } = {}): Promise<StorageUsage | null> {
  if (!env.SITE_ASSETS) return null;
  const limitBytes = await storageLimitBytes(env);
  if (!options.fresh && cached && Date.now() - cached.at < CACHE_MS) return { ...cached.usage, limitBytes };
  let usedBytes = 0;
  let objectCount = 0;
  let cursor: string | undefined;
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const listed = await env.SITE_ASSETS.list({ cursor, limit: 1000 });
    for (const object of listed.objects) {
      usedBytes += object.size;
      objectCount += 1;
    }
    if (!listed.truncated) break;
    cursor = listed.cursor;
  }
  const usage = { usedBytes, limitBytes, objectCount, measuredAt: new Date().toISOString() };
  cached = { usage, at: Date.now() };
  return usage;
}

export function noteStorageWrite(bytes: number) {
  if (cached && bytes > 0) cached.usage = { ...cached.usage, usedBytes: cached.usage.usedBytes + bytes };
}

export class StorageFullError extends Error {
  status = 413 as const;
}

// Refuse a new upload that would take a managed install past its limit. Nothing already stored is touched.
export async function assertStorageRoom(env: Env, incomingBytes: number): Promise<void> {
  const limit = await storageLimitBytes(env);
  if (limit === null) return;
  const usage = await getStorageUsage(env);
  if (!usage) return;
  if (usage.usedBytes + Math.max(0, incomingBytes) > limit) {
    throw new StorageFullError(
      `Your ME3 storage is full (${Math.round(limit / GB)} GB). Delete files you no longer need, then try again.`,
    );
  }
}

export function resetStorageUsageCache() {
  cached = null;
}
