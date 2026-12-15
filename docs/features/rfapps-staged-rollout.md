# rfapps Staged Rollout

`rfapps deploy --staged` splits a group or multi-service deploy into dependency-ordered batches and
gates each batch on the health of the services it just started. A failing batch stops the rollout
before the remaining services are touched, so a bad image or broken config change costs one batch
instead of an entire stack.

## Usage

```bash
# Canary the least critical service first, then widen
rfapps deploy -g infra-stack --staged --batch-size 1 --yes

# Three services at a time
rfapps deploy -g infra-stack --staged --batch-size 3 --yes

# Preview the batch plan without deploying
rfapps deploy -g infra-stack --staged --batch-size 3 --dry-run
```

| Option                       | Default               | Description                                                          |
| ---------------------------- | --------------------- | -------------------------------------------------------------------- |
| `--staged`                   | `false`               | Roll out targeted services in dependency-ordered gated batches       |
| `--batch-size <count>`       | `1`                   | Positive integer number of services per staged batch                 |
| `--on-failure <policy>`      | `halt`                | Staged batch failure policy (`halt` or `continue`)                   |
| `--no-wait-for-ready`        | `false`               | Skip the per-batch health gate (warns when combined with `--staged`) |
| `--health-timeout <seconds>` | `healthCheck.timeout` | Readiness timeout cap per batch                                      |
| `--allow-partial`            | `false`               | Exit `3` on a halted rollout when at least one service is healthy    |

## Target and Flag Validation

- `--batch-size` defaults to `1`. `--batch-size` and `--on-failure` require `--staged`; passing
  either alone is a usage error (exit `2`) reported against the flag you typed, as is a
  `--batch-size` that is not a positive integer.
- **`--staged` requires an explicit service target** — `-s <service>`, `--services a,b,c`,
  `-g <group>`, or `--tag <pattern>`. An untargeted `rfapps deploy --staged` is a usage error
  (exit `2`), not a staged deploy of every service: an untargeted deploy hands the whole scope to
  Compose in one call, so there is no service list to cut into batches and accepting the flag would
  silently downgrade to an ordinary single-pass deploy.
- In an interactive terminal the multi-select menu still counts as a target — pick services there
  and staging proceeds normally.
- **`--staged` always forces dependency-phased execution** over the targeted services, even when
  `parallel.enabled` is `false` in config, because batching is defined in terms of dependency
  phases. `rfapps` logs `--staged uses dependency-phased execution` when it turns phasing on.

## Batching and Blast-Radius Ordering

Batches are cut from the same dependency phases `--parallel` uses, so a service never lands in an
earlier batch than something it depends on. Within a phase, members are ordered by blast radius:

1. Non-`core` services first
2. Services with fewer dependents first
3. Alphabetically

`core`-profile services (`traefik`, `docktail`, `cloudflared`) go last because they are depended on
through routing labels rather than `depends_on`, so their dependency fan-in understates their
importance. Batch 1 is marked `[canary]`. A batch may span a phase boundary; it never runs ahead of
one.

```text
Staged rollout: 5 batches (batch size 3, on failure: halt)
Worst case 5 batches x 60s gate = up to 5m0s holding the state lock.
  Batch 1 [canary]  phase 0    homarr, ofelia, speedtest-tracker
  Batch 2           phase 0    stirling-pdf, uptime-kuma, forgejo-postgres
  Batch 3           phase 0    cloudflared, docktail, traefik
  Batch 4           phase 1-2  forgejo, forgejo-itcn-runner, forgejo-runner
  Batch 5           phase 2    forgejo-runner-2, forgejo-runner-3
```

## Per-Batch Health Gate

After a batch starts, `rfapps` polls only that batch's own services until all of them are ready,
one fails terminally, or the time bound is exhausted.

- Each poll costs three Docker calls regardless of batch size.
- The bound is `min(--health-timeout, healthCheck.retries × healthCheck.interval)` — 60 seconds
  with the shipped defaults.
- A terminally failed container short-circuits the wait instead of burning the full budget.

### Assurance Levels

- **`assurance: healthcheck`**: A service with a `healthcheck:` block in `compose.yml` is gated on
  Docker's own health verdict.
- **`assurance: running-only`**: The 7 services that declare no healthcheck — `docktail`,
  `arr-scripts`, `plex-ratings-sync`, and the four `forgejo-*` runners — can only be gated on
  "started and still running", so they must stay running for a bounded 5-second soak before the
  batch passes. A crash loop is caught; an application that comes up unhealthy behind a
  healthy-looking process is not. Add a `healthcheck:` block to upgrade assurance.

### One-Shot Exemption

A container that exits `0` under a `no`, empty, or `on-failure` restart policy is treated as ready
with reason `completed`, not as a failure. `plex-ratings-sync` fits this shape (`command: sync`,
`restart: on-failure:10`, no healthcheck, driven by an Ofelia schedule). A container with an
`always` or `unless-stopped` restart policy that is `exited` still fails the gate.

## Time Budget and State Lock

`deploy` holds the global state mutation lock for the entire rollout, and that lock goes stale
after 10 minutes (see [rfapps State Mutation Locking](rfapps-state-locking.md)). The worst case is
`batches × per-batch gate`, so a large group at `--batch-size 1` can outrun the threshold and let
another operator's `rfapps force-unlock` see a live rollout as abandoned. `rfapps` prints the worst
case in the plan block and warns when it exceeds the threshold; raise `--batch-size` or lower
`--health-timeout` in response.

## Escape Hatches

| Flag                    | Effect                                                                           |
| ----------------------- | -------------------------------------------------------------------------------- |
| `--on-failure continue` | Attempt every batch; still records failures, still exits non-zero                |
| `--no-wait-for-ready`   | Skip the gate entirely; batches become pure sequencing with no halt-on-unhealthy |
| _(no `--staged`)_       | Unchanged single-pass behavior                                                   |

`--no-wait-for-ready` (or `healthCheck.waitForReady: false` in config) removes the safety the
feature exists to provide, so `rfapps` warns when it is combined with `--staged`.

## Resuming After a Halt

A halted rollout prints an outcome ledger and a resume command scoped to every service the rollout
did not confirm healthy:

```text
HALTED after batch 2 of 5
  healthy:        5  (homarr, ofelia, speedtest-tracker, stirling-pdf, forgejo-postgres)
  unhealthy:      1  (uptime-kuma)
  not attempted:  8  (cloudflared, docktail, traefik, forgejo, forgejo-itcn-runner, forgejo-runner, forgejo-runner-2, forgejo-runner-3)
  Services that were not attempted are still running their previous containers.

  Investigate:  rfapps logs -s uptime-kuma
  Resume:       rfapps deploy --services uptime-kuma,cloudflared,docktail,traefik,forgejo,forgejo-itcn-runner,forgejo-runner,forgejo-runner-2,forgejo-runner-3 --staged --batch-size 3
```

Outcome ledger rules:

- `healthy:` always renders; `unhealthy:`, `failed to start:`, `dependency skipped:`, and
  `not attempted:` appear only when non-empty, and the count column widens to fit rendered labels.
- Each service lands in exactly one bucket, and every non-healthy bucket feeds the `Resume:` list
  (a batch that failed during `docker compose up` has no `unhealthy:` entries, so resuming only on
  `unhealthy:` would skip the services that need attention).
- `Investigate:` points at the first unhealthy service, or the first that failed to start, and
  never at a not-attempted service (whose logs belong to the previous container it is still
  running).
- Services in later batches are never stopped or recreated — they keep running their previous
  containers.
- The orphan-cleanup pass is skipped entirely on a halt so the rollout cannot start services it
  just refused to deploy.
- The `Resume:` command omits `--force-recreate` so resuming does not widen the blast radius.
- The state lock is released when the halted command exits, leaving an **unprotected window**
  between a halt and a resume; re-run `rfapps status` before resuming if concurrent operators or
  scheduled jobs could mutate the stack in between.

## Exit Codes

| Code | Meaning           | Description                                                 |
| ---- | ----------------- | ----------------------------------------------------------- |
| `0`  | Success           | All staged batches completed and passed their health gates  |
| `1`  | Operational error | Rollout halted, gate failed, or pre-start gate blocked      |
| `2`  | Usage error       | Invalid option, missing explicit target, or bad batch size  |
| `3`  | Partial success   | Halted/mixed rollout with `--allow-partial` and >=1 healthy |

Every service in a skipped batch is recorded in `failed[]` with code `STAGE_NOT_ATTEMPTED`. A
halted rollout maps to `1`, or to `3` when `--allow-partial` is passed and at least one service
came up healthy. A canary halt at batch 1 with zero healthy services exits `1` even with
`--allow-partial`, because there is no partial success to report. `--staged --on-failure continue`
uses the same scoring.

## Accepted Limitations

- `rfapps history` cannot report which batch a service belonged to. The batch and failure cause are
  preserved in the recorded `error_message` text, but there is no queryable `run_id` column.
- Machine output carries `staged.status` but no per-batch `cause` field; the cause is embedded in
  each `failed[].error` string (for example `Batch 2 failed (gate-timeout): …`).
- A failed state-and-health `docker compose ps` read is not reported as degraded telemetry (the
  separate container-name read is). Every batch member then looks `not-running`, so a transient
  Docker daemon hiccup burns the full gate bound and halts the rollout rather than being tolerated.

## Related Documentation

- [rfapps Service Lifecycle Commands](rfapps-service-lifecycle.md) - `deploy` options and parallel
  execution
- [rfapps State Mutation Locking](rfapps-state-locking.md) - Global lock timeout and `force-unlock`
- [Dry-Run Mode](dry-run-mode.md) - Previewing staged batches with `--dry-run`
- [Output Formats](output-formats.md) - Machine output for staged rollouts
- [Error Handling](error-handling.md) - Exit codes across `rfapps` commands
