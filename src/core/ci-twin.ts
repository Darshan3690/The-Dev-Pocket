import fs from "node:fs";
import path from "node:path";
import fg from "fast-glob";
import { parseGitHubWorkflows } from "./workflow-parser.js";
import { detectCI } from "../runners/detect-ci.js";
import { parseGitLabWorkflow } from "../runners/gitlab-ci.js";
import { parseAzureWorkflow } from "../runners/azure-ci.js";
import { parseCircleCIWorkflow } from "../runners/circleci-ci.js";
import type { CIJob, CITwin, EnvironmentGap } from "../schemas/ci-twin.schema.js";

function detectPackageManager(repoRoot: string): CITwin["local"]["packageManager"] {
  if (fs.existsSync(path.join(repoRoot, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(repoRoot, "package-lock.json"))) return "npm";
  if (fs.existsSync(path.join(repoRoot, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(repoRoot, "bun.lockb"))) return "bun";
  if (fs.existsSync(path.join(repoRoot, "uv.lock"))) return "uv";
  if (fs.existsSync(path.join(repoRoot, "poetry.lock"))) return "poetry";
  if (fs.existsSync(path.join(repoRoot, "requirements.txt"))) return "pip";
  return "unknown";
}

const CODE_EXT_RE = /\.(ts|tsx|js|jsx|mts|cts|mjs|cjs|d\.ts)$/;

function checkExactCaseOnDisk(baseDir: string, importPath: string): { valid: boolean; actual?: string } {
  const normalized = importPath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) return { valid: true };

  let currentDir = baseDir;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg === ".") continue;
    if (seg === "..") {
      currentDir = path.dirname(currentDir);
      continue;
    }

    if (!fs.existsSync(currentDir)) return { valid: true };
    let entries: string[];
    try {
      entries = fs.readdirSync(currentDir);
    } catch {
      return { valid: true };
    }

    const isLast = i === segments.length - 1;
    if (!isLast) {
      if (entries.includes(seg)) {
        currentDir = path.join(currentDir, seg);
        continue;
      }
      const ciMatch = entries.find((e) => e.toLowerCase() === seg.toLowerCase());
      if (ciMatch && ciMatch !== seg) {
        return { valid: false, actual: ciMatch };
      }
      currentDir = path.join(currentDir, seg);
    } else {
      const baseName = seg.replace(CODE_EXT_RE, "");
      if (entries.includes(seg)) return { valid: true };

      for (const entry of entries) {
        const entryWithoutExt = entry.replace(CODE_EXT_RE, "");
        if (entryWithoutExt.toLowerCase() === baseName.toLowerCase()) {
          if (entryWithoutExt !== baseName && entry !== seg) {
            return { valid: false, actual: entry };
          }
          return { valid: true };
        }
      }
    }
  }

  return { valid: true };
}

export async function buildCITwin(repoRoot: string): Promise<CITwin> {
  const detectedProvider = detectCI(repoRoot);
  let jobs: CIJob[] = [];
  if (detectedProvider === "github-actions") {
    jobs = await parseGitHubWorkflows(repoRoot);
  } else if (detectedProvider === "gitlab-ci") {
    jobs = parseGitLabWorkflow(repoRoot);
  } else if (detectedProvider === "azure-pipelines") {
    jobs = parseAzureWorkflow(repoRoot);
  } else if (detectedProvider === "circleci") {
    jobs = parseCircleCIWorkflow(repoRoot);
  }
  const provider = detectedProvider ?? "none";
  const localOS = process.platform;
  const localNode = process.version.replace(/^v/, "");
  const packageManager = detectPackageManager(repoRoot);
  const gaps: EnvironmentGap[] = [];
  let score = 100;

  const usesUbuntuCI = jobs.some((j) => j.runsOn.toLowerCase().includes("ubuntu"));
  if ((localOS === "win32" || localOS === "darwin") && usesUbuntuCI) {
    gaps.push({
      id: "GAP-OS-01",
      category: "OS_MISMATCH",
      severity: "LOW", // Informational advisory, not critical blocker
      localValue: localOS,
      ciValue: "ubuntu-latest (case-sensitive ext4)",
      recommendation: "VibeCI Case-Sensitivity Guard active for imports. Keep files consistently cased.",
    });
    score -= 5;
  }

  for (const job of jobs) {
    if (job.nodeVersion && !job.nodeVersion.includes("${{")) {
      const ciMajor = job.nodeVersion.split(".")[0]?.replace(/[^0-9]/g, "");
      const localMajor = localNode.split(".")[0];
      if (ciMajor && localMajor && ciMajor !== localMajor) {
        gaps.push({
          id: `GAP-NODE-${job.jobName}`,
          category: "RUNTIME_MISMATCH",
          severity: "MEDIUM",
          localValue: `Node ${localNode}`,
          ciValue: `Node ${job.nodeVersion} (in ${job.workflowFile}#${job.jobName})`,
          recommendation: `Switch local Node version to v${ciMajor} or verify Node ${ciMajor} API compatibility.`,
        });
        score -= 10;
        break;
      }
    }
  }

  const sourceFiles = await fg("**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}", {
    cwd: repoRoot,
    ignore: ["**/node_modules/**", "**/dist/**", "**/.git/**", "**/build/**", "**/coverage/**"],
  });

  const importRegex = /(?:(?:import|export)\s+(?:[^;'"`]+?\s+from\s+)?|require\s*\(|import\s*\()\s*['"](\.[^'"]+)['"]/g;

  for (const relFile of sourceFiles) {
    const absFile = path.join(repoRoot, relFile);
    if (!fs.existsSync(absFile)) continue;
    const content = fs.readFileSync(absFile, "utf8");

    for (const match of content.matchAll(importRegex)) {
      const imp = match[1];
      if (!imp) continue;
      const check = checkExactCaseOnDisk(path.dirname(absFile), imp);
      if (!check.valid) {
        const lineNum = content.slice(0, match.index ?? 0).split("\n").length;
        gaps.push({
          id: `GAP-CASE-${relFile}-${lineNum}`,
          category: "CASE_SENSITIVITY_TRAP",
          severity: "CRITICAL",
          file: relFile,
          line: lineNum,
          localValue: imp,
          ciValue: check.actual ?? "Unknown exact casing",
          recommendation: `Fix import case in ${relFile}:${lineNum} to match disk filename: '${check.actual}'`,
        });
        score -= 25;
      }
    }
  }

  score = Math.max(0, score);

  const twin: CITwin = {
    generatedAt: new Date().toISOString(),
    repository: path.basename(repoRoot),
    local: {
      os: localOS,
      nodeVersion: localNode,
      packageManager,
    },
    remoteCI: {
      provider,
      jobs,
    },
    gaps,
    readinessScore: score,
  };

  try {
    const vibeciDir = path.join(repoRoot, ".vibeci");
    if (!fs.existsSync(vibeciDir)) {
      fs.mkdirSync(vibeciDir, { recursive: true });
    }
    fs.writeFileSync(path.join(vibeciDir, "ci-twin.json"), JSON.stringify(twin, null, 2), "utf8");
  } catch {
    // Non-fatal if repoRoot is read-only
  }

  return twin;
}
