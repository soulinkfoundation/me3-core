import { describe, expect, it } from "vitest";
import { readGoalSteps, readGoalStepsInput, readGoalSuggestions, writeGoalSteps, writeGoalSuggestions } from "./agent-goal-suggestions";
import type { AgentModel } from "../../../packages/agent/src/types";

// Failure modes: generic or duplicate goals, two for one area, unknown areas,
// over-long text, a goal the owner already has, or prose instead of the tool call.
describe("starter goal suggestions", () => {
  it("keeps three distinct, bounded goals in known areas the owner doesn't have", () => {
    expect(readGoalSuggestions([
      { areaId: "health", title: "Walk by the Lee three lunchtimes a week.", help: "ME3 can nudge you at 12:30." },
      { areaId: "health", title: "Swim on Saturdays", help: "ME3 can remind you." },
      { areaId: "career", title: "Ship it", help: "ME3 can help." },
      { areaId: "work", title: "Book two clarity calls", help: "ME3 can add a task." },
      { areaId: "joy", title: "x".repeat(61), help: "ME3 can remind you." },
      { areaId: "home", title: "Clear the desk", help: "ME3 can remind you on Saturdays." },
      { areaId: "finances", title: "Price my coaching", help: "ME3 can add a task." },
    ], ["book two clarity calls"])).toEqual([
      { areaId: "health", title: "Walk by the Lee three lunchtimes a week", help: "ME3 can nudge you at 12:30." },
      { areaId: "home", title: "Clear the desk", help: "ME3 can remind you on Saturdays." },
      { areaId: "finances", title: "Price my coaching", help: "ME3 can add a task." },
    ]);
    expect(readGoalSuggestions("nope")).toEqual([]);
  });

  it("forces the tool call and sends the wheel and snapshot", async () => {
    let seen: Parameters<AgentModel["step"]>[0] | undefined;
    const model = { id: "fast", async step(step) {
      seen = step;
      return { text: "", toolCalls: [{ id: "1", name: "core_goal_suggestions", arguments: { goals: [{ areaId: "spirituality", title: "Sit for ten minutes before calls", help: "ME3 can remind you each morning." }] } }] };
    } } as AgentModel;
    const goals = await writeGoalSuggestions(model, { ownerSnapshot: "Coach in Ireland", wheel: [{ areaId: "spirituality", score: 3 }], existingGoals: [] }, new AbortController().signal);
    expect(goals).toEqual([{ areaId: "spirituality", title: "Sit for ten minutes before calls", help: "ME3 can remind you each morning." }]);
    expect(seen?.toolChoice).toBe("core_goal_suggestions");
    expect(String(seen?.messages[1].content)).toContain("Coach in Ireland");
  });
});

// Failure modes: fewer than three usable steps, numbered or bulleted steps, duplicates,
// steps too long to fit a task row, a goal too long for the contract, or prose instead of the tool call.
describe("first steps for a goal", () => {
  it("keeps exactly three distinct, trimmed steps of at most 70 characters", () => {
    expect(readGoalSteps([
      "1. Put walking shoes by the door tonight.",
      "  - Walk   round the block after dinner ",
      "x".repeat(71),
      "put walking shoes by the door tonight",
      "Ask Sam to join a Saturday walk!",
      "Plan a longer walk for Sunday",
    ])).toEqual(["Put walking shoes by the door tonight", "Walk round the block after dinner", "Ask Sam to join a Saturday walk"]);
    expect(readGoalSteps(["One", "One", "Two"])).toBeNull();
    expect(readGoalSteps(["One", "", 3, "Two"])).toBeNull();
    expect(readGoalSteps("nope")).toBeNull();
  });

  it("accepts a goal of 1 to 120 characters and drops unknown areas", () => {
    expect(readGoalStepsInput({ goal: "  Walk  more ", areaId: "health" })).toEqual({ goal: "Walk more", areaId: "health" });
    expect(readGoalStepsInput({ goal: "Walk more", areaId: "career" })).toEqual({ goal: "Walk more", areaId: null });
    expect(readGoalStepsInput({ goal: "x".repeat(120) })?.goal).toHaveLength(120);
    expect(readGoalStepsInput({ goal: "x".repeat(121) })).toBeNull();
    expect(readGoalStepsInput({ goal: "   " })).toBeNull();
    expect(readGoalStepsInput({ goal: 4 })).toBeNull();
    expect(readGoalStepsInput(null)).toBeNull();
  });

  it("forces the tool call and sends the goal, area and light owner context", async () => {
    let seen: Parameters<AgentModel["step"]>[0] | undefined;
    const model = { id: "fast", async step(step) {
      seen = step;
      return { text: "", toolCalls: [{ id: "1", name: "core_goal_first_steps", arguments: { steps: ["Fill a water bottle each morning", "Swap one coffee for water", "Book a check-up with the GP"] } }] };
    } } as AgentModel;
    const steps = await writeGoalSteps(model, { goal: "Drink more water", areaId: "health", owner: { bio: "Coach in Ireland", timezone: "Europe/Dublin", locale: "en-IE" } }, new AbortController().signal);
    expect(steps).toEqual(["Fill a water bottle each morning", "Swap one coffee for water", "Book a check-up with the GP"]);
    expect(seen?.toolChoice).toBe("core_goal_first_steps");
    const sent = JSON.parse(String(seen?.messages[1].content));
    expect(sent).toMatchObject({ goal: "Drink more water", area: "health", owner: { bio: "Coach in Ireland", timezone: "Europe/Dublin" } });
  });

  it("returns null when the model answers in prose", async () => {
    const model = { id: "fast", async step() { return { text: "Here are some steps", toolCalls: [] }; } } as unknown as AgentModel;
    expect(await writeGoalSteps(model, { goal: "Save more", areaId: null, owner: {} }, new AbortController().signal)).toBeNull();
  });
});
