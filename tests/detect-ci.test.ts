import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectCI } from "../src/runners/detect-ci.js";
import { parseGitLabWorkflow } from "../src/runners/gitlab-ci.js";
import { parseAzureWorkflow } from "../src/runners/azure-ci.js";
import { parseCircleCIWorkflow } from "../src/runners/circleci-ci.js";

function makeTempRepo(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "vibeci-ci-test-"));
}

describe("Multi-CI detection and parsers", () => {
  it("detects GitHub Actions workflows", () => {
    const dir = makeTempRepo();
    fs.mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".github", "workflows", "ci.yml"), "jobs:\n  test:\n    runs-on: ubuntu-latest\n");
    expect(detectCI(dir)).toBe("github-actions");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("detects and parses GitLab CI", () => {
    const dir = makeTempRepo();
    fs.writeFileSync(
      path.join(dir, ".gitlab-ci.yml"),
      "image: node:20\ntest:\n  script:\n    - npm test\n"
    );
    expect(detectCI(dir)).toBe("gitlab-ci");
    const jobs = parseGitLabWorkflow(dir);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].jobName).toBe("test");
    expect(jobs[0].nodeVersion).toBe("20");
    expect(jobs[0].commands).toEqual(["npm test"]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("detects and parses Azure Pipelines", () => {
    const dir = makeTempRepo();
    fs.writeFileSync(
      path.join(dir, "azure-pipelines.yml"),
      "pool:\n  vmImage: ubuntu-latest\nsteps:\n  - script: npm test\n"
    );
    expect(detectCI(dir)).toBe("azure-pipelines");
    const jobs = parseAzureWorkflow(dir);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].runsOn).toBe("ubuntu-latest");
    expect(jobs[0].commands).toEqual(["npm test"]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("detects and parses CircleCI", () => {
    const dir = makeTempRepo();
    fs.mkdirSync(path.join(dir, ".circleci"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".circleci", "config.yml"),
      "jobs:\n  build:\n    docker:\n      - image: cimg/node:20.11\n    steps:\n      - run: npm test\n"
    );
    expect(detectCI(dir)).toBe("circleci");
    const jobs = parseCircleCIWorkflow(dir);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].jobName).toBe("build");
    expect(jobs[0].nodeVersion).toBe("20.11");
    expect(jobs[0].commands).toEqual(["npm test"]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
