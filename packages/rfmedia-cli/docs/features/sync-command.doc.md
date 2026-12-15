# Sync Command

Sync copies album or filtered music files from a list of sources and records output
in SQLite for each run.

## Command Line Usage

```bash
# Filter mode
rfmedia sync <destination> --file=<path> --min-rating=<N> [options]

# Album mode
rfmedia sync <destination> --file=<path> --range=<START-END> [options]

# YAML-defined sources and destination
rfmedia sync --paths=<yaml-file> [options]
```

### Required Selection

Use `--file` or `--paths` to select sources, then choose filter mode with `--min-stars` or
`--min-rating`, or album mode with `--range`. YAML source definitions can provide the mode and its
options.

| Option                   | Description                                                                     |
| ------------------------ | ------------------------------------------------------------------------------- |
| `--file <path>`          | File containing source paths to sync (mutually exclusive with `--paths`)        |
| `--paths <path>`         | Read destination, sources, and options from YAML file (mutually exclusive)      |
| `--source-idx <indices>` | Select sources by 1-based index (e.g., `"1,3"` or `"2-5"`) - requires `--paths` |
| `--source-name <names>`  | Unified search matching groups, artist, or basename - requires `--paths`        |
| `--artist <names>`       | Select sources by artist (case-insensitive) - requires `--paths`                |
| `--group <names>`        | Select sources by group (case-insensitive) - requires `--paths`                 |

### Filter Options

| Option                   | Description                                   |
| ------------------------ | --------------------------------------------- |
| `--min-stars <N>`        | Minimum star rating for track inclusion       |
| `--min-rating <N>`       | Minimum rating on the 0-100 scale             |
| `--output-folder <name>` | Output folder name                            |
| `--preserve-structure`   | Keep album subfolders in output               |
| `--album-mode`           | Preserve album folders with only liked tracks |

### Sync Options

| Option                   | Description                                              |
| ------------------------ | -------------------------------------------------------- |
| `--reset-inventory`      | Start a fresh operation; pair with `--force` to rebuild  |
| `--delete-downgraded`    | Delete files that fall below the threshold (default)     |
| `--no-delete-downgraded` | Keep downgraded destination files                        |
| `--force`                | Re-copy files even when inventory reports them unchanged |

### Common Options

| Option                   | Description                                           |
| ------------------------ | ----------------------------------------------------- |
| `--hardlink`             | Use hardlinks instead of byte copies                  |
| `-c, --convert <format>` | Convert audio to `alac`, `mp3`, `aac`, or `opus`      |
| `-w, --workers <N>`      | Number of parallel workers                            |
| `--progress`             | Show a progress bar                                   |
| `--dry-run`              | Preview changes without writing                       |
| `--plex-scan`            | Trigger a Plex library scan after a successful change |

## Examples

```bash
# Initial database inventory from copy
rfmedia copy --file=paths.txt /dest --min-rating=50

# Apply only subsequent changes
rfmedia sync /dest --file=paths.txt --min-rating=50

# Preview changes and deletions
rfmedia sync /dest --file=paths.txt --min-rating=50 --dry-run

# Rebuild this operation's inventory over existing destinations
rfmedia sync /dest --file=paths.txt --min-rating=50 --reset-inventory --force

# Keep files whose ratings were downgraded
rfmedia sync /dest --file=paths.txt --min-rating=50 --no-delete-downgraded

# Album range with final-output conversion
rfmedia sync /dest --file=paths.txt --range=001-005 --convert=mp3

# Using YAML-based paths (destination comes from YAML)
rfmedia sync --paths paths.yml
rfmedia sync --paths paths.yml --source-idx 1-5
rfmedia sync --paths paths.yml --group pop-divas
rfmedia sync --paths paths.yml --artist britney
rfmedia sync --paths paths.yml --dry-run
```

## Inventory and Operation Identity

Sync records inventory in SQLite under an operation identified by the input (`--file` path, or
`yaml-paths` for `--paths`), the mode, and a scope: the resolved destination, the full mode (filter
criteria and output layout such as `--output-folder`, `--preserve-structure`, `--album-mode`, and the
range), and the conversion format. The operation's `options_hash` is the readable options hash
suffixed with a digest of that scope, for example `album-001-010@scope-3f9c2a1b7d4e5f60`.

A run reuses the most recent operation with the same identity, so its inventory carries over. A
different destination or option set gets its own operation and never sees another's inventory.
`--reset-inventory` skips the lookup and starts a new, empty operation. `--force` keeps the reused
operation but classifies every file as new, so existing destinations are re-copied and their
inventory rows refreshed.

`--reset-inventory` on its own does not rebuild inventory for files that are already at the
destination. Those files have no inventory row, so sync classifies them as new, finds the
destination present, and skips them without writing a row. Every later run reports them as new
again. To rebuild the inventory, pass `--force` with `--reset-inventory`; sync then re-copies each
file and records its row.

Each source file has one inventory row per operation, keyed by:

```text
(operation_id, source_path, relative_path)
```

For a range that creates multiple destinations, sync retains its existing one-row-per-source-file
model and records the destination represented by that row. Content fingerprinting does not create a
row for every ranged artifact.

The row contains source snapshot data (`mtime`, `size`, rating and available media metadata), the
represented `dest_path`, the write timestamp, and `content_hash`.

## Content Fingerprints

For a successful database-inventoried sync write, `content_hash` is a lowercase SHA-256 fingerprint
of the final destination bytes.

| Write method | Fingerprint semantics                                                         |
| ------------ | ----------------------------------------------------------------------------- |
| Copy         | Digest from the completed destination copy pipeline                           |
| Conversion   | Hash calculated after conversion, over the converted destination              |
| Hardlink     | Snapshot hash calculated after link creation over the shared inode's contents |

A hardlink fingerprint is not a permanent guarantee: modifying any path to the same inode changes
the bytes without automatically updating historical inventory.

The stored value is a write-time fingerprint, not a destination read-back check. The copy command's
`--verify` behavior is a separate integrity operation; sync does not silently turn inventory hashes
into read-time verification or deduplication.

## Processing and Failure Ordering

For each file that needs to be synchronized:

```text
copy, link, or convert destination
  -> finalize SHA-256
  -> persist inventory row
  -> allow successful completion tracking
```

If the write, conversion, hash, or inventory write fails, the file is reported as failed and no new
successful completion may be recorded for it with an unknown hash. Other files continue according to
the existing sync failure aggregation behavior.

## Change Detection

Sync compares each source file with the reused operation's inventory: unchanged files are skipped,
and new or updated files go through the write lifecycle. A file with no inventory row whose
destination already exists is skipped rather than overwritten, and no inventory row is written
for it (for example, after `--reset-inventory`). Use `--force` when existing destinations should be
overwritten and their inventory rebuilt.

## Dry-Run Behavior

`--dry-run` computes and displays the proposed diff without executing the write lifecycle. It does
not:

- copy, link, convert, or delete files;
- read destination bytes to compute fingerprints;
- create or migrate the tracking database;
- create an operation or write SQLite inventory;
- record completion.

When a tracking database already exists at the current schema version, dry-run opens it read-only
and loads the matching operation's inventory, so the preview classifies files the same way the real
run would. Without one, the preview runs with empty inventory.

The summary is still displayed, and a Plex scan is not triggered.

## Output and Errors

Sync output ends with counts for new, updated, unchanged, deleted, and failed files. Routine output
does not print full content hashes:

```text
Scanning 5 sources for changes...

/music/Artist1
  New files: 3
  Rating changes: 1
  Unchanged: 45
  Rating downgrades (to delete): 2

=== Sync Summary ===
Sources scanned: 5
New files copied: 8
Updated files copied: 2
Downgraded files deleted: 2
Unchanged files: 156
```

Missing sources and individual file failures are collected and reported while other sources continue.
An inventory-persistence failure is a file failure, not a warning that can be followed by successful
completion.

## Plex Integration

With `--plex-scan`, sync requests a path-based Plex scan only when at least one destination changed,
the run is not a dry-run, and Plex configuration is available. Plex scanning is a notification step;
it does not make Plex query copy or playlist operations producers of general sync inventory rows.

## Implementation Files

| File                     | Purpose                                              |
| ------------------------ | ---------------------------------------------------- |
| `src/commands/sync.ts`   | Command definition and option parsing                |
| `src/actions/sync.ts`    | Diff orchestration, artifact writes, and persistence |
| `src/lib/inventory.ts`   | SQLite inventory routing and diff calculation        |
| `src/lib/integrity.ts`   | Final-file SHA-256 calculation                       |
| `src/types/inventory.ts` | Portable inventory types                             |

## Related Documentation

- [Tracking System](tracking-system.md)
- [Audio Conversion](audio-conversion.doc.md)
- [Parallel Processing](parallel-processing.doc.md)
