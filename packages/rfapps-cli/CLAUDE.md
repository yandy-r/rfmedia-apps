# CLAUDE.md

Guidance for coding agents working in `packages/rfapps-cli`. This file holds structure, commands,
conventions, invariants and testing patterns only. Feature behavior and operator contracts live in
`/docs/features/` (see [Feature Reference](#feature-reference)); read the relevant page before
changing a feature.

Repository-wide rules (GitHub issue/PR templates, formatting, `any` ban, compose conventions) are in
the root `CLAUDE.md` and are not repeated here.

## Project Overview

rfapps-cli is a TypeScript CLI for Docker Compose orchestration. It provides service lifecycle
commands (deploy, rebuild, stop, delete, prune), a Terraform-style plan/apply workflow, SQLite
deployment history with rollback and generations, managed image updates, native cold backups,
vulnerability scanning, compose hardening, tag selectors, sidecar linking and an MCP server.

## Tech Stack

- TypeScript (ES2023), ESM with NodeNext resolution (`.js` extensions required in imports)
- Node.js >= 24.22.1, Commander.js
- `better-sqlite3` (state), `listr2` (task display), `ink` + `@inkjs/ui` (interactive selection),
  `yaml`, `picocolors`, `fastest-levenshtein` (suggestions)
- `@rfmedia/common` for logging, prompts, secrets and the error-formatter pipeline

## Project Structure

```text
src/
├── cli.ts             # Entry point; most commands are defined inline here
├── commands/          # Dedicated modules for commands with large option contracts
│                      # (backup, harden, state, tag, update, drift, reconcile, ...)
├── actions/           # Business logic per command
├── lib/               # Shared utilities: config, docker, plan-*, state-*, generations, services,
│   │                  # interactive-*, errors, error-formatters, fuzzy-match, backup-*,
│   │                  # managed-update, security-scan, hardening, selector, exit-codes, ...
│   ├── tags/          # Tag selector grammar, matcher and index
│   ├── schema.sql     # State database schema (copied to dist/ on build)
│   └── migrations.ts  # State database migrations
├── mcp/               # MCP server, schemas and adapters
├── testing/           # Test harness (cli-harness, mock-docker, deploy-scenarios)
├── types/             # Shared type definitions
└── *.integration.spec.ts  # Spawned-CLI integration tests
```

`src/lib/index.ts` and `src/types/index.ts` are barrels kept only for existing callers. New code
imports from the source module (for example `../lib/errors.js`) and does not extend the barrels.

## Development Commands

```bash
npm run dev -- <command> [options]   # Run from source, e.g. npm run dev -- status --all
npm run mcp                          # Run the MCP server from source
npm run typecheck
npm run build
npm run test:run                     # Single run (npm test = watch mode)
npm run test:coverage
npm run clean
```

## Architecture Conventions

### Command/Action Separation

Commands parse options and lazy-load an action with dynamic `import()`. Actions receive the
command's raw options and the global options (`dryRun`, `debug`, `json`, `yes`, `useOp`):

```typescript
.action(async (options) => {
  const { executeDeploy } = await import("./actions/deploy.js");
  await executeDeploy(options, program.opts());
});
```

Validate in the action, not in a Commander `argParser`: a throwing parser calls `process.exit(1)`
before `.action()` runs and bypasses the error formatters. Collectors such as `--tag` only
accumulate values.

### Configuration

Layered YAML, highest precedence first: CLI overrides (`applyCliOverrides()`) → `RFAPPS_*`
environment variables → `.rfapps.yaml` (cwd) → `~/.config/rfapps/config.yaml` (the XDG layer also
accepts `.rfapps.yaml` there, which wins when both exist) → `~/.rfapps.yaml` → `rfapps.config.yaml`
(project root, required).
Loaded by `loadConfig()` and overridden by `applyCliOverrides()` in `src/lib/config.ts`.

To add an option: extend `RfappsConfig` and `PartialRfappsConfig` (`src/types/config.ts`), then
`mergeConfig()`, `partialToFull()` (defaults) and, if needed, `loadConfigFromEnv()` in
`src/lib/config.ts`. A `tags:` block in a higher layer replaces, not merges, the base taxonomy.

### Service Targeting

`resolveServicesWithInteractive()` (`src/lib/interactive-selection.ts`) turns `-s`/`--services`/`-g`
/`--tag` into a service list, shows the Ink multi-select only for a TTY without JSON mode, flags or
`--yes`, and otherwise returns `[]`.

- `[]` means "no explicit target: Compose operates on the whole project". A selector that narrows to
  nothing must **throw** (`TagSelectorEmptyError`), never return `[]`, or it silently targets every
  service, including under `rfapps delete`.
- Validate names (`validateServiceNames` on names ∪ groups) **before** applying the tag
  intersection, so misspellings still raise `ServiceNotFoundError` with a suggestion.
- The tag axis is computed only when `--tag` is present; `getTagIndex` and `parseComposeFile` must be
  unreachable otherwise (pinned by spy tests in `interactive-selection.spec.ts` and `status.spec.ts`).
- Sidecar expansion (`src/lib/services.ts`) is bidirectional and auto-enables `--force-recreate`.

### MCP Option Objects

MCP adapters (`src/mcp/adapters.ts`) build raw CLI option objects literally. `schemaObject` is
`additionalProperties: false` and checks `Object.keys(input)`, so the rule for CLI-only flags
(`scan`, `scanner`, `scanFailOn`, `tag`) is **never create the key**, not "never populate it":
`{ scan: undefined }` typechecks but throws at MCP runtime. Assign such keys only inside a guard.
If a CLI-only output (for example the scan report) is ever exposed over MCP, mirror its schema into
the matching result schema in `src/mcp/schema.ts` in the same commit. There is no config-level
default that turns scanning or tag narrowing on.

### State Database

- History lives in SQLite (`src/lib/db.ts`, `state-storage.ts`, `state-queries.ts`); every
  successful deploy-like action also appends a generation (`src/lib/generations.ts`). Rollback
  restores images only, never volumes or databases.
- The database is **derived and re-derivable**. Never open a suspect database with
  `initializeDatabase()` (it opens read-write and migrates). Diagnose through
  `new Database(path, { readonly: true, fileMustExist: true })`, and repair by building a
  replacement at a sibling temp path and `rename()`-ing it into place (`src/lib/state-rebuild.ts`).
- Schema changes: edit `src/lib/schema.sql`, add a migration in `src/lib/migrations.ts`, update
  `StateEntry` and `StateEntryRow` in `src/types/state.ts`.

### Subsystem Invariants

Each subsystem has an operator contract in `/docs/features/`. The rules below are the ones most
easily broken by a local change.

- **Plan/apply:** plans are saved with a compose hash and revalidated on load. Change types are
  `create | update | recreate | delete | unchanged`.
- **Managed update:** plans use `schemaVersion: "update-plan.v1"`, `intent: "managed-update"`;
  generic `rfapps apply` rejects them. Mutation is CLI-only, sequential and image-only under a
  project/Docker-context lock. The coordinator (`src/lib/managed-update.ts`) returns typed data and
  never prompts, prints or sets `process.exitCode`. Restore covers the exact local image ID only.
- **Backup:** archive bytes go through the binary streaming boundary in `backup-docker.ts`, never
  `execDocker()` or `sh -c`. The helper image is digest-pinned and runs without network, with
  read-only mounts, dropped capabilities and `no-new-privileges`. Bundles are private, no-follow,
  no-clobber and manifest-last. Stopped containers are recovered in a `finally` block.
- **Vulnerability scanning:** the scan report attaches to the action's output envelope, never to
  `DeploymentPlan` (saved plans would carry stale verdicts). Targets come from `getComposeConfig`.
  The gate is fail-closed (scanner failures are `inconclusive`), computed once by
  `evaluateScanGate`, and evaluated before any pull or start.
- **Harden:** detect on the resolved config, write through `parseDocument` on the raw file. Never
  patch a YAML alias target (`alias-target`) or a nested path (`nested-path`). Sequence patches use
  `merge-unique`. `HARDEN_RULES` is separate from `LINT_RULES`. `harden --apply` takes the global
  state lock.
- **Tags:** read-only in v1 (no state lock, no config writes). Trailing `/*` is rejected at parse
  time. Mapping entries missing from `compose.yml` are warnings, never errors.

## Error Handling

Errors use the `@rfmedia/common` pipeline (`registerErrorFormatter` → `formatError` →
`handleCliError`).

- Error classes live in `src/lib/errors.ts`: extend `Error`, set `this.name` to a string literal,
  store context in `readonly` fields, import nothing from actions or lib. Lookup errors carry an
  optional `suggestion` from `findClosestMatch()` (`src/lib/fuzzy-match.ts`).
- Register one formatter per class in `registerRfappsErrorFormatters()`
  (`src/lib/error-formatters.ts`), most specific first. Suggestions end with
  `"Run with --debug for more details"`.
- **Library validation and lookup errors throw** and propagate to `handleCliError()` in `cli.ts`.
- **Docker failures inside multi-service actions do not throw**: format locally with `formatError()`
  and `outputFormattedError()`, set `process.exitCode = 1`, push to `result.failed[]` and continue
  the loop. Machine-format output (JSON/YAML/CSV) must include failures in `failed[]`.
- Exit codes for gates and partial applies are centralized in `src/lib/exit-codes.ts`.

To add an error type: class in `errors.ts`, formatter in `error-formatters.ts`, throw or format it
as above, tests in `errors.spec.ts` and `error-formatters.spec.ts`.

## Code Conventions

- No `any`; use discriminated unions for mode-specific data.
- Throw early with custom error classes; no silent fallbacks.
- ESM imports use explicit `.js` extensions.
- Logging goes to stderr via `logInfo`/`logSuccess`/`logWarn`/`logError`/`logDebug` from
  `@rfmedia/common`; stdout is reserved for structured output (`outputJson` and formatters).

## Testing

Vitest, with `*.spec.ts` files co-located with the source and spawned-CLI tests in
`src/*.integration.spec.ts` (harness in `src/testing/`).

- Use `vi.clearAllMocks()` in `beforeEach`, never `vi.resetAllMocks()` (it wipes mock
  implementations).
- Mock `@rfmedia/common` and Docker boundaries; never run real Docker commands in unit tests.
- Restore process properties you change. For TTY tests, save `process.stdin.isTTY` and restore it
  with `Object.defineProperty(process.stdin, "isTTY", { value, writable: true, configurable: true })`.
- The formatter registry in `@rfmedia/common` is a module-level singleton: call
  `registerRfappsErrorFormatters()` in `beforeAll`, not `beforeEach`, and mock `process.exit` when
  testing `handleCliError()`.
- For locally formatted Docker errors, assert on `formatError`/`outputFormattedError` calls,
  `result.failed` and `process.exitCode` rather than on a rejection.

## Common Tasks

### Adding a Command

1. Define it in `src/cli.ts` (or `src/commands/<name>.ts` for a large option contract) with a lazy
   action import.
2. Implement `src/actions/<name>.ts`: load config, apply CLI overrides, resolve services with
   `resolveServicesWithInteractive()`, confirm unless `--yes`, run, render output.
3. Add option and result types in `src/types/options.ts` and `src/types/results.ts`.
4. Shell completion is generated from the command tree; extend `completionHints()` in
   `src/actions/completion.ts` only for config-derived values or enums not declared with `.choices()`.
   Add MCP exposure only if the command needs it (MCP rules above).
5. Document it in `README.md` and a `/docs/features/` page.

### Adding a Service Group

Add the group under `groups:` in the root `rfapps.config.yaml`.

## Feature Reference

| Area                        | Documentation                                                                                                                                                                                                  |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configuration               | `/docs/features/rfapps-configuration.md`                                                                                                                                                                       |
| Service lifecycle, parallel | `/docs/features/rfapps-service-lifecycle.md`, `/docs/features/rfapps-staged-rollout.md`                                                                                                                        |
| Plan/apply, managed update  | `/docs/features/plan-apply-workflow.md`, `/docs/features/rfapps-plan-intelligence.md`, `/docs/features/rfapps-update-command.md`                                                                               |
| History, rollback, state    | `/docs/features/deployment-history.md`, `/docs/features/deployment-rollback.md`, `/docs/features/rfapps-import-command.md`, `/docs/features/rfapps-state-rebuild.md`, `/docs/features/rfapps-state-locking.md` |
| Backup                      | `/docs/features/rfapps-backup.md`                                                                                                                                                                              |
| Vulnerability scanning      | `/docs/features/rfapps-vulnerability-scanning.md`                                                                                                                                                              |
| Harden, audit, lint, doctor | `/docs/features/rfapps-harden-command.md`, `/docs/features/rfapps-audit-command.md`, `/docs/features/rfapps-lint-command.md`, `/docs/features/rfapps-doctor-command.md`                                        |
| Drift and reconcile         | `/docs/features/rfapps-drift-command.md`, `/docs/features/rfapps-reconcile-command.md`                                                                                                                         |
| Tag selector                | `/docs/features/rfapps-tag-selector.md`                                                                                                                                                                        |
| Sidecar linking, profiles   | `/docs/features/sidecar-linking.md`, `/docs/features/compose-profiles.md`                                                                                                                                      |
| Interactive selection       | `/docs/features/interactive-cli.md`                                                                                                                                                                            |
| Errors and output formats   | `/docs/features/error-handling.md`, `/docs/features/output-formats.md`, `/docs/features/json-output.md`                                                                                                        |
| MCP server                  | `/docs/features/rfapps-mcp-server.md`                                                                                                                                                                          |
| Secrets                     | `/docs/features/secrets-management.md`                                                                                                                                                                         |
