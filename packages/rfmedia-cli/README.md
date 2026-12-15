# rfmedia

TypeScript CLI for music library management: numbered album copies, rating- and smart-filter-based
track copying, incremental sync, tiered integrity verification, undo/history, Plex and Lidarr
integration, M3U smart playlists, plugins, and an MCP stdio server.

## Installation

### Prerequisites

- Node.js >= 22.23.4
- `ffmpeg` on `PATH` (only required for audio conversion with `--convert`)

### From Monorepo Root

Install dependencies, build `@rfmedia/common` and `rfmedia-cli`, and link globally:

```bash
npm install
npm run build:rfmedia
npm run link:rfmedia
```

Or run directly from source without building `rfmedia-cli` (after `npm install` and
`npm run build:common`):

```bash
npm run rfmedia -- <command> [options]

# Example
npm run rfmedia -- copy "/music/Artist" /dest --range=001-005 --dry-run
```

> **Note (`--use-op`):** `npm run rfmedia` (and `npm run dev` / `npm start` inside the package)
> invoke `cli.ts`/`dist/cli.js` directly and bypass `bootstrap.ts`, so `--use-op` does not inject
> secrets through those scripts. Use the linked `rfmedia` binary (`./dist/bootstrap.js`) or wrap
> with `scripts/with-secrets.sh -- <command>` when injecting 1Password secrets.

### Inside `packages/rfmedia-cli`

After installing workspace dependencies and building `@rfmedia/common` from the monorepo root
(`npm install && npm run build:common`):

```bash
cd packages/rfmedia-cli
npm run build
./dist/bootstrap.js <command> [options]   # full entrypoint (supports --use-op)
npm start -- <command> [options]          # runs dist/cli.js directly (bypasses --use-op)
```

## Quick Start

```bash
# Generate .rfmedia.yaml in the current directory
rfmedia init

# Album mode: preview and create numbered album copies
rfmedia copy "/music/Artist" /dest --range=001-005 --dry-run
rfmedia copy "/music/Artist" /dest --range=001-005

# Filter mode: copy 4+ star tracks into Artist/liked-songs/
rfmedia copy "/music/Artist" /dest --min-stars=4

# Reviewable plan/apply workflow
rfmedia copy "/music/Artist" /dest --min-stars=4 --plan
rfmedia copy --apply ~/.config/rfmedia/plans/<plan-file>.json --yes

# Incremental sync, verification, and cleanup
rfmedia sync --paths sources.yml --dry-run
rfmedia verify "/music/Artist" /dest --range=001-005
rfmedia clean /dest

# Inspect history or undo the last session
rfmedia history --limit=10
rfmedia undo --list
```

## Commands

Run `rfmedia <command> --help` for flags, or open the linked reference page for full options,
workflows, and examples.

### Library Copy, Sync, Verify, and Cleanup

| Command     | Description                                                                   | Reference                                                                                               |
| ----------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `copy`      | Copy albums (`--range`/`--count`) or filtered tracks, with `--plan`/`--apply` | [Copy Command](docs/features/copy-command.md)                                                           |
| `sync`      | Incrementally sync sources using SQLite inventory and rating diffs            | [Sync Command](docs/features/sync-command.doc.md)                                                       |
| `verify`    | Verify copied artifacts (`--quick`, stored SHA-256, `--deep`, `--fix`)        | [Verify Command](docs/features/verify-command.doc.md), [Auto-Fix](docs/features/verify-auto-fix.doc.md) |
| `delete`    | Remove copied album ranges or filtered outputs                                | [Delete & Clean](docs/features/delete-and-clean.md#rfmedia-delete)                                      |
| `clean`     | Remove empty or sparse album/artist directories with glob protection          | [Delete & Clean](docs/features/delete-and-clean.md#rfmedia-clean)                                       |
| `reconcile` | Three-plane scan & guarded repair across file tags, SQLite, and server        | [Metadata Reconciliation](docs/features/metadata-reconciliation.md)                                     |
| `history`   | Query SQLite operation history with filtering and duplicate detection         | [History Command](docs/features/history-command.md)                                                     |
| `undo`      | List and reverse recent copy/clean history sessions                           | [Undo & History System](docs/features/undo-history-system.md)                                           |

### Smart Filters and Playlists

| Command    | Description                                                     | Reference                                                 |
| ---------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| `filter`   | `list`, `show`, and interactively `create` nested smart filters | [Smart Filters](docs/features/smart-filters.md)           |
| `playlist` | Create, list, update, and manage M3U8 smart playlists           | [Smart Playlists](../../docs/features/smart-playlists.md) |

### Plex and Lidarr Integration

| Command  | Description                                                                                         | Reference                                                                                                                                                                                                                                                                        |
| -------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plex`   | Account JWT `auth`, library `query`, `copy`, `playlist` export/sync, `collection`, `sync` (ratings) | [Plex Configuration](docs/features/plex-configuration.md), [Plex Filters](docs/features/plex-filters.md), [Collections](docs/features/plex-collections.md), [Metadata Sync](docs/features/plex-metadata-sync.md), [Playlist Export](../../docs/features/plex-playlist-export.md) |
| `lidarr` | Discovery, search/lookup, albums, audit, reconcile, policy, ratings sync, plan/apply                | See [Lidarr Reference](#lidarr-reference) below                                                                                                                                                                                                                                  |

### Setup, Plugins, and Server

| Command      | Description                                                       | Reference                                                    |
| ------------ | ----------------------------------------------------------------- | ------------------------------------------------------------ |
| `init`       | Generate or merge `.rfmedia.yaml` / `~/.rfmedia.yaml` templates   | [Configuration](docs/features/configuration.md#rfmedia-init) |
| `plugin`     | `list`, `info`, and `dir` for ESM and external-command copy hooks | [Plugins](docs/features/plugins.md)                          |
| `completion` | Generate or install bash, zsh, or fish shell completions          | [Shell Completion](docs/features/shell-completion.doc.md)    |
| `mcp`        | Run the `rfmedia` MCP server over stdio JSON-RPC                  | [MCP Server](docs/features/mcp-server.md)                    |

## Global Options

Available on all commands:

| Option              | Description                                                   |
| ------------------- | ------------------------------------------------------------- |
| `--debug`           | Enable verbose debug output                                   |
| `--json`            | Output results in JSON format (shorthand for `--output json`) |
| `--output <format>` | Output format: `json`, `yaml`, `csv`, `table`, `text`         |
| `--use-op <file>`   | Use 1Password CLI (`op run`) for secrets injection            |
| `-V, --version`     | Display version number                                        |
| `-h, --help`        | Display help information                                      |

> **Note:** `--dry-run` is **not** a global option. Subcommands that support previewing (such as
> `copy`, `sync`, `playlist create`, `plex copy`/`playlist`/`collection`/`sync`, and `lidarr`
> plan/apply/presets) declare their own `--dry-run`, so place it **after** the subcommand (e.g.,
> `rfmedia copy ... --dry-run`, not `rfmedia --dry-run copy ...`).

## Feature Reference

| Topic                              | Documentation                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Configuration, errors, exit codes  | [Configuration](docs/features/configuration.md), [Config Validation Caching](docs/features/config-validation-caching.md)        |
| Multi-source CLI & `--file` ranges | [Multiple Source Arguments](docs/features/multiple-source-arguments.doc.md)                                                     |
| YAML source manifests (`--paths`)  | [YAML Paths](docs/features/paths-yaml.md)                                                                                       |
| SQLite tracking & troubleshooting  | [Tracking System](docs/features/tracking-system.md), [Content Hashing](docs/features/content-hashing-during-copy-operations.md) |
| Half-star ratings & audio formats  | [Half-Star Ratings](docs/features/half-star-ratings.doc.md)                                                                     |
| Audio conversion (`--convert`)     | [Audio Conversion](docs/features/audio-conversion.doc.md)                                                                       |
| Parallel processing (`--workers`)  | [Parallel Processing](docs/features/parallel-processing.doc.md)                                                                 |
| Conflict resolution                | [Conflict Resolution](docs/features/conflict-resolution.md)                                                                     |
| Graceful interruption (`Ctrl+C`)   | [Graceful Interruption](docs/features/graceful-interruption.md)                                                                 |
| Interactive selection              | [Interactive CLI](../../docs/features/interactive-cli.md)                                                                       |
| File integrity verification        | [File Integrity Verification](../../docs/features/file-integrity-verification.md)                                               |
| Output formats                     | [Output Formats](../../docs/features/output-formats.md)                                                                         |
| Plex adapter & API caching         | [Media Server Adapter](docs/features/media-server-adapter.md), [Plex API Caching](docs/features/plex-api-caching.md)            |
| Performance benchmarks             | [Performance Benchmarks](docs/features/performance-benchmarks.md)                                                               |

### Lidarr Reference

| Topic                                | Documentation                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| Similar-artist discovery (Last.fm)   | [Lidarr Discovery](docs/features/lidarr-discovery.md)                                 |
| Artist & album search/lookup         | [Lidarr Search & Lookup](docs/features/lidarr-search-lookup.md)                       |
| Album listing & filtering            | [Lidarr Albums](docs/features/lidarr-albums.md)                                       |
| Library health audit & CI gate       | [Lidarr Audit](docs/features/lidarr-audit.md)                                         |
| Plex–Lidarr identity reconciliation  | [Plex-Lidarr Reconciliation](docs/features/plex-lidarr-reconciliation.md)             |
| Consumption-driven policy engine     | [Lidarr Consumption Policy](docs/features/lidarr-consumption-policy.md)               |
| Ratings sync (`lidarr sync-ratings`) | [Lidarr Ratings Sync](docs/features/lidarr-ratings-sync.md)                           |
| Quality presets                      | [Lidarr Quality Presets](docs/features/lidarr-quality-presets.md)                     |
| Import validation & track filtering  | [Lidarr Import Validation](docs/features/lidarr-import-validation-track-filtering.md) |
| Sealed mutation plan/apply           | [Lidarr Plan/Apply](docs/features/lidarr-plan-apply.md)                               |
| Execution lanes & concurrency        | [Lidarr Execution Lanes](docs/features/lidarr-execution-lanes.md)                     |
| OpenAPI client code generation       | [Lidarr Generated Client](docs/features/lidarr-generated-client.md)                   |

## Development

Run from `packages/rfmedia-cli`:

```bash
npm run dev -- <command>   # Run src/cli.ts with tsx (bypasses bootstrap.ts / --use-op)
npm run typecheck          # TypeScript check + Lidarr codegen check + Plex architecture guard
npm run build              # Compile TypeScript to dist/ (requires packages/rf-common built)
npm run test:run           # Run Vitest once (npm test = watch mode)
npm run test:coverage      # Run tests with coverage report
npm run clean              # Remove compiled files
```

See [CLAUDE.md](CLAUDE.md) for architecture conventions and
[docs/testing/troubleshooting.md](docs/testing/troubleshooting.md) for test debugging.

## License

MIT
