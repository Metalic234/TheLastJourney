#!/usr/bin/env bash
# Build and run the pocket edition on the host (no display needed).
#   ./build-host.sh            compile, run, dump frames to ./frames
#   ./build-host.sh --no-run   compile only
#   ./build-host.sh --duel     fight the wilds' three keepers with a controller
#   ./build-host.sh --shots    the duel, plus PPM frames of the tide's attacks
#   ./build-host.sh --save     save a road, reboot and resume it, and compare
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${TMPDIR:-/tmp}/tlj_pocket"
mkdir -p "$HERE/frames"

if [ "${1:-}" = "--save" ]; then
  cc -O2 -std=c99 -Wall -Wextra -DGAME_TEST -I"$HERE/TheLastJourney" \
    "$HERE/host/save_check.c" "$HERE/TheLastJourney/game.c" \
    -lm -o "$OUT-save"
  echo "built $OUT-save"
  "$OUT-save"
  exit 0
fi

if [ "${1:-}" = "--duel" ] || [ "${1:-}" = "--shots" ]; then
  cc -O2 -std=c99 -Wall -Wextra -DGAME_TEST -I"$HERE/TheLastJourney" \
    "$HERE/host/wilds_duel.c" "$HERE/TheLastJourney/game.c" \
    -lm -o "$OUT-duel"
  echo "built $OUT-duel"
  if [ "${1:-}" = "--shots" ]; then
    mkdir -p "$HERE/frames/ocean"
    rm -f "$HERE"/frames/ocean/*.ppm
    DUEL_SHOTS="$HERE/frames/ocean" "$OUT-duel"
    echo "tide frames written to $HERE/frames/ocean"
  else
    "$OUT-duel"
  fi
  exit 0
fi

cc -O2 -std=c99 -Wall -Wextra -DGAME_TEST -I"$HERE/TheLastJourney" \
  "$HERE/host/main_host.c" "$HERE/TheLastJourney/game.c" \
  -lm -o "$OUT"

echo "built $OUT"

if [ "${1:-}" != "--no-run" ]; then
  "$OUT" "$HERE/frames"
  echo "frames written to $HERE/frames"
fi
