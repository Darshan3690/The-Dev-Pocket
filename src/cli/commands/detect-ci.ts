import { Command } from "commander";
import chalk from "chalk";
import { detectCI } from "../../runners/detect-ci.js";

const command = new Command("detect-ci")
  .description("Detect CI system used in the repository (GitHub Actions, GitLab CI, Azure Pipelines, CircleCI)")
  .action(() => {
    const ci = detectCI(process.cwd());
    if (ci) {
      console.log(chalk.green(`✓ Detected CI system: ${chalk.bold(ci)}`));
    } else {
      console.log(chalk.yellow("No supported CI system detected (.github/workflows, .gitlab-ci.yml, azure-pipelines.yml, .circleci/config.yml)."));
    }
  });

export default command;
