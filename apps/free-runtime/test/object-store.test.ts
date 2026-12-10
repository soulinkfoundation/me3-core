import { describe, expect, it } from "vitest";
import { createObjectStore } from "../src/object-store";
import { countImage, countSearch, FREE_MADE_IMAGES_PER_MONTH, FREE_WEB_SEARCHES_PER_DAY, imagesLeft, localMonth, searchesLeft } from "../src/budget";
import { createSqliteHost } from "./sqlite-host";

const MB = 1024 * 1024;
const bytes = (size: number, fill = 7) => new Uint8Array(size).fill(fill);

// Failure modes: a photo comes back changed or cut short (parts over the 2 MB SQLite value limit), a free user
// stores more than their cap, a replaced or deleted photo still counts against it, or a full store fails silently.
describe("free photo storage", () => {
  it("keeps a photo larger than one part and gives it back byte for byte", async () => {
    const store = createObjectStore(createSqliteHost(), { maxObjectBytes: 5 * MB, maxTotalBytes: 50 * MB });
    const photo = new Uint8Array(2.5 * MB);
    for (let i = 0; i < photo.length; i++) photo[i] = i % 251;
    await store.put("assistant/owner/attachments/a.jpg", photo.buffer, { httpMetadata: { contentType: "image/jpeg" }, customMetadata: { kind: "image" } });
    const object = await store.get("assistant/owner/attachments/a.jpg");
    expect(object?.size).toBe(photo.length);
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(photo);
    expect(object?.customMetadata).toEqual({ kind: "image" });
    const headers = new Headers();
    object!.writeHttpMetadata(headers);
    expect(headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await new Response(object!.body).arrayBuffer())).toEqual(photo);
    expect(await store.get("missing")).toBeNull();
  });

  it("refuses a photo over the per-photo limit and anything past the total, in words the owner can act on", async () => {
    const store = createObjectStore(createSqliteHost(), { maxObjectBytes: 2 * MB, maxTotalBytes: 3 * MB });
    await expect(store.put("big", bytes(2 * MB + 1))).rejects.toMatchObject({ code: "storage_full" });
    await store.put("a", bytes(2 * MB));
    await expect(store.put("b", bytes(1.5 * MB))).rejects.toMatchObject({ code: "storage_full", message: expect.stringContaining("paid ME3 plan") });
    expect(await store.get("b")).toBeNull();
    expect(store.room()).toBe(1 * MB);
  });

  it("frees the space of a replaced or deleted photo", async () => {
    const store = createObjectStore(createSqliteHost(), { maxObjectBytes: 2 * MB, maxTotalBytes: 3 * MB });
    await store.put("a", bytes(2 * MB));
    await store.put("a", bytes(2 * MB, 9));
    expect(store.room()).toBe(1 * MB);
    expect(new Uint8Array(await (await store.get("a"))!.arrayBuffer())[0]).toBe(9);
    await store.delete(["a"]);
    expect(store.room()).toBe(3 * MB);
    expect(await store.head("a")).toBeNull();
  });
});

// Failure modes: a sixth search in a day, or yesterday's searches blocking today.
describe("free web searches", () => {
  it("allows five a day and renews on the user's next day", () => {
    let allowance = { day: "", count: 0 };
    for (let i = 0; i < FREE_WEB_SEARCHES_PER_DAY; i++) {
      expect(searchesLeft(allowance, "2026-12-09")).toBeGreaterThan(0);
      allowance = countSearch(allowance, "2026-12-09");
    }
    expect(FREE_WEB_SEARCHES_PER_DAY).toBe(5);
    expect(searchesLeft(allowance, "2026-12-09")).toBe(0);
    expect(searchesLeft(allowance, "2026-12-10")).toBe(5);
    expect(countSearch(allowance, "2026-12-10")).toEqual({ day: "2026-12-10", count: 1 });
  });
});

// Failure modes: a sixth image in a month, last month's images blocking this month, or months in the wrong zone.
describe("free made images", () => {
  it("allows five a month and renews at the user's new month", () => {
    let allowance = { month: "", count: 0 };
    for (let i = 0; i < FREE_MADE_IMAGES_PER_MONTH; i++) {
      expect(imagesLeft(allowance, "2026-12")).toBeGreaterThan(0);
      allowance = countImage(allowance, "2026-12");
    }
    expect(FREE_MADE_IMAGES_PER_MONTH).toBe(5);
    expect(imagesLeft(allowance, "2026-12")).toBe(0);
    expect(imagesLeft(allowance, "2027-01")).toBe(5);
    expect(countImage(allowance, "2027-01")).toEqual({ month: "2027-01", count: 1 });
  });

  it("counts months in the user's own time zone", () => {
    const newYearUtc = Date.UTC(2027, 0, 1, 2);
    expect(localMonth(newYearUtc, "UTC")).toBe("2027-01");
    expect(localMonth(newYearUtc, "America/New_York")).toBe("2026-12");
  });
});
