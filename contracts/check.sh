#!/usr/bin/env bash
# Build, then fail if any compiled src/ contract uses a Cancun-only opcode (Aevum is Shanghai).
set -e
cd "$(dirname "$0")"
forge build
node tools/check-shanghai.mjs out
