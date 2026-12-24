#!/bin/sh
# The ThreeP gate, locally and in CI: format, check (native + wasm32 for every
# package), unit tests (they render on the real GPU device), the twenty-two
# oracle scenes rendered by ThreeP and compared with Three.js r187
# (tools/oracle/compare.py and its self-test), repository hygiene and a clean
# worktree. Every step must exit 0 and, for pionc --json, report ok.
#
#   sh scripts/check.sh [out_dir]
#
# Pixel gates: `primary` (same rasterizer, ref/gl-egl) runs where ThreeP renders on
# Mesa llvmpipe (Linux); `secondary` (cross-rasterizer, ref/swiftshader) runs
# everywhere. Override with THREEP_GATES="primary secondary". Renders, triptychs
# and summary.json land in out_dir (default: a new temporary directory).
#
# Web: on Linux, tools/webgl2_smoke is built for wasm32 and rendered over WebGL2 in
# headless Chrome (SwiftShader), checked pixel by pixel and against its native run
# (needs node and Chrome; THREEP_WEBGL2=0 skips it, =1 forces it elsewhere).
set -eu

cd "$(dirname "$0")/.."
PIONC=${PIONC:-pionc}
OUT=${1:-$(mktemp -d "${TMPDIR:-/tmp}/threep-check.XXXXXX")}
mkdir -p "$OUT"
if [ -z "${THREEP_GATES:-}" ]; then
	case "$(uname -s)" in
	Linux) THREEP_GATES="primary secondary" ;;
	*) THREEP_GATES="secondary" ;;
	esac
fi
if [ -z "${THREEP_WEBGL2:-}" ]; then
	case "$(uname -s)" in
	Linux) THREEP_WEBGL2=1 ;;
	*) THREEP_WEBGL2=0 ;;
	esac
fi

step() { printf '\n== %s\n' "$1"; }

# run_json <label> <require-tests> <pionc args...>: the command must exit 0 and print
# one JSON object whose top-level "ok" is true and whose package-graph "warnings" hold no
# duplicated package (W_DUPLICATE_PACKAGE / W_STD_DUPLICATE: every copy is compiled and
# linked, and their types do not mix); with require-tests=1 also "total" > 0 and
# "failed" == 0.
run_json() {
	label=$1
	tests=$2
	shift 2
	log="$OUT/$(printf '%s' "$label" | tr -c 'a-z0-9' '_').json"
	set +e
	"$PIONC" "$@" >"$log" 2>&1
	rc=$?
	set -e
	if ! python3 - "$log" "$rc" "$tests" "$label" <<'PY'
import json, sys
path, rc, tests, label = sys.argv[1], int(sys.argv[2]), sys.argv[3] == "1", sys.argv[4]
text = open(path, encoding="utf-8", errors="replace").read()
start = text.find("{")
try:
    d = json.loads(text[start:]) if start >= 0 else None
except ValueError:
    d = None
problems = []
if rc != 0:
    problems.append(f"exit code {rc}")
if not isinstance(d, dict):
    problems.append("no JSON object")
else:
    if d.get("ok") is not True:
        problems.append("ok is not true")
    for w in d.get("warnings") or []:
        code = w.get("code") if isinstance(w, dict) else None
        if code in ("W_DUPLICATE_PACKAGE", "W_STD_DUPLICATE"):
            problems.append(f"{code} {w.get('package')!r}: {w.get('message', '')}")
    if tests:
        if not isinstance(d.get("total"), int) or d["total"] <= 0:
            problems.append(f"total {d.get('total')!r}")
        if d.get("failed") != 0:
            problems.append(f"failed {d.get('failed')!r}")
if problems:
    print(f"{label}: " + ", ".join(problems), file=sys.stderr)
    sys.exit(1)
if tests:
    print(f"{label}: {d['passed']}/{d['total']} passed")
PY
	then
		cat "$log"
		return 1
	fi
}

step "toolchain"
"$PIONC" --version

step "fmt, check (native + wasm32), hygiene"
rc=0
run_json "pionc fmt --check" 0 fmt --check --json . &
p1=$!
run_json "invar_viewer fmt --check" 0 fmt --check --json examples/invar_viewer &
p1b=$!
run_json "webgl2_smoke fmt --check" 0 fmt --check --json tools/webgl2_smoke &
p1c=$!
run_json "pionc check" 0 check --include-tests --json . &
p2=$!
(
	wrc=0
	for pkg in packages/math packages/core packages/geometries packages/textures packages/materials packages/lights packages/shaders packages/renderer packages/postprocessing packages/animation packages/controls packages/loaders packages/threep packages/threep/consumer; do
		run_json "wasm32:$pkg" 0 check --target wasm32 --json "$pkg" || wrc=1
	done
	exit "$wrc"
) &
p2w=$!
python3 scripts/check_hygiene.py &
p3=$!
wait $p1 || rc=1
wait $p1b || rc=1
wait $p1c || rc=1
wait $p2 || rc=1
wait $p2w || rc=1
wait $p3 || rc=1
[ "$rc" -eq 0 ] || exit 1
echo "ok"

step "unit tests (offscreen GPU)"
run_json "pionc test" 1 test --json .

# Run standalone examples/invar_viewer tests in parallel with oracle renders and pixel gates.
run_json "invar_viewer test" 1 test --json examples/invar_viewer >"$OUT/invar-viewer.txt" 2>&1 &
p_invar=$!

# WebGL2 smoke (wasm32 in headless Chrome) next to the oracle renders and gates.
if [ "$THREEP_WEBGL2" = 1 ]; then
	(
		set -e
		"$PIONC" build --target wasm32 --emit-web-rt "$OUT/pion_wasm_rt_web.mjs" -o "$OUT/webgl2_smoke.wasm" tools/webgl2_smoke
		"$PIONC" run tools/webgl2_smoke >"$OUT/webgl2-native.txt" || {
			grep -v '^PIXELS=' "$OUT/webgl2-native.txt"
			exit 1
		}
		PIONC="$PIONC" node tools/webgl2_smoke/run_webgl2.mjs "$OUT/pion_wasm_rt_web.mjs" "$OUT/webgl2_smoke.wasm" "$OUT/webgl2-native.txt"
	) >"$OUT/webgl2.txt" 2>&1 &
	p_webgl2=$!
fi

step "oracle renders"
"$PIONC" run tools/oracle/render -- "$OUT/threep"

step "pixel gates: $THREEP_GATES (+ compare.py self-test)"
pids=""
python3 -I -B tools/oracle/test_compare.py >"$OUT/test-compare.txt" 2>&1 &
pids="$pids $!"
for g in $THREEP_GATES; do
	python3 -I tools/oracle/compare.py --gate "$g" --test "$OUT/threep" --out "$OUT/compare/$g" >"$OUT/compare-$g.txt" 2>&1 &
	pids="$pids $!"
done
rc=0
for p in $pids; do
	wait "$p" || rc=1
done
cat "$OUT/test-compare.txt"
for g in $THREEP_GATES; do
	cat "$OUT/compare-$g.txt"
done
step "examples/invar_viewer tests"
wait "$p_invar" || rc=1
cat "$OUT/invar-viewer.txt"
if [ "$THREEP_WEBGL2" = 1 ]; then
	step "WebGL2 smoke (wasm32, headless Chrome)"
	wait "$p_webgl2" || rc=1
	cat "$OUT/webgl2.txt"
fi
[ "$rc" -eq 0 ] || exit 1

step "clean worktree"
DIRTY=$(git status --porcelain --ignored --untracked-files=all -- . ':!tools/oracle/node_modules')
if [ -n "$DIRTY" ]; then
	printf '%s\n' "$DIRTY"
	echo "worktree is not clean" >&2
	exit 1
fi
echo "ok -> $OUT"
