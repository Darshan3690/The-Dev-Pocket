import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type CIProvider = "github-actions" | "gitlab-ci" | "azure-pipelines" | "circleci";

/**
 * Detect which CI system the repository uses.
 * Supports GitHub Actions, GitLab CI, Azure Pipelines, and CircleCI.
 */
export function detectCI(repoRoot: string = process.cwd()): CIProvider | null {
  const ghDir = join(repoRoot, ".github", "workflows");
  if (existsSync(ghDir)) {
    try {
      const files = readdirSync(ghDir);
      if (files.some((f) => /\.ya?ml$/i.test(f))) {
        return "github-actions";
      }
    } catch {
      // ignore unreadable directory
    }
  }

  if (existsSync(join(repoRoot, ".gitlab-ci.yml"))) {
    return "gitlab-ci";
  }

  if (existsSync(join(repoRoot, "azure-pipelines.yml"))) {
    return "azure-pipelines";
  }

  if (existsSync(join(repoRoot, ".circleci", "config.yml"))) {
    return "circleci";
  }

  return null;
}
