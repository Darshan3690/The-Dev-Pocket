import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";
import type { CIJob } from "../schemas/ci-twin.schema.js";

/**
 * Parse .circleci/config.yml into normalized CIJob entries.
 */
export function parseCircleCIWorkflow(repoRoot: string = process.cwd()): CIJob[] {
  const filePath = join(repoRoot, ".circleci", "config.yml");
  if (!existsSync(filePath)) return [];

  try {
    const parsed = YAML.parse(readFileSync(filePath, "utf8"));
    if (!parsed?.jobs || typeof parsed.jobs !== "object") return [];

    const jobs: CIJob[] = [];
    for (const [jobName, jobDef] of Object.entries<any>(parsed.jobs)) {
      const dockerImage = Array.isArray(jobDef?.docker) ? jobDef.docker[0]?.image : undefined;
      const runsOn = dockerImage || (jobDef?.machine ? "ubuntu-machine" : "ubuntu-latest");
      const commands: string[] = [];

      if (Array.isArray(jobDef?.steps)) {
        for (const step of jobDef.steps) {
          if (typeof step?.run === "string") {
            commands.push(step.run.trim());
          } else if (step?.run?.command) {
            commands.push(String(step.run.command).trim());
          }
        }
      }

      const nodeMatch = String(runsOn).match(/node:([0-9.]+)/i);
      const pythonMatch = String(runsOn).match(/python:([0-9.]+)/i);

      jobs.push({
        workflowFile: ".circleci/config.yml",
        jobName,
        runsOn: String(runsOn),
        nodeVersion: nodeMatch?.[1],
        pythonVersion: pythonMatch?.[1],
        commands,
      });
    }

    return jobs;
  } catch {
    return [];
  }
}
