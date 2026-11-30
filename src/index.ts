#!/usr/bin/env node
import { Command } from "commander";
import chalk from "chalk";
import ora from "ora";
import { buildCITwin } from "./core/ci-twin.js";
import { auditRepairDiff } from "./safety/diff-auditor.js";
import preflightCmd from "./cli/commands/preflight.js";
import checkCmd from "./cli/commands/check.js";
import explainCmd from "./cli/commands/explain.js";
import repairCmd from "./cli/commands/repair.js";
import mcpCmd from "./cli/commands/mcp.js";
import analyzePrCmd from "./cli/commands/analyze-pr.js";
import initCmd from "./cli/commands/init.js";
import detectCiCmd from "./cli/commands/detect-ci.js";

import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const pkg = require("../package.json");

const program = new Command();

program
  .name("vibeci")
  .description("The CI seatbelt for vibe coding and AI coding agents.")
  .version(pkg.version);

program
  .command("analyze")
  .description("Scan repository, build .vibeci/ci-twin.json, and detect local-to-CI environment gaps")
  .action(async () => {
    const spinner = ora("Scanning repository & building VibeCI Twin...").start();
    try {
      const twin = await buildCITwin(process.cwd());
      spinner.succeed(chalk.bold.green("VibeCI Twin generated (.vibeci/ci-twin.json)"));

      console.log(chalk.cyan("\n╭────────────────────────────────────────────────────╮"));
      console.log(chalk.cyan("│       VIBECI — Pre-PR Intelligence & CI Twin       │"));
      console.log(chalk.cyan("╰────────────────────────────────────────────────────╯"));
      console.log(`Repository:      ${chalk.bold(twin.repository)}`);
      console.log(`Local Env:       ${chalk.yellow(twin.local.os)} | Node ${chalk.yellow(twin.local.nodeVersion)} | ${twin.local.packageManager}`);
      console.log(`CI Workflows:    ${chalk.bold(twin.remoteCI.jobs.length)} job(s) detected`);

      for (const job of twin.remoteCI.jobs) {
        console.log(
          `  • ${chalk.bold(job.jobName)} (${job.workflowFile}) -> runs-on: ${chalk.magenta(job.runsOn)} | ${job.commands.length} command(s)`
        );
      }

      if (twin.gaps.length === 0) {
        console.log(chalk.green("\n✓ Zero environment or cross-platform casing gaps detected!"));
      } else {
        console.log(chalk.yellow(`\n⚠ Detected ${twin.gaps.length} CI Gap(s):`));
        for (const gap of twin.gaps) {
          const badge = gap.severity === "CRITICAL" ? chalk.bgRed.white(" CRITICAL ") : chalk.yellow(`[${gap.severity}]`);
          console.log(`  ${badge} ${chalk.bold(gap.category)}: ${gap.localValue} vs ${gap.ciValue}`);
          console.log(`     ↳ ${chalk.gray(gap.recommendation)}`);
        }
      }

      const scoreColor = twin.readinessScore >= 80 ? chalk.green : twin.readinessScore >= 60 ? chalk.yellow : chalk.red;
      console.log(`\nPR Readiness Score: ${scoreColor.bold(`${twin.readinessScore}/100`)}\n`);
    } catch (err: any) {
      spinner.fail(chalk.red(`Analysis failed: ${err.message}`));
      process.exit(1);
    }
  });

program
  .command("verify")
  .description("Run Anti-Cheat Git Diff Audit to verify AI agent repairs or PR diffs")
  .option("-b, --base <baseRef>", "Compare against base git reference (e.g. origin/main, main)")
  .option("-h, --head <headRef>", "Compare head git reference (defaults to HEAD)", "HEAD")
  .option("--audit", "Also run npm audit --json to flag high/critical dependency vulnerabilities")
  .action(async (opts: { base?: string; head?: string; audit?: boolean }) => {
    const result = await auditRepairDiff(process.cwd(), {
      baseBranch: opts.base,
      headBranch: opts.head,
    });
    let hasFailure = !result.passed;

    if (result.passed) {
      console.log(chalk.green.bold("✓ VibeCI Safety Audit PASSED: 0 suppressed rules, 0 weakened assertions."));
    } else {
      console.log(chalk.red.bold("❌ VibeCI Safety Audit REJECTED REPAIR / PR DIFF:"));
      for (const v of result.violations) {
        console.log(chalk.red(`  • ${v}`));
      }
    }

    if (result.warnings && result.warnings.length > 0) {
      console.log(chalk.yellow(`\n⚠ ${result.warnings.length} Flake Risk Warning(s):`));
      for (const w of result.warnings) {
        console.log(chalk.yellow(`  • ${w}`));
      }
    }

    if (opts.audit) {
      const { execSync } = await import("node:child_process");
      try {
        const raw = execSync("npm audit --json", { cwd: process.cwd(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
        const parsed = JSON.parse(raw);
        const vulns = parsed?.metadata?.vulnerabilities || {};
        const high = Number(vulns.high || 0);
        const critical = Number(vulns.critical || 0);
        if (high > 0 || critical > 0) {
          console.log(chalk.red.bold(`❌ Security Audit FAILED: ${critical} critical, ${high} high severity vulnerabilities.`));
          hasFailure = true;
        } else {
          console.log(chalk.green("✓ Security Audit PASSED: 0 high/critical npm vulnerabilities."));
        }
      } catch (err: any) {
        if (err?.stdout) {
          try {
            const parsed = JSON.parse(err.stdout.toString());
            const vulns = parsed?.metadata?.vulnerabilities || {};
            const high = Number(vulns.high || 0);
            const critical = Number(vulns.critical || 0);
            if (high > 0 || critical > 0) {
              console.log(chalk.red.bold(`❌ Security Audit FAILED: ${critical} critical, ${high} high severity vulnerabilities.`));
              hasFailure = true;
            }
          } catch {
            console.log(chalk.yellow("⚠ npm audit returned non-JSON output; skipping."));
          }
        } else {
          console.log(chalk.yellow("⚠ Could not run npm audit (offline or missing lockfile)."));
        }
      }
    }

    if (hasFailure) {
      process.exit(1);
    }
  });

program.addCommand(preflightCmd);
program.addCommand(checkCmd);
program.addCommand(explainCmd);
program.addCommand(repairCmd);
program.addCommand(mcpCmd);
program.addCommand(analyzePrCmd);
program.addCommand(initCmd);
program.addCommand(detectCiCmd);

program.parse();