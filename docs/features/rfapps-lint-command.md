# rfapps Lint Command

`rfapps lint` checks resolved Docker Compose configuration for production-readiness issues
(restart policies, health checks, log rotation, hostnames, resource limits, security hardening) and
optionally compares running containers for runtime drift.

## Usage

```bash
rfapps lint [options]
```

| Option                  | Description                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `-s, --service <name>`  | Target a specific service                                                                                 |
| `--services <names>`    | Target multiple services (comma-separated)                                                                |
| `-g, --group <name>`    | Target a service group                                                                                    |
| `--tag <pattern>`       | Narrow targets by hierarchical tag pattern (repeatable)                                                   |
| `--no-sidecars`         | Disable automatic sidecar linking                                                                         |
| `-f, --compose <path>`  | Path to Docker Compose file                                                                               |
| `-e, --env-file <path>` | Path to environment file                                                                                  |
| `-p, --profile <name>`  | Docker Compose profile to use                                                                             |
| `--json`                | Output findings in JSON format                                                                            |
| `--runtime`             | Include runtime drift findings from running containers                                                    |
| `--list-rules`          | List available lint rules and exit                                                                        |
| `--fail-on <severity>`  | Exit with error when findings meet or exceed severity (`none`, `info`, `warn`, `error`; default: `error`) |

## Examples

```bash
# Lint all services in the resolved compose config
rfapps lint

# Lint a service group
rfapps lint -g media-stack

# List built-in rules (id, severity, rationale)
rfapps lint --list-rules

# Fail on warnings (stricter CI gate)
rfapps lint --fail-on warn

# Include runtime container drift
rfapps lint --runtime -s traefik

# JSON output for automation
rfapps lint --json
```

## Exit Codes

| Code | Meaning           | Description                                                                |
| ---- | ----------------- | -------------------------------------------------------------------------- |
| `0`  | Success           | No findings at or above `--fail-on` threshold (default: `error` and above) |
| `1`  | Operational error | Findings meet or exceed `--fail-on`, or Docker/runtime inspection failed   |
| `2`  | Usage error       | Invalid arguments, unknown service/group, or invalid `lint.ignore` rule id |

With the default `--fail-on error`, `warn` and `info` findings are reported but do not cause a
non-zero exit. Use `--fail-on warn` or `--fail-on info` for stricter CI gates, or `--fail-on none`
to always exit `0` while still printing findings.

## Finding Groups and Context Notes

Text output splits findings into two advisory groups:

| Group          | Severities      | Meaning                                                                  |
| -------------- | --------------- | ------------------------------------------------------------------------ |
| `recommended`  | `error`, `warn` | Operational gaps (restart, healthcheck, logs, hostname, privileged mode) |
| `review_first` | `info`          | Optional security/resource hardening — review workload fit first         |

When `review_first` findings exist, a banner reminds you that info-level rules may not suit every
workload. Optional `contextNote` lines explain compose signals (writable bind mounts, `cap_add`,
devices, root user, database/cache images) without changing rule behavior or exit codes.

`--json` includes `group` and `contextNote` on each finding.

## Suppressing Findings via `.rfapps.yaml`

Configure `lint.ignore` to suppress specific rule/service combinations. Ignored findings are
omitted from output and excluded from exit-code calculation.

```yaml
lint:
  ignore:
    # Suppress a rule for all services
    - rule: read-only-rootfs

    # Suppress a rule for one service
    - rule: resource-limits-missing
      service: plex

    # Suppress all rules for a service
    - rule: "*"
      service: legacy-helper
```

The shipped `rfapps.config.yaml` exempts `plex` from `resource-limits-missing` because GPU
transcoding memory limits are host-dependent. Override or remove those entries in a project-local
`.rfapps.yaml` if you want stricter checks.

## Related Documentation

- [rfapps Audit Command](rfapps-audit-command.md) - Read-only security posture audit
- [rfapps Harden Command](rfapps-harden-command.md) - Automated compose hardening proposals and
  overrides
- [rfapps Doctor Command](rfapps-doctor-command.md) - Runtime, config, update, and state health
  checks
- [rfapps Configuration](rfapps-configuration.md) - Layered `.rfapps.yaml` settings including
  `lint.ignore`
- [Error Handling](error-handling.md) - CLI exit codes
