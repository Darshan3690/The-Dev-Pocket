import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";
import type { CIJob } from "../schemas/ci-twin.schema.js";

/**
 * Parse azure-pipelines.yml into normalized CIJob entries.
 */
export function parseAzureWorkflow(repoRoot: string = process.cwd()): CIJob[] {
  const filePath = join(repoRoot, "azure-pipelines.yml");
  if (!existsSync(filePath)) return [];

  try {
    const parsed = YAML.parse(readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object") return [];

    const defaultVmImage = parsed.pool?.vmImage ? String(parsed.pool.vmImage) : "ubuntu-latest";
    const jobs: CIJob[] = [];

    const extractSteps = (steps: any[]): string[] => {
      if (!Array.isArray(steps)) return [];
      const cmds: string[] = [];
      for (const s of steps) {
        if (typeof s?.script === "string") cmds.push(s.script.trim());
        if (typeof s?.bash === "string") cmds.push(s.bash.trim());
      }
      return cmds;
    };

    if (Array.isArray(parsed.stages)) {
      for (const stage of parsed.stages) {
        const stageName = String(stage.stage || "stage");
        const stagePool = stage.pool?.vmImage ? String(stage.pool.vmImage) : defaultVmImage;
        if (Array.isArray(stage.jobs)) {
          for (const job of stage.jobs) {
            jobs.push({
              workflowFile: "azure-pipelines.yml",
              jobName: `${stageName}/${job.job || "job"}`,
              runsOn: job.pool?.vmImage ? String(job.pool.vmImage) : stagePool,
              commands: extractSteps(job.steps),
            });
          }
        }
      }
    } else if (Array.isArray(parsed.jobs)) {
      for (const job of parsed.jobs) {
        jobs.push({
          workflowFile: "azure-pipelines.yml",
          jobName: String(job.job || "job"),
          runsOn: job.pool?.vmImage ? String(job.pool.vmImage) : defaultVmImage,
          commands: extractSteps(job.steps),
        });
      }
    } else if (Array.isArray(parsed.steps)) {
      jobs.push({
        workflowFile: "azure-pipelines.yml",
        jobName: "default",
        runsOn: defaultVmImage,
        commands: extractSteps(parsed.steps),
      });
    }

    return jobs;
  } catch {
    return [];
  }
}
