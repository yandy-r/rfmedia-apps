# Secrets Management

This document describes the secrets injection features for the rfmedia-apps tooling, which provides
secure management of sensitive configuration values at both the CLI and config file levels.

## Overview

The rfmedia-apps platform supports secrets injection at two levels:

1. **CLI-Level Secrets** - Environment variable injection for Docker Compose commands via the
   1Password CLI (`op`)
2. **Config-Level Secrets** - Template-based secrets in `.rfmedia.yaml` and `.rfapps.yaml`
   configuration files

Both approaches ensure sensitive values are never hardcoded in committed files while providing a
seamless developer experience.

1Password is the single source of truth for secrets. Env files never hold secret values: each
secret is an `op://` reference that `op` resolves at run time. Encrypted env files and their key
files are retired, and `npm run lint:secrets` (`scripts/secrets-policy-check.sh`, run in CI) fails
the build if they come back.

## Quick Start

```bash
# 1. Install the 1Password CLI and sign in (see "1Password CLI Setup" below)
op whoami

# 2. Create your local env file from the committed template
cp .env.example .env.local

# 3. Keep or adjust the op:// references, and fill in the plain (non-secret) values
$EDITOR .env.local

# 4. Run anything with secrets resolved
scripts/with-secrets.sh -- docker compose --profile all config --quiet
rfapps deploy --use-op .env.local --yes
```

## Secret References

### Reference Format

A secret reference points at one field of a 1Password item:

```text
op://<vault>/<item>/[<section>/]<field>
```

`.env.example` is the committed template. Every secret-named variable in it (names containing
`TOKEN`, `SECRET`, `PASSWORD`, `KEY`, `AUTHKEY`, `SALT`, `CLAIM`, and similar) must be an `op://`
reference; the secrets policy check enforces this. The defaults point at one item:

```bash
# .env.example (committed)
TZ=America/New_York
DOCKER_DIR=/path/to/docker/configs
AUTHENTIK_SECRET_KEY=op://EnvSecrets/RFMEDIA_APPS_SECRETS/AUTHENTIK_SECRET_KEY
CF_TUNNEL_TOKEN=op://EnvSecrets/RFMEDIA_APPS_SECRETS/CF_TUNNEL_TOKEN
```

### Local Env File

```bash
cp .env.example .env.local
```

`.env.local` is git-ignored. Keep the default `EnvSecrets/RFMEDIA_APPS_SECRETS` references, or
point them at your own vault and item. Each referenced field must exist in 1Password before you
run a command that needs it. Non-secret settings (paths, IDs, domains, timezone) stay plain
`KEY=VALUE` lines.

Never paste a resolved secret value into an env file. To check a reference without printing the
value, use `op read` and discard the output:

```bash
op read "op://EnvSecrets/RFMEDIA_APPS_SECRETS/AUTHENTIK_SECRET_KEY" >/dev/null && echo resolves
```

## The `scripts/with-secrets.sh` Loader

`scripts/with-secrets.sh` runs any command with the rfmedia-apps environment loaded:

```bash
scripts/with-secrets.sh [--env-file FILE] [--no-masking] -- <command> [args...]
```

| Behavior         | Details                                                                        |
| ---------------- | ------------------------------------------------------------------------------ |
| Env file         | `--env-file`, else `WITH_SECRETS_ENV_FILE`, else `<repo>/.env.local`           |
| File has `op://` | Runs `op run --env-file=FILE -- <command>`                                     |
| No `op://` refs  | Exports the plain `KEY=VALUE` lines (no shell expansion) and runs the command  |
| `op` missing     | Fails fast with an install hint; the command does not run                      |
| `op` signed out  | Fails fast with a sign-in hint; the command does not run                       |
| `--no-masking`   | Passed through to `op run` (see below)                                         |
| Exit codes       | The command's own; `1` when the env file or `op` is unusable; `2` on bad usage |

Examples:

```bash
# Validate the compose file with secrets resolved
scripts/with-secrets.sh -- docker compose --profile all config --quiet

# Use a different env file
scripts/with-secrets.sh --env-file .env.staging -- rfmedia plex query run --library Music
```

The sign-in check runs `op whoami`, which only reports the session and never reads a secret.
`scripts/with-secrets-test.sh` covers the loader's behavior.

## Authenticating `op`

### Local Use: 1Password App Integration

On a workstation, enable **Settings > Developer > Integrate with 1Password CLI** in the 1Password
desktop app. `op` then authenticates through the unlocked app (biometrics or account password), so
no token is stored on disk. Verify with:

```bash
op whoami
```

### Automation and CI: Service Accounts

Headless hosts, cloud agents, and CI use a 1Password service account. Export its token as
`OP_SERVICE_ACCOUNT_TOKEN` and `op` uses it automatically:

```bash
export OP_SERVICE_ACCOUNT_TOKEN=<service-account-token>
op whoami
```

- Scope the service account to the secrets vault only, with read access unless the job writes
  Terraform outputs back.
- Store the token in the platform's secret store (for example a GitHub Actions secret named
  `OP_SERVICE_ACCOUNT_TOKEN`). It is the only GitHub secret workflows may read besides
  `GITHUB_TOKEN`; every other credential comes from 1Password. The secrets policy check enforces
  this.
- Never put the token in `.env.local` or any committed file.

### Why `--no-masking`

By default `op run` replaces every resolved secret value in the child's output with
`<concealed by 1Password>`, even when that output is piped. That corrupts output the CLIs capture
and parse, such as `docker compose config`. rfapps and rfmedia therefore run commands as
`op run --no-masking --env-file <file> --`, and `scripts/tf.sh` passes `--no-masking` so
interactive `terraform apply` prompts and plan output stay unbuffered. Pass `--no-masking` to
`scripts/with-secrets.sh` only when a command's captured stdout must stay byte-exact, and treat
that output as sensitive.

## Config-Level Secrets Injection

The `rfmedia-cli` and `rfapps-cli` tools support template-based secrets injection in their
configuration files using the `{{ VAR_NAME }}` syntax. Templates are resolved at runtime from
environment variables before YAML parsing.

### Template Syntax

Use double curly braces with the environment variable name:

```yaml
token: "{{ PLEX_TOKEN }}"
```

Whitespace inside the braces is flexible:

```yaml
# All of these work identically
token: "{{ PLEX_TOKEN }}"
token: "{{PLEX_TOKEN}}"
token: "{{  PLEX_TOKEN  }}"
```

### Supported Configuration Files

| File            | CLI         | Purpose                            |
| --------------- | ----------- | ---------------------------------- |
| `.rfmedia.yaml` | rfmedia-cli | Plex server configuration, filters |
| `.rfapps.yaml`  | rfapps-cli  | Docker orchestration settings      |

### Usage Examples

#### Before: Hardcoded Secrets (Not Recommended)

```yaml
# .rfmedia.yaml - DO NOT COMMIT THIS
plex:
  url: https://plex.example.com
  token: your-plex-token-here # Exposed secret!
```

#### After: Template-Based Secrets (Recommended)

```yaml
# .rfmedia.yaml - Safe to commit
plex:
  url: "{{ PLEX_URL }}"
  token: "{{ PLEX_TOKEN }}"
```

#### Complex Configurations

Templates work in any YAML context including nested structures and arrays:

```yaml
# Multiple templates in different contexts
plex:
  url: "{{ PLEX_URL }}"
  token: "{{ PLEX_TOKEN }}"

# Templates in arrays
radarr:
  instances:
    - name: radarr-4k
      apiKey: "{{ RADARR_4K_API_KEY }}"
    - name: radarr-hd
      apiKey: "{{ RADARR_HD_API_KEY }}"
```

### Environment Variable Sources

Template variables are resolved from `process.env`, which can be populated by:

1. **Shell Environment** - Variables exported in your shell session

   ```bash
   export PLEX_TOKEN="your-token-here"
   rfmedia plex query run --library Music
   ```

2. **Secrets loader** - `scripts/with-secrets.sh` resolves `op://` references in `.env.local`

   ```bash
   scripts/with-secrets.sh -- rfmedia plex query run --library Music
   ```

3. **1Password CLI** - `op run` directly

   ```bash
   op run --env-file .env.local -- rfmedia plex query run --library Music
   ```

4. **CLI Integration** - Use the `--use-op` flag (rfapps and rfmedia)

   ```bash
   rfapps deploy --use-op .env.local --yes
   ```

### Error Handling

When a template variable is not found in the environment, the CLI throws a `SecretsInjectionError`
and halts execution immediately:

```bash
$ rfmedia plex query run --library Music
Error: Environment variable 'PLEX_TOKEN' is not set (required by config template in .rfmedia.yaml)
```

This strict behavior ensures:

- No silent failures with unresolved templates
- Clear error messages identifying the missing variable
- Configuration path included for debugging

**Empty Values**: An empty string (`""`) is treated as a valid value. Only `undefined` (missing)
variables trigger an error.

### Security Notes

1. **Never commit resolved secrets** - Config files with templates are safe to commit; resolved
   values are not
2. **Use example files** - Create `rfmedia.example.yaml` with template syntax for documentation
3. **Add to .gitignore** - If you have local copies with resolved secrets, exclude them

   ```gitignore
   # Ignore local configs with resolved secrets
   .rfmedia.local.yaml
   .rfapps.local.yaml
   ```

4. **Secrets are never logged** - The injection system only logs variable names, never values
5. **Validate before commit** - Use `git diff` to ensure no secrets are staged

### Out-of-Band Credentials (Plex Enrollment)

`rfmedia plex auth login` enrolls the device with a Plex account and stores the resulting
credential **outside the configuration system entirely**. This is the recommended alternative to
`token: "{{ PLEX_TOKEN }}"` when you do not need the token for anything else.

| Property               | Behavior                                                                      |
| ---------------------- | ----------------------------------------------------------------------------- |
| Location               | `~/.config/rfmedia/plex-auth/store.json` (mode `0600`, in a `0700` directory) |
| Path override          | `RFMEDIA_PLEX_AUTH_DIR` (a directory), then `plex.auth.storePath`             |
| Template substitution  | **None.** The store is not a config file and is never `{{ VAR }}`-templated   |
| Secrets-tool injection | Not applicable — no environment variable holds the credential                 |

Why templating does not and should not apply: `injectSecrets` runs on the **raw config text before
parsing**, so it only ever sees config files. The credential store is read separately by the Plex
adapter, with its own path-safety and permission checks, and JWT enrollment introduced **no new
secret-bearing configuration field** — `plex.auth` holds a mode, a path, a device label, and a
number of seconds, none of which are secrets.

Practical consequences:

- Nothing to add to `.env.local` or a 1Password vault for Plex.
- Nothing new to add to `.gitignore`: the store never lives in the repository.
- `--use-op` is unaffected — enrollment neither requires nor conflicts with it, and `plex.token` with `{{ PLEX_TOKEN }}` continues to work exactly as before.
- The store is **local-filesystem only**; its atomic-write and single-flight refresh guarantees
  depend on `link(2)`/`rename(2)` semantics that NFS and SMB do not provide.
- `rfmedia plex auth logout` destroys the local material. It does **not** revoke the device
  server-side; finish that from your Plex Authorized Devices page.

See
[Plex Configuration Guide](../../packages/rfmedia-cli/docs/features/plex-configuration.md)
for the full credential-precedence, migration, and rollback tables.

### Example Configuration Files

See the example files in the repository root:

- `rfmedia.example.yaml` - Template for rfmedia configuration
- `.rfapps.yaml.example` - Template for rfapps configuration (if applicable)

### Migrating from Hardcoded Secrets

If you have existing configuration files with hardcoded secrets, follow these steps to migrate to
template-based secrets:

#### Step 1: Identify Sensitive Values

Review your config files for hardcoded secrets:

```yaml
# Look for patterns like these:
plex:
  token: "your-plex-token-here" # Hardcoded secret!
  url: "https://plex.example.com"
```

#### Step 2: Create Environment Variables

Store the secret as a field in 1Password, then reference it from `.env.local` (plain values stay
plain):

```bash
# .env.local
PLEX_TOKEN=op://EnvSecrets/RFMEDIA_APPS_SECRETS/PLEX_TOKEN
PLEX_URL=https://plex.example.com
```

#### Step 3: Replace with Templates

Update your config file to use template syntax:

```yaml
plex:
  token: "{{ PLEX_TOKEN }}"
  url: "{{ PLEX_URL }}"
```

#### Step 4: Verify the Migration

Test that templates resolve correctly:

```bash
# With the secrets loader
scripts/with-secrets.sh -- rfmedia filter --list movies

# With the CLI flag
rfmedia --use-op .env.local filter --list movies
```

#### Step 5: Remove Old Secrets

1. Ensure the templated config works correctly
2. Remove any backup files containing hardcoded secrets
3. Commit the updated config file (now safe to commit)

#### Migration Checklist

- [ ] Identified all hardcoded secrets in config files
- [ ] Stored each secret in 1Password and referenced it with `op://` in `.env.local`
- [ ] Replaced hardcoded values with `{{ VAR_NAME }}` templates
- [ ] Tested with `scripts/with-secrets.sh` or `--use-op`
- [ ] Removed files containing plaintext secrets
- [ ] Committed the updated, template-based config files

### Future Enhancements

**Default Values**: A future enhancement may support default value syntax like
`{{ VAR_NAME:default_value }}`. This would allow templates to fall back to a default when the
environment variable is not set:

```yaml
# Potential future syntax (not yet implemented)
plex:
  timeout: "{{ PLEX_TIMEOUT:30 }}" # Default to 30 if not set
```

For now, all template variables must be explicitly set in the environment.

---

## CLI-Level Secrets Injection

Both CLIs accept `--use-op <file>`, and both use `op run --no-masking --env-file <file> --`:
rfapps wraps every Docker Compose command it runs, and rfmedia re-executes itself under `op run`
before loading any application module. `op://` references resolve at run time without appearing
in shell history, process listings, or the CLI's own state.

Use `--use-op` when you want the CLI to manage the wrapping. Use `scripts/with-secrets.sh` for
anything else (raw `docker compose`, scripts, one-off tools).

### Architecture

```mermaid
flowchart LR
    subgraph CLI["rfapps CLI"]
        A[Command Parser] --> B[Validation]
        B --> C[Docker Executor]
    end

    subgraph Secrets["Secrets Layer"]
        E["op run --no-masking"]
        V[(1Password vault)]
    end

    subgraph Docker["Docker Compose"]
        F[compose.yml]
        G[Environment Variables]
    end

    C --> E
    V --> E
    E --> F
    F --> G
```

### 1Password CLI Setup

1. **Install 1Password CLI**:

   ```bash
   # macOS
   brew install 1password-cli

   # Linux (Debian/Ubuntu)
   curl -sS https://downloads.1password.com/linux/keys/1password.asc | \
     sudo gpg --dearmor --output /usr/share/keyrings/1password-archive-keyring.gpg
   echo "deb [arch=amd64 signed-by=/usr/share/keyrings/1password-archive-keyring.gpg] https://downloads.1password.com/linux/debian/amd64 stable main" | \
     sudo tee /etc/apt/sources.list.d/1password.list
   sudo apt update && sudo apt install 1password-cli

   # Verify installation
   op --version
   ```

   See the official
   [1Password CLI get-started guide](https://developer.1password.com/docs/cli/get-started/) for
   other platforms.

2. **Authenticate** (see [Authenticating `op`](#authenticating-op)):

   ```bash
   # Workstation: enable CLI integration in the 1Password app, then
   op whoami

   # Automation: a service account scoped to the secrets vault
   export OP_SERVICE_ACCOUNT_TOKEN=<service-account-token>
   op whoami
   ```

3. **Create your env file from the template**:

   ```bash
   cp .env.example .env.local
   ```

4. **Use with rfapps**:

   ```bash
   rfapps deploy --use-op .env.local --yes
   ```

### Configuration

`rfapps.config.yaml` (or `.rfapps.yaml`) selects the tool:

```yaml
envTool:
  tool: op # or 'none'
```

- `op` is the default and the value `rfapps init` writes.
- `RFAPPS_ENV_TOOL` overrides the configured tool (`op` or `none`).
- When the tool is auto-detected, rfapps uses `op` if the env file exists and `op` is installed,
  and `none` otherwise.

### Usage Examples

```bash
# Deploy all services with 1Password secrets
rfapps deploy --use-op .env.local --yes

# Rebuild a specific service
rfapps rebuild -s traefik --use-op .env.local --yes

# Build a group
rfapps build -g media-stack --use-op .env.local --yes

# Deploy with verbose output
rfapps deploy --use-op .env.local -v --yes
```

#### Environment-Specific Deployments

Keep one env file per environment, each pointing at its own vault or item:

```bash
rfapps deploy --use-op .env.staging --yes
rfapps deploy --use-op .env.prod --yes
```

### Validation

The CLI performs validation before executing commands:

1. **Tool Availability**: Verifies `op` is installed
2. **File Existence**: Confirms the environment file exists

```bash
# This will fail - op not installed
rfapps deploy --use-op .env.local --yes
# ERROR: 1Password CLI (op) not found in PATH. Install from: https://1password.com/downloads/command-line/

# This will fail - missing file
rfapps deploy --use-op .env.missing --yes
# ERROR: Environment file not found: .env.missing
```

If `op` is installed but not signed in, `op run` itself fails when it tries to resolve the first
reference. `scripts/with-secrets.sh` checks the session up front and fails with a sign-in hint
instead.

### Shell Completion Benefits

One of the key benefits of integrated secrets injection is preserved shell completion:

**Without integration (external wrapping):**

```bash
# Shell completion doesn't work after --
op run --env-file .env.local -- rfapps deploy --<TAB>
# No completions available
```

**With integration:**

```bash
# Full shell completion works
rfapps deploy --use-op .env.local --<TAB>
# Shows: --service --group --skip-pull --force-recreate etc.
```

### Command Execution Flow

When a secrets tool is specified, the CLI wraps Docker commands:

```mermaid
sequenceDiagram
    participant User
    participant CLI as rfapps CLI
    participant Val as Validator
    participant Exec as Docker Executor
    participant Tool as op
    participant DC as Docker Compose

    User->>CLI: rfapps deploy --use-op .env.local
    CLI->>Val: Validate options
    Val->>Val: Check op availability
    Val->>Val: Check file exists
    Val-->>CLI: Validation passed
    CLI->>Exec: Execute with envTool config
    Exec->>Tool: op run --no-masking --env-file .env.local --
    Tool->>DC: docker compose up -d
    DC-->>Tool: Success
    Tool-->>Exec: Exit 0
    Exec-->>CLI: Result
    CLI-->>User: Deploy complete
```

### Supported Commands

All Docker orchestration commands support secrets injection:

| Command   | Description               |
| --------- | ------------------------- |
| `pull`    | Pull Docker images        |
| `build`   | Build containers          |
| `deploy`  | Deploy services           |
| `stop`    | Stop services             |
| `rebuild` | Rebuild services          |
| `delete`  | Delete services           |
| `prune`   | Prune services and images |

## Terraform Secrets and Write-Back

The `npm run tf:*` scripts call `scripts/tf.sh`, which always loads the env file (`TF_ENV_FILE`,
default `.env.local`) through `scripts/with-secrets.sh --no-masking`. `op://` references resolve
via `op run`; plain values load as-is.

```bash
npm run tf:plan cloudflare
npm run tf:apply cloudflare
```

After a successful apply, each output listed in `infra/terraform/<stack>/env-outputs`
(`<output> <ENV_KEY>` per line, for example the tunnel token as `CF_TUNNEL_TOKEN`) is written back
into the 1Password field that the key's `op://` reference in the env file points at:

- The key must be an `op://` reference in the env file, and the target field must already exist
  in the item. The wrapper fails rather than creating fields.
- Unchanged values are skipped.
- The value travels through a temporary `0600` template file, never through argv or stdout.
- Writing requires an `op` session with write access to the vault (the desktop app integration,
  or a service account granted write access).

## Managed Update Plans and Reports

`rfapps update` threads `--use-op` through image detection, revalidation,
recreation, verification, and exact-image restore. Secret providers remain runtime execution
boundaries: resolved values are not copied into managed plans or reports.

Managed update uses two distinct persisted schemas:

- `update-plan.v1` records the reviewed service scope, Compose hash, non-secret Docker-context
  fingerprint, configured image references, immutable image IDs/digests, restore policy, and
  verification policy.
- `update.v1` records sanitized lifecycle outcomes, stages, verification/restore evidence,
  generation transitions, stable error codes, and bounded operator-facing messages.

Both schemas use strict runtime-validated allowlists. Fields outside the contract are rejected rather
than copied through. Managed artifacts exclude:

- Resolved environment values and Compose environment diffs
- 1Password values and secret-provider output
- Registry credentials, credential-helper output, and Docker connection credentials
- Unbounded Docker/Compose stdout or stderr
- Temporary immutable-image override contents beyond the validated service and image identity

Error messages persisted in a plan or report are sanitized and bounded. Debug output may contain
additional operational context, so review it before sharing even though the managed artifact itself
uses the restricted schema.

### Private and Atomic Persistence

Managed plan and report writers apply the following checks:

1. Reject empty, overlong, traversal-containing, root, symlinked, and non-file paths.
2. Require the artifact parent to be a real directory owned by the current user and inaccessible to
   group or other users.
3. Create private parent directories with mode `0700` where the platform supports POSIX modes.
4. Write a new same-directory temporary file with exclusive creation, no symlink following, and mode
   `0600`.
5. Flush the temporary file, atomically rename it into place, and enforce mode `0600` on the result.
6. Cap managed artifact size and reject malformed, unknown-schema, or wrong-intent input.

This protects readers from partial writes and prevents an untrusted saved plan from injecting extra
fields into the lifecycle. Keep the artifact directory private when copying plans or reports between
hosts; file permissions do not protect data after it is pasted into chat, tickets, or public logs.

### Safe `--out` Behavior

The meaning of `--out` follows the lifecycle mode:

```bash
# Preview: writes a secret-free update-plan.v1 file
rfapps update -s plex --out .rfapps/plans/plex-update.json

# Apply: writes the final update.v1 report
rfapps update --from-plan .rfapps/plans/plex-update.json \
  --apply --yes --out .rfapps/reports/plex-update-result.json
```

Custom output paths are validated before mutation. Existing files are not silently overwritten,
symlinked or traversal-based targets are rejected, and ambiguous requests fail with usage exit `2`.
During apply, the action reserves a validated report destination before lifecycle mutation and only
replaces that reservation with the final report through the managed atomic writer.

Do not use the managed plan itself as the report path. Keep input plans and output reports at distinct
paths, and do not place either artifact in a public or shared directory.

## Security Best Practices

### General Practices

1. **Never commit resolved secrets** to version control; env files hold `op://` references only
2. **Use separate env files** for different environments (dev/staging/prod)
3. **Rotate secrets regularly** in 1Password, especially API keys and tokens
4. **Limit access** to production vaults
5. **Run `npm run lint:secrets`** before pushing; CI runs the same check

### 1Password Best Practices

1. **Use separate vaults** for different environments
2. **Enable MFA** on your 1Password account
3. **Use service accounts** for CI/CD and cloud agents rather than personal accounts, scoped to
   the secrets vault
4. **Prefer the desktop app integration** locally so no long-lived token sits in your shell
5. **Audit vault access** regularly

### File Permissions

```bash
# Set restrictive permissions on local env files
chmod 600 .env.local

# Verify permissions
ls -la .env*
```

## Troubleshooting

### op not installed

`scripts/with-secrets.sh` reports
`... has op:// references but the 1Password CLI (op) is not installed`, and rfapps reports
`1Password CLI (op) not found in PATH`.

```bash
# Check if op is installed
command -v op

# Install it (see "1Password CLI Setup"), then verify
op --version
```

### op not signed in

`scripts/with-secrets.sh` reports `... has op:// references but op is not signed in`.

```bash
# Check the session (never prints a secret)
op whoami

# Workstation: unlock the 1Password app and enable
# Settings > Developer > Integrate with 1Password CLI

# Automation: export a service account token
export OP_SERVICE_ACCOUNT_TOKEN=<service-account-token>
op whoami
```

### 1Password reference not found

`op run` fails when a referenced vault, item, or field does not exist.

```bash
# List available vaults
op vault list

# List items in a vault
op item list --vault "EnvSecrets"

# Show the item's field labels (not values)
op item get "RFMEDIA_APPS_SECRETS" --vault "EnvSecrets" --format json | jq -r '.fields[].label'
```

### Terraform write-back fails

- `tf: <KEY> has no op:// reference`: add the reference for that key to the env file.
- `expected exactly one field labelled <field>`: create the field in the 1Password item (once)
  and make sure the label is unique.
- Permission errors: the `op` session needs write access to the vault.

### Environment file not found

```bash
# Check file path (relative to current directory)
ls -la .env.local

# Create it from the template if missing
cp .env.example .env.local

# Use absolute path if needed
rfapps deploy --use-op /path/to/.env.local --yes
```

## Related Documentation

- [Quick Reference](quick-reference.md) - One-page command reference card
- [rfapps CLI Reference](../../packages/rfapps-cli/README.md) - Complete command documentation
- [Environment Variables Reference](../reference/environment-variables.md) - All configuration
  variables
- [Shell Completion](shell-completion.md) - Tab completion setup
- [Dry-Run Mode](dry-run-mode.md) - Preview actions without executing
- [Plan/Apply Workflow](plan-apply-workflow.md) - Terraform-inspired preview workflow
- [JSON Output](json-output.md) - `update.v1` result schema and stream behavior
- [Error Handling](error-handling.md) - Managed update exit codes and failure semantics
