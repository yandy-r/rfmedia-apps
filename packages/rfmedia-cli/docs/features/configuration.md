# `rfmedia` Configuration, `init`, and CLI Behavior

Reference for `.rfmedia.yaml` configuration files, `rfmedia init`, structured error output, and
exit codes.

## `rfmedia init`

Generate a configuration file template with all available options.

```bash
rfmedia init [options]
```

| Option              | Description                                             |
| ------------------- | ------------------------------------------------------- |
| `-p, --path <path>` | Custom path for the config file                         |
| `-g, --global`      | Write to global config (`~/.rfmedia.yaml`)              |
| `--force`           | Overwrite existing config file                          |
| `--no-merge`        | Generate fresh template without merging existing config |

### Merge Behavior

By default, `init` merges new template properties with an existing config file, preserving custom
values while adding new template options:

- Existing `filters` and `plexFilters` sections are preserved as-is.
- Existing custom or future top-level config keys are preserved.
- For YAML configs, a commented filter example block is appended for reference.

> **Warning:** If an existing config file cannot be parsed (for example due to invalid YAML or
> JSON), `rfmedia init` falls back to writing a fresh template — discarding existing values even
> without `--no-merge`. Back up and validate your existing config before merging.

Pass `--force --no-merge` to replace the config file with a fresh template.

### Examples

```bash
# Create .rfmedia.yaml in current directory
rfmedia init

# Create global config
rfmedia init --global

# Create at custom path
rfmedia init --path=/path/to/config.yaml

# Update existing config with new template properties (merge)
rfmedia init --force

# Replace existing config with fresh template (no merge)
rfmedia init --force --no-merge
```

## Configuration File

`rfmedia` reads defaults from a configuration file; CLI options always take precedence. YAML is the
default and recommended format, while JSON remains supported for backward compatibility.

### Search Order

`rfmedia` loads the **first valid config file found** (it does **not** merge configs across
locations). Within each location, YAML takes precedence over JSON:

1. `.rfmedia.yaml` / `.rfmedia.yml` / `.rfmedia.json` in the current working directory
2. `~/.config/rfmedia/config.yaml` / `.yml` / `.json`
3. `~/.rfmedia/config.yaml` / `.yml` / `.json`
4. `~/.rfmedia.yaml` / `.rfmedia.yml` / `.rfmedia.json`

### Example `.rfmedia.yaml`

```yaml
copy:
  range: "001-003"
  outputFolder: "liked-songs"
  hardlink: false
  force: false
  workers: 4
  progress: true
  albumOnly: false
  preserveStructure: false
  albumMode: false
  trackCompleted: true
  deleteDowngraded: true
  minDuration: 60
  maxDuration: 600
  minBitrate: 256
  codec: "FLAC"
  diskSpaceMargin: 5
  requireDiskSpace: false
clean:
  force: false
  useTrash: false
  depth: 2
global:
  debug: false
plex:
  url: "http://localhost:32400"
  token: "{{ PLEX_TOKEN }}"
  scanAfterCopy: false
  libraryName: "Music"
discovery:
  lastfm:
    apiKey: "{{ LASTFM_API_KEY }}"
    timeoutMs: 15000
undo:
  enabled: true
  retentionDays: 30
  maxSizeMB: 100
  # Omit `database` (do not set `null`) to use the default tracking.db path
# tracking:
#   database: "/custom/path/tracking.db"
filters:
  high-rated:
    match: all
    rules:
      - type: rule
        field: rating
        operator: ">="
        value: 4.0
```

## Configuration Options

### Copy Options (`copy`)

| Option              | Type    | Default         | Description                                                                                               |
| ------------------- | ------- | --------------- | --------------------------------------------------------------------------------------------------------- |
| `range`             | string  | -               | Default range for album mode (e.g., `001-003`). Used when no CLI `--range` or per-path range is provided. |
| `outputFolder`      | string  | `"liked-songs"` | Folder name for filtered tracks                                                                           |
| `hardlink`          | boolean | `false`         | Use hardlinks instead of copies                                                                           |
| `force`             | boolean | `false`         | Overwrite existing files                                                                                  |
| `convertFormat`     | string  | -               | Audio conversion format (`alac`, `mp3`, `aac`, `opus`)                                                    |
| `workers`           | number  | auto            | Number of parallel workers                                                                                |
| `progress`          | boolean | `true`          | Show visual progress bar                                                                                  |
| `albumOnly`         | boolean | `false`         | Treat source as single album                                                                              |
| `preserveStructure` | boolean | `false`         | Keep album subfolders in output                                                                           |
| `albumMode`         | boolean | `false`         | Preserve album folders with liked tracks                                                                  |
| `trackCompleted`    | boolean | `true`          | Track completed sources for resume (enabled by default)                                                   |
| `minStars`          | number  | -               | Minimum star rating (1.0-5.0, supports half-stars) for filter mode                                        |
| `minRating`         | number  | -               | Minimum rating (0-100) for filter mode                                                                    |
| `deleteDowngraded`  | boolean | `true`          | Delete files when rating falls below threshold (`sync`)                                                   |
| `minDuration`       | number  | -               | Minimum track duration in seconds (CLI accepts `MM:SS`)                                                   |
| `maxDuration`       | number  | -               | Maximum track duration in seconds (CLI accepts `MM:SS`)                                                   |
| `minBitrate`        | number  | -               | Minimum bitrate in kbps (e.g., `256`, `320`)                                                              |
| `codec`             | string  | -               | Required codec, case-insensitive (e.g., `FLAC`, `MP3`)                                                    |
| `minPlays`          | number  | -               | Minimum play count from POPM counter (MP3 only)                                                           |
| `diskSpaceMargin`   | number  | `5`             | Safety margin for disk space checks (0-50%)                                                               |
| `requireDiskSpace`  | boolean | `false`         | Abort if insufficient disk space (`false` = warn only)                                                    |

### Clean Options (`clean`)

| Option      | Type     | Default | Description                                                                |
| ----------- | -------- | ------- | -------------------------------------------------------------------------- |
| `force`     | boolean  | `false` | Skip confirmation prompt                                                   |
| `minFiles`  | number   | -       | Delete albums with fewer than N files                                      |
| `exclude`   | string[] | -       | Glob patterns to exclude from deletion                                     |
| `protect`   | string   | -       | Path to file containing patterns to never delete                           |
| `useTrash`  | boolean  | `false` | Move to trash instead of delete                                            |
| `olderThan` | number   | -       | Only delete albums not modified in the past N days                         |
| `depth`     | number   | `2`     | Maximum directory depth to scan. Use `0` for unlimited recursive scanning. |

### Global Options (`global`)

| Option  | Type    | Default | Description                 |
| ------- | ------- | ------- | --------------------------- |
| `debug` | boolean | `false` | Enable verbose debug output |

### Plex Options (`plex`)

| Option          | Type    | Default | Description                                                           |
| --------------- | ------- | ------- | --------------------------------------------------------------------- |
| `url`           | string  | -       | Plex Media Server URL (e.g., `http://localhost:32400`)                |
| `token`         | string  | -       | Plex authentication token (`X-Plex-Token`). Not needed when enrolled. |
| `auth`          | object  | -       | Credential-source policy (`mode`, `storePath`, `deviceName`, etc.)    |
| `scanAfterCopy` | boolean | `false` | Trigger library scan after copy operations                            |
| `libraryName`   | string  | -       | Library name to scan (e.g., `Music`). If unset, scans all libraries.  |
| `scanPerSource` | boolean | `false` | Scan after each source instead of at end of batch                     |
| `libraries`     | array   | -       | Path-to-library mappings (`{ path, library }`) for auto-detection     |

See [Plex Configuration](plex-configuration.md) for `plex.auth` JWT enrollment, credential
precedence, and library path mappings.

### Discovery Options (`discovery.lastfm`)

| Option      | Type   | Default | Description                                        |
| ----------- | ------ | ------- | -------------------------------------------------- |
| `apiKey`    | string | -       | Last.fm application API key; required by discovery |
| `timeoutMs` | number | `15000` | Request timeout in milliseconds (1–300,000)        |

Prefer `apiKey: "{{ LASTFM_API_KEY }}"` to keep credentials out of the file. Template expansion is
eager for the complete loaded configuration: when this placeholder is present, `LASTFM_API_KEY` is
required even for unrelated commands. Omit the `discovery` section when that is not desired. See
[Lidarr Discovery](lidarr-discovery.md).

### Undo Options (`undo`)

| Option          | Type    | Default | Description                                                       |
| --------------- | ------- | ------- | ----------------------------------------------------------------- |
| `enabled`       | boolean | `true`  | Enable operation history logging                                  |
| `retentionDays` | number  | `30`    | Accepted by config loader (not currently enforced automatically)  |
| `maxSizeMB`     | number  | `100`   | Accepted by config loader (not currently enforced automatically)  |
| `database`      | string  | -       | Custom database path (defaults to XDG/legacy `tracking.db` order) |

See [Undo & History System](undo-history-system.md).

### Tracking Options (`tracking`)

| Option     | Type   | Default                                                                          | Description                      |
| ---------- | ------ | -------------------------------------------------------------------------------- | -------------------------------- |
| `database` | string | Existing `~/.config/rfmedia/tracking.db`, then existing `~/.rfmedia/tracking.db` | Path to SQLite tracking database |

See [Tracking System](tracking-system.md).

### Filters Options (`filters`)

| Option   | Type   | Default | Description                                                 |
| -------- | ------ | ------- | ----------------------------------------------------------- |
| `<name>` | object | -       | Named filter definition with `match` and `rules` properties |
| `match`  | string | -       | Boolean logic: `"all"` (AND) or `"any"` (OR)                |
| `rules`  | array  | -       | Array of filter rules or nested groups                      |

See [Smart Filters](smart-filters.md) for full syntax, operators, and fields. For Lidarr
configuration (`lidarr:`, `policy:`), see [Lidarr Consumption Policy](lidarr-consumption-policy.md).

## Structured Error Output

Fail-fast validation errors are rendered through the shared `@rfmedia/common` formatter pipeline
with corrective suggestions on stderr:

```text
# Invalid global output format
rfmedia --output xml copy /music/Artist /dest --range=001-003

Error: Unknown output format: xml

Suggestions:
  • Valid formats: json, yaml, csv, table, text
  • Use --json as shorthand for --output json
  • Run with --debug for more details
```

```text
# Unknown filter in YAML/config lookup
rfmedia copy --paths paths.yml

Error: Unknown filter: 'rock-clasics'

Suggestions:
  • Did you mean 'rock-classics'?
  • Available filters: liked, rock-classics
  • Context: source path: /music/Artist
  • Run with --debug for more details
```

```text
# Source selection typo
rfmedia copy --paths paths.yml --source-name briteny

Error: Invalid source selection: No sources matched the selection criteria.

Suggestions:
  • Selection: --source-name=briteny
  • Did you mean 'Britney Spears'?
  • Available sources:
      1: groups: pop-divas, artist: Britney Spears
      2: groups: pop-divas, artist: Mariah Carey
  • Run with --debug for more details
```

## Exit Codes

- `0`: Success
- `1`: Error (operation failed or some files could not be processed)

Commands with richer exit contracts (such as `reconcile`, `lidarr`, and `verify`) document their
specific exit codes in their dedicated feature pages.

## Related Documentation

- [Config Validation Caching](config-validation-caching.md) - Internal config validation cache
- [Plex Configuration](plex-configuration.md) - Plex credentials, JWT enrollment, and library maps
- [Smart Filters](smart-filters.md) - Named filter syntax and `rfmedia filter`
- [YAML Paths Configuration](paths-yaml.md) - `paths.yaml` schema and source selection
- [Secrets Management](../../../../docs/features/secrets-management.md) - `{{ VAR }}` templates and `--use-op`
