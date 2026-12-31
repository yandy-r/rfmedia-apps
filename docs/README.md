# RFmedia Apps

## Purpose

Index of the documentation in this directory. For the platform overview and quick start, see the
[root README](../README.md).

## Documentation Index

### Quick Start

- [Getting Started Guide](guides/getting-started.md) - Complete setup walkthrough for new users
- [Quick Reference](features/quick-reference.md) - One-page command reference card

### Reference Documentation

- [rfapps CLI Command Overview](../packages/rfapps-cli/README.md#commands) - Install, quick start,
  and command index for the TypeScript CLI
- [rfapps CLI README](../packages/rfapps-cli/README.md) - Package overview and development guide
- [Environment Variables Reference](reference/environment-variables.md) - All configuration
  variables
- [Architecture Overview](architecture/overview.md) - Infrastructure and package layers
- [Data Flow Patterns](architecture/data-flow.md) - CLI execution and Docker orchestration flows

### Feature Documentation

**Infrastructure Features:**

- [Traefik Reverse Proxy](features/traefik-reverse-proxy.md) - Reverse proxy configuration with
  Authentik forward authentication
- [Docker Compose Extensions](features/docker-compose-extensions.md) - Reusable configuration
  templates
- [Compose Profiles](features/compose-profiles.md) - Docker Compose profile organization
- [Tailscale Integration](features/tailscale-integration.md) - Secure remote access via `traefik-ts` and tsdproxy-rfapps
- [Sidecar Linking](features/sidecar-linking.md) - CLI sidecar expansion (pairs `traefik` with `traefik-ts`)

**Application Features:**

- [Authentik Integration](features/authentik-integration.md) - Identity provider setup
- [Homarr Dashboard](features/homarr-dashboard.md) - Service dashboard configuration
- [WatchState Sync](features/watchstate-sync.md) - Jellyfin/Plex play-state and progress sync
- [Home Automation Proxy](features/home-automation-proxy.md) - Home Assistant integration

**CLI Features:**

- [rfapps Service Lifecycle Commands](features/rfapps-service-lifecycle.md) - Core lifecycle
  commands (`status`, `pull`, `build`, `deploy`, `stop`, `rebuild`, `delete`, `prune`), targeting,
  and `--parallel`
- [rfapps Staged Rollout](features/rfapps-staged-rollout.md) - Health-gated canary and batch
  rollouts for `deploy --staged`
- [Service Conflict Detection](features/service-conflict-detection.md) - Opt-in, fail-closed deploy
  preflight for Docker-owned port, volume, and network conflicts
- [Managed Image Update Command](features/rfapps-update-command.md) - Preview-first image
  updates with reviewed plans, target verification, and exact same-daemon image recovery
- [Plan/Apply Workflow](features/plan-apply-workflow.md) - Terraform-inspired preview and apply
  workflow
- [rfapps Plan Intelligence](features/rfapps-plan-intelligence.md) - Opt-in `--explain` cause
  annotations, dependency impact, and the degradation ladder
- [rfapps Drift Command](features/rfapps-drift-command.md) - Read-only drift detection with explicit
  reconcile/import paths
- [rfapps Reconcile Command](features/rfapps-reconcile-command.md) - Report-first desired-state
  comparison with explicitly authorized, target-only convergence
- [rfapps Import Command](features/rfapps-import-command.md) - Report-first adoption of externally
  created running containers into `rfapps` state
- [rfapps State Rebuild](features/rfapps-state-rebuild.md) - Report-first reconstruction of the
  state database from Docker runtime, with mandatory backup and atomic replacement
- [rfapps State Mutation Locking](features/rfapps-state-locking.md) - Cross-process mutation locks
  and `rfapps force-unlock`
- [rfapps Native Backup](features/rfapps-backup.md) - Cold filesystem backup of Compose bind
  directories and named volumes, with offline integrity verification
- [rfapps Vulnerability Scanning](features/rfapps-vulnerability-scanning.md) - Opt-in `--scan` image
  CVE reporting on `plan` and a fail-closed pre-mutation gate on `deploy`
- [rfapps Lint Command](features/rfapps-lint-command.md) - Compose production-readiness lint rules,
  runtime drift, and `lint.ignore` suppressions
- [rfapps Harden Command](features/rfapps-harden-command.md) - Non-destructive compose hardening
  proposals, override fragments, and alias-safe `--apply`
- [rfapps Tag Selector](features/rfapps-tag-selector.md) - Hierarchical `--tag` service targeting
  and the read-only `rfapps tag` inspection group
- [Deployment History](features/deployment-history.md) - View deployment history for services
- [Deployment Rollback](features/deployment-rollback.md) - Rollback services to previous deployment
  states
- [Service Healthchecks](features/service-healthchecks.md) - Docker health policy, target
  verification, and dependency readiness
- [Shell Completion](features/shell-completion.md) - Tab completion setup for bash, zsh, and fish
- [JSON Output Mode](features/json-output.md) - Machine-readable output for scripting and automation
- [Dry-Run Mode](features/dry-run-mode.md) - Preview actions without executing
- [Error Handling](features/error-handling.md) - Structured error messages with fuzzy-match "Did you
  mean?" suggestions, actionable suggestions, and machine-readable error output
- [Secrets Management](features/secrets-management.md) - 1Password CLI (`op://` references) integration
- [rfapps Configuration](features/rfapps-configuration.md) - CLI configuration options
- [rfapps MCP Server](features/rfapps-mcp-server.md) - MCP stdio server mode, tool catalog, and
  response envelopes

**rfmedia CLI Features:**

- [Config Validation Caching](../packages/rfmedia-cli/docs/features/config-validation-caching.md) -
  In-memory mtime+size cache for config loading to skip repeated file discovery, parsing, and
  validation
- [Plex API Response Caching](../packages/rfmedia-cli/docs/features/plex-api-caching.md) - In-memory
  TTL caching for Plex API responses to reduce redundant HTTP requests
- [Plex Collections](../packages/rfmedia-cli/docs/features/plex-collections.md) - Plex collection
  management and synchronization
- [Plex Configuration](../packages/rfmedia-cli/docs/features/plex-configuration.md) - Plex server
  connection, account enrollment (`plex auth`), credential precedence, migration, and rollback
- [Media Server Adapter](../packages/rfmedia-cli/docs/features/media-server-adapter.md) -
  Provider-neutral adapter boundary, import rules, and the JWT credential lifecycle
- [Metadata Reconciliation](../packages/rfmedia-cli/docs/features/metadata-reconciliation.md) -
  Three-plane metadata report and preview-first repair across file tags, SQLite inventory, and the
  media server
- [Lidarr Search and Lookup](../packages/rfmedia-cli/docs/features/lidarr-search-lookup.md) -
  Read-only combined search, typed lookup, paging, output, and explicit stale fallback
- [Lidarr Similar-Artist Discovery](../packages/rfmedia-cli/docs/features/lidarr-discovery.md) -
  Attributed Last.fm recommendations, zero-Lidarr default path, and one sealed artist-add handoff
- [Lidarr Consumption Policy](../packages/rfmedia-cli/docs/features/lidarr-consumption-policy.md) -
  Read-only evaluation, review-first proposal planning, explicit artifact sealing, and the separate
  checksum-pinned apply boundary
- [Lidarr Quality Presets](../packages/rfmedia-cli/docs/features/lidarr-quality-presets.md) -
  Versioned preset discovery, semantic diff, guarded apply, and recovery
- [Lidarr Mutation Plan/Apply](../packages/rfmedia-cli/docs/features/lidarr-plan-apply.md) - Sealed
  mutation artifacts, approval gates, verification, and recovery
- [Lidarr Execution Lanes](../packages/rfmedia-cli/docs/features/lidarr-execution-lanes.md) -
  Scheduling, retry, cancellation, and execution metadata contracts
- [Lidarr Generated Client](../packages/rfmedia-cli/docs/features/lidarr-generated-client.md) -
  Private SDK ownership, offline regeneration, provenance, and review workflow
- [Lidarr Library Health Audit](../packages/rfmedia-cli/docs/features/lidarr-audit.md) - Read-only
  drift, resilience, and coverage checks with an opt-in `--fail-on` CI gate

### Guides

- [Getting Started Guide](guides/getting-started.md) - Complete setup walkthrough for new users
- [Backup and Restore Guide](guides/backup-restore.md) - Backup strategies, procedures, and disaster
  recovery
- [Troubleshooting Guide](guides/troubleshooting.md) - Common issues and recovery procedures
  (enhanced with service-specific debugging)

### Service Setup Guides

Detailed setup instructions for individual services:

- [Traefik Setup](services/traefik-setup.md) - Reverse proxy with SSL, routing, and Authentik
  middleware
- [Authentik Setup](services/authentik-setup.md) - Identity provider with SSO, MFA, and user
  management
- [Plex Setup](services/plex-setup.md) - Media server with hardware transcoding and companion
  services
- [Arr Stack Setup](services/arr-stack-setup.md) - Sonarr, Radarr, Prowlarr, Bazarr, and download
  automation
- [Immich Setup](services/immich-setup.md) - Photo management with ML, mobile apps, and backup
  procedures
- [Nextcloud Setup](services/nextcloud-setup.md) - File sync and share with PostgreSQL and Authentik
  OIDC
- [Forgejo Setup](services/forgejo-setup.md) - Self-hosted Git forge with SSH, DNS, and first-run
  configuration
- [tokenhop Setup](services/tokenhop-setup.md) - AI gateway with native login, API keys, and Traefik
  HTTPS routing
- [T3 Code Setup](services/t3-setup.md) - Optional `t3` profile publishing a host-run T3 Code
  server through Traefik and the Cloudflare Tunnel
