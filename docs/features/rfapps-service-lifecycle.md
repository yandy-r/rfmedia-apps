# rfapps Service Lifecycle Commands

Reference for core `rfapps` service lifecycle commands (`status`, `pull`, `build`, `deploy`,
`stop`, `rebuild`, `delete`, `prune`), service targeting, and dependency-aware parallel execution.

For installation, quick start, and global options, see the
[rfapps CLI README](../../packages/rfapps-cli/README.md).

## Commands

### `status`

Show status of Docker services.

```bash
rfapps status [options]
```

| Option                  | Description                                             |
| ----------------------- | ------------------------------------------------------- |
| `-s, --service <name>`  | Target a specific service                               |
| `--services <names>`    | Target multiple services (comma-separated)              |
| `--tag <pattern>`       | Narrow targets by hierarchical tag pattern (repeatable) |
| `-a, --all`             | Show all services (including stopped)                   |
| `--health`              | Show health status                                      |
| `--stats`               | Show resource statistics                                |
| `--logs`                | Show recent logs                                        |
| `-f, --compose <path>`  | Path to Docker Compose file                             |
| `-e, --env-file <path>` | Path to environment file                                |

### `pull`

Pull Docker images for services.

```bash
rfapps pull [options]
```

| Option                  | Description                                             |
| ----------------------- | ------------------------------------------------------- |
| `-s, --service <name>`  | Target a specific service                               |
| `--services <names>`    | Target multiple services (comma-separated)              |
| `-g, --group <name>`    | Target a service group                                  |
| `--tag <pattern>`       | Narrow targets by hierarchical tag pattern (repeatable) |
| `--no-sidecars`         | Disable automatic sidecar linking                       |
| `-f, --compose <path>`  | Path to Docker Compose file                             |
| `-e, --env-file <path>` | Path to environment file                                |
| `-p, --profile <name>`  | Docker Compose profile to use                           |

### `build`

Build Docker containers (pull + build).

```bash
rfapps build [options]
```

| Option                  | Description                                             |
| ----------------------- | ------------------------------------------------------- |
| `-s, --service <name>`  | Target a specific service                               |
| `--services <names>`    | Target multiple services (comma-separated)              |
| `-g, --group <name>`    | Target a service group                                  |
| `--tag <pattern>`       | Narrow targets by hierarchical tag pattern (repeatable) |
| `--no-sidecars`         | Disable automatic sidecar linking                       |
| `--skip-pull`           | Skip pulling images before building                     |
| `-f, --compose <path>`  | Path to Docker Compose file                             |
| `-e, --env-file <path>` | Path to environment file                                |
| `-p, --profile <name>`  | Docker Compose profile to use                           |

### `deploy`

Deploy Docker services (pull + start).

```bash
rfapps deploy [options]
```

| Option                       | Description                                                        |
| ---------------------------- | ------------------------------------------------------------------ |
| `-s, --service <name>`       | Target a specific service                                          |
| `--services <names>`         | Target multiple services (comma-separated)                         |
| `-g, --group <name>`         | Target a service group                                             |
| `--tag <pattern>`            | Narrow targets by hierarchical tag pattern (repeatable)            |
| `--no-sidecars`              | Disable automatic sidecar linking                                  |
| `--skip-pull`                | Skip pulling images before deploying                               |
| `--force-recreate`           | Force recreate containers even if unchanged                        |
| `--validate-first`           | Run read-only Docker resource conflict validation                  |
| `--scan`                     | Scan resolved images for known vulnerabilities                     |
| `--scanner <name>`           | Scanner backend: `trivy` or `grype` (default: `trivy`)             |
| `--scan-fail-on <severity>`  | Block at or above severity (default: `none`, report only)          |
| `--allow-partial`            | Exit 3 for mixed grouped or multi-service results                  |
| `--parallel`                 | Execute operations in parallel using dependency phases             |
| `--workers <count>`          | Maximum concurrent workers for parallel execution                  |
| `--staged`                   | Roll out the targeted services in dependency-ordered gated batches |
| `--batch-size <count>`       | Services per staged batch                                          |
| `--on-failure <policy>`      | Staged batch failure policy (`halt` or `continue`)                 |
| `--wait-for-ready`           | Wait for dependencies to become ready                              |
| `--no-wait-for-ready`        | Skip dependency readiness waiting after startup                    |
| `--health-timeout <seconds>` | Readiness timeout (defaults to `healthCheck.timeout`)              |
| `-f, --compose <path>`       | Path to Docker Compose file                                        |
| `-e, --env-file <path>`      | Path to environment file                                           |
| `-p, --profile <name>`       | Docker Compose profile to use                                      |

By default, grouped or multi-service deploys exit `1` if any targeted service fails. Pass
`--allow-partial` when CI or automation should treat a mixed outcome as partial success and receive
exit code `3`.

Related deploy gates and rollout modes:

- **Pre-deploy conflict validation (`--validate-first`)**: see
  [Service Conflict Detection](service-conflict-detection.md)
- **Vulnerability scan gate (`--scan`)**: see
  [rfapps Vulnerability Scanning](rfapps-vulnerability-scanning.md)
- **Staged rollout (`--staged`)**: see [rfapps Staged Rollout](rfapps-staged-rollout.md)
- **Dependency readiness (`--wait-for-ready`)**: see
  [Service Healthchecks](service-healthchecks.md)

### `stop`

Stop Docker services without removing them.

```bash
rfapps stop [options]
```

| Option                  | Description                                             |
| ----------------------- | ------------------------------------------------------- |
| `-s, --service <name>`  | Target a specific service                               |
| `--services <names>`    | Target multiple services (comma-separated)              |
| `-g, --group <name>`    | Target a service group                                  |
| `--tag <pattern>`       | Narrow targets by hierarchical tag pattern (repeatable) |
| `--no-sidecars`         | Disable automatic sidecar linking                       |
| `-f, --compose <path>`  | Path to Docker Compose file                             |
| `-e, --env-file <path>` | Path to environment file                                |

### `rebuild`

Rebuild Docker services with a 4-phase process: stop, pull, build, start.

The `rebuild` command always uses `--force-recreate` to ensure containers are fully rebuilt.

```bash
rfapps rebuild [options]
```

| Option                       | Description                                             |
| ---------------------------- | ------------------------------------------------------- |
| `-s, --service <name>`       | Target a specific service                               |
| `--services <names>`         | Target multiple services (comma-separated)              |
| `-g, --group <name>`         | Target a service group                                  |
| `--tag <pattern>`            | Narrow targets by hierarchical tag pattern (repeatable) |
| `--no-sidecars`              | Disable automatic sidecar linking                       |
| `--skip-pull`                | Skip pulling images (uses stop, build, start)           |
| `--parallel`                 | Execute operations in parallel using dependency phases  |
| `--workers <count>`          | Maximum concurrent workers for parallel execution       |
| `--wait-for-ready`           | Wait for dependencies to become ready                   |
| `--no-wait-for-ready`        | Skip dependency readiness waiting after startup         |
| `--health-timeout <seconds>` | Readiness timeout (defaults to `healthCheck.timeout`)   |
| `-f, --compose <path>`       | Path to Docker Compose file                             |
| `-e, --env-file <path>`      | Path to environment file                                |
| `-p, --profile <name>`       | Docker Compose profile to use                           |

**Phases:**

1. **Stop** - Stop running containers
2. **Pull** - Pull latest images (skipped with `--skip-pull`)
3. **Build** - Build containers
4. **Start** - Start services with force-recreate and health checks

### `delete`

Delete Docker services with a 4-phase process: stop, remove, volumes (optional), prune images
(optional).

```bash
rfapps delete [options]
```

| Option                  | Description                                                                     |
| ----------------------- | ------------------------------------------------------------------------------- |
| `-s, --service <name>`  | Target a specific service                                                       |
| `--services <names>`    | Target multiple services (comma-separated)                                      |
| `-g, --group <name>`    | Target a service group                                                          |
| `--tag <pattern>`       | Narrow targets by hierarchical tag pattern (repeatable)                         |
| `--no-sidecars`         | Disable automatic sidecar linking                                               |
| `--volumes`             | Run `docker compose down -v --remove-orphans` (project-wide; see warning below) |
| `--images`              | Also prune unused images                                                        |
| `-f, --compose <path>`  | Path to Docker Compose file                                                     |
| `-e, --env-file <path>` | Path to environment file                                                        |

**Phases:**

1. **Stop** - Stop running containers
2. **Remove** - Remove stopped containers
3. **Volumes** - Remove Compose project volumes via `docker compose down -v --remove-orphans` (only with `--volumes`; **project-wide**, not restricted to `-s`/`-g` targets)
4. **Prune** - Prune unused images (only with `--images`)

> **Warning (`--volumes` scope):** Passing `--volumes` invokes `docker compose down -v --remove-orphans`
> without a service selector. Even when combined with `-s <service>` or `-g <group>`, it can stop
> other containers and remove other volumes in the same Compose project — not only those belonging
> to the targeted service.

**Examples:**

```bash
# Basic delete - stop and remove containers
rfapps delete -s uptime-kuma --yes

# Delete with volume cleanup
rfapps delete -s uptime-kuma --volumes --yes

# Full cleanup - containers, volumes, and unused images
rfapps delete -s uptime-kuma --volumes --images --yes

# Delete service group
rfapps delete -g vpn-stack --yes

# Dry-run to preview actions
rfapps delete -s traefik --volumes --dry-run
```

### `prune`

Prune Docker services with smart image removal. Unlike `delete`, which focuses on container cleanup
with optional image pruning, `prune` always removes service images intelligently — skipping images
shared by other services.

```bash
rfapps prune [options]
```

| Option                  | Description                                             |
| ----------------------- | ------------------------------------------------------- |
| `-s, --service <name>`  | Target a specific service                               |
| `--services <names>`    | Target multiple services (comma-separated)              |
| `-g, --group <name>`    | Target a service group                                  |
| `--tag <pattern>`       | Narrow targets by hierarchical tag pattern (repeatable) |
| `--no-sidecars`         | Disable automatic sidecar linking                       |
| `--volumes`             | Also prune Docker volumes                               |
| `--images`              | Also prune dangling images globally                     |
| `-f, --compose <path>`  | Path to Docker Compose file                             |
| `-e, --env-file <path>` | Path to environment file                                |

**Phases:**

1. **Stop** - Stop running containers
2. **Remove** - Remove stopped containers
3. **Images** - Remove service images (smart removal with sharing detection)
4. **Volumes** - Prune Docker volumes (only with `--volumes`)
5. **Prune Images** - Prune dangling images globally (only with `--images`)

**Smart Image Removal:**

The `prune` command identifies which images belong to each service via resolved compose config,
skips images shared by services not being pruned, double-checks images are not in use by running
containers, and reports skipped images with reasons.

**Examples:**

```bash
# Basic prune - stop, remove containers, remove service images
rfapps prune -s uptime-kuma --yes

# Prune with volume cleanup
rfapps prune -s uptime-kuma --volumes --yes

# Full cleanup - containers, images, volumes, and dangling images
rfapps prune -s uptime-kuma --volumes --images --yes

# Prune service group
rfapps prune -g vpn-stack --yes

# Dry-run to preview actions
rfapps prune -s traefik --dry-run

# JSON output for scripting
rfapps prune -s uptime-kuma --dry-run --json
```

**`delete` vs `prune`:**

| Aspect        | `delete`                              | `prune`                                   |
| ------------- | ------------------------------------- | ----------------------------------------- |
| Focus         | Container cleanup                     | Image cleanup                             |
| Image removal | Optional (`--images` prunes dangling) | Always removes service images             |
| Shared images | N/A                                   | Automatically skipped                     |
| Use case      | Quick container teardown              | Full service cleanup with storage reclaim |

## Service Targeting

Lifecycle commands accept four targeting axes:

- **Single service**: `-s <name>` (e.g., `rfapps deploy -s plex --yes`)
- **Multiple services**: `--services <a,b,c>` (e.g., `rfapps rebuild --services bazarr,prowlarr --yes`)
- **Service group**: `-g <group>` (e.g., `rfapps deploy -g media-stack --yes`; see configured groups
  in [Sidecar Linking](sidecar-linking.md#service-groups-reference) and `rfapps.config.yaml`)
- **Hierarchical tag patterns**: repeatable `--tag <pattern>` intersects with the selection above
  (see [rfapps Tag Selector](rfapps-tag-selector.md))

When `sidecars.enabled: true`, mapped sidecar pairs (such as `traefik` and `traefik-ts`) expand
automatically and enable `--force-recreate` unless `--no-sidecars` is passed; see
[Sidecar Linking](sidecar-linking.md).

In an interactive terminal with no targeting flags, `--yes`, or `--json`, an interactive
multi-select menu opens; see [Interactive CLI](interactive-cli.md#interactive-service-selection-rfapps).

## Parallel Operations

The `--parallel` flag enables dependency-aware parallel execution for `deploy` and `rebuild`.
Services are topologically sorted into phases based on `depends_on` and `network_mode` declarations
in `compose.yml`, then executed concurrently within each phase up to a configurable worker limit.

Phase ordering ensures a service's dependencies are fully started before the service itself begins.
When sidecars are enabled, paired services are treated as atomic units and always land in the same
phase.

```bash
# Parallel deploy all services
rfapps deploy --parallel --yes

# Parallel deploy with 8 concurrent workers
rfapps deploy --parallel --workers 8 --yes

# Parallel rebuild
rfapps rebuild -g media-stack --parallel --yes

# Preview the execution plan without running
rfapps deploy --parallel --dry-run
```

In parallel mode, Docker output is captured rather than streamed to avoid interleaved output, and
progress is displayed with `listr2` concurrent task spinners.

The default worker count is `4`, which is conservative for SSH-based remote Docker contexts.
Increase it with `--workers` or set `parallel.workers` in config for local Docker environments.
Enable parallel execution by default with `parallel.enabled` in
[rfapps Configuration](rfapps-configuration.md).

## Related Documentation

- [rfapps CLI README](../../packages/rfapps-cli/README.md) - Installation, quick start, and command
  overview
- [rfapps Staged Rollout](rfapps-staged-rollout.md) - Gated batch rollouts for `deploy --staged`
- [rfapps State Mutation Locking](rfapps-state-locking.md) - Cross-process locking and
  `force-unlock`
- [Service Healthchecks](service-healthchecks.md) - `rfapps health` and readiness waits
- [Service Conflict Detection](service-conflict-detection.md) - `deploy --validate-first`
- [rfapps Vulnerability Scanning](rfapps-vulnerability-scanning.md) - `deploy --scan` and
  `plan --scan`
- [Sidecar Linking](sidecar-linking.md) - Automatic sidecar expansion and service groups
- [rfapps Tag Selector](rfapps-tag-selector.md) - Hierarchical `--tag` selection
- [Error Handling](error-handling.md) - Exit codes and error formatting
