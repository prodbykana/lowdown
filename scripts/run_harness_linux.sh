#!/usr/bin/env bash
# Runs the plugin-window test program on Linux under a virtual display (used while developing; not needed on a Mac).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-/tmp/lowdown-harness}"
mkdir -p "$OUT/export" "$OUT/home"
rm -rf "$OUT/export"/* 
export WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1 LIBGL_ALWAYS_SOFTWARE=1
export LOWDOWN_EXPORT_DIR="$OUT/export" LOWDOWN_HARNESS_OUT="$OUT" HOME="$OUT/home"
timeout 420 xvfb-run -a -s "-screen 0 1280x900x24" "$ROOT/build-lin/LowdownHarness_artefacts/Release/LowdownHarness" 2>&1 | grep -v "^\[\(W\|E\)\]\|ALSA\|ALSOFT\|dbus-launch\|^$"
exit "${PIPESTATUS[0]}"
