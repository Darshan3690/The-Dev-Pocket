# VibeCI — Quick Start for Any Project

**VibeCI** is a plug-and-play CI seatbelt for any repository (Node, Python, Go, Rust, C/C++) and any CI platform (GitHub Actions, GitLab CI, Azure Pipelines, CircleCI).

---

## 1. Run Immediately (Zero Install)

```bash
# Detect CI provider & generate local .vibeci/ci-twin.json
npx vibeci preflight

# Run change-aware checks (fast static mode, flake detection, or full suite)
npx vibeci check --fast
npx vibeci check --flake-runs 3 --shuffle
npx vibeci check --allow-build

# Filter monorepo packages with globs
npx vibeci check --filter "packages/api/**" "services/auth/**"

# Anti-cheat git diff audit (+ optional npm vulnerability audit)
npx vibeci verify
npx vibeci verify --audit
```

---

## 2. Install Pre-Commit Guard

Block anti-cheat suppressions (`@ts-ignore`, `eslint-disable`, `.skip`) and case-sensitivity traps before every commit:

```bash
npx vibeci init --hook
```

Or copy [scripts/pre-commit.sh](../scripts/pre-commit.sh) to `.git/hooks/pre-commit`.

---

## 3. Connect AI Coding Agents (MCP)

Copy `.cursor/mcp.json` (or `templates/mcp/antigravity.json`) into your workspace:

```json
{
  "mcpServers": {
    "vibeci": {
      "command": "npx",
      "args": ["-y", "vibeci", "mcp"]
    }
  }
}
```

Available MCP tools: `vibeci_preflight`, `vibeci_audit_diff`, `get_ci_twin`, `run_preflight`, `verify_repair`.

---

## 4. Generate PDF (Optional, requires Pandoc)

```bash
pandoc docs/quick-start.md -o docs/quick-start.pdf --pdf-engine=xelatex
```
