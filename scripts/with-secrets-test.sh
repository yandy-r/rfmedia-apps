#!/usr/bin/env bash
# Contract test for scripts/with-secrets.sh. op is replaced at the process boundary by a
# stub on PATH; no real 1Password CLI, account or secret is ever used.
#   1. op:// references + op signed in  -> runs via `op run --env-file=FILE -- cmd`
#   2. no op:// references              -> runs the command directly with plain values
#   3. op:// references + op missing    -> fails fast, command never runs
#   4. op:// references + op signed out -> fails fast, command never runs
#   5. missing env file / bad usage     -> fails fast
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$root/scripts/with-secrets.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
  echo "FAIL $*" >&2
  exit 1
}

bash_bin="$(command -v bash)"
mkdir "$tmp/bin" "$tmp/nobin"
# Only bash is reachable on PATH, so a real `op` on the host can never leak in.
ln -s "$bash_bin" "$tmp/bin/bash"
ln -s "$bash_bin" "$tmp/nobin/bash"
cat >"$tmp/bin/op" <<'STUB'
#!/usr/bin/env bash
case "$1" in
  whoami) [[ "${FAKE_OP_SIGNED_IN:-1}" == 1 ]] ;;
  run)
    printf '%s\n' "$*" >"$OP_ARGV_LOG"
    while (($# > 0)) && [[ "$1" != -- ]]; do shift; done
    shift
    export RESOLVED_BY_OP=1
    exec "$@"
    ;;
  *) exit 64 ;;
esac
STUB
chmod +x "$tmp/bin/op"

printf 'PLAIN=one\nAPI_TOKEN=op://Vault/Item/API_TOKEN\n' >"$tmp/refs.env"
printf '# comment\nPLAIN=one\nexport QUOTED="two words"\nSINGLE='"'"'three'"'"'\n' >"$tmp/plain.env"

# shellcheck disable=SC2016 # expanded by the probe shell, not here
probe=("$bash_bin" -c 'printf "%s|%s|%s|%s" "${PLAIN-}" "${QUOTED-}" "${SINGLE-}" "${RESOLVED_BY_OP-}" >"$PROBE_OUT"')

run() { # PATH env-file [extra args...] -> exit code; output in $tmp/out, stderr in $tmp/err
  local path="$1" file="$2" rc=0
  shift 2
  rm -f "$tmp/out" "$tmp/argv"
  env -i PATH="$path" HOME="$tmp" OP_ARGV_LOG="$tmp/argv" PROBE_OUT="$tmp/out" \
    FAKE_OP_SIGNED_IN="${FAKE_OP_SIGNED_IN:-1}" \
    "$bash_bin" "$script" --env-file "$file" "$@" -- "${probe[@]}" 2>"$tmp/err" || rc=$?
  return "$rc"
}

# 1. references + signed in
run "$tmp/bin" "$tmp/refs.env" || fail "refs+signed-in exited non-zero: $(cat "$tmp/err")"
[[ "$(cat "$tmp/argv")" == "run --env-file=$tmp/refs.env -- ${probe[*]}" ]] ||
  fail "refs did not run through op run: $(cat "$tmp/argv")"
[[ "$(cat "$tmp/out")" == "|||1" ]] || fail "command did not run under op: $(cat "$tmp/out")"
run "$tmp/bin" "$tmp/refs.env" --no-masking || fail "--no-masking run failed"
[[ "$(cat "$tmp/argv")" == run\ --no-masking\ --env-file=* ]] || fail "--no-masking not passed to op"

# 2. no references: op is neither needed nor called, even when absent
run "$tmp/nobin" "$tmp/plain.env" || fail "no-refs run failed: $(cat "$tmp/err")"
[[ ! -e "$tmp/argv" ]] || fail "op was invoked for a file without references"
[[ "$(cat "$tmp/out")" == "one|two words|three|" ]] || fail "plain values not exported: $(cat "$tmp/out")"

# 3. references + op missing
rc=0
run "$tmp/nobin" "$tmp/refs.env" || rc=$?
((rc == 1)) || fail "missing op should exit 1 (got $rc)"
[[ ! -e "$tmp/out" ]] || fail "command ran although op is missing"
grep -q 'not installed' "$tmp/err" || fail "missing op message unclear: $(cat "$tmp/err")"

# 4. references + signed out
rc=0
FAKE_OP_SIGNED_IN=0 run "$tmp/bin" "$tmp/refs.env" || rc=$?
((rc == 1)) || fail "signed-out op should exit 1 (got $rc)"
[[ ! -e "$tmp/out" && ! -e "$tmp/argv" ]] || fail "command ran although op is signed out"
grep -q 'not signed in' "$tmp/err" || fail "signed-out message unclear: $(cat "$tmp/err")"

# 5. missing file and bad usage
rc=0
run "$tmp/bin" "$tmp/absent.env" || rc=$?
((rc == 1)) || fail "missing env file should exit 1 (got $rc)"
rc=0
env -i PATH="$tmp/bin" "$bash_bin" "$script" --env-file "$tmp/plain.env" 2>/dev/null || rc=$?
((rc == 2)) || fail "missing command should exit 2 (got $rc)"

echo "PASS with-secrets loader contract"
