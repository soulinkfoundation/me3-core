import type { AgentDomainServices } from "../../../packages/agent/src/tools";
import { ME3_CORE_VERSION } from "./core-version";
import { getMe3CloudApiOrigin } from "./sites";
import type { Env } from "./types";

/**
 * "Tell the ME3 team": with the owner's approval, ME3 reports something it could not do to hosted ME3,
 * which files it for the team. The report carries the four approved lines, the Core version and the plan;
 * nothing identifies the owner or the installation. Self-hosted Core sends nothing unless switched on.
 */
export function gapReportPlan(env: Pick<Env, "ME3_GAP_REPORTS" | "ME3_DEPLOYMENT_MODE">): string | null {
  const setting = env.ME3_GAP_REPORTS?.trim().toLowerCase() || "";
  if (setting === "off") return null;
  const managed = env.ME3_DEPLOYMENT_MODE?.trim().toLowerCase() === "managed";
  if (setting && setting !== "on") return setting.slice(0, 20);
  return managed ? "managed" : setting ? "core" : null;
}

export function createGapReportServices(env: Env): AgentDomainServices["feedback"] {
  const plan = gapReportPlan(env);
  if (!plan) return undefined;
  return {
    async reportGap(input, signal) {
      const response = await fetch(`${getMe3CloudApiOrigin(env)}/api/factory/gap-report`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...input, version: ME3_CORE_VERSION, plan }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      });
      if (response.status === 429) throw new Error("The ME3 team has had a lot of reports just now. Try again later.");
      if (!response.ok) throw new Error("The report couldn't be sent. Try again later.");
    },
  };
}
