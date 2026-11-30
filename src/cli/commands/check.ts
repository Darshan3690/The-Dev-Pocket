import { Command } from "commander";
import chalk from "chalk";
import ora from "ora";
import { planChecks } from "../../core/change-planner.js";
import { runCheck } from "../../runners/local-runner.js";
import { validatePrTemplate } from "../../core/pr-template-validator.js";
import { calculateReadinessScore } from "../../intelligence/scorer.js";
import { FailureHistory } from "../../intelligence/history.js";
import fs from "node:fs";
import path from "node:path";

export function parseFlakeRuns(raw?: string): number {
  if (raw === undefined) return 1;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid --flake-runs value "${raw}": must be a positive integer.`);
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new Error(`Invalid --flake-runs value "${raw}": must be a positive safe integer.`);
  }
  return n;
}

function isVitestPackageScript(repoRoot: string): boolean {
  try {
    const pkgPath = path.join(repoRoot, "package.json");
    if (!fs.existsSync(pkgPath)) return false;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return typeof pkg?.scripts?.test === "string" && /\bvitest\b/.test(pkg.scripts.test);
  } catch {
    return false;
  }
}

export function applyShuffleFlag(command: string, repoRoot: string = process.cwd()): string {
  if (command === "npm test" || command === "pnpm test") {
    return isVitestPackageScript(repoRoot) ? `${command} -- --sequence.shuffle` : command;
  }
  if (command.includes("vitest run")) {
    return `${command} --sequence.shuffle`;
  }
  if (command.includes("go test")) {
    return command.replace(/\bgo test\b/, "go test -shuffle=on");
  }
  return command;
}

export function applyNoCacheForFlakeRuns(command: string): string {
  if (/\bgo test\b/.test(command) && !/-count=/.test(command)) {
    return command.replace(/\bgo test\b/, "go test -count=1");
  }
  return command;
}

const command = new Command("check")
  .description("Execute change-aware checks with safety guards")
  .option("--allow-build", "Allow moderate-risk build commands")
  .option("--all", "Run all CI jobs regardless of git diff")
  .option("--fast", "Skip slow build and test suites, run fast static checks only")
  .option("--base <branch>", "Base branch for comparison (e.g. origin/main)")
  .option("--filter <globs...>", "Filter touched files by glob patterns (useful for monorepos)")
  .option("--flake-runs <count>", "Re-run test suites N times to detect flaky tests")
  .option("--shuffle", "Run supported test suites with randomized order (vitest, go test)")
  .option("--pr-template", "Validate local git commit/PR description against .github/PULL_REQUEST_TEMPLATE.md")
  .option("--pr-metadata", "Alias for --pr-template: validate PR metadata guardrail before pushing")
  .action(async (opts) => {
    let flakeRuns: number;
    try {
      flakeRuns = parseFlakeRuns(opts.flakeRuns);
    } catch (err: any) {
      command.error(err.message);
      return;
    }
    // 1. PR Template Guardrail Validation if requested
    if (opts.prTemplate || opts.prMetadata) {
      console.log(chalk.cyan("\n╭────────────────────────────────────────────────────╮"));
      console.log(chalk.cyan("│       VIBECI — PR Template & Metadata Guardrail    │"));
      console.log(chalk.cyan("╰────────────────────────────────────────────────────╯"));
      const tplResult = await validatePrTemplate(process.cwd());

      if (!tplResult.templateFound) {
        console.log(chalk.yellow(`ℹ ${tplResult.warnings.join("\n")}`));
      } else if (!tplResult.valid) {
        console.log(chalk.red(`❌ PR Template Guardrail FAILED (${tplResult.templatePath}):`));
        for (const w of tplResult.warnings) {
          console.log(chalk.red(`  • ${w}`));
        }
        if (tplResult.uncompletedCheckboxes.length > 0) {
          console.log(chalk.yellow("\nUncompleted checkboxes:"));
          for (const box of tplResult.uncompletedCheckboxes) {
            console.log(chalk.yellow(`  [ ] ${box}`));
          }
        }
        process.exit(1);
      } else {
        console.log(chalk.green(`✓ PR Template validation PASSED: Required sections, checkboxes, and risk level verified.`));
      }

      // If user only wanted template check without running full pipeline
      if (!opts.all && !opts.base) {
        // Continue to plan or complete if specific check requested
      }
    }

    const spinner = ora("Planning checks...").start();
    const plan = await planChecks(process.cwd(), {
      all: opts.all,
      fast: opts.fast,
      baseBranch: opts.base,
      globs: opts.filter,
    });

    if (plan.skipReasons.length > 0) {
      spinner.info(chalk.yellow(`Skipping / Unverified Notes:\n  ${plan.skipReasons.join("\n  ")}`));
    }

    if (plan.skippedGaps.length > 0) {
      console.log(chalk.yellow(`\n⚠ UNVERIFIED GAPS (${plan.skippedGaps.length} missing toolchains):`));
      for (const gap of plan.skippedGaps) {
        console.log(`  • [${gap.category}] ${gap.tool}: ${gap.reason}`);
        if (gap.containerFallback) {
          console.log(chalk.cyan(`    ↳ Container Fallback: ${gap.containerFallback}`));
        }
      }
    }

    if (plan.queue.length === 0) {
      spinner.stop();
      console.log(chalk.green("✓ No checks needed"));
      process.exit(0);
    }

    spinner.text = `Running ${plan.queue.length} check(s)...`;
    const history = new FailureHistory(process.cwd());
    const results: Array<{
      id: string;
      command: string;
      exitCode: number;
      durationMs: number;
      stdout: string;
      stderr: string;
      redacted: boolean;
      flaky?: boolean;
      flakeRate?: string;
    }> = [];

    for (const item of plan.queue) {
      spinner.text = `Running ${item.id}...`;
      const cmdToRun = opts.shuffle && item.category === "TEST" ? applyShuffleFlag(item.command) : item.command;
      const runsForItem = item.category === "TEST" ? flakeRuns : 1;

      let result: any;
      if (item.id === "static-casing") {
        const start = Date.now();
        try {
          const { buildCITwin } = await import("../../core/ci-twin.js");
          const twin = await buildCITwin(process.cwd());
          const critical = twin.gaps.filter((g) => g.severity === "CRITICAL");
          result = {
            id: item.id,
            command: cmdToRun,
            exitCode: critical.length > 0 ? 1 : 0,
            durationMs: Date.now() - start,
            stdout: `Readiness ${twin.readinessScore}/100`,
            stderr: critical.map((g) => g.recommendation).join("\n"),
            redacted: false,
          };
        } catch (err: any) {
          result = {
            id: item.id,
            command: cmdToRun,
            exitCode: 1,
            durationMs: Date.now() - start,
            stdout: "",
            stderr: err?.message ?? String(err),
            redacted: false,
          };
        }
      } else if (runsForItem > 1) {
        const flakeCmd = applyNoCacheForFlakeRuns(cmdToRun);
        let passCount = 0;
        let failCount = 0;
        let totalMs = 0;
        let lastRes: any;
        let firstFailedRes: any = null;
        for (let r = 0; r < runsForItem; r++) {
          spinner.text = `Running ${item.id} (flake check ${r + 1}/${runsForItem})...`;
          lastRes = await runCheck(item.id, flakeCmd, opts.allowBuild);
          totalMs += lastRes.durationMs;
          if (lastRes.exitCode === 0) {
            passCount++;
          } else {
            failCount++;
            if (!firstFailedRes) firstFailedRes = lastRes;
          }
        }
        const isFlaky = passCount > 0 && failCount > 0;
        if (isFlaky) {
          history.record(`FLAKE-${item.id}`, `Flaky suite (${failCount}/${runsForItem} failed)`);
        }
        const diagRes = firstFailedRes ?? lastRes;
        result = {
          ...diagRes,
          durationMs: totalMs,
          exitCode: failCount > 0 ? 1 : 0,
          flaky: isFlaky,
          flakeRate: `${failCount}/${runsForItem}`,
        };
      } else {
        result = await runCheck(item.id, cmdToRun, opts.allowBuild);
      }
      results.push(result);

      const statusIcon = result.flaky
        ? chalk.yellow("⚠")
        : result.exitCode === 0
        ? chalk.green("✓")
        : chalk.red("✗");
      const flakeTag = result.flaky ? chalk.yellow(` [FLAKY ${result.flakeRate}]`) : "";
      console.log(`  ${statusIcon} ${item.id} (${result.durationMs}ms)${flakeTag}`);
      if (result.exitCode !== 0 && result.stderr) {
        console.log(chalk.gray(`    ${result.stderr.substring(0, 200)}`));
      }
    }

    spinner.stop();

    const flakySuites = results.filter((r) => r.flaky);
    const failed = results.filter((r) => r.exitCode !== 0 && !r.flaky);
    const passed = results.filter((r) => r.exitCode === 0 && !r.flaky);

    // Calculate score taking skipped gaps and flaky suites into account
    const readiness = calculateReadinessScore(
      failed.length,
      false,
      false,
      false,
      plan.skippedGaps.length,
      flakySuites.length
    );

    console.log(chalk.cyan("\n╭────────────────────────────────────────────────────╮"));
    console.log(chalk.cyan("│           VIBECI — Check Results                   │"));
    console.log(chalk.cyan("╰────────────────────────────────────────────────────╯"));
    console.log(`Passed: ${passed.length} | Failed: ${failed.length} | Flaky: ${flakySuites.length} | Unverified Gaps: ${plan.skippedGaps.length}`);
    const scoreColor = readiness.status === "READY" ? chalk.green : readiness.status === "MODERATE RISK" ? chalk.yellow : chalk.red;
    console.log(`Readiness Score: ${scoreColor.bold(`${readiness.score}/100`)} (${readiness.status})\n`);

    if (readiness.deductions.length > 0) {
      console.log("Score Deductions:");
      for (const d of readiness.deductions) {
        console.log(`  -${d.points} pts: ${d.reason}`);
      }
      console.log("");
    }

    const reportDir = path.join(process.cwd(), ".vibeci", "reports");
    if (!fs.existsSync(reportDir)) {
      fs.mkdirSync(reportDir, { recursive: true });
    }
    fs.writeFileSync(
      path.join(reportDir, "latest.json"),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          total: results.length,
          passed: passed.length,
          failed: failed.length,
          skippedGaps: plan.skippedGaps,
          readinessScore: readiness.score,
          readinessStatus: readiness.status,
          results,
        },
        null,
        2
      )
    );

    console.log(chalk.gray(`Report saved to .vibeci/reports/latest.json\n`));

    if (failed.length > 0 || flakySuites.length > 0) {
      process.exit(1);
    }
  });

export default command;
