#!/bin/bash
# Loads Clipora into a hidden, Wayland-only GNOME Shell (no Xwayland) with a throwaway home folder and checks
# GNOME reports it ENABLED with no error. Never touches your real history, settings or keyring.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SB="$(mktemp -d /tmp/cwl-XXXX)"            # short path: Wayland socket paths must be < 108 bytes
cleanup() { sleep 1; [[ "$SB" == /tmp/cwl-* ]] && rm -rf -- "$SB" 2>/dev/null || true; }  # never change the exit code
trap cleanup EXIT
mkdir -p "$SB/home" "$SB/run" && chmod 700 "$SB/run"
make -s -C "$ROOT" install HOME="$SB/home" >/dev/null
# Load Authora too when its repo sits next to this one: both register global shortcuts, and names must not clash.
ENABLED="'clipora@niravpatel15'"
if [[ -f "$ROOT/../authora-gnome/Makefile" ]]; then
  make -s -C "$ROOT/../authora-gnome" install HOME="$SB/home" >/dev/null && ENABLED="$ENABLED, 'authora@niravpatel15'"
fi
cat > "$SB/inner.sh" <<'INNER'
#!/bin/bash
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "[$ENABLED]"
gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x800 > "$SB/shell.log" 2>&1 &
PID=$!
info() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
  --method org.gnome.Shell.Extensions.GetExtensionInfo clipora@niravpatel15 2>/dev/null; }
for _ in $(seq 1 40); do sleep 1; info | grep -q "'state'" && break; done
sleep 3
info > "$SB/info.txt" || true
kill $PID 2>/dev/null; wait $PID 2>/dev/null || true
INNER
chmod +x "$SB/inner.sh"
env -i HOME="$SB/home" XDG_RUNTIME_DIR="$SB/run" PATH=/usr/bin:/bin SB="$SB" \
  ENABLED="$ENABLED" timeout 120 dbus-run-session -- "$SB/inner.sh" >/dev/null 2>&1 || true
STATE=$(grep -oE "'state': <[0-9.]+>" "$SB/info.txt" || true)
ERRORS=$(grep -iE "clipora.*(error|exception)|JS ERROR|re-add keybinding" "$SB/shell.log" || true)
DATA_OK=$([[ -d "$SB/home/.local/share/clipora/images" ]] && echo yes || echo no)
echo "Wayland (no Xwayland): ${STATE:-no state reported}; data folder created: $DATA_OK; loaded: $ENABLED"
if [[ "$STATE" == "'state': <1.0>" && -z "$ERRORS" && "$DATA_OK" == yes ]]; then echo "WAYLAND SMOKE TEST PASSED"; exit 0; fi
echo "$ERRORS"; echo "WAYLAND SMOKE TEST FAILED"; exit 1
