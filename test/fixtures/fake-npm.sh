#!/bin/sh
# The fake `npm` the test runner puts first on PATH in suiteEnv (test/test-runner.ts).
# It dispatches manifests that tests made through projManifest (fake-commands.ts registerTestNpmManifest)
# to the scripts registered in TUMWATER_TEST_NPM_REGISTRY, the same cksum-keyed lookup the registry
# writes: the fake recomputes the POSIX cksum of the package.json it finds walking up from $PWD and,
# on a byte-equal hit with a `run <name>` command, runs the registered body under sh -c — like npm 11
# for a declared script — without spending a real npm process (~150 ms of CPU) on it.
# Anything else (unregistered manifests, install, ci, --version, a manifest changed after registration,
# a missing script) falls through to $TUMWATER_TEST_REAL_NPM, or fails loudly when that is unset.
#
# The fake deliberately has no JSON parsing: the registry layout it reads (<key>/package.json and
# <key>/scripts/<name>) is exactly what registerTestNpmManifest wrote, and `run <name>` is the
# only command shape npm prints a banner for.

REAL_NPM="${TUMWATER_TEST_REAL_NPM:-}"
REGISTRY="${TUMWATER_TEST_NPM_REGISTRY:-}"

fallback() {
  if [ -n "$REAL_NPM" ]; then exec "$REAL_NPM" "$@"; fi
  echo "fake npm: no real npm to fall through to" >&2
  exit 127
}

# Find the nearest package.json at or above $PWD, as npm does.
PKG_DIR=""
DIR="$PWD"
while :; do
  if [ -f "$DIR/package.json" ]; then PKG_DIR="$DIR"; break; fi
  if [ "$DIR" = "/" ]; then break; fi
  DIR="$(dirname "$DIR")"
done

[ "${1:-}" = "run" ] || fallback "$@"

NAME=""
SILENT=0
ARGS=""
SHIFT=0
N=$#
i=1
while [ "$i" -le "$N" ]; do
  eval "arg=\${$i}"
  i=$((i+1))
  if [ "$SHIFT" -gt 0 ]; then
    ARGS="${ARGS:+$ARGS }$arg"
    continue
  fi
  case "$arg" in
    run) ;;
    --) SHIFT=1; ARGS=""; ;;
    --silent|-s) SILENT=1 ;;
    --*) fallback "$@" ;; # unknown flag: real npm owns this shape
    *)
      if [ -z "$NAME" ]; then NAME="$arg"; else ARGS="${ARGS:+$ARGS }$arg"; fi
      ;;
  esac
done

[ -n "$PKG_DIR" ] && [ -n "$NAME" ] && [ -n "$REGISTRY" ] || fallback "$@"

KEY="$(cksum < "$PKG_DIR/package.json" | cut -d' ' -f1)"
MANIFEST_DIR="$REGISTRY/$KEY"

if [ -f "$MANIFEST_DIR/package.json" ] && cmp -s "$MANIFEST_DIR/package.json" "$PKG_DIR/package.json"; then
  if [ -f "$MANIFEST_DIR/scripts/$NAME" ]; then
    BODY="$(cat "$MANIFEST_DIR/scripts/$NAME")"
    if [ "$SILENT" -eq 0 ]; then
      printf '\n> proj@1.0.0 %s\n> %s\n\n' "$NAME" "$BODY"
    fi
    BIN_DIRS=""
    D="$PKG_DIR"
    while :; do
      if [ -d "$D/node_modules/.bin" ]; then BIN_DIRS="$BIN_DIRS$D/node_modules/.bin:"; fi
      if [ "$D" = "/" ]; then break; fi
      D="$(dirname "$D")"
    done
    if [ -n "$BIN_DIRS" ]; then
      PATH="$(printf '%s' "$BIN_DIRS" | sed 's/:$//')${PATH:+:$PATH}"
      export PATH
    fi
    export npm_lifecycle_event="$NAME"
    # Real npm re-raises a script child that died on a signal (npm 11: the leader closes
    # with the signal, not exit 128+n). `sh -c` cannot re-raise, so its exit code (128+n)
    # is turned back into the signal and self-delivered, or the harness reads an environmental
    # kill as a deterministic failure.
    if [ -n "$ARGS" ]; then
      sh -c "$BODY" npm $ARGS
    else
      sh -c "$BODY" npm
    fi
    rc=$?
    if [ "$rc" -ge 128 ]; then
      sig=$((rc - 128))
      sig_name=$(kill -l "$sig" 2>/dev/null)
      if [ -n "$sig_name" ]; then
        # exec the self-kill so the shim closes with the signal, not exit 128+n: a bare
        # `kill` followed by `exit` can lose the race on a loaded host and report 137/143.
        exec kill -s "$sig_name" "$$"
      fi
    fi
    exit $rc
  fi
  echo "npm error Missing script: \"$NAME\"" >&2
  exit 1
fi

fallback "$@"
