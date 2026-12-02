import type { Env } from "./types";

/**
 * The people ME3 found in a turn (core_people_search), saved with the reply so the person
 * cards are still there when the conversation is reopened. Chat rebuilds the rows from it.
 */
const PEOPLE_TOOL = "core_people_search";
const MAX_BYTES = 32_000;

export function readAgentPeopleResult(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const results = (value as Record<string, unknown>).results;
  if (!Array.isArray(results) || !results.length) return null;
  return JSON.stringify(value).length <= MAX_BYTES ? value as Record<string, unknown> : null;
}

/** The turn's last successful people search, or null. */
export async function loadAgentPeopleResult(env: Env, scope: { ownerId: string; turnId: string }): Promise<Record<string, unknown> | null> {
  const rows = await env.DB.prepare(
    `SELECT data_json FROM me3_agent_stream_events
     WHERE owner_id = ? AND turn_id = ? AND event = 'tool' AND data_json LIKE '%${PEOPLE_TOOL}%' ORDER BY seq`,
  ).bind(scope.ownerId, scope.turnId).all<{ data_json: string }>().catch(() => null);
  let found: Record<string, unknown> | null = null;
  for (const row of rows?.results || []) {
    let data: { toolName?: unknown; state?: unknown; result?: { status?: unknown; data?: unknown } };
    try { data = JSON.parse(row.data_json); } catch { continue; }
    if (data.toolName !== PEOPLE_TOOL || data.state !== "complete" || data.result?.status !== "ok") continue;
    found = readAgentPeopleResult(data.result.data) || found;
  }
  return found;
}
