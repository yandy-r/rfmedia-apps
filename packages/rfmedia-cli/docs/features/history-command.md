# `rfmedia history` Command Reference

Query operation history stored in the SQLite tracking database with date/mode/status filtering and
duplicate detection.

## Usage

```bash
rfmedia history [options]
```

| Option                       | Description                                                      |
| ---------------------------- | ---------------------------------------------------------------- |
| `--from <date>`              | Start date (ISO format or relative like `"7 days ago"`)          |
| `--to <date>`                | End date (ISO format or relative)                                |
| `--mode <type>`              | Filter by copy mode: `album` or `filter`                         |
| `--status <status>`          | Filter by status: `pending`, `completed`, `failed`, or `partial` |
| `--command <command>`        | Filter by command: `copy`, `sync`, or `delete`                   |
| `-l, --limit <number>`       | Maximum results to display (default: `50`)                       |
| `--show-duplicates`          | Highlight duplicate operations and sources                       |
| `--tracking-database <path>` | Path to SQLite tracking database                                 |

## Date Formats

`--from` and `--to` accept two formats:

1. **ISO format**: `2026-01-15` or `2026-01-15T10:30:00`
2. **Relative format**: `7 days ago`, `2 weeks ago`, `1 month ago`

## Examples

```bash
# View recent operations (default: last 50)
rfmedia history

# View operations from the last week
rfmedia history --from="7 days ago"

# View operations in a date range
rfmedia history --from="2026-01-01" --to="2026-01-15"

# Filter by mode, status, or command
rfmedia history --mode=album
rfmedia history --status=failed
rfmedia history --command=sync

# Combine filters and limit results
rfmedia history --from="30 days ago" --mode=filter --status=completed --limit=10

# Highlight duplicate operations and sources
rfmedia history --show-duplicates

# JSON output for scripting
rfmedia history --json

# Query a custom database path
rfmedia history --tracking-database=/custom/path/tracking.db
```

## Console Output

```text
Operation History

Found 25 operation(s)

┌────┬──────────┬─────────┬────────┬───────────┬──────────┬────────┬──────────┐
│ ID │ Time     │ Command │ Mode   │ Status    │ Progress │ Failed │ Duration │
├────┼──────────┼─────────┼────────┼───────────┼──────────┼────────┼──────────┤
│ 42 │ 10:30 AM │ copy    │ album  │ ✓ done    │    45/45 │      0 │ 12m 34s  │
│ 41 │ yesterday│ copy    │ filter │ ⚠ partial │    38/40 │      2 │  8m 15s  │
│ 40 │ 3d ago   │ sync    │ filter │ ✓ done    │  156/156 │      0 │ 25m 42s  │
└────┴──────────┴─────────┴────────┴───────────┴──────────┴────────┴──────────┘
```

### Duplicate Detection (`--show-duplicates`)

```text
Duplicate Operations (2 groups)

┌──────────────────┬───────┬───────────────┐
│ Options Hash     │ Count │ Operation IDs │
├──────────────────┼───────┼───────────────┤
│ album-001-005    │     3 │ 15, 28, 42    │
│ filter-r80       │     2 │ 22, 35        │
└──────────────────┴───────┴───────────────┘

Duplicate Sources (5 paths)

┌───────────────────────────┬────────────────┐
│ Source Path               │ Times Processed│
├───────────────────────────┼────────────────┤
│ /music/Artist1/Album1      │              3 │
│ /music/Artist2/Album2      │              2 │
│ /music/Artist3/Album3      │              2 │
└───────────────────────────┴────────────────┘
  ... and 2 more
```

`--show-duplicates` surfaces:

1. **Duplicate operations** — runs with identical options hashes (repeated runs, accidental
   re-processing, or tracking issues)
2. **Duplicate sources** — source paths processed across multiple operations (sources appearing in
   multiple input files or overlapping runs)

## JSON Output

```json
{
  "command": "history",
  "result": {
    "entries": [
      {
        "id": 42,
        "createdAt": "2026-01-18T10:30:45.000Z",
        "command": "copy",
        "mode": "album",
        "inputFile": "/home/user/artists.txt",
        "optionsHash": "album-001-010",
        "status": "completed",
        "totalSources": 45,
        "completedCount": 45,
        "failedCount": 0,
        "startedAt": "2026-01-18T10:30:45.000Z",
        "endedAt": "2026-01-18T10:43:19.000Z"
      }
    ],
    "totalCount": 25,
    "duplicates": [
      {
        "optionsHash": "album-001-005",
        "count": 3,
        "operationIds": [15, 28, 42]
      }
    ],
    "duplicateSources": [
      {
        "sourcePath": "/music/Artist1/Album1",
        "operationCount": 3
      }
    ]
  }
}
```

## Exit Codes

- `0`: Query completed successfully
- `1`: Error occurred (database not found, invalid date format, etc.)

## Related Documentation

- [Tracking System](tracking-system.md) - SQLite schema and troubleshooting
- [Undo & History System](undo-history-system.md) - Reversing file operations via `rfmedia undo`
- [Output Formats](../../../../docs/features/output-formats.md) - `--output` formatting options
