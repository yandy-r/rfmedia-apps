# Shell Completion

This document describes the shell completion feature for rfmedia CLI, which provides intelligent
command-line autocompletion for Bash, Zsh, and Fish shells.

## Overview

The `rfmedia completion` command generates shell-specific completion scripts that enable tab completion for commands, options, and option values. This feature improves productivity by reducing typing and helping users discover available commands and options.

Shell completion provides:

- **Command completion**: Suggests the current command tree, including nested `lidarr policy`
  `evaluate` and `plan` leaves
- **Option completion**: Suggests available flags and options for each command
- **Value completion**: Provides intelligent suggestions for option values (formats, ratings, ranges)
- **Path completion**: Completes directory and file paths where appropriate

## Supported Shells

| Shell | Config File                  | Completion Location                       | Installation                |
| ----- | ---------------------------- | ----------------------------------------- | --------------------------- |
| Bash  | `~/.bashrc`                  | Inline in config                          | Appended to bashrc          |
| Zsh   | `~/.zshrc`                   | `~/.zfunc/_rfmedia`                       | Separate file + fpath setup |
| Fish  | `~/.config/fish/config.fish` | `~/.config/fish/completions/rfmedia.fish` | Separate file               |

## Quick Start

### Generate and Install (Recommended)

The fastest way to enable completion is using the `--install` flag:

```bash
# Bash
rfmedia completion bash --install

# Zsh
rfmedia completion zsh --install

# Fish
rfmedia completion fish --install
```

After installation, restart your shell or source the configuration file.

### Generate Only (Manual Installation)

To view the completion script without installing:

```bash
# Print bash completion script
rfmedia completion bash

# Save to file for manual installation
rfmedia completion zsh > ~/.zfunc/_rfmedia
```

## Detailed Installation Instructions

### Bash

The bash completion script is appended directly to `~/.bashrc`.

#### Automatic Installation

```bash
rfmedia completion bash --install
source ~/.bashrc
```

#### Manual Installation

```bash
# Generate and append to bashrc
rfmedia completion bash >> ~/.bashrc

# Or save to a separate file and source it
rfmedia completion bash > ~/.local/share/bash-completion/completions/rfmedia
```

#### Verification

```bash
# After sourcing, test completion
rfmedia <TAB>           # Includes the current command tree, including reconcile
rfmedia copy --<TAB>    # Should show copy command options
```

### Zsh

Zsh completions use a separate file in the `fpath` and require `compinit` initialization.

#### Automatic Installation

```bash
rfmedia completion zsh --install
source ~/.zshrc
```

This creates:

1. `~/.zfunc/_rfmedia` - The completion script
2. Updates `~/.zshrc` with fpath setup (if not already present)

#### Manual Installation

```bash
# Create zfunc directory if it doesn't exist
mkdir -p ~/.zfunc

# Generate completion script
rfmedia completion zsh > ~/.zfunc/_rfmedia

# Add to ~/.zshrc (before compinit):
fpath=(~/.zfunc $fpath)
autoload -Uz compinit && compinit

# Reload shell
source ~/.zshrc
```

#### Verification

```bash
# Test completion after sourcing
rfmedia <TAB>                    # Shows commands with descriptions
rfmedia copy --convert <TAB>     # Shows: alac mp3 aac opus
```

### Fish

Fish completions are placed in the standard completions directory and loaded automatically.

#### Automatic Installation

```bash
rfmedia completion fish --install
# Fish loads completions automatically, no restart needed
```

This creates `~/.config/fish/completions/rfmedia.fish`.

#### Manual Installation

```bash
# Create completions directory if needed
mkdir -p ~/.config/fish/completions

# Generate completion script
rfmedia completion fish > ~/.config/fish/completions/rfmedia.fish
```

#### Verification

```bash
# Test immediately (Fish loads completions automatically)
rfmedia <TAB>              # Shows commands with descriptions
rfmedia sync --min-stars <TAB>  # Shows: 1 1.5 2 2.5 3 3.5 4 4.5 5
```

## Command Line Interface

### Usage

```bash
rfmedia completion <shell> [options]
rfmedia completion --shell=<shell> [options]
```

### Arguments

| Argument  | Description                            |
| --------- | -------------------------------------- |
| `<shell>` | Target shell: `bash`, `zsh`, or `fish` |

### Options

| Option                | Description                                       |
| --------------------- | ------------------------------------------------- |
| `-s, --shell <shell>` | Target shell (alternative to positional argument) |
| `--install`           | Install completion script to shell configuration  |
| `--force`             | Overwrite existing installation without prompting |

### Global Options

| Option              | Description                                      |
| ------------------- | ------------------------------------------------ |
| `--debug`           | Enable debug output                              |
| `--json`            | Output in JSON format                            |
| `--output <format>` | Select `json`, `yaml`, `csv`, `table`, or `text` |
| `--use-op <file>`   | Use 1Password CLI for secrets injection          |
| `--help`            | Show help                                        |
| `--version`         | Show version                                     |

`--dry-run` is not global. Commands that support it declare it locally. In particular,
`rfmedia reconcile apply` previews by default when `--execute` is absent and has no `--dry-run`
option.

### Examples

```bash
# Generate bash completion to stdout
rfmedia completion bash

# Inspect zsh completion without installing it
rfmedia completion zsh

# Force reinstall fish completion
rfmedia completion fish --install --force

# Get JSON output for scripting
rfmedia completion zsh --json
```

## What Gets Completed

### Commands

All current rfmedia commands are completed at the top level:

| Command      | Purpose                                              |
| ------------ | ---------------------------------------------------- |
| `copy`       | Copy albums or filtered tracks                       |
| `clean`      | Delete empty album folders                           |
| `delete`     | Delete previously copied content                     |
| `filter`     | List and inspect smart filters                       |
| `history`    | Query operation history                              |
| `init`       | Generate a configuration template                    |
| `lidarr`     | Run Lidarr management commands                       |
| `playlist`   | Manage M3U playlists                                 |
| `plex`       | Run Plex operations                                  |
| `plugin`     | Manage installed rfmedia plugins                     |
| `reconcile`  | Reconcile file, inventory, and media-server metadata |
| `sync`       | Sync previously copied sources                       |
| `undo`       | Undo copy or clean operations                        |
| `verify`     | Verify copied album or filtered-track destinations   |
| `completion` | Generate Bash, Zsh, or Fish completion scripts       |
| `mcp`        | Run the rfmedia MCP server                           |

### Global Options

These options are available for all commands:

- `--debug` - Enable debug output
- `--json` - Output in JSON format
- `--output <json|yaml|csv|table|text>` - Select an output format
- `--use-op <file>` - Use 1Password CLI for secrets injection
- `--help` - Show help
- `--version` - Show version

`--dry-run` appears only on commands that define it. It is not suggested as a root or universal
option.

### Command-Specific Options

Each command has its own set of options. For example, the `copy` command completes:

- `--range`, `-r` - Range of suffixes (001-010)
- `--album-only` - Treat source as single album
- `--hardlink` - Use hardlinks instead of copies
- `--force` - Overwrite existing copies
- `--min-stars` - Minimum star rating (1-5)
- `--min-rating` - Minimum rating (0-100)
- `--convert`, `-c` - Audio conversion format
- `--workers`, `-w` - Number of parallel workers
- And more...

Completion is declarative: pressing Tab never opens a database, contacts Plex or Lidarr, or authorizes
an apply. The only command it runs is `rfmedia filter list` for filter names (see below).

### Option Values

Intelligent value completion is provided for options that accept specific values:

| Option                  | Completions                     |
| ----------------------- | ------------------------------- |
| `--convert`             | `alac`, `mp3`, `aac`, `opus`    |
| `--min-stars`           | Half-star steps from `1` to `5` |
| `--mode` (history)      | `album`, `filter`               |
| `--mode` (policy plan)  | `recommend`, `plan`             |
| `--mode` (sync-ratings) | `recommend`, `plan`, `apply`    |
| `--shell` (completion)  | `bash`, `zsh`, `fish`           |
| `--rule` (policy)       | The policy rule ids             |
| `--check` (audit)       | The audit check ids             |
| `<pack-ref>` (presets)  | The built-in preset references  |

Comma-separated options such as `--rule`, `--check`, `--decision`, and `--types` complete each entry.
Numeric and free-text options such as `--workers`, `--range`, and `--min-rating` complete the flag name
only. Config-defined preset references remain valid but are not suggested.

#### Filter name completion (two namespaces)

Filter-related flags complete names from **two separate config namespaces**:

| Flags            | Commands                                                                                  | Config source                                                 | CLI for completions                  |
| ---------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------ |
| `--filter`, `-f` | `copy`, `delete`, `playlist create`                                                       | `config.filters` (smart filters for local files)              | `rfmedia filter list --names`        |
| `-F`, `--filter` | `plex query`, `plex copy query`, `plex playlist create/add`, `plex collection create/add` | `config.plexFilters` (Plex smart filters for library queries) | `rfmedia filter list --plex --names` |

- **Smart filters** (`filters`): Used by copy, delete, and playlist to select by rating/genre/etc. from local audio metadata. Completion sources names from `rfmedia filter list --names`.
- **Plex filters** (`plexFilters`): Used by Plex subcommands to apply named filters to Plex library queries. Completion sources names from `rfmedia filter list --plex --names`.

If no names are defined in the relevant section, the suggestion list stays empty without errors.

### Path Completion

Directory and file paths are completed where appropriate:

- **Directory arguments**: `copy <source>`, `clean <directory>`,
  `reconcile scan|apply <source-path>`, etc.
- **File options**: `--file`, `--path`

## Completion Flow

```mermaid
flowchart TD
    A[User types 'rfmedia '] --> B{Press TAB}
    B --> C[Shell invokes completion function]
    C --> D{Analyze current context}

    D -->|No command yet| E[Return command list]
    D -->|Command entered| F{Check cursor position}

    F -->|After option flag| G[Return option values]
    F -->|Typing option| H[Return matching options]
    F -->|Positional argument| I[Return path completions]

    G --> J{Option type?}
    J -->|--convert| K[Return: alac mp3 aac opus]
    J -->|--min-stars| L[Return: half-star steps]
    J -->|--shell| M[Return: bash zsh fish]
    J -->|File path| N[Return file completions]
    J -->|Directory| O[Return directory completions]

    E --> P[Display suggestions]
    H --> P
    K --> P
    L --> P
    M --> P
    N --> P
    O --> P
    I --> P

    P --> Q[User selects or continues typing]
    Q --> B
```

## Implementation

`rfmedia completion` walks the live Commander command tree and prints it as lookup tables for the
selected shell. A new command, option, or `.choices()` list is completable with no further change.

| File                                                   | Purpose                                                         |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| `packages/rf-common/src/completion/tree.ts`            | Walks the command tree; shared with rfapps                      |
| `packages/rf-common/src/completion/{bash,zsh,fish}.ts` | One emitter per shell                                           |
| `src/lib/completion-hints.ts`                          | Values the tree cannot describe (filter names, rule ids, stars) |
| `src/commands/completion.ts`                           | CLI command definition and argument parsing                     |
| `src/actions/completion.ts`                            | Generation and installation for each shell                      |
| `src/types/completion.ts`                              | Type definitions for completion options and results             |

File and directory completion is inferred from placeholders such as `<path>`, `<file>`, and
`<directory>`. Add a hint only for values that come from configuration or from an enum the command
validates itself; a hint that matches no option makes generation fail.

## Key Types

### SupportedShell

```typescript
type SupportedShell = "bash" | "zsh" | "fish";

const SUPPORTED_SHELLS: readonly SupportedShell[] = ["bash", "zsh", "fish"];
```

### CompletionOptions

```typescript
interface CompletionOptions {
  shell: SupportedShell; // Target shell
  install: boolean; // Install to shell config
  dryRun: boolean; // Preview without changes
  force: boolean; // Overwrite existing
}
```

### CompletionResult

```typescript
interface CompletionResult {
  success: boolean; // Operation succeeded
  script: string; // Generated completion script
  installedPath?: string; // Where script was installed
  error?: string; // Error message if failed
  alreadyInstalled?: boolean; // Skipped due to existing install
}
```

## Troubleshooting

### Completions Not Working After Installation

**Symptom**: Tab completion does not show suggestions after running `--install`.

**Solutions**:

1. **Restart your shell** or source the config file:

   ```bash
   # Bash
   source ~/.bashrc

   # Zsh
   source ~/.zshrc

   # Fish (automatic, but can force reload)
   exec fish
   ```

2. **Verify the installation** by checking if the completion is loaded:

   ```bash
   # Bash - check if function exists
   type _rfmedia_completions

   # Zsh - check fpath includes ~/.zfunc
   echo $fpath | grep -o '.zfunc'

   # Fish - check completion file exists
   ls ~/.config/fish/completions/rfmedia.fish
   ```

### Zsh: "command not found: compdef"

**Symptom**: Error about `compdef` not being found.

**Solution**: Ensure `compinit` is loaded before the completion. Add to `~/.zshrc`:

```zsh
autoload -Uz compinit && compinit
```

### Zsh: fpath Not Set Correctly

**Symptom**: Completions not loading despite file existing in `~/.zfunc`.

**Solution**: Ensure fpath is set before `compinit` in `~/.zshrc`:

```zsh
# Must be BEFORE compinit
fpath=(~/.zfunc $fpath)
autoload -Uz compinit && compinit
```

### Permission Denied During Installation

**Symptom**: Cannot write to completion file or config.

**Solution**: Check file permissions:

```bash
# Check ownership
ls -la ~/.bashrc ~/.zshrc ~/.config/fish/

# Fix ownership if needed
chown $USER:$USER ~/.bashrc
chmod 644 ~/.bashrc
```

### Stale Completions After Update

**Symptom**: New commands or options not appearing in completions.

Installed completion scripts are static snapshots. After upgrading rfmedia, regenerate and
reinstall the script for the active shell with `--force`, then refresh that shell's completion
state:

```bash
# Bash
rfmedia completion bash --install --force
source ~/.bashrc

# Zsh
rfmedia completion zsh --install --force
source ~/.zshrc

# Fish
rfmedia completion fish --install --force
exec fish
```

If Zsh still serves a cached definition, rebuild its `compinit` cache before retrying.

### Fish: Completions Not Updating

**Symptom**: Fish completions seem cached.

**Solution**: Fish caches completions. Force reload:

```bash
# Remove cached completions
rm -f ~/.cache/fish/completions/rfmedia.fish 2>/dev/null

# Reinstall
rfmedia completion fish --install --force
```

## Inspect Before Installing

The completion command has no global `--dry-run` option. To inspect a generated script without
changing shell configuration, omit `--install`:

```bash
rfmedia completion zsh
```

Add `--install` only after reviewing the generated script. Generation writes the script to stdout;
installation is the operation that writes shell configuration.

## JSON Output

With `--json`, results are output in JSON format for scripting:

```json
{
  "command": "completion",
  "result": {
    "success": true,
    "shell": "zsh",
    "script": "#compdef rfmedia\n...",
    "installedPath": "/home/user/.zfunc/_rfmedia"
  }
}
```

## Related Documentation

- README.md - General CLI usage
- docs/features/sync-command.doc.md - Sync command options
- docs/features/audio-conversion.doc.md - Convert format options
- CLAUDE.md - Development patterns and command structure
