import { describe, it, expect } from "vitest";
import { calculateReadinessScore } from "../src/intelligence/scorer.js";
import { detectFlakeRisksInDiff } from "../src/safety/diff-auditor.js";
import { applyShuffleFlag } from "../src/cli/commands/check.js";

describe("Flaky test detection & static flake guard", () => {
  it("deducts readiness points for flaky test suites", () => {
    const score = calculateReadinessScore(0, false, false, false, 0, 2);
    expect(score.score).toBe(60);
    expect(score.status).toBe("MODERATE RISK");
    expect(score.deductions).toContainEqual({
      reason: "2 flaky test suite(s) detected",
      points: 40,
    });
  });

  it("flags static flake anti-patterns in added test lines only", () => {
    const diff = [
      "+++ b/tests/session.test.ts",
      "+  await new Promise((r) => setTimeout(r, 100));",
      "+  const id = Math.random();",
      "+++ b/src/server.ts",
      "+  setTimeout(() => console.log('ok'), 50);",
    ].join("\n");

    const warnings = detectFlakeRisksInDiff(diff);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("setTimeout()");
    expect(warnings[1]).toContain("Math.random()");
  });

  it("appends shuffle flags for vitest, npm test, and go test", () => {
    expect(applyShuffleFlag("npm test")).toBe("npm test -- --sequence.shuffle");
    expect(applyShuffleFlag("npx vitest run")).toBe("npx vitest run --sequence.shuffle");
    expect(applyShuffleFlag("go vet ./... && go test ./...")).toBe("go vet ./... && go test -shuffle=on ./...");
  });
});
