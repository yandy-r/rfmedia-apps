# `rfmedia delete` and `rfmedia clean`

Reference for removing previously copied music artifacts (`rfmedia delete`) and pruning empty or
sparse album/artist directories (`rfmedia clean`).

## `rfmedia delete`

Delete previously copied albums or filtered tracks from the destination. Mirrors `copy` modes:
album-mode deletes (numbered album folders) and filter-mode deletes (`liked-songs` or album-mode
filtered copies).

```bash
rfmedia delete <source> <destination> --range=<START-END> [options]
rfmedia delete <source> <destination> --min-stars=<N> [options]
rfmedia delete --paths=<yaml-file> [options]
```

### Delete Options

| Option                    | Description                                                              |
| ------------------------- | ------------------------------------------------------------------------ |
| `-r, --range <START-END>` | Range of suffixes to delete (e.g., `008-010`)                            |
| `--count <N>`             | Number of copies to delete (highest suffixes first)                      |
| `--album-only`            | Treat source as single album (not artist folder)                         |
| `--file <path>`           | Read source paths from file                                              |
| `--paths <path>`          | Read destination, sources, and options from YAML file                    |
| `--min-stars <N>`         | Delete filter-mode copies created with this star rating                  |
| `--min-rating <N>`        | Delete filter-mode copies created with this rating                       |
| `--output-folder <name>`  | Output folder name used for filtered tracks (default: `liked-songs`)     |
| `--album-mode`            | Match album-mode filtered copies (`Album-001`, `Album-002`)              |
| `--trash`                 | Move to trash instead of permanent delete                                |
| `--keep-tracking`         | Keep tracking entries (prevents re-copy to same paths)                   |
| `--filter <name>`         | Match copies created with named smart filter                             |
| `--source-idx <indices>`  | Select sources by index (1-based, requires `--paths`)                    |
| `--source-name <names>`   | Unified search: matches groups, artist, or basename (requires `--paths`) |
| `--artist <names>`        | Select sources by artist (case-insensitive, requires `--paths`)          |
| `--group <names>`         | Select sources by group (case-insensitive, requires `--paths`)           |
| `-i, --interactive`       | Interactively select which copies to delete (requires TTY)               |
| `-y, --yes`               | Skip confirmation prompt                                                 |

### Delete Examples

```bash
# Delete a specific suffix range
rfmedia delete "/music/Artist" /dest --range=008-010

# Delete the 3 highest suffixes
rfmedia delete "/music/Artist" /dest --count=3

# Delete filtered copies created with a rating threshold
rfmedia delete "/music/Artist" /dest --min-stars=4

# Interactive delete from YAML sources
rfmedia delete --paths=sources.yml --source-name "divas" --interactive
```

### Interactive Delete Notes

- Requires a TTY terminal (will not run in CI or with piped input)
- Cannot be combined with `--json` output
- Shows existing suffixed copies in the destination grouped by artist
- Interactive selection overrides `--range` and selects which suffixed folders to remove
- **Warning (flat filter mode):** If both an unsuffixed folder (e.g., `liked-songs`) and suffixed
  folders (e.g., `liked-songs-001`) exist, selecting only a suffixed folder without `--range` or
  `--count` also deletes the unsuffixed folder (even though the selector does not list it and
  confirmation shows only the artist). Passing `--count` prevents that unsuffixed deletion, so
  selection does not completely override `--count`.

## `rfmedia clean`

Delete empty album folders and cascade removal to empty parent artist folders.

```bash
rfmedia clean <directory> [options]
```

### Clean Options

| Option                 | Description                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `--force`              | Skip confirmation prompt                                                                         |
| `--min-files <N>`      | Delete albums with fewer than N audio files                                                      |
| `--older-than <days>`  | Only delete albums not modified in the past N days                                               |
| `--depth <number>`     | Maximum directory depth to scan. Default: `2` (`Artist/Album`). Use `0` for unlimited recursion. |
| `--exclude <patterns>` | Glob patterns to exclude from deletion (comma-separated)                                         |
| `--protect <file>`     | File containing glob patterns to never delete                                                    |
| `--trash`              | Move to trash instead of permanent delete                                                        |

### Pattern Matching

`--exclude` and `--protect` support glob patterns:

- `*` - Match any characters except `/`
- `**` - Match any characters including `/`
- `?` - Match single character
- `[abc]` - Match character class

Patterns are matched against:

1. Relative path from the music directory (e.g., `Artist Name/Album Name`)
2. Album name only (e.g., `Album Name`)

Protection file format:

```text
# Comments start with #
**/Holiday*
**/*Christmas*
Various Artists/**
**/*- Deluxe Edition
```

### Clean Examples

```bash
# Clean empty folders with confirmation
rfmedia clean /music

# Skip confirmation prompt
rfmedia clean /music --force

# Delete albums with fewer than 3 audio files
rfmedia clean /music --min-files=3

# Exclude specific patterns (glob supported)
rfmedia clean /music --exclude="*Holiday*,*Greatest*"

# Protect albums using patterns from a file
rfmedia clean /music --protect=/path/to/protect.txt

# Combine exclude and protect options
rfmedia clean /music --exclude="Various*" --protect=/path/to/protect.txt

# Move to trash instead of permanent delete
rfmedia clean /music --trash

# Protect albums modified in the last 30 days
rfmedia clean /music --older-than=30

# Scan 3 levels deep (Genre/Artist/Album)
rfmedia clean /music --depth 3

# Scan unlimited depth
rfmedia clean /music --depth 0
```

### Clean JSON Output

```json
{
  "command": "clean",
  "directory": "/music",
  "result": {
    "albumsDeleted": 15,
    "artistsDeleted": 3,
    "errors": []
  }
}
```

## Related Documentation

- [Copy Command Reference](copy-command.md) - Album and filter copy modes
- [Interactive CLI](../../../../docs/features/interactive-cli.md) - Interactive delete selectors
- [Configuration Reference](configuration.md) - `clean.*` defaults in `.rfmedia.yaml`
- [Undo & History System](undo-history-system.md) - Reversing destructive operations
