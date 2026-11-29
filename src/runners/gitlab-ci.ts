import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";
import type { CIJob } from "../schemas/ci-twin.schema.js";

const RESERVED_TOP_KEYS = new Set([
  "stages",
  "variables",
  "default",
  "include",
  "workflow",
  "image",
  "services",
  "cache",
  "before_script",
  "after_script",
]);

/**
 * Parse .gitlab-ci.yml into normalized CIJob entries.
 */
export function parseGitLabWorkflow(repoRoot: string = process.cwd()): CIJob[] {
  const filePath = join(repoRoot, ".gitlab-ci.yml");
  if (!existsSync(filePath)) return [];

  try {
    const parsed = YAML.parse(readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object") return [];

    const defaultImage = typeof parsed.image === "string" ? parsed.image : "ubuntu-latest";
    const jobs: CIJob[] = [];

    for (const [key, val] of Object.entries<any>(parsed)) {
      if (key.startsWith(".") || RESERVED_TOP_KEYS.has(key) || !val || typeof val !== "object") {
        continue;
      }

      const image = typeof val.image === "string" ? val.image : defaultImage;
      const scriptLines = Array.isArray(val.script)
        ? val.script.map(String)
        : typeof val.script === "string"
        ? [val.script]
        : [];

      const nodeMatch = image.match(/node:([0-9.]+)/i);
      const pythonMatch = image.match(/python:([0-9.]+)/i);

      jobs.push({
        workflowFile: ".gitlab-ci.yml",
        jobName: key,
        runsOn: image,
        nodeVersion: nodeMatch?.[1],
        pythonVersion: pythonMatch?.[1],
        commands: scriptLines,
      });
    }

    return jobs;
  } catch {
    return [];
  }
}
