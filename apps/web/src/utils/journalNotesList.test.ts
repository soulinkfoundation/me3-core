import { describe, expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
vi.mock("../api", () => ({ api: { get } }));

import { fetchAllJournalArticles } from "./journalNotesList";

describe("fetchAllJournalArticles", () => {
  it("pages past the 200-note cap until a short page", async () => {
    const page = (n: number, from: number) => ({ articles: Array.from({ length: n }, (_, i) => ({ id: String(from + i) })) });
    get.mockResolvedValueOnce(page(200, 0)).mockResolvedValueOnce(page(200, 200)).mockResolvedValueOnce(page(38, 400));
    const notes = await fetchAllJournalArticles<{ id: string }>("preview=1");
    expect(notes).toHaveLength(438);
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      "/journal/articles?limit=200&offset=0&preview=1",
      "/journal/articles?limit=200&offset=200&preview=1",
      "/journal/articles?limit=200&offset=400&preview=1",
    ]);
  });
});
