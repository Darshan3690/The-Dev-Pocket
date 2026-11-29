import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { filterFilesByGlobs, detectMonorepoWorkspaces } from "../src/core/change-planner.js";

describe("Change planner monorepo & glob utilities", () => {
  it("filters files using glob patterns", () => {
    const files = [
      "packages/api/src/index.ts",
      "packages/web/src/App.tsx",
      "services/auth/main.go",
      "README.md",
    ];
    expect(filterFilesByGlobs(files, ["packages/api/**"])).toEqual(["packages/api/src/index.ts"]);
    expect(filterFilesByGlobs(files, ["**/*.go"])).toEqual(["services/auth/main.go"]);
    expect(filterFilesByGlobs(files, undefined)).toEqual(files);
  });

  it("detects monorepo workspace configs", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibeci-mono-"));
    fs.writeFileSync(path.join(dir, "pnpm-workspace.yaml"), "packages:\n  - 'packages/*'\n");
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
    const workspaces = detectMonorepoWorkspaces(dir);
    expect(workspaces).toContain("pnpm-workspace.yaml");
    expect(workspaces).toContain("package.json#workspaces");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
