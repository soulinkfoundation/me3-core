import { api } from "../api";

const PAGE = 200;
const MAX_PAGES = 100;

// The notes list returns at most 200 rows a request; page through to get every note.
export async function fetchAllJournalArticles<T>(query = ""): Promise<T[]> {
  const all: T[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = `limit=${PAGE}&offset=${page * PAGE}${query ? `&${query}` : ""}`;
    const response = await api.get<{ articles?: T[] }>(`/journal/articles?${params}`);
    const rows = response.articles || [];
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return all;
}
