#!/usr/bin/env bash
# Builds Lowdown on a Mac and installs the VST3 for FL Studio.
#
#   ./scripts/build_mac.sh
#
# Needs (one time): the free Xcode command line tools ("xcode-select --install") and CMake
# ("brew install cmake", or the installer from cmake.org). The first run downloads JUCE (about 100 MB).
#
# Optional settings:
#   LOWDOWN_ARCHS="x86_64;arm64"   build for Intel and Apple Silicon together (default: this Mac's own type, which is quicker)
#   LOWDOWN_INSTALL_DIR=...        where the plugin is copied (default: ~/Library/Audio/Plug-Ins/VST3)
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This script is for macOS. (On other systems build with CMake directly.)" >&2
  exit 1
fi
if ! xcode-select -p >/dev/null 2>&1; then
  echo "The Xcode command line tools are missing. Install them with:  xcode-select --install" >&2
  exit 1
fi
if ! command -v cmake >/dev/null 2>&1; then
  echo "CMake is missing. Install it with:  brew install cmake   (or download it from https://cmake.org/download/)" >&2
  exit 1
fi

ARCHS="${LOWDOWN_ARCHS:-$(uname -m)}"
INSTALL_DIR="${LOWDOWN_INSTALL_DIR:-$HOME/Library/Audio/Plug-Ins/VST3}"
BUILD_DIR="build-mac"

echo "==> Configuring (processor type: ${ARCHS})"
cmake -S . -B "${BUILD_DIR}" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_ARCHITECTURES="${ARCHS}" \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=10.15

echo "==> Building (the first build takes a few minutes)"
cmake --build "${BUILD_DIR}" --config Release --target Lowdown_VST3 Lowdown_Standalone --parallel "$(sysctl -n hw.ncpu)"

VST3="$(find "${BUILD_DIR}" -type d -name 'Lowdown.vst3' -path '*Release*' | head -n 1)"
APP="$(find "${BUILD_DIR}" -type d -name 'Lowdown.app' -path '*Release*' | head -n 1)"
if [ -z "${VST3}" ]; then
  echo "The build finished but Lowdown.vst3 was not found. Please send the text above to whoever is helping you." >&2
  exit 1
fi

echo "==> Signing (ad hoc, no developer account needed)"
codesign --force --deep --sign - "${VST3}"
if [ -n "${APP}" ]; then codesign --force --deep --sign - "${APP}"; fi
echo "    processor types inside the plugin: $(lipo -archs "${VST3}/Contents/MacOS/Lowdown")"

echo "==> Installing into ${INSTALL_DIR}"
mkdir -p "${INSTALL_DIR}"
rm -rf "${INSTALL_DIR}/Lowdown.vst3"
cp -R "${VST3}" "${INSTALL_DIR}/"
xattr -dr com.apple.quarantine "${INSTALL_DIR}/Lowdown.vst3" 2>/dev/null || true

echo
echo "Done. Lowdown.vst3 is in ${INSTALL_DIR}"
if [ -n "${APP}" ]; then echo "The stand-alone app is here (double-click to try it without FL Studio): ${APP}"; fi
echo "In FL Studio: Options > Manage plugins > Find installed plugins (Start scan)."
