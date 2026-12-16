# rfapps

Docker Compose orchestration CLI for `rfmedia-apps`.

## Overview

`rfapps` manages Docker Compose services across the `rfmedia-apps` self-hosting platform: service
lifecycle operations (`deploy`, `rebuild`, `stop`, `delete`, `prune`), a Terraform-style
`plan`/`apply` workflow, managed image updates (`update`), SQLite deployment history with
generations and `rollback`, native cold `backup`, security `audit`/`lint`/`harden`, CVE `--scan`
gates, staged rollouts, drift/reconcile workflows, hierarchical `--tag` selectors, automatic
sidecar linking, and an MCP stdio server.

## Installation

### From Monorepo Root

Build and link the CLI globally:

```bash
npm run link:rfapps
```

Then run `rfapps` from anywhere:

```bash
rfapps status
rfapps deploy -s plex --yes
```

### Development Mode

Run directly from source without building:

```bash
npm run rfapps -- <command> [options]

# Examples
npm run rfapps -- status --all
npm run rfapps -- deploy -g media-stack --dry-run
```

## Quick Start

```bash
# Generate a local .rfapps.yaml from compose.yml (optional; rfapps.config.yaml ships with the repo)
rfapps init

# Inspect services and dependency readiness
rfapps status --all
rfapps health -g arr-stack --no-wait-for-ready

# Preview changes before deploying
rfapps plan -s plex --check-updates
rfapps deploy -s plex --yes

# Preview and apply verified image updates
rfapps update -s plex
rfapps update -s plex --apply

# Check production readiness and security posture
rfapps doctor
rfapps lint

# Review deployment history and roll back an image
rfapps history -s traefik
rfapps rollback -s traefik --dry-run
```

## Commands

Run `rfapps <command> --help` for flags, or open the linked reference page for full contracts,
options, and examples.

### Service Lifecycle

| Command   | Description                                                       | Reference                                                                    |
| --------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `status`  | Show status, health, stats, or logs for services                  | [Service Lifecycle](../../docs/features/rfapps-service-lifecycle.md#status)  |
| `health`  | Check or wait for dependency readiness                            | [Service Healthchecks](../../docs/features/service-healthchecks.md)          |
| `pull`    | Pull Docker images for targeted services                          | [Service Lifecycle](../../docs/features/rfapps-service-lifecycle.md#pull)    |
| `build`   | Pull and build Docker containers                                  | [Service Lifecycle](../../docs/features/rfapps-service-lifecycle.md#build)   |
| `deploy`  | Pull and start services (`--parallel`, `--staged`, `--scan`, ...) | [Service Lifecycle](../../docs/features/rfapps-service-lifecycle.md#deploy)  |
| `stop`    | Stop services without removing containers                         | [Service Lifecycle](../../docs/features/rfapps-service-lifecycle.md#stop)    |
| `rebuild` | Stop, pull, build, and force-recreate containers                  | [Service Lifecycle](../../docs/features/rfapps-service-lifecycle.md#rebuild) |
| `delete`  | Stop and remove containers (optional volumes/images)              | [Service Lifecycle](../../docs/features/rfapps-service-lifecycle.md#delete)  |
| `prune`   | Remove containers and unshared service images                     | [Service Lifecycle](../../docs/features/rfapps-service-lifecycle.md#prune)   |

### Planning, Updates, and Drift

| Command     | Description                                                    | Reference                                                            |
| ----------- | -------------------------------------------------------------- | -------------------------------------------------------------------- |
| `plan`      | Preview changes, check registry updates, explain impact, scan  | [Plan/Apply Workflow](../../docs/features/plan-apply-workflow.md)    |
| `apply`     | Apply a saved deployment plan                                  | [Plan/Apply Workflow](../../docs/features/plan-apply-workflow.md)    |
| `update`    | Preview and apply verified image updates with exact recovery   | [Managed Image Update](../../docs/features/rfapps-update-command.md) |
| `drift`     | Detect/show compose vs runtime drift; `drift import`/reconcile | [Drift Command](../../docs/features/rfapps-drift-command.md)         |
| `reconcile` | Report-first desired-vs-actual convergence (`--auto-apply`)    | [Reconcile Command](../../docs/features/rfapps-reconcile-command.md) |

### State, History, and Backups

| Command        | Description                                                     | Reference                                                             |
| -------------- | --------------------------------------------------------------- | --------------------------------------------------------------------- |
| `history`      | View SQLite deployment history and immutable generations        | [Deployment History](../../docs/features/deployment-history.md)       |
| `rollback`     | Restore service images by steps, ID, generation, or timestamp   | [Deployment Rollback](../../docs/features/deployment-rollback.md)     |
| `import`       | Adopt externally-created running services into `rfapps` state   | [Import Command](../../docs/features/rfapps-import-command.md)        |
| `state`        | `state export` (online backup) and `state rebuild` (recovery)   | [State Rebuild](../../docs/features/rfapps-state-rebuild.md)          |
| `backup`       | Native cold backup of binds/volumes and offline `backup verify` | [Native Backup](../../docs/features/rfapps-backup.md)                 |
| `force-unlock` | Inspect or safely clear a stale global state mutation lock      | [State Mutation Locking](../../docs/features/rfapps-state-locking.md) |

### Diagnostics, Hardening, and Utilities

| Command      | Description                                                    | Reference                                                                             |
| ------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `doctor`     | Unified read-only health, config, security, and state checks   | [Doctor Command](../../docs/features/rfapps-doctor-command.md)                        |
| `audit`      | Read-only resolved Compose security posture audit              | [Audit Command](../../docs/features/rfapps-audit-command.md)                          |
| `lint`       | Check Compose production-readiness and optional runtime drift  | [Lint Command](../../docs/features/rfapps-lint-command.md)                            |
| `harden`     | Propose, emit override fragments, or `--apply` security fixes  | [Harden Command](../../docs/features/rfapps-harden-command.md)                        |
| `tag`        | Inspect the hierarchical service tag taxonomy (`list`, `show`) | [Tag Selector](../../docs/features/rfapps-tag-selector.md)                            |
| `init`       | Generate `.rfapps.yaml` or `~/.rfapps.yaml` from `compose.yml` | [Configuration](../../docs/features/rfapps-configuration.md#using-the-init-command)   |
| `validate`   | Validate configuration against `compose.yml`                   | [Configuration](../../docs/features/rfapps-configuration.md#configuration-validation) |
| `completion` | Generate or install bash, zsh, or fish shell completions       | [Shell Completion](../../docs/features/shell-completion.md)                           |
| `mcp`        | Run the `rfapps` MCP server over stdio JSON-RPC                | [MCP Server](../../docs/features/rfapps-mcp-server.md)                                |

## Global Options

Available on all commands:

| Option              | Description                                           |
| ------------------- | ----------------------------------------------------- |
| `--dry-run`         | Preview actions without executing                     |
| `--debug`           | Enable debug output (also `RFAPPS_DEBUG=1`)           |
| `--json`            | Output in JSON format (shorthand for `--output json`) |
| `--output <format>` | Output format: `json`, `yaml`, `csv`, `table`, `text` |
| `-v, --verbose`     | Show detailed output                                  |
| `-y, --yes`         | Skip confirmation prompts                             |
| `--use-op <file>`   | Use 1Password CLI (`op run`) for secrets injection    |
| `--help`            | Show help for command                                 |
| `--version`         | Show CLI version                                      |

## Feature Reference

| Topic                           | Documentation                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Configuration & env vars        | [rfapps Configuration](../../docs/features/rfapps-configuration.md)                                        |
| Staged rollouts (`--staged`)    | [rfapps Staged Rollout](../../docs/features/rfapps-staged-rollout.md)                                      |
| Plan intelligence (`--explain`) | [rfapps Plan Intelligence](../../docs/features/rfapps-plan-intelligence.md)                                |
| Vulnerability scanning          | [rfapps Vulnerability Scanning](../../docs/features/rfapps-vulnerability-scanning.md)                      |
| Pre-deploy conflict checks      | [Service Conflict Detection](../../docs/features/service-conflict-detection.md)                            |
| Sidecar linking & groups        | [Sidecar Linking](../../docs/features/sidecar-linking.md)                                                  |
| Compose profiles                | [Compose Profiles](../../docs/features/compose-profiles.md)                                                |
| Interactive service selection   | [Interactive CLI](../../docs/features/interactive-cli.md#interactive-service-selection-rfapps)             |
| State mutation locking          | [rfapps State Mutation Locking](../../docs/features/rfapps-state-locking.md)                               |
| Secrets management              | [Secrets Management](../../docs/features/secrets-management.md)                                            |
| Dry-run mode                    | [Dry-Run Mode](../../docs/features/dry-run-mode.md)                                                        |
| Output formats & JSON schemas   | [Output Formats](../../docs/features/output-formats.md), [JSON Output](../../docs/features/json-output.md) |
| Error messages & exit codes     | [Error Handling](../../docs/features/error-handling.md)                                                    |
| One-page command cheatsheet     | [Quick Reference](../../docs/features/quick-reference.md)                                                  |

## Development

Run from `packages/rfapps-cli`:

```bash
npm run dev -- <command>   # Run directly with tsx (no build required)
npm run typecheck          # TypeScript type checking
npm run build              # Compile TypeScript to dist/
npm run test:run           # Run Vitest once (npm test = watch mode)
npm run test:coverage      # Run tests with coverage
npm run clean              # Remove compiled files
```

See [CLAUDE.md](CLAUDE.md) for package architecture conventions and testing guidelines.

## Requirements

- Node.js >= 24.22.1
- Docker and Docker Compose
- Access to `compose.yml` and environment files

## License

MIT
