# Tracking System

rfmedia-cli stores copy and sync tracking, file inventory, and undo history in one SQLite
database. This document describes that database, resume behavior, and granular range expansion.

## Overview

The tracking database consolidates operation progress, file inventory, granular album-range
completion, undo history, Plex/playlist feature state, Lidarr resilience state, and
Plex-Lidarr identity snapshots into one queryable store. Metadata reconciliation consumes
operation-scoped inventory evidence; it does not reinterpret `inventory` as one canonical global
catalog.

The tracking database provides:

- resumable copy and sync operations;
- per-album-suffix completion for efficient range expansion;
- rating-aware tracking, where different rating filters are tracked independently;
- file inventory for album copy, filter copy, and sync;
- observational Plex-Lidarr artist snapshots for exact-scope offline reporting;
- transactional writes and foreign-key cleanup;
- migration from older database schema versions.

The database is an implementation detail of existing commands. Content fingerprinting does not add
a new CLI flag, operation identity, or output field.

## Database Location and Configuration

Default-path search order:

1. Existing `~/.config/rfmedia/tracking.db` (XDG location)
2. Existing `~/.rfmedia/tracking.db` (legacy location)
3. `~/.config/rfmedia/tracking.db` when a write-capable command needs a new database

Configure a different path in `.rfmedia.yaml`:

```yaml
tracking:
  database: /custom/path/tracking.db
```

| Option              | Type     | Default             | Description                 |
| ------------------- | -------- | ------------------- | --------------------------- |
| `tracking.database` | `string` | Default-path search | Path to the SQLite database |

Copy uses the first of `--tracking-database`, `undo.database`, `tracking.database`, or the
default-path search. Sync uses `--tracking-database` or `tracking.database`, then the default-path
search.

## Resume Semantics

The tracking database is the only source of resume state.

- **Operation identity.** Copy finds an existing operation by its tracking identifier, mode, and
  options hash. The identifier is the `--file` or `--paths` input, or the destination when neither
  is given. The options hash combines mode, rating, range, and conversion format.
- **Resume.** Rerunning copy with the same identifier and options reuses the operation. Sources in
  `completed_sources` are skipped. Sources in `failed_sources` are retried.
- **Granular ranges.** With a range, completion is recorded per album suffix in
  `completed_album_copies`. A wider range processes only the missing suffixes.
- **Reset.** `--reset-completed` starts a new copy operation instead of reusing the existing one.
  `rfmedia sync --reset-inventory` does the same for sync inventory. Existing destinations are
  skipped without an inventory row unless `--force` is also passed.
- **Disable.** `--no-track-completed` or `copy.trackCompleted: false` turns copy tracking off. The
  database is still opened when undo history is enabled.
- **Dry run.** Copy dry runs do not open or write the database. Sync dry runs read prior inventory
  through a read-only handle and write nothing.

## Schema Version 12

The current schema version is **12**. The database contains these groups of tables:

| Area                    | Tables                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Copy and sync tracking  | `operations`, `completed_sources`, `failed_sources`, `inventory`, `completed_album_copies`                         |
| Undo history            | `history_sessions`, `history_operations`                                                                           |
| Plex queries            | `plex_queries`, `plex_query_results`                                                                               |
| Playlist features       | `playlist_exports`, `playlist_export_tracks`, `smart_playlists`, `smart_playlist_history`, `smart_playlist_tracks` |
| Lidarr resilience       | `lidarr_deferred_intents`, `lidarr_metadata_cache`, `lidarr_circuit_state`                                         |
| Provider identity cache | `bridge_identity_snapshots`                                                                                        |
| Schema metadata         | `metadata`                                                                                                         |

This guide focuses on the copy and sync tracking tables. See `src/lib/schema.sql` for the complete
schema and [Undo/History System](undo-history-system.md) for the history tables.

### Operations and Completion

`operations` identifies a copy or sync operation by its command, mode, input identifier, and options
hash. `completed_sources` and `failed_sources` record source-level outcomes.

`completed_album_copies` supplements source completion with one row per completed album suffix. This
is the existing range-expansion model: command logic can identify completed suffixes and process only
missing suffixes. Content hashes do not change operation identity or replace per-suffix completion
tracking.

### Inventory

The inventory `content_hash` field was introduced in schema version 9 and remains unchanged in
schema version 12:

```sql
CREATE TABLE inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_id INTEGER NOT NULL,
  source_path TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  mtime INTEGER NOT NULL,
  size INTEGER NOT NULL,
  rating REAL,
  genre TEXT,
  year INTEGER,
  bpm REAL,
  artist TEXT,
  dest_path TEXT NOT NULL,
  content_hash TEXT,
  copied_at INTEGER NOT NULL,
  FOREIGN KEY (operation_id) REFERENCES operations(id) ON DELETE CASCADE,
  UNIQUE(operation_id, source_path, relative_path)
);
```

The unique key intentionally preserves one inventory row for each source file within an operation.
For ranged output, the row stores the destination represented by the command's current one-row
model; it is not a one-to-many artifact ledger.

Metadata reconciliation joins a local file to inventory only through its root-contained,
normalized absolute `dest_path`. Row ID, `operation_id`, `source_path`, and `relative_path` remain
provenance rather than alternate matching keys. Different operations can legitimately record the
same destination, so multiple rows for one `dest_path` are ambiguous unless
`--operation-id <positive-integer>` selects a generation that leaves exactly one candidate.
Reconciliation never chooses the newest row or guesses by filename.

The schema can store `rating`, `genre`, `year`, `bpm`, and `artist`, but current production
inventory creation generally persists path, stat, rating, and hash evidence. The other metadata
columns can therefore be `NULL`. A `NULL` value is absent database evidence, not an instruction
for `--db-wins` to clear a file or media-server value.

### Plex-Lidarr Identity Snapshots

Schema version 11 added `bridge_identity_snapshots`. Its unique scope is the canonical,
credential-free Plex origin, Plex machine ID, stable Plex library section ID, canonical Lidarr
origin, and artist entity kind. Payload and resolver versions are stored separately from the
database schema version.

`rfmedia lidarr reconcile` writes snapshot document version 2 into this existing schema-version-12
table after a complete live observation validates. Snapshot v2 contains every Plex resolution
outcome and a bounded minimal projection of every Lidarr artist, which is required to reproduce
truthful reverse gaps offline. The payload-only v1-to-v2 change does not add a table, column, index,
or database migration. Snapshot v1 remains stored but is incompatible with offline reconciliation
and requires a successful live refresh.

The live cache replacement is a short atomic same-scope upsert. It is observational durability, not
a Plex or Lidarr mutation, and a failed or older replacement does not erase a newer valid
generation.

Offline reconciliation opens an existing schema-version-12 database read-only. It filters compatible
snapshot-v2 metadata by both canonical origins, artist kind, and optional stable Plex library ID,
then requires exactly one full scope. It never chooses the newest row, merges scopes, migrates the
database, refreshes the cache, or writes SQLite sidecars. Cached evidence is always reported as
stale with capture time, verification time, and age, and it never authorizes a mutation.

The immutable read-only database snapshot is limited to 256 MiB before any file contents are loaded
into memory. Oversized tracking databases fail closed; operators must compact or archive historical
tracking data before retrying offline reconciliation or evidence-backed verification.

## Inventory Producers

The following database-tracked workflows own general copy-operation inventory rows:

| Producer    | Inventory behavior                                                                |
| ----------- | --------------------------------------------------------------------------------- |
| Album copy  | Persists file records in a batch before recording suffix/source completion        |
| Filter copy | Persists each accepted final destination before successful completion tracking    |
| Sync        | Updates the represented destination in its existing one-row-per-source model      |
| MCP         | Inherits the same behavior when it delegates to album/filter copy or sync actions |

This does not imply that Plex query copy, playlist export/sync, or repair writes create general
copy-operation inventory rows. Those surfaces retain their existing
storage models.

## Content Fingerprint Contract

`inventory.content_hash` stores a lowercase, 64-character SHA-256 fingerprint of the final
destination bytes at write time.

- A regular copy obtains the digest from the completed copy pipeline.
- A converted file is hashed after conversion, so the digest represents the converted artifact,
  not the source encoding.
- A hardlink is hashed after link creation. The value is a snapshot of the shared inode at that
  time; later writes through any hardlink can make the stored value stale.
- Rows written before schema version 9 contain `NULL`. Unknown hashes are not fabricated or
  automatically backfilled.
- New successful database-inventoried writes must provide a valid non-null digest.
- Full hashes are not printed during routine operation.

The fingerprint producer records these final-artifact fingerprints. It is distinct from the copy command's `--verify` option, which immediately reads back
source and destination for byte-identical work. A later, read-only consumer reads them through
the default and deep tiers of `rfmedia verify`.

These hashes provide local integrity evidence. They are not digital signatures, do not identify a
trusted producer, and do not establish artifact authenticity. Stale-hardlink policy,
deduplication, and one-to-many artifact storage remain outside this schema contract.

## Read-Only Verification Consumer

The quick tier compares source and destination metadata and does not resolve or open the tracking
database. Default and deep verification select the database in this order:

1. Explicit `--tracking-database`
2. `undo.database`
3. `tracking.database`
4. The existing default-path search described above

Verification then opens only an existing, non-symlink, regular schema-version-12 database. It reads
an immutable in-memory snapshot, capped at 256 MiB before file loading, with SQLite `query_only`
enabled. It does not initialize a missing database, migrate an older schema, accept a newer schema,
change journal mode, write metadata or inventory, backfill fingerprints, or create WAL/SHM/journal
sidecars. Active SQLite sidecars, oversized files, and a database that changes while the snapshot is
read are rejected.

Candidate lookup joins `inventory` with `operations` for the requested source paths. The verifier
then requires exactly one normalized match across source path, relative path, destination path, and
conversion key. It does not guess across operations, substitute another destination, or redirect a
configured path. No match is missing evidence; multiple exact matches are ambiguous evidence.

Version-8 rows migrated through version 9 to the current schema retain nullable hashes. A
`NULL`, malformed, missing, or ambiguous fingerprint is reported as unverifiable rather than
corrupt. There is no verification-time backfill. Converted artifacts remain verifiable against the
stored hash of their final converted bytes, while deep source-to-destination byte comparison is not
applicable because conversion changes the bytes.

Ranged output retains the existing one-row-per-source representation. Only the destination recorded
by that row can supply exact fingerprint evidence; verification does not infer hashes for other
ranged artifacts.

## Metadata Reconciliation Consumer

`rfmedia reconcile scan` and the default `rfmedia reconcile apply` preview reuse the hardened
read-only snapshot contract above. They require an existing schema-version-12 database and never
initialize, create, migrate, checkpoint, change journal mode, or write it. They also reject active
SQLite sidecars rather than creating or consuming mutable WAL state.

Only an authorized apply (`--execute` plus interactive approval or `--yes`) may reopen SQLite
writable. A database target updates exactly one selected inventory row and only its rating and/or
filesystem-derived mtime and size. The short transaction guards the update with the reviewed row
ID, operation ID, normalized destination, prior rating, prior mtime, and prior size. If any
expected value changed, no row is overwritten and the outcome is reported as `stale-evidence`.

A missing destination remains a report-only stale finding. For a uniquely selected, still-present
regular file, apply may refresh changed stat evidence after fresh verification. It never deletes a
missing or stale inventory row, so prior operation history remains available.

File-tag writes, media-server requests, and SQLite updates cannot share one atomic transaction.
External targets run before the guarded database update, each target retains its own outcome, and
an executed apply performs a fresh post-apply scan so partial convergence is visible. Metadata
reconciliation adds no table, column, or schema migration; the current schema remains version 12.

## Write and Failure Ordering

Tracked file success follows this order:

```text
write, link, or convert destination
  -> finalize SHA-256
  -> persist inventory
  -> record suffix/source completion
```

A copy, conversion, hash, or inventory-persistence failure therefore cannot produce a new completion
marker with an unknown fingerprint. Batch inventory validation runs inside the existing SQLite
transaction, so an invalid digest rolls back the batch.

Dry-run stops before this lifecycle: it performs no destination write, hash read, database creation
or schema migration, inventory write, or completion write.

## Schema Migrations

Database initialization performs a compatibility preflight before applying schema DDL to an existing
versioned database. A database newer than schema version 12 is rejected unchanged so that an older
CLI cannot rewrite it.

The version-8 to version-9 migration:

1. inspects `PRAGMA table_info(inventory)`;
2. adds nullable `content_hash TEXT` only when the column is absent;
3. records schema version 9 after the migration succeeds.

The migration deliberately does not scan destination files or backfill historical rows. Migration
then creates the Lidarr resilience tables at version 10 and `bridge_identity_snapshots` at version
11 using idempotent schema DDL.

The version-11 to version-12 migration drops the unused queue tables (`queue_job_selected_items`,
`queue_job_selections`, `queue_job_sources`, then `queue_jobs`) left behind by the removed
`rfmedia queue` command. Any rows in them are deleted with the tables. New databases never create
them. Reopening a version-12 database performs no schema churn.

## Data Flow

```text
copy-album / copy-filter / sync
  |
  +-- dry-run --------------------------> preview only
  |
  +-- tracking disabled ----------------> filesystem action only
  |
  `-- database tracking
       -> preflight and open schema v11
       -> find or create operation
       -> load completed and inventory state
       -> write/hash/persist each successful artifact
       -> record completion only after inventory succeeds
       -> update operation status and counts
```

## Granular Range Expansion

Per-suffix tracking lets a later run expand a range without reprocessing completed suffixes.

### Problem Statement

Without granular tracking, the system could only track at the source directory level. If a user ran a copy operation with range `001-002` and later wanted to expand to `001-020`, the system would either:

1. Skip the entire source (already marked as "completed")
2. Reprocess everything (if using `--force`)

Neither approach was efficient.

### Solution: Per-Suffix Tracking

The `completed_album_copies` table tracks individual album-suffix combinations:

```sql
CREATE TABLE completed_album_copies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_id INTEGER NOT NULL,
  source_path TEXT NOT NULL,          -- Source album directory
  album_name TEXT NOT NULL,           -- Album folder name (basename)
  suffix TEXT NOT NULL,               -- Suffix that was completed (e.g., '001', '002')
  rating_key TEXT,                    -- Rating filter key (e.g., 'r80', 's3', null)
  completed_at TEXT NOT NULL,         -- ISO timestamp
  FOREIGN KEY (operation_id) REFERENCES operations(id) ON DELETE CASCADE,
  UNIQUE(operation_id, source_path, album_name, suffix, rating_key)
);
```

This enables the system to know exactly which suffixes have been completed for each album, allowing efficient range expansion.

### Range Expansion Flow Diagram

The following diagram illustrates how the granular tracking system handles range expansion:

```mermaid
flowchart TD
    subgraph Run1["First Run: rfmedia copy /music/Artist /dest --range=001-002"]
        A1[CLI invoked with range 001-002]
        A2[Initialize database & operation]
        A3[Load completed_album_copies<br/>for source path]
        A4{Any completed<br/>suffixes?}
        A5[No records found]
        A6[Process Album 1]
        A7[Create Album1-001]
        A8["recordCompletedAlbumCopy()<br/>Album1, suffix=001"]
        A9[Create Album1-002]
        A10["recordCompletedAlbumCopy()<br/>Album1, suffix=002"]
        A11[Process Album 2]
        A12[Create Album2-001]
        A13["recordCompletedAlbumCopy()<br/>Album2, suffix=001"]
        A14[Create Album2-002]
        A15["recordCompletedAlbumCopy()<br/>Album2, suffix=002"]
        A16[Mark source as completed]
    end

    subgraph DB1["Database State After Run 1"]
        D1[(completed_album_copies)]
        D1a["Album1 | 001 | completed"]
        D1b["Album1 | 002 | completed"]
        D1c["Album2 | 001 | completed"]
        D1d["Album2 | 002 | completed"]
    end

    subgraph Run2["Second Run: rfmedia copy /music/Artist /dest --range=001-020"]
        B1[CLI invoked with range 001-020]
        B2[Initialize database & find existing operation]
        B3["loadCompletedAlbumCopiesForSource()<br/>Returns: Album1={001,002}, Album2={001,002}"]
        B4{Source in<br/>completed_sources?}
        B5["Yes, but has CLI range override<br/>Proceed to granular check"]
        B6[For each album, call getPendingSuffixes]
        B7["getPendingSuffixes(Album1, 001-020)<br/>Returns: 003,004...020"]
        B8["getPendingSuffixes(Album2, 001-020)<br/>Returns: 003,004...020"]
        B9[Skip suffixes 001-002<br/>Already in completedSuffixes]
        B10[Process only suffixes 003-020]
        B11[Create Album1-003 through Album1-020]
        B12[Record each as completed]
        B13[Create Album2-003 through Album2-020]
        B14[Record each as completed]
    end

    subgraph DB2["Database State After Run 2"]
        E1[(completed_album_copies)]
        E1a["Album1 | 001-020 | all completed"]
        E1b["Album2 | 001-020 | all completed"]
    end

    %% Flow connections
    A1 --> A2 --> A3 --> A4
    A4 -->|No| A5 --> A6
    A6 --> A7 --> A8 --> A9 --> A10
    A10 --> A11 --> A12 --> A13 --> A14 --> A15
    A15 --> A16
    A16 --> D1
    D1 --> D1a & D1b & D1c & D1d

    D1d --> B1
    B1 --> B2 --> B3 --> B4
    B4 --> B5 --> B6
    B6 --> B7 & B8
    B7 --> B9
    B8 --> B9
    B9 --> B10
    B10 --> B11 --> B12
    B12 --> B13 --> B14
    B14 --> E1
    E1 --> E1a & E1b

    %% Styling
    classDef cli fill:#e3f2fd,stroke:#1565c0,stroke-width:2px
    classDef db fill:#e8f5e9,stroke:#2e7d32,stroke-width:2px
    classDef decision fill:#fff3e0,stroke:#ef6c00,stroke-width:2px
    classDef process fill:#f3e5f5,stroke:#7b1fa2,stroke-width:2px
    classDef skip fill:#ffebee,stroke:#c62828,stroke-width:2px

    class A1,B1 cli
    class D1,D1a,D1b,D1c,D1d,E1,E1a,E1b db
    class A4,B4 decision
    class A6,A7,A9,A11,A12,A14,B6,B7,B8,B10,B11,B13 process
    class B9 skip
```

### Tracking Decision Flow

This diagram shows when to use granular (per-suffix) tracking versus source-level tracking:

```mermaid
flowchart TD
    subgraph Entry["Command Entry"]
        Start[rfmedia copy invoked]
        CheckDb{Database<br/>tracking enabled?}
    end

    subgraph SourceLevel["Source-Level Tracking"]
        S1[Load completed_sources for operation]
        S2{Source path in<br/>completed set?}
        S3[Skip entire source]
        S4[Process all albums/suffixes]
        S5["recordCompleted(source_path)"]
    end

    subgraph GranularCheck["Granular Tracking Decision"]
        G1{Has per-path range<br/>OR CLI range override?}
        G2[Use granular tracking]
        G3["loadCompletedAlbumCopiesForSource()"]
        G4[For each album in source]
        G5["getPendingSuffixes(album, range)"]
        G6{Any pending<br/>suffixes?}
        G7[Process pending suffixes only]
        G8["recordCompletedAlbumCopy()<br/>for each suffix"]
        G9[All suffixes done, skip album]
    end

    subgraph Recording["Recording Results"]
        R1{All albums<br/>fully completed?}
        R2["recordCompleted(source_path)<br/>Mark source-level completion"]
        R3[Keep source as partial<br/>for future expansion]
    end

    %% Main flow
    Start --> CheckDb
    CheckDb -->|No| Untracked[Process sources without tracking]
    CheckDb -->|Yes| G1

    %% Source-level flow
    S1 --> S2
    S2 -->|Yes| S3
    S2 -->|No| S4
    S4 --> S5

    %% Granular decision
    G1 -->|No range change| S1
    G1 -->|Yes - range may have expanded| G2
    G2 --> G3 --> G4 --> G5 --> G6

    G6 -->|Yes| G7 --> G8
    G6 -->|No| G9

    G8 --> R1
    G9 --> R1

    R1 -->|Yes| R2
    R1 -->|No| R3

    %% Styling
    classDef entry fill:#e3f2fd,stroke:#1565c0
    classDef decision fill:#fff3e0,stroke:#ef6c00
    classDef source fill:#e8f5e9,stroke:#2e7d32
    classDef granular fill:#f3e5f5,stroke:#7b1fa2
    classDef record fill:#fce4ec,stroke:#c2185b

    class Start,CheckDb entry
    class S2,G1,G6,R1 decision
    class S1,S3,S4,S5 source
    class G2,G3,G4,G5,G7,G8,G9 granular
    class R2,R3 record
```

### Database Query Flow

Detailed view of the database operations during granular tracking:

```mermaid
flowchart TD
    subgraph Init["Initialization"]
        I1["initializeDatabase(dbPath)"]
        I2["findOperation(db, {inputFile, optionsHash, mode})"]
        I3{Operation<br/>exists?}
        I4["Reuse existing operation.id"]
        I5["createOperation(db, params)"]
        I6["Set trackingConfig.operationId"]
    end

    subgraph Load["Load Completed State"]
        L1["loadCompletedAlbumCopiesForSource(db, operationId, sourcePath, ratingKey)"]
        L2["SELECT * FROM completed_album_copies<br/>WHERE operation_id = ?<br/>AND source_path = ?<br/>AND rating_key IS ?"]
        L3["Build Map: albumName -> Set of suffixes"]
        L4["Return completedAlbumCopies map"]
    end

    subgraph Filter["Filter Pending Work"]
        F1["For each album in source"]
        F2["completedAlbumCopies.get(albumName) ?? new Set()"]
        F3["getPendingSuffixes(completedSuffixes, range)"]
        F4["Generate suffixes from range.start to range.end"]
        F5["Filter out suffixes in completedSuffixes set"]
        F6["Return pendingSuffixes array"]
    end

    subgraph Record["Record Completion"]
        R1["recordCompletedAlbumCopy(config, sourcePath, albumName, suffix, ratingKey)"]
        R2["INSERT OR IGNORE INTO completed_album_copies<br/>(operation_id, source_path, album_name, suffix, rating_key, completed_at)<br/>VALUES (?, ?, ?, ?, ?, ?)"]
        R3["Log: Recorded completed album copy"]
    end

    %% Connections
    I1 --> I2 --> I3
    I3 -->|Yes| I4 --> I6
    I3 -->|No| I5 --> I6

    I6 --> L1
    L1 --> L2 --> L3 --> L4

    L4 --> F1
    F1 --> F2 --> F3
    F3 --> F4 --> F5 --> F6

    F6 --> R1
    R1 --> R2 --> R3

    %% Styling
    classDef init fill:#e3f2fd,stroke:#1565c0
    classDef load fill:#e8f5e9,stroke:#2e7d32
    classDef filter fill:#fff3e0,stroke:#ef6c00
    classDef record fill:#f3e5f5,stroke:#7b1fa2
    classDef decision fill:#ffecb3,stroke:#ffa000

    class I1,I2,I4,I5,I6 init
    class L1,L2,L3,L4 load
    class F1,F2,F3,F4,F5,F6 filter
    class R1,R2,R3 record
    class I3 decision
```

### Rating-Aware Tracking

The system supports rating-aware tracking, where different rating filters create separate tracking states. This allows reprocessing with different rating criteria:

```mermaid
flowchart LR
    subgraph Input["Same Source, Different Filters"]
        A["rfmedia copy /music/Artist /dest<br/>--min-rating=50 --range=001-005"]
        B["rfmedia copy /music/Artist /dest<br/>--min-rating=80 --range=001-005"]
    end

    subgraph Tracking["Separate Tracking States"]
        T1["completed_album_copies<br/>rating_key = 'r50'"]
        T2["completed_album_copies<br/>rating_key = 'r80'"]
    end

    subgraph Result["Independent Processing"]
        R1["Tracks with rating >= 50<br/>Copies: Album-001 to Album-005"]
        R2["Tracks with rating >= 80<br/>Copies: Album-001 to Album-005<br/>(subset of r50 tracks)"]
    end

    A --> T1 --> R1
    B --> T2 --> R2

    classDef input fill:#e3f2fd,stroke:#1565c0
    classDef track fill:#e8f5e9,stroke:#2e7d32
    classDef result fill:#f3e5f5,stroke:#7b1fa2

    class A,B input
    class T1,T2 track
    class R1,R2 result
```

## Core APIs

### Initialization and Operations

```typescript
const db = await initializeDatabase();

const operationId = createOperation(db, {
  command: "copy-filter",
  mode: "filter",
  inputFile: "paths.txt",
  optionsHash: "filter-r80-mp3",
  ratingKey: "r80",
  rangeKey: null,
  convertKey: "mp3",
});
```

### Inventory Writes

```typescript
recordInventoryFile(db, operationId, {
  sourcePath: "/music/Artist",
  relativePath: "Album/01-Track.flac",
  mtime: 1705420000000,
  size: 8234567,
  rating: 0.8,
  destPath: "/dest/liked-songs/Artist/01-Track.mp3",
  contentHash: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
});
```

Both `recordInventoryFile()` and `recordInventoryFiles()` reject non-null values that do not match
`/^[a-f0-9]{64}$/`. The batch API uses one prepared statement inside a synchronous transaction;
filesystem reads and hashing remain outside that transaction.

### Inventory Mapping

Database `content_hash` maps to the `contentHash?: string | null` field of `FileInventoryEntry`.

### Range Expansion Functions

#### `loadCompletedAlbumCopiesForSource()`

Loads all completed album-suffix combinations for a source path:

```typescript
function loadCompletedAlbumCopiesForSource(
  db: DbConnection,
  operationId: number,
  sourcePath: string,
  ratingKey?: string | null,
): Map<string, Set<string>>;
```

Returns a map where keys are album names and values are sets of completed suffixes.

#### `getPendingSuffixes()`

Calculates which suffixes still need processing:

```typescript
function getPendingSuffixes(completedSuffixes: Set<string>, range: CopyRange): string[];
```

#### `recordCompletedAlbumCopy()`

Records a single album-suffix completion:

```typescript
function recordCompletedAlbumCopy(
  config: TrackingConfig,
  sourcePath: string,
  albumName: string,
  suffix: string,
  ratingKey?: string | null,
): void;
```

### AlbumTrackingContext

The context passed to album processing in `copy-album.ts`:

```typescript
interface AlbumTrackingContext {
  config: TrackingConfig; // Tracking configuration
  sourcePath: string; // Source path (artist or album directory)
  completedSuffixes: Set<string>; // Already completed suffixes for this album
  ratingKey?: string | null; // Rating filter key for rating-aware tracking
}
```

## Usage Examples

### Basic Range Expansion

```bash
# First run: create copies 001-002
rfmedia copy /music/Artist /dest --range=001-002

# Second run: expand to 001-020 (only 003-020 will be created)
rfmedia copy /music/Artist /dest --range=001-020
```

### With File Input and Per-Path Ranges

```bash
# Create sources.txt with different ranges per artist:
# /music/Artist1,001-003
# /music/Artist2,001-005
# /music/Artist3,001-010

rfmedia copy --file=sources.txt /dest

# Later, expand ranges:
# /music/Artist1,001-010
# /music/Artist2,001-020
# /music/Artist3,001-010  (unchanged)

rfmedia copy --file=sources.txt /dest
# Only processes new suffixes for Artist1 and Artist2
```

### Rating-Aware Tracking

```bash
# First run: copy 4+ star tracks
rfmedia copy /music/Artist /dest --min-stars=4 --range=001-005

# Second run: different rating filter (tracked separately)
rfmedia copy /music/Artist /dest --min-stars=3 --range=001-005
# Creates new copies with 3+ star tracks (different content)
```

### Direct Source Paths

When using direct source paths (without `--file`), tracking uses the destination path as the
identifier:

```bash
# First run - processes Artist1 and Artist2
rfmedia copy /music/Artist1 /music/Artist2 /dest --range=001-005

# Adding a third artist - Artist1 and Artist2 are skipped
rfmedia copy /music/Artist1 /music/Artist2 /music/Artist3 /dest --range=001-005
```

### Output Indicators and Summary

When granular tracking is active, console output reports:

| Message                                                            | Meaning                                                         |
| ------------------------------------------------------------------ | --------------------------------------------------------------- |
| `Found N previously completed album copies (granular tracking)`    | Loaded tracking state from database                             |
| `Skipping N already tracked suffix(es)`                            | Suffixes that were completed in a previous run                  |
| `Source has completed suffixes but processing for range expansion` | Source was previously completed but has new suffixes to process |
| `Tracking: Database (operation #N)`                                | Using database mode with operation ID                           |

Example overall summary:

```text
=== Overall Summary ===
Sources: 100 total | 95 processed | 5 skipped (completed) | 0 failed
Files: 450 created | 50 skipped | 0 failed
Time: 12m 34s (7.5 sources/min)
Tracking: Database (operation #42)
```

## Troubleshooting

### Database Not Being Populated

| Cause                       | Solution                                                     |
| --------------------------- | ------------------------------------------------------------ |
| Tracking disabled in config | Set `copy.trackCompleted: true` in `.rfmedia.yaml`           |
| CLI flag override           | Remove `--no-track-completed` from command                   |
| Permission issues           | Ensure write access to `~/.config/rfmedia/` or `~/.rfmedia/` |
| Wrong database location     | Check `tracking.database` path in `.rfmedia.yaml`            |

A destination write, fingerprint, or inventory persistence failure marks the affected file or
source as failed and prevents a new completion marker.

### Inventory Table Empty

Album copy, filter copy, and sync populate `inventory` when SQLite tracking is active. An empty
table usually means the run was a dry-run, tracking was disabled, no file reached successful
inventory persistence, or a different database path was used.

| Table                    | Used By                 | Purpose                                                        |
| ------------------------ | ----------------------- | -------------------------------------------------------------- |
| `operations`             | album/filter copy, sync | Tracks operation metadata and status                           |
| `completed_sources`      | album/filter copy, sync | Records successfully processed source paths                    |
| `failed_sources`         | album/filter copy, sync | Records sources that failed with error messages                |
| `completed_album_copies` | album/filter range copy | Tracks individual album-suffix completions for range expansion |
| `inventory`              | album/filter copy, sync | Tracks source snapshots, represented destinations, and hashes  |

Inspect stored fingerprints (historical pre-v9 rows may show `NULL`):

```bash
sqlite3 ~/.config/rfmedia/tracking.db \
  "SELECT source_path, relative_path, dest_path, content_hash FROM inventory LIMIT 20;"
```

### Range Expansion Not Working

If running an expanded range (e.g., `001-020` after `001-002`) reprocesses all suffixes:

1. Verify `copy.trackCompleted: true` is enabled.
2. Confirm the operation ID matches (same input file and options).
3. Confirm the source path matches exactly (paths are case-sensitive).

```bash
sqlite3 ~/.config/rfmedia/tracking.db \
  "SELECT album_name, GROUP_CONCAT(suffix) AS suffixes FROM completed_album_copies WHERE source_path = '/music/Artist' GROUP BY album_name;"
```

### Tracking Not Resuming

Options that change the operation identity (`options_hash`) create a separate operation:

| Option                         | Impact                                               |
| ------------------------------ | ---------------------------------------------------- |
| `--range`                      | Different ranges create different operations         |
| `--min-stars` / `--min-rating` | Different thresholds create different operations     |
| `--convert`                    | Different output formats create different operations |
| Input file path                | Different input files create different operations    |

Passing `--reset-completed` clears tracking and starts fresh.

### Database Location Issues

Default resolution prefers an existing `~/.config/rfmedia/tracking.db`, then an existing legacy
`~/.rfmedia/tracking.db`, unless `tracking.database` (or `undo.database` / `--tracking-database`)
is set. Find all tracking databases and check config precedence:

```bash
find ~ -name "tracking.db" 2>/dev/null
ls -la .rfmedia.yaml .rfmedia.yml .rfmedia.json ~/.config/rfmedia/config.yaml ~/.rfmedia.yaml 2>/dev/null
```

### Database Corruption or Migration Issues

First confirm which database file is active (resolution order: `tracking.database` /
`undo.database` in config → existing `~/.config/rfmedia/tracking.db` → existing legacy
`~/.rfmedia/tracking.db`).

> **Warning:** Deleting the active database permanently removes **operation tracking history**,
> **stored `inventory` content fingerprints** (breaking default/`--deep` `verify` and incremental
> `sync` baselines), and **pending `undo` history sessions**. Always back up the file first. Also
> check whether both `~/.config/rfmedia/tracking.db` and `~/.rfmedia/tracking.db` exist: removing
> only the XDG file causes the next command to fall back to the legacy file instead of creating a
> fresh database.

```bash
# Replace DB_PATH with your active tracking database path
DB_PATH=~/.config/rfmedia/tracking.db

# Back up first, then check integrity and schema
cp "$DB_PATH" "${DB_PATH}.bak"
sqlite3 "$DB_PATH" "PRAGMA integrity_check;"
sqlite3 "$DB_PATH" ".schema"

# If corrupt, remove the active database (and any legacy fallback if you want a clean slate;
# the next non-dry-run operation recreates a fresh database)
rm "$DB_PATH"
```

### Debugging Tracking Issues

Run with `--debug` for verbose logs, or query recent state directly:

```bash
sqlite3 -header -column ~/.config/rfmedia/tracking.db \
  "SELECT id, command, options_hash, status, completed_count, failed_count
   FROM operations ORDER BY created_at DESC LIMIT 5;"

sqlite3 -header -column ~/.config/rfmedia/tracking.db \
  "SELECT source_path, error_message FROM failed_sources
   WHERE operation_id = (SELECT MAX(id) FROM operations);"
```

## Implementation Files

| File                              | Purpose                                                        |
| --------------------------------- | -------------------------------------------------------------- |
| `src/lib/schema.sql`              | Complete schema and version metadata                           |
| `src/lib/migrations.ts`           | Current version and sequential migrations                      |
| `src/lib/db.ts`                   | Initialization, read-only snapshot opening, queries, CRUD APIs |
| `src/lib/completed-tracker.ts`    | Operation lookup, completion tracking, and range expansion     |
| `src/lib/inventory.ts`            | SQLite inventory routing and sync diffing                      |
| `src/types/tracking.ts`           | Tracking type definitions                                      |
| `src/lib/tiered-verification.ts`  | Exact candidate resolution and tier evidence policy            |
| `src/actions/reconcile.ts`        | Read-only acquisition and authorized guarded updates           |
| `src/lib/bridge/cache.ts`         | Strict identity snapshot CRUD and compatible-scope selection   |
| `src/actions/lidarr/reconcile.ts` | Live/offline identity cache lifecycle                          |
| `src/actions/copy-album.ts`       | Album inventory batches, granular tracking, completion order   |
| `src/actions/copy-filter.ts`      | Filter destination fingerprint persistence                     |
| `src/actions/sync.ts`             | Incremental inventory updates                                  |
| `src/actions/verify-album.ts`     | Album verification consumer                                    |
| `src/actions/verify-filter.ts`    | Filter verification consumer                                   |

## Related Documentation

- [Undo/History System](undo-history-system.md) - history tables and rollback
- [Sync Command](sync-command.doc.md) - incremental inventory behavior
- [Content Hashing During Copy Operations](content-hashing-during-copy-operations.md) - fingerprint producer contract
- [File Integrity Verification](../../../../docs/features/file-integrity-verification.md) - copy read-back and tiered verification
- [Metadata Reconciliation](metadata-reconciliation.md) - three-plane inventory consumer and guarded repair
- [Plex-Lidarr Reconciliation](plex-lidarr-reconciliation.md) - snapshot-v2 live and offline operator contract
