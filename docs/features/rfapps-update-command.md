# rfapps Managed Image Update Command

`rfapps update` previews and optionally applies verified Docker image updates. The default
invocation is read-only with respect to containers: it detects image identities, displays the
result, and saves a private `update-plan.v1` managed plan.

## Usage

```bash
rfapps update [options]
```

| Option                       | Description                                                         |
| ---------------------------- | ------------------------------------------------------------------- |
| `-s, --service <name>`       | Target a specific service                                           |
| `--services <names>`         | Target multiple services (comma-separated)                          |
| `-g, --group <name>`         | Target a service group                                              |
| `--tag <pattern>`            | Narrow targets by hierarchical tag pattern (repeatable)             |
| `--no-sidecars`              | Disable automatic sidecar linking                                   |
| `--apply`                    | Apply the reviewed plan after confirmation                          |
| `--from-plan <path>`         | Load a saved `update-plan.v1` managed plan                          |
| `-o, --out <path>`           | Write the preview plan or final `update.v1` report to a custom path |
| `--no-restore-on-failure`    | Disable automatic exact-image recovery                              |
| `--health-timeout <seconds>` | Set the target verification timeout                                 |
| `-f, --compose <path>`       | Path to Docker Compose file                                         |
| `-e, --env-file <path>`      | Path to environment file                                            |
| `-p, --profile <name>`       | Docker Compose profile to use                                       |

## Preview-First Workflow

```bash
# Preview one service; no pull or container recreation occurs
rfapps update -s plex

# Preview a configured group
rfapps update -g media-stack --out .rfapps/plans/media-update.json

# Apply a newly generated plan; prompts once before mutation
rfapps update -s plex --apply

# Apply a previously reviewed plan non-interactively
rfapps update --from-plan .rfapps/plans/media-update.json --apply --yes
```

Preview plans default to `.rfapps/plans/update-{timestamp}.json`. An apply writes a secret-free
`update.v1` report under `.rfapps/reports/` unless `--out` selects another safe path.

Scope and safety rules:

- With `--from-plan`, do not also pass `--service`, `--services`, `--group`, `--tag`, `--compose`,
  `--profile`, or `--no-sidecars`; those flags would change the reviewed scope.
- Global `--dry-run` keeps `--apply` preview-only.
- Machine-format mutation (`--json` / `--output`) requires both `--apply` and `--yes`.
- Generic `rfapps apply` rejects `update-plan.v1` manifests; apply them through
  `rfapps update --from-plan <path> --apply`.

Example preview output uses only reviewed image metadata and sanitized status text:

```text
Managed image update plan
Plan ID: update-plan-example
  plex: update-available -> registry.example.invalid/media/plex@sha256:2222...
Plan: /srv/rfapps/.rfapps/plans/update-example.json
```

## Apply and Recovery Behavior

1. Acquire the global state mutation lock and the project-and-Docker-context lifecycle lock.
2. Revalidate the Compose hash, selected scope, Docker context, configured image, current local
   image, platform, and proposed repository digest.
3. Update and verify one service at a time.
4. If verification fails, restore and verify the exact captured daemon-local image by default.

Any identity drift blocks mutation and requires a new preview; there is no force bypass. After a
failed update with a verified restore, later services may continue, but the overall run still exits
`1`. A restore failure stops the remaining lifecycle. `--no-restore-on-failure` is an explicit
reduced-safety mode.

Recovery is image-only under the current Compose configuration. It does not restore or roll back
volumes, application data, databases, configuration, or migrations.

## Exit Codes

| Exit code | Managed update meaning                                                              |
| --------- | ----------------------------------------------------------------------------------- |
| `0`       | Preview/no-update result is complete, or every applied update verified successfully |
| `1`       | Detection, drift, update, verification, interruption, or recovery failure           |
| `2`       | Invalid arguments, unsafe artifact path, or invalid managed plan                    |

## Related Documentation

- [Plan/Apply Workflow](plan-apply-workflow.md#managed-image-update-workflow) - Architectural
  lifecycle, schema, and comparison with `rfapps plan` / `apply`
- [Service Healthchecks](service-healthchecks.md) - Verification timeout and readiness behavior
- [Deployment Rollback](deployment-rollback.md) - Manual rollback vs automatic exact-image recovery
- [rfapps State Mutation Locking](rfapps-state-locking.md) - Locking boundaries during apply
- [Secrets Management](secrets-management.md) - Running `rfapps update` with `--use-op`
- [Error Handling](error-handling.md) - Exit code reference
