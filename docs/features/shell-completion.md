# Shell Completion

This document describes how to set up and use shell completion for the rfapps CLI, providing tab completion for commands, options, service names, and service groups.

## Overview

The rfapps CLI includes built-in shell completion support for three popular shells:

- **Bash** - The most widely used shell on Linux systems
- **Zsh** - Default shell on macOS and popular on Linux
- **Fish** - Modern shell with advanced auto-completion features

Shell completion enables:

- Tab completion for all commands (status, pull, build, deploy, etc.)
- Completion for command-specific options
- Completion for service groups and Docker Compose profiles
- File path completion for `--compose`, `--env-file`, and secrets options

The scripts are generated from the live Commander command tree, so commands, options, descriptions
and fixed choices always match `rfapps --help` for the version that generated them.

## Installation

### Quick Install (Recommended)

The easiest way to install completions is using the built-in install command:

```bash
# Bash
rfapps completion bash --install

# Zsh
rfapps completion zsh --install

# Fish
rfapps completion fish --install
```

Each command installs the generated script for the selected shell in its standard rfapps completion
location. If the shell argument is omitted, rfapps attempts to detect the current shell from `SHELL`.

### Manual Installation

#### Bash

1. Create the completion directory if it does not exist:

   ```bash
   mkdir -p ~/.bash_completion.d
   ```

2. Generate the completion script:

   ```bash
   rfapps completion bash > ~/.bash_completion.d/rfapps
   ```

3. Add to your `~/.bashrc`:

   ```bash
   # rfapps completion
   if [ -f ~/.bash_completion.d/rfapps ]; then
       source ~/.bash_completion.d/rfapps
   fi
   ```

4. Reload your shell:

   ```bash
   source ~/.bashrc
   ```

#### Zsh

1. Create the completion directory if it does not exist:

   ```bash
   mkdir -p ~/.zfunc
   ```

2. Generate the completion script:

   ```bash
   rfapps completion zsh > ~/.zfunc/_rfapps
   ```

3. Add to your `~/.zshrc` (before `compinit`):

   ```bash
   # Add custom completions directory
   fpath=(~/.zfunc $fpath)

   # Initialize completion system
   autoload -Uz compinit && compinit
   ```

4. Reload your shell:

   ```bash
   source ~/.zshrc
   ```

#### Fish

1. Create the completion directory and generate the completion script:

   ```bash
   mkdir -p ~/.config/fish/completions
   rfapps completion fish > ~/.config/fish/completions/rfapps.fish
   ```

2. Fish automatically loads completions from this directory - no additional configuration needed.

## Command Options

```bash
rfapps completion [shell] [options]
```

| Option                | Description                                      |
| --------------------- | ------------------------------------------------ |
| `[shell]`             | Target shell (`bash`, `zsh`, `fish`)             |
| `-s, --shell <shell>` | Target shell (alternative to argument)           |
| `--install`           | Install completion script to shell configuration |
| `--force`             | Skip confirmation prompts during installation    |

## Available Completions

### Commands

Tab completion works for all rfapps commands:

```bash
rfapps <TAB>
# Includes: status health pull build deploy stop rebuild delete prune plan update reconcile import
#           backup apply history rollback drift lint audit harden doctor force-unlock completion
#           init validate mcp state tag
```

### Global Options

Global options available to all commands:

| Option              | Description                                  |
| ------------------- | -------------------------------------------- |
| `--dry-run`         | Preview actions without executing            |
| `--debug`           | Enable debug output                          |
| `--json`            | Output in JSON format                        |
| `--output <format>` | Output format (json, yaml, csv, table, text) |
| `-v, --verbose`     | Show detailed output                         |
| `-y, --yes`         | Skip confirmation prompts                    |
| `--use-op`          | Use 1Password CLI for secrets                |
| `--help`            | Show help                                    |
| `--version`         | Show version                                 |

### Command-Specific Options

Each command has its own set of options that are available through completion:

```bash
# Deploy command options
rfapps deploy --<TAB>
# Shows: --service --services --group --tag --no-sidecars --skip-pull
#        --force-recreate --validate-first --allow-partial --parallel
#        --workers --staged --batch-size --on-failure
#        --wait-for-ready --no-wait-for-ready --health-timeout
#        --scan --scanner --scan-fail-on --compose --env-file --profile

# Plan command options
rfapps plan --<TAB>
# Shows: --service --services --group --tag --no-sidecars --apply --out
#        --show-unchanged --check-updates --explain --scan --scanner --scan-fail-on
#        --compose --env-file --profile

# Managed update command options
rfapps update --<TAB>
# Shows: --service --services --group --tag --no-sidecars --apply --from-plan --out
#        --no-restore-on-failure --health-timeout --compose --env-file --profile

# Reconcile command options
rfapps reconcile --<TAB>
# Shows: --service --services --group --tag --no-sidecars --auto-apply
#        --show-unchanged --health-timeout --compose --env-file --profile

# Health command options
rfapps health --<TAB>
# Shows: --service --services --group --tag --no-sidecars
#        --wait-for-ready --no-wait-for-ready --health-timeout
#        --compose --env-file --profile

# Status command options
rfapps status --<TAB>
# Shows: --service --services --tag --all --health --stats --logs --compose --env-file

# Delete command options
rfapps delete --<TAB>
# Shows: --service --services --group --tag --no-sidecars --volumes --images
#        --compose --env-file

# Doctor command options
rfapps doctor --<TAB>
# Shows: --service --services --group --tag --no-sidecars --check-updates
#        --fail-on --compose --env-file --profile

# Audit command options
rfapps audit --<TAB>
# Shows: --service --services --group --tag --no-sidecars --json
#        --fail-on --compose --env-file --profile

# Harden command options
rfapps harden --<TAB>
# Shows: --service --services --group --tag --no-sidecars --apply --out
#        --include-review --rule --list-rules --no-backup --allow-reformat
#        --compose --env-file --profile --json

# Drift read command options
rfapps drift detect --<TAB>
# Shows: --service --services --group --tag --no-sidecars --show-unchanged
#        --report-only --compose --env-file --profile

rfapps drift show --<TAB>
# Shows: --service --report-only --compose --env-file --profile

# State rebuild command options
rfapps state rebuild --<TAB>
# Shows: --mode --rewrite --confirm-project --running-only --backup-dir
#        --show-unchanged --compose --env-file --profile

# Native backup creation options
rfapps backup --<TAB>
# Shows: verify --service --services --group --tag --all --no-sidecars --destination
#        --compose --env-file --profile

# Nested offline verifier
rfapps backup v<TAB>
# Completes to: rfapps backup verify

# Tag inspection subcommands
rfapps tag <TAB>
# Shows: list show

rfapps tag show --<TAB>
# Shows: --service --services --compose --env-file --profile --json
```

### Native Backup Completion Behavior

Bash, Zsh, and Fish expose the same `backup` parent command, nested `verify` command, and creation
options. Selection flags retain the usual service/group/profile suggestions. Completion inserts
command text and paths only; it does not authorize creation, answer the confirmation prompt, pull
the pinned helper, inspect Docker, or verify a bundle.

| Context                             | Bash, Zsh, and Fish behavior                  |
| ----------------------------------- | --------------------------------------------- |
| `rfapps backup --service <TAB>`     | Suggest resolved Compose services             |
| `rfapps backup --group <TAB>`       | Suggest configured service groups             |
| `rfapps backup --profile <TAB>`     | Suggest configured Compose profiles           |
| `rfapps backup --destination <TAB>` | Complete filesystem paths for the destination |
| `rfapps backup verify <TAB>`        | Complete filesystem paths for `manifest.json` |
| `rfapps backup --use-op <TAB>`      | Complete environment-file paths               |

Completion does not enforce runtime authorization. Creation still requires an existing
`--destination`; non-interactive, `--yes`, JSON, and YAML creation require an explicit target or
`--all`; machine-format creation additionally requires `--yes`.

### How Completion Is Generated

`rfapps completion` walks the Commander command tree once and prints it as lookup tables for the
selected shell. The walker and the three emitters live in `packages/rf-common/src/completion/` and are
shared with rfmedia. Bash, Zsh, and Fish therefore offer the same commands, options, and values, and
a new command or option needs no completion change.

| Value                                                             | Source                                                                                                  |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `--service`, `--services`                                         | Configured services, plus services found in the local Compose file when Tab is pressed                  |
| `--group`, `--profile`, `--tag`                                   | The merged rfapps configuration at generation time                                                      |
| `--output`, `--mode`, `--on-failure`                              | Commander `.choices()` on the option                                                                    |
| `--rule`, `--scanner`, `--scan-fail-on`, `--fail-on`, `--action`  | The constant the command validates against                                                              |
| `--compose`, `--env-file`, `--out`, `--destination`, `<manifest>` | Filesystem paths, inferred from placeholders such as `<path>`, `<file>`, `<directory>` and `<manifest>` |

Values in the first, second and fourth rows come from `completionHints()` in
`packages/rfapps-cli/src/actions/completion.ts`. A hint that names an option that no longer exists
makes generation fail, which the test suite catches.

Numeric and free-text options such as `--health-timeout`, `--workers`, `--limit`, and `--batch-size`
complete the flag name only.

Completion only inserts command text. It never observes Docker state, authorizes `--apply` or
`--auto-apply`, answers a confirmation, or runs an action.

### Service Groups

Service groups are completed when using the `--group` or `-g` option:

```bash
rfapps deploy --group <TAB>
# Shows: infra-stack vpn-stack media-stack arr-stack download-stack auth-stack photo-stack cloud-stack
```

| Group            | Description                                                                                    |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| `infra-stack`    | Traefik + infrastructure tools (homarr, uptime-kuma, stirling-pdf, speedtest-tracker)          |
| `vpn-stack`      | VPN-enabled services (slskd)                                                                   |
| `media-stack`    | Media services (plex, kometa, tautulli, plexseerr, jellyseerr, sonarr, radarr, lidarr, bazarr) |
| `arr-stack`      | Automation services (sonarr, radarr, lidarr, bazarr, prowlarr)                                 |
| `download-stack` | Download clients (sabnzbd, nzbget, slskd, autobrr, unpackerr)                                  |
| `auth-stack`     | All Authentik services                                                                         |
| `photo-stack`    | All Immich services                                                                            |
| `cloud-stack`    | Nextcloud with its cron, Redis, and PostgreSQL services                                        |

### Docker Compose Profiles

Profiles are completed when using the `--profile` or `-p` option:

```bash
rfapps deploy --profile <TAB>
# Shows: core infrastructure downloads arr-stack media photos all
```

| Profile          | Description                           |
| ---------------- | ------------------------------------- |
| `core`           | Essential infrastructure (7 services) |
| `infrastructure` | Management tools (4 services)         |
| `downloads`      | Download clients (9 services)         |
| `arr-stack`      | Automation services (7 services)      |
| `media`          | Media servers (4 services)            |
| `photos`         | Photo management (4 services)         |
| `all`            | Complete deployment (35 services)     |

### File Path Completion

File paths are completed for options that require files:

```bash
rfapps deploy --compose <TAB>
# Completes file paths (compose.yml, etc.)

rfapps deploy --env-file <TAB>
# Completes file paths (.env, .env.local, etc.)

rfapps deploy --use-op <TAB>
# Completes file paths for environment files

rfapps update --from-plan <TAB>
# Completes saved managed-plan paths

rfapps update --out <TAB>
# Completes preview-plan or final-report output paths

rfapps backup --destination <TAB>
# Completes destination directory paths

rfapps backup verify <TAB>
# Completes manifest paths
```

### Staged Rollout Values

```bash
rfapps deploy --staged --on-failure <TAB>
# Shows: halt continue
```

### Diagnostic Severity Values

The `--fail-on` option for `audit` and `doctor` completes supported thresholds:

```bash
rfapps audit --fail-on <TAB>
rfapps doctor --fail-on <TAB>
# Shows: none info warn error critical
```

### Scanner and Severity Values

The vulnerability scanning options complete their own closed value sets:

```bash
rfapps plan --scan --scanner <TAB>
rfapps deploy --scan --scanner <TAB>
# Shows: trivy grype

rfapps deploy --scan --scan-fail-on <TAB>
# Shows: none unknown negligible low medium high critical
```

`--scan-fail-on` uses the CVE severity scale, which is deliberately different from `--fail-on`'s
compose severity scale on `audit`, `doctor`, and `lint`.

### Harden Rule Ids

`--rule` completes the `harden-*` rule catalog:

```bash
rfapps harden --rule <TAB>
# Shows: harden-no-new-privileges harden-restart-policy harden-log-rotation
#        harden-cap-drop-all harden-read-only-rootfs harden-run-as-non-root
#        harden-healthcheck harden-memory-limit harden-cpu-limit
```

`--rule` accepts a comma-separated list, and all three shells complete each entry of it.

### Tag Completion Behavior

Bash, Zsh, and Fish expose the same read-only `tag` parent command and its `list` and `show`
subcommands, plus the `--tag` narrowing flag on every command path that declares it.

| Context                             | Bash, Zsh, and Fish behavior                                     |
| ----------------------------------- | ---------------------------------------------------------------- |
| `rfapps tag <TAB>`                  | Suggest `list`, `show`                                           |
| `rfapps <cmd> --tag <TAB>`          | Suggest known effective tag paths                                |
| `rfapps <cmd> --tag media/**,<TAB>` | Complete the segment after the last comma, preserving the prefix |
| `rfapps tag show --service <TAB>`   | Suggest resolved Compose services                                |

All three shells complete each comma segment of `--tag` and keep the prefix. That matters because
`--tag "media/**,photos/**"` is the normal way to express OR within one flag.

Completion inserts text only. Generating the script reads the merged rfapps configuration and
nothing else — no Docker calls, no state database, no compose resolution — so `--tag` completion
works on a host where Docker is unavailable.

### Tag Values

`--tag` completes the **ancestor-closed** set of effective tag paths, sorted and de-duplicated:

```bash
rfapps deploy --tag <TAB>
# Shows: hardware hardware/gpu infrastructure infrastructure/core
#        infrastructure/core/networking media media/streaming
```

The values are derived from the _values_ of `tags.mapping` (the tag paths), never from its keys (the
service names), and every ancestor of a declared path is offered as well — so a fleet tagged only at
depth three still completes `media` and `media/automation`.

Tag values are baked into the script at generation time, exactly like service names, groups, and
profiles. After editing the `tags:` section, regenerate the completion script — see
[Updating Completions](#updating-completions).

## Usage Examples

### Basic Command Completion

```bash
# Complete command name
rfapps dep<TAB>
# Completes to: rfapps deploy

# Complete option
rfapps deploy --ser<TAB>
# Shows: --service --services
```

### Service Group Operations

```bash
# Deploy entire media stack
rfapps deploy --group med<TAB>
# Completes to: rfapps deploy --group media-stack

# Rebuild authentication services
rfapps rebuild -g auth<TAB>
# Completes to: rfapps rebuild -g auth-stack
```

### Combined Options

```bash
# Deploy with multiple options
rfapps deploy --group media-stack --skip-<TAB>
# Completes to: rfapps deploy --group media-stack --skip-pull
```

## Troubleshooting

### Completions Not Working

1. **Verify installation**:

   ```bash
   # Bash
   ls -la ~/.bash_completion.d/rfapps

   # Zsh
   ls -la ~/.zfunc/_rfapps

   # Fish
   ls -la ~/.config/fish/completions/rfapps.fish
   ```

2. **Check shell configuration**:

   ```bash
   # Bash - ensure completion is sourced
   grep -r "bash_completion" ~/.bashrc

   # Zsh - ensure fpath is set
   echo $fpath
   ```

3. **Regenerate completions**:

   ```bash
   rfapps completion bash --install
   ```

### Zsh Completion Cache

Zsh caches completion functions. If completions are outdated:

```bash
# Remove completion cache
rm -f ~/.zcompdump*

# Rebuild cache
compinit
```

### Fish Not Loading Completions

If Fish completions are not loading:

```bash
# Check Fish completion path
echo $fish_complete_path

# Verify file exists
ls ~/.config/fish/completions/rfapps.fish

# Force reload
fish_update_completions
```

## Updating Completions

When rfapps is updated with new commands or options, regenerate the completion scripts:

```bash
# Regenerate and replace the installed script
rfapps completion bash --install
rfapps completion zsh --install
rfapps completion fish --install
```

The install command creates the destination directory when needed and replaces the generated
completion file. Regenerate after upgrading rfapps whenever commands or options change. In
particular, older scripts must be regenerated to gain `backup`, nested `backup verify`, `update`,
`reconcile`, and `tag`, their complete option surfaces, and service, group, profile, tag, and path
suggestions.

Tag values are a second reason to regenerate: they are read from the merged configuration when the
script is written, so editing `tags.mapping` changes what `--tag <TAB>` offers only after the next
`rfapps completion <shell> --install`.

## Related Documentation

- [Quick Reference](quick-reference.md) - One-page command reference card
- [rfapps Update Command](rfapps-update-command.md) - Preview and managed image update workflow
- [rfapps Reconcile Command](rfapps-reconcile-command.md) - Report-first desired-versus-actual
  convergence
- [rfapps Native Backup](rfapps-backup.md) - Backup selection, safety, and verification contract
- [rfapps CLI README](../../packages/rfapps-cli/README.md) - Installation, quick start, and command overview
- [Getting Started Guide](../guides/getting-started.md) - Initial setup walkthrough
- [Dry-Run Mode](dry-run-mode.md) - Preview actions without executing
- [JSON Output Mode](json-output.md) - Machine-readable output for scripting
- [Output Formats](output-formats.md) - Alternative output format support (JSON, YAML, CSV)
- [rfapps Audit Command](rfapps-audit-command.md) - Compose security posture audit
- [rfapps Harden Command](rfapps-harden-command.md) - Compose hardening proposals and `--apply`
- [rfapps Tag Selector](rfapps-tag-selector.md) - `--tag` pattern grammar and the `tag` command group
- [rfapps Vulnerability Scanning](rfapps-vulnerability-scanning.md) - `--scan` on `plan` and `deploy`
- [rfapps Doctor Command](rfapps-doctor-command.md) - Unified read-only diagnostics
- [rfapps Drift Command](rfapps-drift-command.md) - Configuration and runtime drift detection
- [Secrets Management](secrets-management.md) - Environment variable encryption
