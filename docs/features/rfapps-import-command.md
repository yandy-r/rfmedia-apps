# rfapps Import Command

`rfapps import` adopts running Compose services that were created **outside** `rfapps` (via
`docker compose up`, legacy `manage.sh`, etc.) into `rfapps` state tracking so `history`,
`rollback`, `reconcile`, and `update` work on them.

For each adopted service, `import` records a baseline deployment and its first immutable generation
snapshot, captured from the **running container** (image identity plus a config snapshot with
secret-like environment values masked).

## Usage

```bash
rfapps import [options]
```

| Option                  | Description                                                    |
| ----------------------- | -------------------------------------------------------------- |
| `-s, --service <name>`  | Target a specific service                                      |
| `--services <names>`    | Target multiple services (comma-separated)                     |
| `-g, --group <name>`    | Target a service group                                         |
| `--tag <pattern>`       | Narrow targets by hierarchical tag pattern (repeatable)        |
| `--no-sidecars`         | Disable automatic sidecar linking                              |
| `--adopt`               | Record baseline snapshots for discovered services              |
| `--show-tracked`        | Include already-tracked and not-running services in the report |
| `-f, --compose <path>`  | Path to Docker Compose file                                    |
| `-e, --env-file <path>` | Path to environment file                                       |
| `-p, --profile <name>`  | Docker Compose profile to use                                  |

## Examples

```bash
# Preview: list running services absent from rfapps state and the baselines that would be recorded
rfapps import
rfapps import -g media-stack
rfapps import --json                 # machine-readable import.v1 report

# Record baselines (report-first; --adopt authorizes the state write)
rfapps import --adopt                # confirms, then records
rfapps import -s plex --adopt --yes  # skip confirmation
```

## Report-First Safety Contract

- A bare invocation only previews and writes nothing.
- `--adopt` authorizes the state write (and acquires the global state mutation lock).
- Global `--yes` only skips the confirmation prompt; it never grants write authority.
- Global `--dry-run` vetoes the write even when `--adopt` is passed.
- Machine-format adoption (`--json` / `--output`) requires both `--adopt` and `--yes`.
- A service that already has `rfapps` history is skipped, so re-running `import` is a no-op.
- During `--adopt`, a running container that cannot be safely inspected is skipped with no state
  row written (leaving it importable on retry) and yields exit code `3`; in a read-only preview it
  is surfaced as a warning and the report still exits `0`.

## Boundary vs `drift import` and `state rebuild`

- `rfapps import` **never modifies `compose.yml` and never mutates containers** — it only writes
  baseline rows for untracked running services into the SQLite state database.
- `rfapps drift import` rewrites `compose.yml` to match running containers (see
  [rfapps Drift Command](rfapps-drift-command.md)).
- `rfapps state rebuild` reconstructs a damaged or lost state database from scratch (see
  [rfapps State Rebuild](rfapps-state-rebuild.md)).

## Exit Codes

| Exit code | Import meaning                                                        |
| --------- | --------------------------------------------------------------------- |
| `0`       | Report completed, nothing to import, or every candidate adopted       |
| `1`       | Observation or state-write operation failed                           |
| `2`       | Invalid/unsafe usage, or adoption was cancelled                       |
| `3`       | Partial adoption: a running candidate could not be inspected, skipped |

## Related Documentation

- [rfapps State Rebuild](rfapps-state-rebuild.md) - State backup, export, rebuild, and comparison
  with `import`
- [rfapps State Mutation Locking](rfapps-state-locking.md) - Locking during `import --adopt`
- [Deployment History](deployment-history.md) - Viewing imported baseline entries
- [rfapps Drift Command](rfapps-drift-command.md) - Rewriting `compose.yml` from runtime state
