import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerGoalRoutes } from "./goals";
import { isCorePluginEnabled } from "../plugins";
import { suggestGoalSteps } from "../agent-goal-suggestions";
import type { AppHono } from "../http/types";

vi.mock("../plugins", () => ({ isCorePluginEnabled: vi.fn() }));
vi.mock("../goals", () => ({ getGoals: vi.fn(), updateGoals: vi.fn() }));
vi.mock("../agent-goal-suggestions", async (load) => ({
  ...(await load<typeof import("../agent-goal-suggestions")>()),
  suggestGoalSteps: vi.fn(),
}));

function appFor(ownerId: string | null = "alice") {
  const app = new Hono() as AppHono;
  registerGoalRoutes(app, { requireOwner: async () => ownerId, unauthorized: (c: any) => c.json({ error: "Unauthorized" }, 401) } as any);
  return app;
}
const post = (app: AppHono, body: unknown) => app.request("/api/tasks/goals/steps/suggestions", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCorePluginEnabled).mockResolvedValue(true);
});

// Contract shared with the apps: 200 {steps:[3]}, 400 bad_goal, 502 suggestions_failed.
describe("POST /api/tasks/goals/steps/suggestions", () => {
  it("returns three steps for the owner's goal", async () => {
    vi.mocked(suggestGoalSteps).mockResolvedValue(["Fill a bottle", "Swap one coffee", "Book a check-up"]);
    const res = await post(appFor(), { goal: "Drink more water", areaId: "health" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ steps: ["Fill a bottle", "Swap one coffee", "Book a check-up"] });
    expect(suggestGoalSteps).toHaveBeenCalledWith(undefined, "alice", { goal: "Drink more water", areaId: "health" });
  });

  it("rejects a missing or too-long goal before calling the model", async () => {
    for (const body of [{}, { goal: "" }, { goal: "x".repeat(121) }]) {
      const res = await post(appFor(), body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad_goal" });
    }
    expect(suggestGoalSteps).not.toHaveBeenCalled();
  });

  it("returns 502 when the model fails or gives too few steps", async () => {
    vi.mocked(suggestGoalSteps).mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(null);
    for (let i = 0; i < 2; i++) {
      const res = await post(appFor(), { goal: "Save more" });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: "suggestions_failed" });
    }
  });

  it("requires the owner", async () => {
    expect((await post(appFor(null), { goal: "Save more" })).status).toBe(401);
    expect(suggestGoalSteps).not.toHaveBeenCalled();
  });
});
