import fs from 'fs';
import path from 'path';

export const DATA_ROOT_DIR = path.resolve(process.cwd(), '.redqueen-data');
export const LOCAL_TOOLCHAIN_DIR = path.join(DATA_ROOT_DIR, 'local');
const LOCAL_BIN_DIR = path.join(LOCAL_TOOLCHAIN_DIR, 'bin');

const PIP_SCRIPT = `#!/usr/bin/env bash
set -euo pipefail
RQ_LOCAL="\${RQ_LOCAL_DIR:-${LOCAL_TOOLCHAIN_DIR}}"
PY_PREFIX="$RQ_LOCAL/py"
PIP_MOD="$PY_PREFIX/lib/python3.11/site-packages/pip/__init__.py"

export PYTHONPATH="$PY_PREFIX/lib/python3.11/site-packages:\${PYTHONPATH:-}"
export PIP_BREAK_SYSTEM_PACKAGES=1
export PIP_DISABLE_PIP_VERSION_CHECK=1

if [ ! -f "$PIP_MOD" ]; then
  echo "[redqueen] Bootstrapping real PyPI pip into $PY_PREFIX..." >&2
  mkdir -p "$PY_PREFIX"
  curl -fsSL https://bootstrap.pypa.io/get-pip.py -o "$RQ_LOCAL/get-pip.py"
  python3 "$RQ_LOCAL/get-pip.py" --prefix "$PY_PREFIX" --no-warn-script-location --break-system-packages
fi

if [ "\${1:-}" = "install" ]; then
  shift
  exec python3 -m pip install --prefix "$PY_PREFIX" --break-system-packages --no-warn-script-location "$@"
else
  exec python3 -m pip "$@"
fi
`;

const PIP2_SCRIPT = `#!/usr/bin/env bash
echo "[redqueen] pip2 (Python 2.7) reached EOL in 2020 and is not installed on Debian 12." >&2
if [[ "$*" == *"bash"* ]]; then
  echo "[redqueen] Note: GNU bash is already installed at /usr/bin/bash (not a pip package)." >&2
fi
echo "[redqueen] Use 'pip install <package>' or 'pip3 install <package>' for Python 3." >&2
exit 1
`;

const APT_PKG_SCRIPT = `#!/usr/bin/env bash
set -euo pipefail
RQ_LOCAL="\${RQ_LOCAL_DIR:-${LOCAL_TOOLCHAIN_DIR}}"
APT_LISTS="$RQ_LOCAL/apt-state/lists"
APT_CACHE="$RQ_LOCAL/apt-state/cache"
APT_ARCHIVES="$APT_CACHE/archives"
APT_ROOT="$RQ_LOCAL/apt-root"
INSTALLED_FILE="$APT_ROOT/.installed"

mkdir -p "$APT_LISTS/partial" "$APT_ARCHIVES/partial" "$APT_ROOT/usr/bin"
touch "$INSTALLED_FILE"

APT_OPTS=(
  -o "Dir::State::lists=$APT_LISTS"
  -o "Dir::Cache=$APT_CACHE"
  -o "Dir::Cache::archives=$APT_ARCHIVES"
  -o "Debug::NoLocking=1"
)

ensure_lists() {
  if ! ls "$APT_LISTS"/*_Packages* >/dev/null 2>&1; then
    echo "[redqueen] Updating Debian package index into user-space ($APT_LISTS)..." >&2
    /usr/bin/apt-get "\${APT_OPTS[@]}" update -qq
  fi
}

CMD="\${1:-help}"
if [ $# -gt 0 ]; then
  shift
fi

case "$CMD" in
  update|upgrade)
    exec /usr/bin/apt-get "\${APT_OPTS[@]}" update "$@"
    ;;
  search)
    ensure_lists
    exec /usr/bin/apt-cache "\${APT_OPTS[@]}" search "$@"
    ;;
  show)
    ensure_lists
    exec /usr/bin/apt-cache "\${APT_OPTS[@]}" show "$@"
    ;;
  list-installed|list)
    echo "--- System Packages ---"
    /usr/bin/dpkg-query -W -f='\${binary:Package}\\t\${Version}\\n' 2>/dev/null | head -n 40
    echo "--- User-Space Packages ($APT_ROOT) ---"
    cat "$INSTALLED_FILE"
    ;;
  install|reinstall)
    ensure_lists
    PKGS=()
    for arg in "$@"; do
      case "$arg" in
        -y|--yes|-q|-qq|--no-install-recommends) ;;
        -*) ;;
        *) PKGS+=("$arg") ;;
      esac
    done
    if [ \${#PKGS[@]} -eq 0 ]; then
      echo "Usage: $(basename "$0") install <package> [package2 ...]" >&2
      exit 1
    fi

    WORKDIR="$APT_ARCHIVES/dl-$$"
    mkdir -p "$WORKDIR"
    trap 'rm -rf "$WORKDIR"' EXIT

    # Gather missing runtime dependencies recursively without requiring root
    TO_FETCH=()
    while IFS= read -r dep; do
      [ -z "$dep" ] && continue
      if /usr/bin/dpkg-query -W -f='\${Status}' "$dep" 2>/dev/null | grep -q "install ok installed"; then
        continue
      fi
      if grep -Fxq "$dep" "$INSTALLED_FILE" 2>/dev/null; then
        continue
      fi
      TO_FETCH+=("$dep")
    done < <(
      for p in "\${PKGS[@]}"; do
        echo "$p"
        /usr/bin/apt-cache "\${APT_OPTS[@]}" depends --recurse --no-recommends --no-suggests --no-conflicts --no-breaks --no-replaces --no-enhances "$p" 2>/dev/null \
          | grep -E '^[[:space:]]*Depends:' \
          | sed -E 's/^[[:space:]]*Depends:[[:space:]]*([^ <]+).*/\\1/' \
          | head -n 25 || true
      done | sort -u
    )

    if [ \${#TO_FETCH[@]} -eq 0 ]; then
      echo "[redqueen] All requested packages (\${PKGS[*]}) are already available."
      exit 0
    fi

    echo "[redqueen] Downloading user-space Debian packages: \${TO_FETCH[*]}"
    (
      cd "$WORKDIR"
      for pkg in "\${TO_FETCH[@]}"; do
        /usr/bin/apt-get "\${APT_OPTS[@]}" download "$pkg" 2>/dev/null || true
      done
    )

    DEB_COUNT=0
    for deb in "$WORKDIR"/*.deb; do
      [ -e "$deb" ] || continue
      /usr/bin/dpkg-deb -x "$deb" "$APT_ROOT"
      DEB_COUNT=$((DEB_COUNT + 1))
    done

    if [ "$DEB_COUNT" -eq 0 ]; then
      echo "[redqueen] Error: Failed to download packages (\${PKGS[*]}). Run 'apt search <name>' to verify Debian bookworm package names." >&2
      exit 1
    fi

    for pkg in "\${TO_FETCH[@]}"; do
      if ! grep -Fxq "$pkg" "$INSTALLED_FILE" 2>/dev/null; then
        echo "$pkg" >> "$INSTALLED_FILE"
      fi
    done

    echo "[redqueen] Unpacked $DEB_COUNT Debian package(s) into $APT_ROOT (PATH & LD_LIBRARY_PATH active)."
    ;;
  *)
    echo "Red Queen user-space Debian/pkg wrapper (non-root):"
    echo "  $(basename "$0") update"
    echo "  $(basename "$0") search <query>"
    echo "  $(basename "$0") show <package>"
    echo "  $(basename "$0") install <package...>"
    echo "  $(basename "$0") list-installed"
    ;;
esac
`;

const SUDO_SCRIPT = `#!/usr/bin/env bash
if [ $# -eq 0 ]; then
  echo "[redqueen] Container runs as unprivileged user (uid=1000) without kernel root." >&2
  exit 1
fi
case "$1" in
  apt|apt-get|pkg|pip|pip3|npm)
    echo "[redqueen] Running '$*' in user-space without root..." >&2
    exec "$@"
    ;;
  *)
    echo "[redqueen] Root privileges ('sudo $*') are disabled in this container sandbox (uid=1000)." >&2
    exit 1
    ;;
esac
`;

function writeExecutable(filePath: string, content: string): void {
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (existing !== content) {
    fs.writeFileSync(filePath, content, { encoding: 'utf8', mode: 0o755 });
  }
  fs.chmodSync(filePath, 0o755);
}

let initialized = false;

export function ensureUserToolchain(): void {
  fs.mkdirSync(LOCAL_BIN_DIR, { recursive: true });
  fs.mkdirSync(path.join(LOCAL_TOOLCHAIN_DIR, 'py', 'lib', 'python3.11', 'site-packages'), { recursive: true });
  fs.mkdirSync(path.join(LOCAL_TOOLCHAIN_DIR, 'apt-root', 'usr', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(LOCAL_TOOLCHAIN_DIR, 'apt-state', 'lists', 'partial'), { recursive: true });
  fs.mkdirSync(path.join(LOCAL_TOOLCHAIN_DIR, 'apt-state', 'archives', 'partial'), { recursive: true });
  fs.mkdirSync(path.join(LOCAL_TOOLCHAIN_DIR, 'npm', 'bin'), { recursive: true });

  if (!initialized) {
    writeExecutable(path.join(LOCAL_BIN_DIR, 'pip'), PIP_SCRIPT);
    writeExecutable(path.join(LOCAL_BIN_DIR, 'pip3'), PIP_SCRIPT);
    writeExecutable(path.join(LOCAL_BIN_DIR, 'pip2'), PIP2_SCRIPT);
    writeExecutable(path.join(LOCAL_BIN_DIR, 'apt'), APT_PKG_SCRIPT);
    writeExecutable(path.join(LOCAL_BIN_DIR, 'apt-get'), APT_PKG_SCRIPT);
    writeExecutable(path.join(LOCAL_BIN_DIR, 'pkg'), APT_PKG_SCRIPT);
    writeExecutable(path.join(LOCAL_BIN_DIR, 'sudo'), SUDO_SCRIPT);
    initialized = true;
  }
}

export function getToolchainDiagnostics(): {
  localDir: string;
  pipBootstrapped: boolean;
  aptRootPackages: string[];
} {
  ensureUserToolchain();
  const pipMod = path.join(LOCAL_TOOLCHAIN_DIR, 'py', 'lib', 'python3.11', 'site-packages', 'pip', '__init__.py');
  const installedFile = path.join(LOCAL_TOOLCHAIN_DIR, 'apt-root', '.installed');
  const aptRootPackages = fs.existsSync(installedFile)
    ? fs
        .readFileSync(installedFile, 'utf8')
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
  return {
    localDir: LOCAL_TOOLCHAIN_DIR,
    pipBootstrapped: fs.existsSync(pipMod),
    aptRootPackages,
  };
}
