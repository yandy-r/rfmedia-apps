# `rfmedia copy` Command Reference

`rfmedia copy` copies music albums or filters tracks by rating and metadata. It operates in two
mutually exclusive modes — **Album Mode** and **Filter Mode** — and supports reviewable
**Plan / Apply** manifests, hardlinks, disk space checks, parallel workers, audio conversion, and
interactive selection.

## Album Mode vs Filter Mode

### Album Mode (`--range` / `--count`)

- Copies entire album directories with all their contents (including non-audio files such as artwork)
- Creates numbered copies: `Album-001`, `Album-002`, etc.
- Useful for creating multiple numbered copies of an album

### Filter Mode (`--min-stars` / `--min-rating` / `--filter`)

- Extracts individual audio tracks matching a rating threshold, metadata filters, or a named smart
  filter
- Creates a single output folder per artist (default: `liked-songs`)
- Only copies audio files matching the criteria
- When using `--range` in filter mode, suffixes are applied to individual track filenames (or to
  numbered album folders when combined with `--album-mode`)

## Album Mode

Copies entire albums with numbered suffixes. Requires `--range` or `--count` (mutually exclusive).

```bash
rfmedia copy <source> <destination> --range=<START-END> [options]
rfmedia copy <source> <destination> --count=<N> [options]
```

### Album Mode Options

| Option                    | Description                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `-r, --range <START-END>` | Range of suffixes to create (e.g., `001-010`)                                          |
| `--count <N>`             | Number of copies to create (auto-detects next range)                                   |
| `--album-only`            | Treat source as single album (not artist folder)                                       |
| `--hardlink`              | Use hardlinks instead of file copies                                                   |
| `--force`                 | Overwrite existing copies even if complete                                             |
| `--file <path>`           | Read source paths from file                                                            |
| `--paths <path>`          | Read destination, sources, and options from YAML file                                  |
| `--source-idx <indices>`  | Select sources by index (1-based, e.g., `"1,3"` or `"2-5"`) - requires `--paths`       |
| `--source-name <names>`   | Unified search: matches groups, artist, or basename - requires `--paths`               |
| `--artist <names>`        | Select sources by artist (case-insensitive) - requires `--paths`                       |
| `--group <names>`         | Select sources by group (case-insensitive) - requires `--paths`                        |
| `-i, --interactive`       | Interactively select sources and albums/tracks (requires TTY)                          |
| `-c, --convert <format>`  | Convert audio to format: `alac`, `mp3`, `aac`, `opus`                                  |
| `-w, --workers <N>`       | Number of parallel workers (default: half of CPU cores)                                |
| `--plex-scan`             | Trigger Plex library scan after copy                                                   |
| `--no-plex-scan`          | Disable Plex library scan                                                              |
| `--plex-url <url>`        | Plex server URL (e.g., `http://localhost:32400`)                                       |
| `--plex-token <token>`    | Plex authentication token                                                              |
| `--plex-library <name>`   | Plex library name to scan (e.g., `Music`)                                              |
| `--require-space`         | Abort if insufficient disk space                                                       |
| `--no-require-space`      | Skip disk space check                                                                  |
| `--dry-run`               | Preview actions without copying (must follow `copy`)                                   |
| `-v, --verbose`           | Show file-level details in dry-run preview                                             |
| `--plan`                  | Write a reviewable plan manifest instead of copying (see [Plan / Apply](#plan--apply)) |
| `--plan-output <path>`    | Custom output path for the plan manifest (with `--plan`)                               |
| `--apply <planPath>`      | Execute a previously saved plan manifest                                               |
| `-y, --yes`               | Skip the apply confirmation prompt (with `--apply`)                                    |
| `--force-stale`           | Apply despite overridable staleness errors (with `--apply`)                            |

### Album Mode Examples

```bash
# Create Album-001 through Album-005 (skips any that exist)
rfmedia copy "/music/Artist" /dest --range=001-005

# Add copies 006-010 to existing set
rfmedia copy "/music/Artist" /dest --range=006-010

# Recreate specific range even if they exist
rfmedia copy "/music/Artist" /dest --range=001-003 --force

# Copy a single album (not an artist folder)
rfmedia copy "/music/Artist/Album" /dest --range=001-003 --album-only

# Use hardlinks to save disk space
rfmedia copy "/music/Artist" /dest --range=001-010 --hardlink

# Preview what would happen (table by default; add --verbose for file-level details)
rfmedia copy "/music/Artist" /dest --range=001-005 --dry-run

# Process multiple artists from a file
rfmedia copy --file=artists.txt /dest --range=001-005

# Interactive selection
rfmedia copy --paths=sources.yml --interactive --min-stars=3
```

Dry-run output uses table formatting by default; pass `--verbose` to append file-level details
after the summary table.

## Filter Mode

Copies individual tracks meeting a rating threshold, metadata filters, or a named smart filter.

```bash
rfmedia copy <source> <destination> --min-stars=<N> [options]
rfmedia copy <source> <destination> --min-rating=<N> [options]
rfmedia copy <source> <destination> --filter=<name> [options]
```

### Filter Mode Options

| Option                    | Description                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `--min-stars <1.0-5.0>`   | Minimum star rating (1.0-5.0, supports half-stars like 3.5)                            |
| `--min-rating <0-100>`    | Minimum rating on 0-100 scale                                                          |
| `--filter <name>`         | Apply a named smart filter from config (see [Smart Filters](smart-filters.md))         |
| `-r, --range <START-END>` | Range of suffixes to create (e.g., `001-010`) for track names                          |
| `--count <N>`             | Number of copies to create (auto-detects next range)                                   |
| `--output-folder <name>`  | Folder name for filtered tracks (default: `liked-songs`)                               |
| `--preserve-structure`    | Keep album subfolders in output                                                        |
| `--album-mode`            | Preserve album folders containing only matching tracks                                 |
| `--hardlink`              | Use hardlinks instead of file copies                                                   |
| `--force`                 | Overwrite existing files                                                               |
| `--file <path>`           | Read source paths from file                                                            |
| `--paths <path>`          | Read destination, sources, and options from YAML file                                  |
| `--source-idx <indices>`  | Select sources by index (1-based, e.g., `"1,3"` or `"2-5"`) - requires `--paths`       |
| `--source-name <names>`   | Unified search: matches groups, artist, or basename - requires `--paths`               |
| `--artist <names>`        | Select sources by artist (case-insensitive) - requires `--paths`                       |
| `--group <names>`         | Select sources by group (case-insensitive) - requires `--paths`                        |
| `-c, --convert <format>`  | Convert audio to format: `alac`, `mp3`, `aac`, `opus`                                  |
| `-w, --workers <N>`       | Number of parallel workers (default: half of CPU cores)                                |
| `--plex-scan`             | Trigger Plex library scan after copy                                                   |
| `--no-plex-scan`          | Disable Plex library scan                                                              |
| `--plex-url <url>`        | Plex server URL (e.g., `http://localhost:32400`)                                       |
| `--plex-token <token>`    | Plex authentication token                                                              |
| `--plex-library <name>`   | Plex library name to scan (e.g., `Music`)                                              |
| `--require-space`         | Abort if insufficient disk space                                                       |
| `--no-require-space`      | Skip disk space check                                                                  |
| `--plan`                  | Write a reviewable plan manifest instead of copying (see [Plan / Apply](#plan--apply)) |
| `--plan-output <path>`    | Custom output path for the plan manifest (with `--plan`)                               |
| `--apply <planPath>`      | Execute a previously saved plan manifest                                               |
| `-y, --yes`               | Skip the apply confirmation prompt (with `--apply`)                                    |
| `--force-stale`           | Apply despite overridable staleness errors (with `--apply`)                            |

### Metadata Filtering Options

Refine filtered collections beyond ratings using audio metadata:

| Option                   | Description                                                   |
| ------------------------ | ------------------------------------------------------------- |
| `--min-duration <MM:SS>` | Minimum track duration (e.g., `1:30` for 1 minute 30 seconds) |
| `--max-duration <MM:SS>` | Maximum track duration (e.g., `10:00` for 10 minutes)         |
| `--min-bitrate <kbps>`   | Minimum bitrate in kbps (e.g., `320`)                         |
| `--codec <format>`       | Required codec, case-insensitive (e.g., `FLAC`, `MP3`)        |
| `--min-plays <N>`        | Minimum play count from POPM counter (MP3 only)               |

### Filter Mode Examples

```bash
# Copy only 4+ star tracks into Artist/liked-songs/
rfmedia copy "/music/Artist" /dest --min-stars=4

# Copy tracks rated 3.5+ stars (supports half-stars)
rfmedia copy "/music/Artist" /dest --min-stars=3.5

# Copy tracks rated 80+ (on 0-100 scale) with custom folder
rfmedia copy "/music/Artist" /dest --min-rating=80 --output-folder=favorites

# Keep album structure: Artist/liked-songs/Album1/track.flac
rfmedia copy "/music/Artist" /dest --min-stars=3 --preserve-structure

# Filter mode with auto-range count
rfmedia copy "/music/Artist" /dest --min-stars=4 --count=3

# Process multiple artists from file
rfmedia copy --file=artists.txt /dest --min-stars=4

# Skip tracks under 1 minute or over 10 minutes
rfmedia copy /music /dest --min-rating=50 --min-duration=1:00
rfmedia copy /music /dest --min-rating=50 --max-duration=10:00

# High-quality 320kbps+ or lossless FLAC only
rfmedia copy /music /dest --min-rating=50 --min-bitrate=320
rfmedia copy /music /dest --min-rating=50 --codec=FLAC

# Combined: full songs (2-8 min, 256kbps+)
rfmedia copy /music /dest --min-rating=80 --min-duration=2:00 --max-duration=8:00 --min-bitrate=256

# Only tracks played at least 5 times (MP3 with POPM counter)
rfmedia copy /music /dest --min-rating=50 --min-plays=5
```

### Filter Mode Output Structure

Default (flat) — tracks with duplicate filenames receive numeric suffixes:

```text
Artist/
└── liked-songs/
    ├── My Song.flac           # First occurrence
    ├── My Song-002.flac       # Same song from different album
    ├── Another Track.mp3
    └── Third Song.m4a
```

With `--preserve-structure` — preserves album context:

```text
Artist/
└── liked-songs/
    ├── Original Album/
    │   └── My Song.flac
    └── Greatest Hits/
        └── My Song.flac       # Same song, different source album
```

## Plan / Apply

Generate a reviewable plan manifest from a dry-run preview, inspect it, then execute the reviewed
options. Works in both album mode (`--range`/`--count`) and filter mode
(`--min-stars`/`--min-rating`). `--plan` cannot be combined with filter-mode `--album-mode` or with
`--interactive` — plans freeze a fixed set of operations, whereas those paths require execution-time
decisions.

| Option                 | Description                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `--plan`               | Write a plan manifest from the dry-run preview; nothing is copied                        |
| `--plan-output <path>` | Custom output path for the plan manifest (default: managed plans directory)              |
| `--apply <planPath>`   | Execute a previously saved plan manifest                                                 |
| `--dry-run`            | With `--apply`: check mode — validate the plan and run staleness checks, execute nothing |
| `-y, --yes`            | Skip the apply confirmation prompt (required for non-interactive apply)                  |
| `--force-stale`        | Apply despite overridable staleness errors (never overrides corruption)                  |

```bash
# 1. Generate a plan (runs the normal dry-run preview and saves a manifest)
rfmedia copy "/music/Artist" /dest --min-stars=4 --plan

# Custom output location instead of the managed plans directory
rfmedia copy "/music/Artist" /dest --range=001-005 --plan --plan-output=./album.plan.json

# 2. Check a plan without executing (exit 0 = valid and fresh, exit 1 = stale or invalid)
rfmedia copy --apply ~/.config/rfmedia/plans/plan-20260719T120000-abcd1234.json --dry-run

# 3. Apply the plan (prompts for confirmation on a TTY; use --yes for scripts)
rfmedia copy --apply ~/.config/rfmedia/plans/plan-20260719T120000-abcd1234.json --yes

# Apply after reviewing and accepting world-drift errors
rfmedia copy --apply ./album.plan.json --yes --force-stale
```

Managed plans are written to `~/.config/rfmedia/plans/` (newest 50 kept; explicit `--plan-output`
paths are never pruned). Set `RFMEDIA_PLAN_DIR` to relocate both managed plans and the audit ledger.

### Staleness Checks at Apply Time

Every apply re-checks the filesystem against fingerprints captured at plan time. Errors block the
apply unless `--force-stale` is passed; warnings are printed and apply proceeds.

| Finding             | Severity | Meaning                                                                                | `--force-stale` |
| ------------------- | -------- | -------------------------------------------------------------------------------------- | --------------- |
| `source-missing`    | error    | A fingerprinted source directory no longer exists                                      | overrides       |
| `source-drift`      | error    | Source file count, total bytes, or newest mtime changed since planning                 | overrides       |
| `entry-drift`       | error    | A reviewed track changed size/mtime or went missing (filter plans)                     | overrides       |
| `plan-age`          | warning  | Plan is older than 24 hours                                                            | n/a             |
| `host-mismatch`     | warning  | Plan was created on a different host                                                   | n/a             |
| `cli-version`       | warning  | Plan was created by a different `rfmedia` version                                      | n/a             |
| `dest-drift`        | warning  | Destination state no longer matches the reviewed operations                            | n/a             |
| `filter-resolution` | warning  | Frozen sources reference named filters that resolve from the current config            | n/a             |
| `review-truncated`  | warning  | Review entries were capped at plan time; per-entry checks degrade to source-dir checks | n/a             |

Hard failures — checksum mismatch, malformed/oversized/symlinked plan files, schema validation
errors, unsupported plan versions — are never overridable. Regenerate the plan.

- **Advisory review section:** A plan's `review` entries snapshot the dry-run preview at plan time.
  Apply replays the frozen options, not the entry list: per-file create/skip/overwrite decisions are
  recomputed against the current filesystem.
- **Conflict strategy freezing:** `--conflict-strategy` is frozen into a plan only when explicitly
  passed at plan time. When unset, apply replays non-interactive semantics (conflicts degrade to
  skip). A plan frozen with `ask` prompts per conflict on a TTY and refuses to run
  non-interactively; regenerate with an explicit strategy (such as `skip` or `overwrite`) for
  scripted applies.
- **`--dry-run` placement:** `--dry-run` is declared on `copy` itself, not as a global
  pre-subcommand flag — always place `--dry-run` after `copy`.

### Audit Ledger

Apply outcomes are appended to `~/.config/rfmedia/plans/audit.jsonl` with plan ID, checksum, host,
status, override codes, and result counts.

- **Recorded:** stale aborts, user declines at the confirmation prompt, and every execution outcome
  (`completed`, `partial`, `failed`, including mid-execution crashes).
- **Not recorded:** corrupt-artifact failures (checksum/validation errors exit before the ledger),
  pre-flight gating failures (non-interactive apply without `--yes`, frozen `ask` conflict
  strategy, missing `ffmpeg`), and check mode (`--dry-run`).

```bash
# All apply records for one plan
jq -r 'select(.planId=="<plan-id>")' ~/.config/rfmedia/plans/audit.jsonl

# Compact apply history: when, status, files created
jq -r '[.appliedAt,.status,.counts.created]|@tsv' ~/.config/rfmedia/plans/audit.jsonl
```

## Hardlink Considerations

When using `--hardlink`, `rfmedia` creates hardlinks instead of copying file bytes.

### Benefits

- **Disk space**: Hardlinked files share the same disk blocks
- **Speed**: Nearly instantaneous compared to copying
- **Data integrity**: Changes to one hardlinked file affect all links

For database-inventoried album/filter copy and sync writes, `rfmedia` hashes the destination after
the hardlink is created. The stored SHA-256 is a write-time snapshot of the shared inode, not a
promise that later changes through another link will be detected automatically.

### Requirements

- Source and destination must be on the same filesystem
- The filesystem must support hardlinks

### Plex Media Server Caveat

Plex Media Server identifies files by inode number, and hardlinked copies share the same inode:

- Multiple hardlinked copies of the same album may appear as a single entry in Plex
- This is expected behavior, not a bug
- If Plex must see them as separate albums, use regular copies instead of `--hardlink`

## Disk Space Checking

Before starting a copy operation, `rfmedia` checks available disk space at the destination.

| Mode                 | Behavior                                    |
| -------------------- | ------------------------------------------- |
| Default (no flag)    | Warn if insufficient space, continue anyway |
| `--require-space`    | Abort with error if insufficient space      |
| `--no-require-space` | Skip disk space check entirely              |

Configure defaults in `.rfmedia.yaml`:

```yaml
copy:
  diskSpaceMargin: 5 # Safety margin percentage (0-50)
  requireDiskSpace: false # Abort when insufficient if true; warn if false
```

Special cases:

- **Hardlink mode (`--hardlink`)**: Disk space check is skipped
- **Dry-run mode (`--dry-run`)**: Disk space is not checked
- **Audio conversion (`--convert`)**: Required size is estimated using typical compression ratios
  for the target format

Example warning output:

```text
[WARN] Insufficient disk space on /dev/sda1
  Available: 5.2 GB
  Required:  12.8 GB (including 5% margin)
  Deficit:   7.6 GB
[WARN] Continuing anyway... (use --require-space to abort)
```

## JSON Output

Album mode (`--json`):

```json
{
  "command": "copy",
  "mode": "album",
  "source": "/music/Artist",
  "destination": "/dest",
  "result": {
    "created": 5,
    "skipped": 2,
    "failed": []
  }
}
```

Filter mode adds a `filtered` count for tracks below the threshold:

```json
{
  "command": "copy",
  "mode": "filter",
  "source": "/music/Artist",
  "destination": "/dest",
  "result": {
    "created": 42,
    "skipped": 3,
    "filtered": 128,
    "failed": []
  }
}
```

## Related Documentation

- [Multiple Source Arguments & File Input](multiple-source-arguments.doc.md) - `--count`, multi-source CLI syntax, and `--file` per-path range/count
- [YAML Paths Configuration](paths-yaml.md) - `--paths`, groups, and source selection flags
- [Smart Filters](smart-filters.md) - Nested boolean logic filters (`--filter`)
- [Half-Star Ratings & Format Compatibility](half-star-ratings.doc.md) - Rating scales and audio formats
- [Audio Conversion](audio-conversion.doc.md) - `--convert` with `ffmpeg`
- [Parallel Processing](parallel-processing.doc.md) - `--workers` tuning
- [Conflict Resolution](conflict-resolution.md) - `--conflict-strategy` policies
- [Tracking System](tracking-system.md) - SQLite resume, granular tracking, and inventory hashes
- [Interactive CLI](../../../../docs/features/interactive-cli.md) - `--interactive` workflows
- [Plex Configuration](plex-configuration.md) - `--plex-scan` and path-to-library mappings
