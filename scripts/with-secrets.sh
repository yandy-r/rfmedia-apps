#!/usr/bin/env bash
# Run a command with the rfmedia-apps environment, resolving secrets from 1Password.
#
# Usage: scripts/with-secrets.sh [--env-file FILE] [--no-masking] -- <command> [args...]
#
# Env file: --env-file, else WITH_SECRETS_ENV_FILE, else <repo>/.env.local. The file is a
# template: secrets are op://vault/item/[section/]field references, never literal values.
#
#   - The file holds op:// references: the command runs under
#     `op run --env-file=FILE -- <command>`. op must be installed and signed in (1Password
#     app integration, or OP_SERVICE_ACCOUNT_TOKEN for automation); otherwise this fails
#     fast without running the command.
#   - The file holds no op:// references: the command runs without op. Plain KEY=VALUE
#     lines are exported first (no shell expansion, nothing is evaluated).
#
# --no-masking is passed through to `op run`; use it only when the command's captured
# stdout must stay byte-exact (op otherwise rewrites resolved secret values in output).
# Exit codes: the command's own, 1 when the env file or op is unusable, 2 on bad usage.
set -euo pipefail

# Pure bash (no dirname/grep/sed) so the loader works with a minimal PATH.
self="${BASH_SOURCE[0]}"
[[ "$self" == */* ]] || self="./$self"
root="$(cd "${self%/*}/.." && pwd)"

die() {
  echo "with-secrets: $1" >&2
  exit "${2:-1}"
}

usage() {
  die "usage: $0 [--env-file FILE] [--no-masking] -- <command> [args...]" 2
}

env_file="${WITH_SECRETS_ENV_FILE:-$root/.env.local}"
op_flags=()
while (($# > 0)); do
  case "$1" in
    --env-file)
      (($# >= 2)) || usage
      env_file="$2"
      shift 2
      ;;
    --env-file=*)
      env_file="${1#--env-file=}"
      shift
      ;;
    --no-masking)
      op_flags+=(--no-masking)
      shift
      ;;
    --)
      shift
      break
      ;;
    *) usage ;;
  esac
done
(($# > 0)) || usage
[[ -n "$env_file" ]] || usage
[[ -f "$env_file" && -r "$env_file" ]] || die "env file not found or unreadable: $env_file"

# Matches NAME=op://..., optionally prefixed by `export` and/or quoted.
ref_pattern='^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=["'"'"']?op://'
assign_pattern='^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$'

has_refs=0
while IFS= read -r line || [[ -n "$line" ]]; do
  if [[ "$line" =~ $ref_pattern ]]; then
    has_refs=1
    break
  fi
done <"$env_file"

if ((has_refs)); then
  command -v op >/dev/null 2>&1 ||
    die "$env_file has op:// references but the 1Password CLI (op) is not installed. Install it from https://developer.1password.com/docs/cli/get-started/"
  # `op whoami` only reports the session; it never reads or prints a secret.
  (op whoami >/dev/null 2>&1) ||
    die "$env_file has op:// references but op is not signed in. Unlock the 1Password app with CLI integration enabled, or export OP_SERVICE_ACCOUNT_TOKEN for automation."
  exec op run ${op_flags[@]+"${op_flags[@]}"} --env-file="$env_file" -- "$@"
fi

# No references: export the plain assignments and run the command directly.
while IFS= read -r line || [[ -n "$line" ]]; do
  [[ "$line" =~ $assign_pattern ]] || continue
  name="${BASH_REMATCH[2]}"
  value="${BASH_REMATCH[3]}"
  value="${value%$'\r'}"
  if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then
    value="${BASH_REMATCH[1]}"
  fi
  export "$name=$value"
done <"$env_file"
exec "$@"
