import { afterEach, describe, expect, it } from "vitest";
import { assertStorageRoom, getStorageUsage, MANAGED_STORAGE_LIMIT_BYTES, noteStorageWrite, resetStorageUsageCache, StorageFullError } from "./storage-usage";
import type { Env } from "./types";

afterEach(() => resetStorageUsageCache());

function bucket(sizes: number[]) {
  let calls = 0;
  return {
    calls: () => calls,
    list: async ({ cursor }: { cursor?: string }) => {
      calls += 1;
      const start = cursor ? Number(cursor) : 0;
      const page = sizes.slice(start, start + 2);
      const next = start + 2;
      return { objects: page.map((size) => ({ size })), truncated: next < sizes.length, cursor: String(next) };
    },
  };
}

function env(mode: string | undefined, sizes: number[], tier?: string) {
  const b = bucket(sizes);
  const DB = { prepare: () => ({ bind: () => ({ first: async () => (tier ? { value: JSON.stringify({ tier }) } : null) }) }) };
  return { env: { ME3_DEPLOYMENT_MODE: mode, SITE_ASSETS: b, DB } as unknown as Env, b };
}

describe("storage usage", () => {
  it("adds up every object across pages and reports the managed 50 GB limit", async () => {
    const { env: e } = env("managed", [10, 20, 30, 40, 50]);
    expect(await getStorageUsage(e)).toMatchObject({ usedBytes: 150, objectCount: 5, limitBytes: MANAGED_STORAGE_LIMIT_BYTES });
  });

  it("follows the plan: Free 10 GB, Starter 30 GB, Business 50 GB", async () => {
    const GB = 1024 ** 3;
    for (const [tier, gb] of [["free", 10], ["pro", 30], ["starter", 30], ["business", 50]] as const) {
      resetStorageUsageCache();
      expect((await getStorageUsage(env("managed", [1], tier).env))?.limitBytes).toBe(gb * GB);
    }
    resetStorageUsageCache();
    await expect(assertStorageRoom(env("managed", [10 * GB], "free").env, 1)).rejects.toThrow("10 GB");
  });

  it("has no limit on self-hosted installs", async () => {
    const { env: e } = env(undefined, [MANAGED_STORAGE_LIMIT_BYTES]);
    expect((await getStorageUsage(e))?.limitBytes).toBeNull();
    await expect(assertStorageRoom(e, 1)).resolves.toBeUndefined();
  });

  it("refuses an upload that would go past the limit, and counts new writes before the next listing", async () => {
    const { env: e, b } = env("managed", [MANAGED_STORAGE_LIMIT_BYTES - 100]);
    await expect(assertStorageRoom(e, 100)).resolves.toBeUndefined();
    noteStorageWrite(100);
    await expect(assertStorageRoom(e, 1)).rejects.toBeInstanceOf(StorageFullError);
    expect(b.calls()).toBe(1);
  });
});
