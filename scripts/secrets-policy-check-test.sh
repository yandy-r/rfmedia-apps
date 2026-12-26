#!/usr/bin/env bash
# Contract test for scripts/secrets-policy-check.sh against throwaway git repositories.
# shellcheck disable=SC2016 # fixtures write literal ${{ }} workflow expressions
set -euo pipefail

# Git hooks export GIT_DIR, GIT_INDEX_FILE and related variables, and they override
# `git -C`. Drop every repository-local git variable so the fixtures (and the check
# under test) only ever touch the throwaway repositories below (YAN-3050).
local_git_vars=$(git rev-parse --local-env-vars)
read -r -d '' -a local_git_vars <<<"$local_git_vars" || true
unset "${local_git_vars[@]}"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
check="$root/scripts/secrets-policy-check.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
  echo "FAIL $*" >&2
  exit 1
}

retired="dotenvx"

fixture() { # name -> path of a fresh repo with a compliant baseline
  local dir="$tmp/$1"
  mkdir -p "$dir/.github/workflows"
  git -C "$dir" init -q
  printf 'TZ=UTC\nAPI_TOKEN=op://EnvSecrets/RFMEDIA_APPS_SECRETS/API_TOKEN\n# OPTIONAL_TOKEN=changeme\n' \
    >"$dir/.env.example"
  printf 'on: push\njobs:\n  t:\n    steps:\n      - env:\n          T: ${{ secrets.GITHUB_TOKEN }}\n' \
    >"$dir/.github/workflows/ci.yml"
  printf '{"packages":{"node_modules/dotenv":{"funding":{"url":"https://%s.com"}}}}\n' "$retired" \
    >"$dir/package-lock.json"
  echo "# notes" >"$dir/CHANGELOG.md"
  printf '%s\n' "$dir"
}

commit() { git -C "$1" add -A && git -C "$1" -c user.name=t -c user.email=t@t commit -qm t; }

expect_pass() {
  local out
  out=$(bash "$check" "$1") || fail "$2: expected pass, got: $out"
}

expect_fail() { # dir label pattern
  local out rc=0
  out=$(bash "$check" "$1") || rc=$?
  ((rc == 1)) || fail "$2: expected exit 1, got $rc: $out"
  grep -q -- "$3" <<<"$out" || fail "$2: output lacks '$3': $out"
}

dir=$(fixture clean)
commit "$dir"
expect_pass "$dir" "compliant repository"

dir=$(fixture history)
echo "- replaced $retired with op" >>"$dir/CHANGELOG.md"
commit "$dir"
expect_pass "$dir" "historical record may mention the retired tool"

dir=$(fixture code)
echo "run $retired here" >"$dir/run.sh"
commit "$dir"
expect_fail "$dir" "retired tool in code" "retired env tooling referenced"

dir=$(fixture keyvar)
echo "DOTENV_PRIVATE_KEY_LOCAL is required" >"$dir/README.md"
commit "$dir"
expect_fail "$dir" "retired key variable" "retired env tooling referenced"

dir=$(fixture lock)
printf '{"packages":{"node_modules/@%s/%s":{}}}\n' "$retired" "$retired" >"$dir/package-lock.json"
commit "$dir"
expect_fail "$dir" "retired dependency" "package-lock.json depends"

dir=$(fixture envfile)
echo "A=1" >"$dir/.env.local"
git -C "$dir" add -f .env.local
commit "$dir"
expect_fail "$dir" "tracked env file" "tracked env or key file: .env.local"

dir=$(fixture literal)
echo "DB_PASSWORD=hunter2" >>"$dir/.env.example"
commit "$dir"
out=$(bash "$check" "$dir" || true)
grep -q "DB_PASSWORD must be an op:// reference" <<<"$out" || fail "literal secret not flagged: $out"
! grep -q hunter2 <<<"$out" || fail "the literal secret value was printed"

dir=$(fixture fieldname)
echo "NoneAPI_TOKEN=op://EnvSecrets/RFMEDIA_APPS_SECRETS/API_TOKEN" >>"$dir/.env.example"
commit "$dir"
expect_fail "$dir" "variable/field name mismatch" "NoneAPI_TOKEN must reference a field named NoneAPI_TOKEN"

dir=$(fixture otheritem)
echo "OTHER_TOKEN=op://EnvSecrets/OTHER_ITEM/OTHER_TOKEN" >>"$dir/.env.example"
commit "$dir"
expect_fail "$dir" "op:// ref uses a different vault/item" "must use the same 1Password vault/item"

dir=$(fixture ghsecret)
printf '          X: ${{ secrets.CF_TOKEN }}\n' >>"$dir/.github/workflows/ci.yml"
commit "$dir"
expect_fail "$dir" "non-1Password GitHub secret" "other than OP_SERVICE_ACCOUNT_TOKEN"

# Regression (YAN-3050): rerun this test as a git hook would, with GIT_DIR and
# GIT_INDEX_FILE pointing at a sentinel repository, and require the sentinel to be
# left untouched.
if [[ -z ${SECRETS_POLICY_TEST_NESTED:-} ]]; then
  sentinel="$tmp/sentinel"
  mkdir -p "$sentinel"
  git -C "$sentinel" init -q
  echo "sentinel" >"$sentinel/keep.txt"
  commit "$sentinel"
  head_before=$(git -C "$sentinel" rev-parse HEAD)
  out=$(cd "$sentinel" &&
    GIT_DIR="$sentinel/.git" GIT_WORK_TREE="$sentinel" GIT_INDEX_FILE="$sentinel/.git/index" \
      SECRETS_POLICY_TEST_NESTED=1 bash "$root/scripts/secrets-policy-check-test.sh" 2>&1) ||
    fail "test under an inherited hook git env: $out"
  [[ $(git -C "$sentinel" rev-parse HEAD) == "$head_before" ]] ||
    fail "inherited GIT_DIR: the test committed into the invoking repository"
  [[ -z $(git -C "$sentinel" status --porcelain) ]] ||
    fail "inherited GIT_DIR: the test changed the invoking repository's files or index"
fi

echo "PASS secrets policy contract"
