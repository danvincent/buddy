#!/usr/bin/env bash
# Buddy installer (Linux + Bun). Links `buddy` into ~/.local/bin.
set -euo pipefail
REPO="$(cd "$(dirname "$0")" && pwd)"
command -v bun >/dev/null || { echo "error: bun not found (https://bun.sh)"; exit 1; }
[ "$(uname -s)" = "Linux" ] || echo "warning: buddy targets Linux; continuing anyway"
(cd "$REPO" && bun install)
BIN="$HOME/.local/bin"
mkdir -p "$BIN"
printf '#!/usr/bin/env bash\nexec bun "%s/src/main.ts" "$@"\n' "$REPO" > "$BIN/buddy"
chmod +x "$BIN/buddy"
echo "installed $BIN/buddy -> $REPO"
case ":$PATH:" in *":$BIN:"*) ;; *) echo "note: $BIN is not on PATH; add: export PATH=\"\$HOME/.local/bin:\$PATH\"";; esac
echo 'usage: buddy [dir]   (defaults to current directory)'
