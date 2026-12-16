# CLAUDE.md

Guidance for coding agents working in `packages/rfmedia-cli`. This file holds structure, commands,
conventions and testing patterns only. Feature behavior lives in `docs/features/` (see
[Feature Reference](#feature-reference)); read the relevant page before changing a feature.

Repository-wide rules (GitHub issue/PR templates, formatting, `any` ban) are in the root
`CLAUDE.md` and are not repeated here.

## Project Overview

rfmedia-cli is a TypeScript CLI for music library management: numbered album copies, rating- and
smart-filter-based track copying, verification, sync, undo/history, Plex and Lidarr integration,
smart playlists, plugins and an MCP server.

## Tech Stack

- TypeScript (ES2023), ESM with NodeNext resolution (`.js` extensions required in imports)
- Node.js >= 24.22.1, Commander.js v14
- `music-metadata` (tags/ratings), `better-sqlite3` (tracking, history, inventory), `p-limit`
  (concurrency), `fast-glob`, `picocolors`
- `ffmpeg` on the host for audio conversion

## Project Structure

```text
src/
├── cli.ts / bootstrap.ts  # Entry point and command registration
├── commands/              # CLI interface: arguments, options, help, output rendering
├── actions/               # Business logic (framework-agnostic); lidarr/ and reconcile/ subfolders
├── lib/                   # Shared utilities
│   ├── adapters/          # Media server adapter boundary (Plex façade + private plex/*)
│   ├── db/, db.ts, schema.sql, migrations.ts  # SQLite tracking/history/inventory
│   ├── lidarr/            # Lidarr client (generated) and helpers
│   ├── completion-hints.ts # Completion values the Commander tree cannot describe
│   ├── secure-store/      # Out-of-band credential storage
│   └── ...                # ratings, convert, range, parallel, plugin-*, signal-handler, etc.
├── mcp/                   # MCP server, tool schemas and adapters
├── types/                 # Shared type definitions (options, results, filters, plex, lidarr, ...)
└── test-utils/            # Shared test helpers (mock-lifecycle, filesystem)
docs/
├── features/              # Feature pages (source of truth for behavior)
└── testing/troubleshooting.md
scripts/                   # Lidarr codegen, architecture guard
```

## Development Commands

```bash
npm run dev -- <command> [options]   # Run from source, no build
npm run typecheck                    # Also runs codegen check + architecture guard
npm run build                        # Also runs codegen check + architecture guard
npm run test:run                     # Single test run (npm test = watch mode)
npm run test:coverage
npm run check:architecture           # Plex import guard (scripts/check-direct-plex-imports.mjs)
npm run codegen:lidarr               # Regenerate the Lidarr client; :check verifies it is current
npm run clean
```

## Architecture Conventions

### Command/Action Separation

Commands in `src/commands/` parse arguments, build typed options objects, lazy-load the action and
render output (including JSON). Actions in `src/actions/` hold the business logic.

- Validate arguments **inside the action**, never in a Commander `argParser`: a throwing parser
  calls `process.exit(1)` before `.action()` runs.
- Actions do not write to stdout and do not set `process.exitCode`. They return a typed result (or
  envelope) or throw; the command renders and owns the exit code.
- Load actions with dynamic `import()` in the command handler to keep startup fast:

```typescript
const { executeAlbumCopyWithFileInput } = await import("../actions/copy-album.js");
```

### Media Server Adapter Boundary

Plex-backed actions go through the adapter boundary, not `lib/plex*` internals.

- Contract types: `src/types/media-server.ts`
- Façade: `src/lib/adapters/plex-adapter.ts`
- Factories: `src/lib/adapters/action-helpers.ts`, `resolveRequiredMediaServerAdapter(...)` for
  query/CRUD paths and `resolveOptionalScanAdapter(...)` for scan-only follow-ups

**Façade rule (permanent):** `plex-adapter.ts` is the **sole** composer of
`src/lib/adapters/plex/*`. Nothing above it (`adapters/index.ts`, `actions/*`, `commands/*`,
`lib/error-formatters.ts`) may name a `./plex/*` module.

- The guard matches module specifiers as raw text, so `import type` is **not** exempt.
- `check:architecture` runs under `pretypecheck` and `prebuild`; a violation breaks both.
- If a consumer needs a symbol the façade does not export, add it to the façade's re-export list.
  Never import around it, and never widen `PRIVATE_PLEX_COMPOSER` or `PLEX_COMPATIBILITY_ALLOWLIST`
  in `scripts/check-direct-plex-imports.mjs`.
- `src/commands/plex-auth.ts` and `src/actions/plex-auth.ts` are deliberately **not** on the
  compatibility allowlist; they must not import `src/types/plex*` either.

**Single origin authority:** `normalizePlexOrigin` in `src/lib/plex-origin.ts` is the only
origin-normalization implementation. Never re-implement or copy it; a divergence produces silent
`not-enrolled` results or a looser match than the cross-origin guard.

**Credential resolution:** `buildPlexAdapterConfiguration` (`src/lib/adapters/index.ts`) resolves
exactly one credential per adapter: `--plex-token` → `plex.auth.mode: jwt` (enrolled) →
`plex.token` → enrolled (opportunistic) → `missing`. There is no per-request fallback chain. The
cross-origin guard's condition (`overrides?.plexUrl !== undefined && overrides.plexToken ===
undefined`) and message are **frozen**; `plex-adapter.test.ts` and `mcp/adapters.spec.ts` pin it.

Plex API cache keys must include the server URL and must never include `X-Plex-Token` or other
authorization material (see `docs/features/plex-api-caching.md`).

### Discriminated Unions for Modes

Mutually exclusive modes are discriminated unions, switched exhaustively with a `never` check:

```typescript
export type CopyMode = { type: "album"; range: CopyRange } | { type: "filter"; rating: RatingFilter };
```

Smart filters (`src/types/filters.ts`) use the same pattern recursively (`type: "rule" | "group"`),
evaluated by recursive descent in `evaluateSmartFilter` (`src/lib/ratings.ts`).
Provider-neutral media filters (Plex queries) use `src/lib/media-filter-evaluator.ts`.

### Granular Tracking Invariants

See `docs/features/tracking-system.md` for the full design. Two rules break range expansion if
violated:

- With granular (per-suffix) tracking, do **not** mark the source path completed at the source
  level; otherwise a later run with a wider range skips the whole source.
- When the first suffix is already completed, still populate `firstCopyPaths` so later suffix
  copies hardlink from existing files instead of re-copying from source.

### Other Patterns

- **Parallelism:** use `processInParallel` from `src/lib/parallel.ts` (p-limit wrapper with
  progress callback).
- **Logging:** all log output goes to stderr (`logInfo`, `logSuccess`, `logWarn`, `logError`,
  `logDebug`); stdout is reserved for JSON (`outputJson`).
- **Graceful interruption:** register cleanup through `src/lib/signal-handler.ts` (see
  `docs/features/graceful-interruption.md`).
- **Ratings:** `src/lib/ratings.ts` reads POPM (MP3) and Vorbis `RATING` (FLAC/OGG/Opus) and
  normalizes everything to 0.0-1.0. Supported extensions are `AUDIO_EXTENSIONS` in
  `src/types/index.ts`.

## Code Conventions

- No `any`. `noUncheckedIndexedAccess` is on, so indexed access returns `T | undefined`.
- Prefer discriminated unions over optional mode-specific properties.
- Throw early; no silent fallbacks. Use custom error classes for actionable errors (for example
  `FfmpegNotFoundError`) and keep `NodeJS.ErrnoException` codes. Batch operations collect
  per-item failures and allow partial success.
- ESM imports use explicit `.js` extensions, including for type-only imports.
- Exported functions get JSDoc with `@param`, `@returns` and `@throws`.

## Testing

Vitest, with tests co-located next to the source (`*.test.ts`, `*.spec.ts`). Shared helpers:

| Module                             | Purpose                                                       |
| ---------------------------------- | ------------------------------------------------------------- |
| `src/test-utils/mock-lifecycle.ts` | `clearMocksPreservingImplementations()` for `beforeEach`      |
| `src/test-utils/filesystem.ts`     | `createTempTestDir()`, `cleanupTempDir()`, `createTestFile()` |

Reference implementation: `src/actions/copy-filter.test.ts`. Debugging guide:
`docs/testing/troubleshooting.md`.

### Rules

1. Define mocks with `vi.hoisted()` and wire them with `vi.mock()`:

   ```typescript
   const mocks = vi.hoisted(() => ({ readRating: vi.fn().mockResolvedValue({ value: 0.8 }) }));
   vi.mock("../lib/ratings.js", () => ({ readRating: mocks.readRating }));

   beforeEach(() => {
     clearMocksPreservingImplementations();
   });
   ```

2. Never call `vi.resetAllMocks()` in `beforeEach`; it wipes `vi.hoisted()` implementations and
   makes tests order-dependent. Audit with
   `rg "^[[:space:]]*vi\.resetAllMocks\(" packages/rfmedia-cli/src --glob "*.test.ts"`. Allowed
   exceptions: `mockReset()` to drop queued `mockResolvedValueOnce()` chains (with defaults
   re-established in `beforeEach`), and `mockRestore()` / `vi.restoreAllMocks()` for spies on real
   globals.
3. Mock config loading (`getLoadedConfig` returning `null`) so tests never read a real
   `.rfmedia.yaml` or initialize tracking.
4. Set `trackCompleted: false` in copy/verify test options to avoid tracking database writes.
5. Use a temp directory per test and remove it in `afterEach`. For SQLite tests, create the database
   inside the temp directory and `db.close()` before removing it.
6. Any test that exercises the Plex adapter resolver without a token **must** set
   `RFMEDIA_PLEX_AUTH_DIR` to a `tmpdir()` path in `beforeEach`, or it reads the developer's real
   credential store.

## Common Tasks

### Adding a Command

1. Command in `src/commands/<name>.ts`, action in `src/actions/<name>.ts`.
2. Types in `src/types/` (options and results).
3. Register it in `src/cli.ts`.
4. Shell completion is generated from the command tree. Add an entry to `src/lib/completion-hints.ts`
   only for values that come from config or from an enum not declared with `.choices()`.
5. Document it in the `README.md` command overview and add/update its `docs/features/` page.

References: `completion` (simple command) and `plex auth` (subcommand group with a JSON envelope
and typed error taxonomy: `src/commands/plex-auth.ts`, `src/actions/plex-auth.ts`,
`src/actions/plex-auth-envelope.ts`).

### Changing a Config Setting

Config settings are defined once, as zod schemas in `src/lib/config-schema/`. Validation, the types in
`src/types/config.ts`, and the `rfmedia init` template all come from there.

1. Add the field to its section's schema with a JSDoc comment, using the helpers in `primitives.ts` so
   errors name the field path and what was expected.
2. Use `templated(schema, value)` if `rfmedia init` should write the field; `null` lists it without a
   value.
3. Add it to `FULL_CONFIG` in `config-schema.test.ts`, and to `docs/features/configuration.md`.

### Changing the Database Schema

Edit `src/lib/schema.sql` and add a migration in `src/lib/migrations.ts`. The build copies
`schema.sql` into `dist/`.

### Changing the Lidarr Client

The client is generated. Run `npm run codegen:lidarr` rather than editing generated files; see
`docs/features/lidarr-generated-client.md`.

## Feature Reference

Read the matching page before changing a feature. Paths are relative to this package unless they
start with `/`.

| Area                                | Documentation                                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Copy command, plan/apply, hardlinks | `docs/features/copy-command.md`, `docs/features/multiple-source-arguments.doc.md`                             |
| Delete and clean                    | `docs/features/delete-and-clean.md`                                                                           |
| Tracking, resume, range expansion   | `docs/features/tracking-system.md`                                                                            |
| Operation history, undo             | `docs/features/history-command.md`, `docs/features/undo-history-system.md`                                    |
| Verify and auto-fix                 | `docs/features/verify-command.doc.md`, `docs/features/verify-auto-fix.doc.md`                                 |
| Sync                                | `docs/features/sync-command.doc.md`                                                                           |
| Smart filters                       | `docs/features/smart-filters.md`                                                                              |
| Audio conversion                    | `docs/features/audio-conversion.doc.md`                                                                       |
| Ratings                             | `docs/features/half-star-ratings.doc.md`                                                                      |
| Parallel processing                 | `docs/features/parallel-processing.doc.md`                                                                    |
| Graceful interruption               | `docs/features/graceful-interruption.md`                                                                      |
| Conflict resolution                 | `docs/features/conflict-resolution.md`                                                                        |
| Plugins                             | `docs/features/plugins.md`                                                                                    |
| Shell completion                    | `docs/features/shell-completion.doc.md`                                                                       |
| MCP server                          | `docs/features/mcp-server.md`                                                                                 |
| Plex configuration and `plex auth`  | `docs/features/plex-configuration.md`                                                                         |
| Plex adapter, caching, filters      | `docs/features/media-server-adapter.md`, `docs/features/plex-api-caching.md`, `docs/features/plex-filters.md` |
| Plex collections and metadata sync  | `docs/features/plex-collections.md`, `docs/features/plex-metadata-sync.md`                                    |
| Plex playlist export                | `/docs/features/plex-playlist-export.md`                                                                      |
| Smart playlists (M3U)               | `/docs/features/smart-playlists.md`                                                                           |
| Lidarr                              | `docs/features/lidarr-*.md`                                                                                   |
| Reconciliation                      | `docs/features/metadata-reconciliation.md`, `docs/features/plex-lidarr-reconciliation.md`                     |
| Config, `init`, and `paths.yaml`    | `docs/features/configuration.md`, `docs/features/config-validation-caching.md`, `docs/features/paths-yaml.md` |
