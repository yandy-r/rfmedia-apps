# Interactive CLI Workflows

Both `rfapps` and `rfmedia` provide terminal-based multi-select menus for choosing services,
sources, albums, tracks, or delete candidates interactively.

## Prerequisites

- Interactive mode requires a TTY terminal.
- Interactive mode cannot be used with `--json` output (or non-interactive `--yes` in `rfapps`).

## Interactive Service Selection (`rfapps`)

When running `rfapps` commands without service targeting flags (`-s`, `--services`, `-g`, or
`--tag`) in a terminal environment, an interactive multi-select menu appears so you can visually
select which services to operate on.

### Menu Features

- **Status indicators**: Services show their current state:
  - `✓` (green) - Running and healthy
  - `!` (yellow) - Running but unhealthy
  - `-` (dim) - Stopped/exited
  - `○` (dim) - Created but never started
- **Type-ahead filtering**: Start typing to filter the service list
- **Multi-select**: Use Spacebar to toggle service selection
- **Confirm**: Press Enter to confirm selection
- **Cancel**: Press Escape or Ctrl+C to cancel

### When Interactive Selection Triggers

The interactive menu appears when **all** of the following are true:

- Running in a TTY environment (terminal)
- No service targeting flags provided (`-s`, `--services`, `-g`, `--tag`)
- `--yes` flag is not set
- `--json` flag is not set

### Bypassing Interactive Selection

| Method              | Description                                |
| ------------------- | ------------------------------------------ |
| `-s <service>`      | Target a specific service                  |
| `--services <list>` | Target multiple services (comma-separated) |
| `-g <group>`        | Target a service group                     |
| `--tag <pattern>`   | Target services matching a tag pattern     |
| `--yes`             | Auto-confirm, operates on all services     |
| `--json`            | JSON output mode, operates on all services |
| Non-TTY environment | Pipes/scripts default to all services      |

### `rfapps` Examples

```bash
# Interactive selection - shows menu to pick services
rfapps deploy
rfapps rebuild

# Skips interactive - targets explicit services or group
rfapps deploy -s traefik
rfapps deploy --services plex,sonarr,radarr
rfapps deploy -g media-stack
rfapps deploy --tag "media/streaming"

# Skips interactive - operates on all services without prompts
rfapps deploy --yes
rfapps deploy --json
```

## Interactive Selection (`rfmedia`)

Enable interactive mode on `rfmedia copy` or `rfmedia delete` with `-i` / `--interactive`.

### Copy

```bash
# Interactive album mode: select sources and albums
rfmedia copy --paths=sources.yml --interactive

# Interactive filter mode: select sources, then albums or tracks
rfmedia copy --paths=sources.yml --min-stars=4 --interactive

# Interactive with multiple positional sources
rfmedia copy /music/Artist1 /music/Artist2 /dest --range=001-003 --interactive
```

Interactive copy behavior:

- Select sources (skipped automatically when only one source is given), then optionally refine
  albums (album mode) or albums/tracks (filter mode).
- Filter items with type-ahead search; press Spacebar to toggle selections and Enter to confirm.
- In album/track refinement, each album displays its track count, rated count, and average rating.
- Skipping refinement includes all items from the selected sources.
- Track selection uses album grouping for clarity.
- Filter input only accepts filename-safe characters.

### Delete

```bash
rfmedia delete --paths=sources.yml --interactive
```

Interactive delete behavior:

- Groups suffixed copies by artist and displays their suffixes.
- Filters by artist or suffix in the selector.
- Interactive selection overrides `--range` and selects which suffixed folders to remove.
- **Warning (flat filter mode):** When both an unsuffixed folder (e.g., `liked-songs`) and
  suffixed folders (e.g., `liked-songs-001`) exist in flat filter mode, selecting a suffixed folder
  without passing `--range` or `--count` will also delete the unsuffixed folder — even though the
  selector only displays suffixed folders and confirmation lists only the artist. Passing `--count`
  prevents this extra unsuffixed deletion, so interactive selection does not completely override
  `--count`.

## Related Documentation

- [rfapps CLI README](../../packages/rfapps-cli/README.md)
- [rfmedia CLI README](../../packages/rfmedia-cli/README.md)
- [rfapps Service Lifecycle Commands](rfapps-service-lifecycle.md)
- [rfmedia Copy Command](../../packages/rfmedia-cli/docs/features/copy-command.md)
- [Data Flow Patterns](../architecture/data-flow.md)
