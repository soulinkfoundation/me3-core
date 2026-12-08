import { afterEach, describe, expect, it, vi } from "vitest";
import { createDomainTools } from "../../../packages/agent/src/tools";
import { visibleTools } from "../../../packages/agent/src/tool-groups";
import type { AgentToolContext } from "../../../packages/agent/src/types";
import { isToolAvailable } from "./agent-runtime";
import { createGapReportServices, gapReportPlan } from "./gap-reports";
import type { Env } from "./types";

// Failure modes: a report leaves before the owner sees its words; a self-hosted Core phones home without
// being asked; the owner or installation can be identified from the report; a developer install is offered
// both this and Send to Claude; the tool hides behind a loader, so the model never thinks to offer it.
function toolContext(services: unknown, approved = false) {
  return { db: {}, ownerId: "owner", messageText: "", signal: new AbortController().signal, enabledPluginIds: new Set(), services, approved } as unknown as AgentToolContext;
}
const tool = () => createDomainTools().find(candidate => candidate.name === "core_feedback_gap_report")!;

afterEach(() => vi.unstubAllGlobals());

describe("Tell the ME3 team", () => {
  it("sends only on managed installs or where switched on, and never when switched off", () => {
    expect(gapReportPlan({})).toBeNull();
    expect(gapReportPlan({ ME3_DEPLOYMENT_MODE: "self_hosted" })).toBeNull();
    expect(gapReportPlan({ ME3_DEPLOYMENT_MODE: "managed" })).toBe("managed");
    expect(gapReportPlan({ ME3_DEPLOYMENT_MODE: "managed", ME3_GAP_REPORTS: "off" })).toBeNull();
    expect(gapReportPlan({ ME3_DEPLOYMENT_MODE: "self_hosted", ME3_GAP_REPORTS: "on" })).toBe("core");
    expect(gapReportPlan({ ME3_DEPLOYMENT_MODE: "self_hosted", ME3_GAP_REPORTS: "free" })).toBe("free");
    expect(createGapReportServices({} as Env)).toBeUndefined();
  });

  it("asks the owner first, then sends the approved lines with the version and plan and nothing about the owner", async () => {
    const posts: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      posts.push({ url, body: JSON.parse(String(init.body)) });
      return new Response("{}");
    });
    const feedback = createGapReportServices({ ME3_DEPLOYMENT_MODE: "managed" } as Env);
    const args = { area: "journal", asked: "Fix typos in a note", missing: "Notes can be read but not changed" };
    expect(tool()).toMatchObject({ approval: "required", effect: "external" });

    const pending = await tool().execute(args, toolContext({ feedback }));
    expect(pending).toMatchObject({ status: "needs_approval", approval: { title: "Tell the ME3 team", summary: args.missing, asked: args.asked } });
    expect(posts).toEqual([]);

    expect(await tool().execute(args, toolContext({ feedback }, true))).toMatchObject({ status: "ok", data: { sent: true } });
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe("https://api.me3.app/api/factory/gap-report");
    expect(Object.keys(posts[0].body).sort()).toEqual(["area", "asked", "missing", "plan", "version", "wanted"]);
    expect(posts[0].body).toMatchObject({ ...args, plan: "managed", version: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
  });

  it("tells the owner when the report could not be sent", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 429 }));
    const feedback = createGapReportServices({ ME3_GAP_REPORTS: "on" } as Env);
    const result = await tool().execute({ area: "other", asked: "a", missing: "b" }, toolContext({ feedback }, true));
    expect(result).toMatchObject({ status: "error", error: expect.stringContaining("Try again later") });
    expect(await tool().execute({ area: "other", asked: "a", missing: "b" }, toolContext({}, true))).toMatchObject({ status: "error" });
  });

  it("is in view without a loader, hidden where reports are off, and gives way to Send to Claude", () => {
    expect(visibleTools(createDomainTools(), []).map(candidate => candidate.name)).toContain("core_feedback_gap_report");
    const feedback = { reportGap: async () => {} };
    expect(isToolAvailable("core_feedback_gap_report", { feedback } as never)).toBe(true);
    expect(isToolAvailable("core_feedback_gap_report", {} as never)).toBe(false);
    expect(isToolAvailable("core_feedback_gap_report", { feedback, coding: {} } as never)).toBe(false);
  });
});
