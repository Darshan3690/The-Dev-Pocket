#!/bin/sh
# VibeCI pre‑commit guard – abort commit if anti‑cheat audit fails
# Run `npx vibeci verify` and abort on non‑zero exit code

# Use npx to ensure local version works
npx vibeci verify
exit $?