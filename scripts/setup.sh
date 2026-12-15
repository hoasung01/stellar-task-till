#!/usr/bin/env bash
# Pinned toolchain for Stellar Hacks: Full Orbit (Protocol 30 "Bell").
set -euo pipefail

echo "Expected: Stellar CLI 30.0.1, Soroban SDK 30.0.0, Rust 1.91, Node 22+"
command -v stellar >/dev/null && stellar --version || echo "MISSING: stellar CLI 30.0.1 — install from https://developers.stellar.org/docs/tools/cli"
command -v cargo >/dev/null && cargo --version || echo "MISSING: Rust 1.91 (rustup) + wasm32v1-none target"
command -v node >/dev/null && node --version || echo "MISSING: Node.js 22+"
