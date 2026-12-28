#!/usr/bin/env bash
# Laboratory: the installed Hermes Desktop in a disposable, loopback-only Linux namespace, with the
# desktop-mcp-bridge plugin (both halves in one profile) and a stdio MCP server. No model, no network, no real profile.
set -euo pipefail
umask 077
: "${PLAYWRIGHT_CORE:?}" "${HERMES_PYTHON:?}"
repo=$(cd "$(dirname "$0")/.." && pwd)
root=$(realpath "${HERMES_SRC:-$HOME/.hermes/hermes-agent}")
xserver=$(command -v "${XSERVER:-Xtigervnc}")
shots=${LAB_SHOTS:-$repo/.lab}
mkdir -p "$shots"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
awk '/MemAvailable:/ {exit ($2 < 3 * 1024 * 1024)}' /proc/meminfo  # leave the shared machine alone when short
cd "$work"
mkdir -p home/.hermes/{plugins/desktop-mcp-bridge,desktop-plugins/desktop-mcp-bridge} tmp runtime
node -e 'require(require.resolve("esbuild", {paths: [process.argv[1]]})).buildSync({
  entryPoints: [process.argv[2]], bundle: true, format: "esm", external: ["react", "@hermes/plugin-sdk"],
  outfile: "home/.hermes/desktop-plugins/desktop-mcp-bridge/plugin.js"})' "$root/apps/desktop" "$repo/tests/lab-entry.mjs"
cp "$repo/desktop-mcp-bridge/plugin.yaml" home/.hermes/plugins/desktop-mcp-bridge/
cp "$repo/desktop-mcp-bridge/__init__.py" home/.hermes/plugins/desktop-mcp-bridge/backend.py
cp "$repo/tests/lab_backend.py" home/.hermes/plugins/desktop-mcp-bridge/__init__.py
cp "$repo/tests/notes_server.py" home/
cat > home/.hermes/config.yaml <<YAML
plugins:
  enabled: [desktop-mcp-bridge]
mcp_servers:
  notes:
    command: $HERMES_PYTHON
    args: [$work/home/notes_server.py, $work/home/notes.log]
    enabled: true
YAML
systemd-run --user --scope -q -p MemoryMax=1900M -p MemorySwapMax=0 -p TasksMax=300 -p CPUQuota=200% \
  timeout -k 4s 110s unshare -Un --map-current-user --keep-caps --mount-proc --pid --fork --kill-child \
  env -i MCP_LOCAL_LAB=1 LAB_SHOTS="$shots" PROBE_REPO="$repo" PYTHONDONTWRITEBYTECODE=1 \
  PLAYWRIGHT_CORE="$PLAYWRIGHT_CORE" XSERVER="$xserver" PATH="$PATH" HOME="$PWD/home" \
  HERMES_HOME="$PWD/home/.hermes" XDG_RUNTIME_DIR="$PWD/runtime" TMPDIR=/tmp \
  HERMES_DESKTOP_USER_DATA_DIR="$PWD/home/electron" HERMES_DESKTOP_CWD="$PWD/home" \
  HERMES_DESKTOP_HERMES_ROOT="$root" HERMES_DESKTOP_PYTHON="$HERMES_PYTHON" \
  HERMES_DISABLE_LAZY_INSTALLS=1 HERMES_DISABLE_MODEL_METADATA_FETCH=1 UV_OFFLINE=1 \
  DISPLAY=:389 XAUTHORITY="$PWD/auth" bash -ec '
    mount -t tmpfs -o mode=1777,size=256m tmpfs /tmp  # private; also keeps Chromium socket paths short
    ip link set lo up
    exec setpriv --ambient-caps=-all --inh-caps=-all bash -eu
  ' <<'ISOLATED'
[[ $(ip -o link show | wc -l) == 1 && $(id -u) != 0 ]]
touch "$XAUTHORITY"
xauth -f "$XAUTHORITY" add "$DISPLAY" . "$(mcookie)"
"$XSERVER" "$DISPLAY" -auth "$XAUTHORITY" -geometry 1340x880 -depth 24 -SecurityTypes None -localhost \
  -nolisten tcp 2>x.log &
sleep 1
xdpyinfo >/dev/null
cd "$HOME"
"$HERMES_DESKTOP_HERMES_ROOT/apps/desktop/release/linux-unpacked/Hermes" --disable-gpu \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=49734 >../boot.log 2>&1 &
app=$!
trap 'kill "$app" 2>/dev/null || true' EXIT
node "$PROBE_REPO/tests/electron.cjs" || {
  tail -n 12 ../boot.log x.log 2>/dev/null | cut -c1-300
  grep -i -E "desktop-mcp-bridge|mcp_servers|notes|Traceback|Error" .hermes/logs/*.log 2>/dev/null | tail -15 | cut -c1-300
  exit 1
}
ISOLATED
if [[ ! -f home/assertions.passed || $(< home/assertions.passed) != ok ]]; then
  printf 'Electron exited without confirmed assertions\n' >&2
  exit 1
fi
echo "desktop-mcp-bridge laboratory: every step passed. Screenshots: $shots"
