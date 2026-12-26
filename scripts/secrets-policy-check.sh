#!/usr/bin/env bash
# Secrets policy (docs/features/secrets-management.md). Secrets come from 1Password
# op:// references only. Fails when:
#   1. a tracked file outside the historical record mentions the retired encrypted-env
#      tool, its key variables, or its key file;
#   2. package-lock.json depends on the retired tool's npm packages;
#   3. an env file (other than *.example) or a key file is tracked;
#   4. a secret-named variable in .env.example is not an op:// reference to a field
#      of the same name, or an op:// reference in .env.example uses a different
#      vault/item than the other template references;
#   5. a workflow or action reads a GitHub secret other than GITHUB_TOKEN and
#      OP_SERVICE_ACCOUNT_TOKEN (any other credential must come from 1Password).
# Prints variable names and file locations only, never values.
# Exits 1 on a policy failure and 2 when a check cannot run.
# Usage: scripts/secrets-policy-check.sh [REPO_DIR]   (default: this repository)
set -euo pipefail
repo=${1:-$(cd "$(dirname "$0")/.." && pwd)}
cd "$repo"

failures=0
fail() {
  echo "FAIL $*"
  failures=$((failures + 1))
}

tracked_grep() { # git grep args -> matches; exits 2 on a git error, not "no match"
  local out rc=0
  out=$(git grep "$@") || rc=$?
  ((rc <= 1)) || {
    echo "error: git grep failed ($rc)" >&2
    exit 2
  }
  printf '%s' "$out"
}

each_line() { # text -> calls "$2" per non-empty line
  local line
  while IFS= read -r line; do
    [[ -z $line ]] || "$2" "$line"
  done <<<"$1"
}

# --- 1. retired tooling ------------------------------------------------------

# Release notes and plans describe what was true when written. The lockfile is
# checked by dependency name below (a third-party package's funding URL names the
# retired tool's site).
historical=(':!CHANGELOG.md' ':!docs/releases/**' ':!docs/plans/**' ':!docs/internal/**'
  ':!packages/*/docs/plans/**' ':!package-lock.json'
  ':!scripts/secrets-policy-check.sh' ':!scripts/secrets-policy-check-test.sh')
retired_hit() { fail "retired env tooling referenced: ${1:0:160}"; }
hits=$(tracked_grep -n -I -i -E 'dotenvx|DOTENV_[A-Z0-9_]*KEY|\.env\.keys' -- . "${historical[@]}")
each_line "$hits" retired_hit

# --- 2. lockfile dependencies -----------------------------------------------

if [[ -f package-lock.json ]]; then
  lock_hit() { fail "package-lock.json depends on retired env tooling: ${1:0:160}"; }
  hits=$(tracked_grep -n -E '"(node_modules/)?@dotenvx/|"dotenvx"[[:space:]]*:' -- package-lock.json)
  each_line "$hits" lock_hit
fi

# --- 3. tracked env and key files -------------------------------------------

tracked_env() { fail "tracked env or key file: $1"; }
files=$(git ls-files | grep -E '(^|/)\.env(\.[^/]*)?$' | grep -v -E '\.example$' || true)
each_line "$files" tracked_env

# --- 4. template secrets are op:// references --------------------------------

secret_name='(^|_)(TOKEN|SECRET|PASSWORD|PASS|AUTHKEY|KEY|SALT|CLAIM)(_|$)'
if [[ -f .env.example ]]; then
  lineno=0
  expected_vault_item=
  while IFS= read -r line || [[ -n $line ]]; do
    lineno=$((lineno + 1))
    [[ $line =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
    name=${BASH_REMATCH[2]}
    value=${BASH_REMATCH[3]}
    # Every op:// ref must point at the same vault/item.
    ref_all=${value//[\"\']/}
    if [[ $ref_all == op://* ]]; then
      rest=${ref_all#op://}
      vault_item=${rest%%/*}
      rest=${rest#*/}
      vault_item+=/${rest%%/*}
      if [[ -z $expected_vault_item ]]; then
        expected_vault_item=$vault_item
      elif [[ $vault_item != "$expected_vault_item" ]]; then
        fail ".env.example:$lineno $name must use the same 1Password vault/item as the other template references"
      fi
    fi
    [[ $name =~ $secret_name ]] || continue
    if [[ ! $value =~ ^[\"\']?op://[^[:space:]]+$ ]]; then
      fail ".env.example:$lineno $name must be an op:// reference (value not shown)"
      continue
    fi
    # Template convention: the 1Password field is named after the variable.
    ref=${value//[\"\']/}
    [[ ${ref##*/} == "$name" ]] ||
      fail ".env.example:$lineno $name must reference a field named $name"
  done <.env.example
fi

# --- 5. GitHub secrets -------------------------------------------------------

gh_dirs=()
for dir in .github/workflows .github/actions; do
  [[ -d $dir ]] && gh_dirs+=("$dir")
done
if ((${#gh_dirs[@]} > 0)); then
  secret_use() { # "file:line:${{ expr }}" -> fails on any secret but the two allowed
    local hit=$1 loc expr use
    loc=${hit%%:\$\{\{*}
    expr=${hit#"$loc":}
    # `secrets` as its own context word: steps.secrets.outputs does not count.
    while IFS= read -r use; do
      [[ -n $use ]] || continue
      use=${use#"${use%%[sS]*}"}
      case ${use,,} in
        secrets.github_token | secrets.op_service_account_token) ;;
        *) fail "workflow reads a GitHub secret other than OP_SERVICE_ACCOUNT_TOKEN: $loc $use" ;;
      esac
    done < <(grep -o -i -E '(^|[^.A-Za-z0-9_-])secrets(\.[A-Za-z0-9_]+|\[[^]]*\])?' <<<"$expr" || true)
  }
  hits=$(tracked_grep -n -o -E '\$\{\{[^}]*\}\}' -- "${gh_dirs[@]}")
  each_line "$hits" secret_use
  passthrough() { fail "workflow passes GitHub secrets to a called workflow: ${1:0:160}"; }
  hits=$(tracked_grep -n -i -E '^[[:space:]]*secrets[[:space:]]*:' -- "${gh_dirs[@]}")
  each_line "$hits" passthrough
fi

if ((failures > 0)); then
  echo "secrets policy: $failures failure(s)"
  exit 1
fi
echo "secrets policy: OK"
