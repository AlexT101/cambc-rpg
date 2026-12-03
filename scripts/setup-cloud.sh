#!/bin/bash
# Sets up a Linux machine (a Claude Code cloud session) to run and check the postmortem: its npm packages, cambc
# 5.0.1 (whose install holds the visualiser's art), the art in src/visualiser/ (committed; re-extracted only if missing), and a Chrome that renders
# WebGL without a GPU for the screenshot scripts. Safe to run again: each step is skipped once done.
#   bash scripts/setup-cloud.sh        (from anywhere inside the repo, or as an environment's setup script)
set -u
log() { echo "[setup] $*"; }
SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"

# ------------------------------------------------------------------ the repo
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || true)"
ours() { grep -qs '"name": "pantheon-postmortem"' "$1/package.json"; }
if [ -z "$ROOT" ] || ! ours "$ROOT"; then
  ROOT=""
  # Not run from inside it (an environment's setup script may start elsewhere): look in the usual places.
  for base in "$PWD" "$HOME" /home /workspace /workspaces /root /code /repo; do
    [ -d "$base" ] || continue
    for found in $(find "$base" -maxdepth 4 -name package.json -not -path '*/node_modules/*' 2>/dev/null); do
      if ours "$(dirname "$found")"; then ROOT="$(dirname "$found")"; break 2; fi
    done
  done
fi
PM="$ROOT"
if [ -n "$PM" ] && [ -f "$PM/package.json" ]; then log "repo: $ROOT"; else PM=""; log "repo not found: skipping npm and the art (rerun this from inside the repo)"; fi

# ------------------------------------------------------------------ npm packages
if [ -n "$PM" ]; then
  if [ -d "$PM/node_modules/pixi.js" ]; then log "npm packages: already installed"
  else (cd "$PM" && npm install --no-audit --no-fund) || log "npm install FAILED"; fi
fi

# ------------------------------------------------------------------ cambc 5.0.1
export PATH="$HOME/.local/bin:$PATH"
if ! command -v cambc >/dev/null 2>&1; then
  python3 -m pip install --user cambc==5.0.1 \
    || python3 -m pip install --user --break-system-packages cambc==5.0.1 \
    || pipx install cambc==5.0.1 \
    || log "installing cambc FAILED"
fi
grep -q '.local/bin' "$HOME/.bashrc" 2>/dev/null || echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$HOME/.bashrc"
command -v cambc >/dev/null 2>&1 && log "cambc: $(cambc --version 2>&1 | head -1)"

# The cambc binary carries its SDK, map editor and visualiser and unpacks them under its data folder on first use;
# `cambc init --yes` in a scratch folder makes it do so (--yes: with no terminal, init otherwise stops at its language
# prompt before unpacking anything).
DATA="${XDG_DATA_HOME:-$HOME/.local/share}/cambc"
visualiser() { find "$HOME" "${XDG_DATA_HOME:-/nonexistent}" -maxdepth 6 -type d -path '*/cambc/assets/*/visualiser' 2>/dev/null | head -1; }
if [ -z "$(visualiser)" ] && command -v cambc >/dev/null 2>&1; then
  scratch="${PM:-$HOME}/.tmp/cambc-init"; mkdir -p "$scratch"
  (cd "$scratch" && timeout 300 cambc init --yes . </dev/null >/dev/null 2>&1) || true
fi
VIS="$(visualiser)"
[ -n "$VIS" ] && log "visualiser: $VIS" || log "the visualiser's art was not found under $DATA: ask the user"

# ------------------------------------------------------------------ the art, into src/visualiser/ (committed)
if [ -n "$PM" ] && [ -n "$VIS" ]; then
  if [ -f "$PM/src/visualiser/atlas.json" ] && [ -f "$PM/src/visualiser/ground.worker.js" ]; then log "art: already extracted"
  else (cd "$PM" && CAMBC_ASSETS="$(dirname "$(dirname "$VIS")")" npm run extract) || log "npm run extract FAILED"; fi
fi

# ------------------------------------------------------------------ Chrome, rendering WebGL without a GPU
# The scripts launch Playwright's 'chrome' channel (/opt/google/chrome/chrome on Linux), most with Windows GPU
# flags (--use-angle=d3d11). With no GPU, /opt/google/chrome/chrome becomes a wrapper that appends SwiftShader's
# flags; Chrome takes a switch's last value, so these win.
CHROME=/opt/google/chrome/chrome
MARK="# postmortem swiftshader wrapper"
if [ ! -x "$CHROME" ] && [ ! -x "$CHROME.real" ]; then
  if [ -n "$PM" ]; then
    (cd "$PM" && npx playwright-core install --with-deps chrome) || log "installing Google Chrome failed: trying Playwright's Chromium"
  fi
fi
if [ ! -x "$CHROME" ] && [ ! -x "$CHROME.real" ] && [ -n "$PM" ]; then
  (cd "$PM" && npx playwright-core install --with-deps chromium) || log "installing Chromium FAILED"
  BIN="$(ls -d "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | sort | tail -1)"
  if [ -n "$BIN" ]; then
    $SUDO mkdir -p /opt/google/chrome
    printf '#!/bin/bash\n%s\nexec "%s" "$@" --use-angle=swiftshader --enable-unsafe-swiftshader\n' "$MARK" "$BIN" | $SUDO tee "$CHROME" >/dev/null
    $SUDO chmod +x "$CHROME"
    log "chrome: Playwright's Chromium behind $CHROME"
  fi
fi
if [ -x "$CHROME" ] && ! grep -q "$MARK" "$CHROME" 2>/dev/null && [ ! -e /dev/dri ]; then
  $SUDO mv "$CHROME" "$CHROME.real"
  printf '#!/bin/bash\n%s\nexec "%s" "$@" --use-angle=swiftshader --enable-unsafe-swiftshader\n' "$MARK" "$CHROME.real" | $SUDO tee "$CHROME" >/dev/null
  $SUDO chmod +x "$CHROME"
  log "chrome: Google Chrome with SwiftShader behind $CHROME"
fi
[ -x "$CHROME" ] && log "chrome: $("$CHROME" --version 2>/dev/null | head -1)" || log "no Chrome at $CHROME: screenshots won't work"

log "done"
