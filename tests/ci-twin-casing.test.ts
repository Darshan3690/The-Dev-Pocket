import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildCITwin } from "../src/core/ci-twin.js";

function makeTempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibeci-case-"));
  fs.mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".github", "workflows", "ci.yml"),
    "jobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n"
  );
  return dir;
}

describe("CI Twin Case-Sensitivity Guard", () => {
  it("catches extensionless relative import casing mismatch (./helper vs Helper.ts)", async () => {
    const dir = makeTempProject();
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src", "Helper.ts"), "export const greet = () => 'hi';\n");
    fs.writeFileSync(path.join(dir, "src", "index.ts"), "import { greet } from './helper';\nconsole.log(greet());\n");

    const twin = await buildCITwin(dir);
    const casingGaps = twin.gaps.filter((g) => g.category === "CASE_SENSITIVITY_TRAP");

    expect(casingGaps).toHaveLength(1);
    expect(casingGaps[0].severity).toBe("CRITICAL");
    expect(casingGaps[0].localValue).toBe("./helper");
    expect(casingGaps[0].ciValue).toBe("Helper.ts");
    expect(twin.readinessScore).toBeLessThan(80);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("catches multiline import and subdirectory casing mismatch", async () => {
    const dir = makeTempProject();
    fs.mkdirSync(path.join(dir, "src", "utils"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src", "utils", "math.ts"), "export const add = (a: number, b: number) => a + b;\n");
    fs.writeFileSync(
      path.join(dir, "src", "index.ts"),
      "import {\n  add\n} from './Utils/math';\nconsole.log(add(1, 2));\n"
    );

    const twin = await buildCITwin(dir);
    const casingGaps = twin.gaps.filter((g) => g.category === "CASE_SENSITIVITY_TRAP");

    expect(casingGaps).toHaveLength(1);
    expect(casingGaps[0].ciValue).toBe("utils");

    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("allows valid TypeScript ESM .js import pointing to .ts file on disk", async () => {
    const dir = makeTempProject();
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src", "helper.ts"), "export const greet = () => 'hi';\n");
    fs.writeFileSync(path.join(dir, "src", "index.ts"), "import { greet } from './helper.js';\nconsole.log(greet());\n");

    const twin = await buildCITwin(dir);
    const casingGaps = twin.gaps.filter((g) => g.category === "CASE_SENSITIVITY_TRAP");

    expect(casingGaps).toHaveLength(0);

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
