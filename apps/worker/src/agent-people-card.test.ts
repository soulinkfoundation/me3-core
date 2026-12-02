import { describe, expect, it } from "vitest";
import { readAgentPeopleResult } from "./agent-people-card";

describe("saved people results", () => {
  it("keeps a people search result with people in it", () => {
    const value = { results: [{ name: "Tester", url: "https://tester.me3.app" }] };
    expect(readAgentPeopleResult(value)).toEqual(value);
  });

  it("drops empty, malformed and oversized results", () => {
    expect(readAgentPeopleResult({ results: [] })).toBeNull();
    expect(readAgentPeopleResult([{ name: "x" }])).toBeNull();
    expect(readAgentPeopleResult(null)).toBeNull();
    expect(readAgentPeopleResult({ results: [{ bio: "x".repeat(40_000) }] })).toBeNull();
  });
});
