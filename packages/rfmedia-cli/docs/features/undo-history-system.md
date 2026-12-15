# Undo/History System

rfmedia records filesystem operations in SQLite for later undo.

## Overview

The undo/history system provides:

- **Operation recording** - All filesystem operations (copy, hardlink, convert, mkdir, remove, trash) are logged during command execution
- **Session-based tracking** - Each command invocation creates a session grouping all its operations
- **LIFO undo** - Operations are reversed in last-in-first-out order to maintain filesystem consistency

## Database Schema

### history_sessions Table

Stores session metadata.

```sql
CREATE TABLE IF NOT EXISTS history_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL UNIQUE,        -- {timestamp}-{command}-{uuid}
  version TEXT NOT NULL,                  -- Format version "1"
  command TEXT NOT NULL,                  -- 'copy', 'clean', etc.
  started_at TEXT NOT NULL,               -- ISO timestamp
  ended_at TEXT,                          -- ISO timestamp (nullable)
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'undone', 'partial'
  cwd TEXT NOT NULL,                      -- Working directory
  operation_count INTEGER DEFAULT 0       -- Total operations
);
```

| Column            | Type    | Description                                                   |
| ----------------- | ------- | ------------------------------------------------------------- |
| `id`              | INTEGER | Primary key (auto-increment)                                  |
| `session_id`      | TEXT    | Unique session identifier: `{ISO-timestamp}-{command}-{uuid}` |
| `version`         | TEXT    | History format version (currently "1")                        |
| `command`         | TEXT    | Command that was executed (e.g., "copy", "clean")             |
| `started_at`      | TEXT    | ISO timestamp when session started                            |
| `ended_at`        | TEXT    | ISO timestamp when session ended (nullable)                   |
| `status`          | TEXT    | Session status: `pending`, `undone`, or `partial`             |
| `cwd`             | TEXT    | Working directory when command was run                        |
| `operation_count` | INTEGER | Total number of operations recorded                           |

**Indexes:**

```sql
CREATE INDEX idx_history_sessions_session_id ON history_sessions(session_id);
CREATE INDEX idx_history_sessions_started_at ON history_sessions(started_at DESC);
CREATE INDEX idx_history_sessions_status ON history_sessions(status);
```

### history_operations Table

Stores individual filesystem operations:

```sql
CREATE TABLE IF NOT EXISTS history_operations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,            -- FK to history_sessions.id
  operation_type TEXT NOT NULL,           -- 'copy', 'hardlink', 'convert', 'mkdir', 'remove', 'trash'
  occurred_at TEXT NOT NULL,              -- ISO timestamp
  source_path TEXT,                       -- Source file (nullable for mkdir/remove/trash)
  dest_path TEXT NOT NULL,                -- Destination file/directory
  created_dir INTEGER DEFAULT 0,          -- Boolean: 1 if mkdir created dir
  convert_format TEXT,                    -- Target format for convert ops
  FOREIGN KEY (session_id) REFERENCES history_sessions(id) ON DELETE CASCADE
);
```

| Column           | Type    | Description                                                               |
| ---------------- | ------- | ------------------------------------------------------------------------- |
| `id`             | INTEGER | Primary key (auto-increment)                                              |
| `session_id`     | INTEGER | Foreign key to `history_sessions.id`                                      |
| `operation_type` | TEXT    | Operation type: `copy`, `hardlink`, `convert`, `mkdir`, `remove`, `trash` |
| `occurred_at`    | TEXT    | ISO timestamp when operation occurred                                     |
| `source_path`    | TEXT    | Source file path (nullable for mkdir/remove/trash)                        |
| `dest_path`      | TEXT    | Destination file or directory path                                        |
| `created_dir`    | INTEGER | Boolean flag (1 if mkdir actually created the directory)                  |
| `convert_format` | TEXT    | Target audio format for convert operations (nullable)                     |

**Indexes:**

```sql
CREATE INDEX idx_history_operations_session ON history_operations(session_id);
CREATE INDEX idx_history_operations_type ON history_operations(operation_type);
```

### Entity Relationship

```mermaid
erDiagram
    history_sessions ||--o{ history_operations : contains
    history_sessions {
        INTEGER id PK
        TEXT session_id UK
        TEXT version
        TEXT command
        TEXT started_at
        TEXT ended_at
        TEXT status
        TEXT cwd
        INTEGER operation_count
    }
    history_operations {
        INTEGER id PK
        INTEGER session_id FK
        TEXT operation_type
        TEXT occurred_at
        TEXT source_path
        TEXT dest_path
        INTEGER created_dir
        TEXT convert_format
    }
```

## Mermaid Diagrams

### History Recording Flow

```mermaid
sequenceDiagram
    participant Action as Copy, clean, or delete
    participant Recorder as HistoryRecorder
    participant DB as SQLite
    Action->>Recorder: createHistorySession(command, db)
    Recorder->>DB: Insert history session
    loop For each operation
        Action->>Recorder: Record filesystem operation
        Recorder->>DB: Insert history operation
    end
    Action->>Recorder: close()
    Recorder->>DB: Store end time and operation count
```

### Session Lifecycle

Shows the complete lifecycle of a history session from start to finish:

```mermaid
stateDiagram-v2
    [*] --> Recording: createHistorySession()
    note right of Recording
        Generate session_id
        {timestamp}-{command}-{uuid}
        INSERT INTO history_sessions
    end note

    Recording --> Recording: recordCopy/Hardlink/Convert/Mkdir/Remove/Trash()
    note left of Recording
        INSERT INTO history_operations
    end note

    Recording --> Pending: close()
    note right of Pending
        UPDATE ended_at, operation_count
        Session available for undo
    end note

    Pending --> Undoing: executeUndo()

    Undoing --> Undone: All operations reversed
    Undoing --> Partial: Some operations failed
    Undoing --> Pending: All operations failed

    Undone --> [*]
    Partial --> [*]
```

### Undo Execution Flow

Shows how the undo command reads from database and reverses operations:

```mermaid
flowchart TD
    subgraph Command["Undo Command (undo.ts)"]
        U1["rfmedia undo [options]"]
        U2{--list flag?}
        U3[listUndoableSessions]
        U4{--session=id?}
        U5[loadSession by ID]
        U6[listSessions with limit=N]
        U7[Confirm with user]
        U8[executeUndo]
    end

    subgraph LoadSessions["Load Sessions"]
        L1["listSessions(db, {status: 'pending', limit: N})"]
        L3[Query history_sessions WHERE status='pending']
        L5[Return HistorySession array]
    end

    subgraph LoadOperations["Load Full Session"]
        O1["loadSession(db, sessionId)"]
        O3[Query history_operations WHERE session_id=?]
        O5[Return session with entries array]
    end

    subgraph Undo["Undo Operations (LIFO)"]
        R1[Reverse entries array]
        R2[For each entry]
        R3{Operation<br/>type?}
        R4["copy/hardlink/convert:<br/>unlink(dest_path)"]
        R5["mkdir (created=true):<br/>rmdir if empty"]
        R6["remove/trash:<br/>Warn - cannot restore"]
        R7[Record result]
        R8{More entries?}
    end

    subgraph UpdateStatus["Update Session Status"]
        S1{All succeeded?}
        S2["updateSessionStatus('undone')"]
        S3{All failed?}
        S4["Keep status='pending'"]
        S5["updateSessionStatus('partial')"]
    end

    subgraph Result["Return Result"]
        T1[UndoResult object]
        T2["sessions: UndoSessionResult[]"]
        T3["totalUndone, totalFailed, totalSkipped"]
    end

    %% Command flow
    U1 --> U2
    U2 -->|Yes| U3 --> T1
    U2 -->|No| U4
    U4 -->|Yes| U5
    U4 -->|No| U6
    U5 --> U7
    U6 --> U7
    U7 --> U8

    %% Load sessions
    U6 --> L1
    L1 --> L3 --> L5

    %% Load operations
    U5 --> O1
    O1 --> O3 --> O5

    %% Undo execution
    U8 --> R1 --> R2 --> R3
    R3 -->|copy/hardlink/convert| R4 --> R7
    R3 -->|mkdir| R5 --> R7
    R3 -->|remove/trash| R6 --> R7
    R7 --> R8
    R8 -->|Yes| R2
    R8 -->|No| S1

    %% Update status
    S1 -->|Yes| S2 --> T1
    S1 -->|No| S3
    S3 -->|Yes| S4 --> T1
    S3 -->|No| S5 --> T1

    %% Result
    T1 --> T2 --> T3

    %% Styling
    classDef command fill:#e3f2fd,stroke:#1565c0
    classDef load fill:#e8f5e9,stroke:#2e7d32
    classDef undo fill:#f3e5f5,stroke:#7b1fa2
    classDef status fill:#fce4ec,stroke:#c2185b
    classDef result fill:#fff3e0,stroke:#ef6c00
    classDef decision fill:#ffecb3,stroke:#ffa000

    class U1,U3,U7,U8 command
    class L1,L3,L5,O1,O3,O5 load
    class R1,R2,R4,R5,R6,R7 undo
    class S2,S4,S5 status
    class T1,T2,T3 result
    class U2,U4,R3,R8,S1,S3 decision
```

## Configuration

### Undo Configuration Options

Add to `.rfmedia.yaml` (default) or `.rfmedia.json`:

```yaml
undo:
  enabled: true
  retentionDays: 30
  maxSizeMB: 100
  database: null
```

| Option          | Type    | Default | Description                                               |
| --------------- | ------- | ------- | --------------------------------------------------------- |
| `enabled`       | boolean | `true`  | Enable/disable history recording                          |
| `retentionDays` | number  | `30`    | Accepted by the config loader; not currently enforced     |
| `maxSizeMB`     | number  | `100`   | Accepted by the config loader; not currently enforced     |
| `database`      | string  | `null`  | Path to SQLite database (defaults to `tracking.database`) |

## Usage Examples

### Viewing History Sessions

```bash
# List undoable sessions (status = 'pending')
rfmedia undo --list

# Output:
# Undoable sessions:
#
#   2026-01-18T10-30-45Z-copy-12345
#     Command: copy | Operations: 150 | Date: 1/18/2026, 10:30:45 AM
#
#   2026-01-18T09-15-22Z-copy-12346
#     Command: copy | Operations: 75 | Date: 1/18/2026, 9:15:22 AM
```

### Viewing Operations for a Session

Currently, detailed operation viewing requires direct database queries (see Database Analytics section below). The CLI shows summary information in the undo preview.

### Using the Undo Command

```bash
rfmedia undo [options]
```

| Option               | Description                                  |
| -------------------- | -------------------------------------------- |
| `-l, --last <N>`     | Undo the last N sessions (default: `1`)      |
| `-s, --session <id>` | Undo a specific session by ID                |
| `--list`             | List available undo sessions without undoing |
| `-f, --force`        | Skip confirmation prompt                     |

```bash
# Undo the most recent session
rfmedia undo

# Undo the last 3 sessions
rfmedia undo --last=3

# Undo a specific session by ID
rfmedia undo --session=2026-01-18T10-30-45Z-copy-12345

# Preview undo without executing (dry-run)
rfmedia undo --dry-run

# Skip confirmation prompt
rfmedia undo --force

# Combine options
rfmedia undo --last=2 --dry-run
```

### Querying Database for History Analytics

```bash
# Open the database with sqlite3
sqlite3 ~/.rfmedia/tracking.db

# List all sessions
SELECT session_id, command, status, operation_count, started_at
FROM history_sessions
ORDER BY started_at DESC
LIMIT 10;

# View operations for a specific session
SELECT ho.operation_type, ho.source_path, ho.dest_path, ho.occurred_at
FROM history_operations ho
JOIN history_sessions hs ON ho.session_id = hs.id
WHERE hs.session_id = '2026-01-18T10-30-45Z-copy-12345'
ORDER BY ho.occurred_at;

# Count operations by type for recent sessions
SELECT hs.session_id, ho.operation_type, COUNT(*) as count
FROM history_operations ho
JOIN history_sessions hs ON ho.session_id = hs.id
WHERE hs.started_at > datetime('now', '-7 days')
GROUP BY hs.session_id, ho.operation_type
ORDER BY hs.started_at DESC;

# Find sessions with convert operations
SELECT DISTINCT hs.session_id, hs.command, hs.started_at
FROM history_sessions hs
JOIN history_operations ho ON hs.id = ho.session_id
WHERE ho.operation_type = 'convert';

# Get total files created in the last 30 days
SELECT COUNT(*) as total_operations
FROM history_operations ho
JOIN history_sessions hs ON ho.session_id = hs.id
WHERE hs.started_at > datetime('now', '-30 days')
  AND ho.operation_type IN ('copy', 'hardlink', 'convert');
```

## Implementation Details

### HistoryRecorder

`createHistorySession(command, db)` inserts the session and returns its recorder.
The recorder saves each operation against that session and records its end time
and operation count when it closes.

### Database CRUD Operations

Key functions in `src/lib/db.ts`:

```typescript
// Session operations
function createHistorySession(db: DbConnection, params: CreateHistorySessionParams): number;
function findHistorySession(db: DbConnection, sessionId: string): DbHistorySession | null;
function getHistorySessions(db: DbConnection, filter?: HistorySessionFilter): DbHistorySession[];
function closeHistorySession(db: DbConnection, sessionId: number, endedAt: string, operationCount: number): void;
function updateHistorySessionStatus(db: DbConnection, sessionId: string, status: SessionStatus): void;

// Operation recording
function recordHistoryOperation(db: DbConnection, params: RecordHistoryOperationParams): void;
function getHistoryOperations(db: DbConnection, sessionId: number): DbHistoryOperation[];
```

### Integration with Copy Actions

The history recorder is integrated into copy actions:

```typescript
// In copy-album.ts or copy-filter.ts
async function executeCopyWithHistory(options: CopyOptions, db: DbConnection) {
  // Create history session
  const history = createHistorySession("copy", db);

  try {
    // Process files
    for (const file of files) {
      const destPath = await copyFile(file.source, file.dest);
      await history.recordCopy(file.source, destPath);
    }
  } finally {
    await history.close();
  }
}
```

## Troubleshooting

### Common Issues

#### 1. "No undoable sessions found"

**Cause:** All sessions have status `undone` or `partial`, or history is disabled.

**Solutions:**

```bash
# Check if history is enabled in config
cat .rfmedia.json | jq '.undo.enabled'

# Check database for all sessions (not just pending)
sqlite3 ~/.rfmedia/tracking.db "SELECT session_id, status FROM history_sessions"

# Verify history was recorded for recent operations
sqlite3 ~/.rfmedia/tracking.db \
  "SELECT COUNT(*) FROM history_sessions WHERE started_at > datetime('now', '-1 day')"
```

#### 2. "Session not found"

Check that the session ID and database path match the copy operation.

**Solutions:**

```bash
# List all session IDs
rfmedia undo --list

```

#### 3. "Failed to undo operation: ENOENT"

**Cause:** File was already deleted or moved.

**Solution:** This is normal - the system skips already-removed files and continues.

#### 4. "Directory not empty, skipping"

**Cause:** mkdir operation created a directory that now contains files from other operations.

**Solution:** This is expected behavior - only empty directories created by the session are removed during undo.

### Checking History State in Database

```bash
# Open database
sqlite3 ~/.rfmedia/tracking.db

# Check session counts by status
SELECT status, COUNT(*) as count
FROM history_sessions
GROUP BY status;

# Find sessions with failures
SELECT session_id, operation_count, started_at
FROM history_sessions
WHERE status = 'partial';

# Check for orphaned operations (should be 0)
SELECT COUNT(*)
FROM history_operations ho
LEFT JOIN history_sessions hs ON ho.session_id = hs.id
WHERE hs.id IS NULL;

# Verify foreign key constraints
PRAGMA foreign_key_check;

# Check database integrity
PRAGMA integrity_check;
```

### Recovery from Corrupted Database

First identify the active database used by `undo` (resolution order: `undo.database` →
`tracking.database` → existing `~/.config/rfmedia/tracking.db` → existing legacy
`~/.rfmedia/tracking.db`). Deleting the active database also removes tracking history and stored
inventory fingerprints; if both default files exist, removing only `~/.config/rfmedia/tracking.db`
causes subsequent commands to fall back to `~/.rfmedia/tracking.db`.

```bash
# Set DB_PATH to your active database (for example ~/.config/rfmedia/tracking.db)
DB_PATH=~/.config/rfmedia/tracking.db

# Backup existing database
cp "$DB_PATH" "${DB_PATH}.bak"

# Check integrity
sqlite3 "$DB_PATH" "PRAGMA integrity_check"

# If corrupted, remove the active database (and legacy fallback if present) so the next
# non-dry-run command recreates a fresh database
rm "$DB_PATH"
```

### Clearing History

Clear all undo history sessions from the active database without deleting operation tracking
tables:

```bash
DB_PATH=~/.config/rfmedia/tracking.db
sqlite3 "$DB_PATH" "DELETE FROM history_operations; DELETE FROM history_sessions;"
```

## Key Files

| File                   | Purpose                                                       |
| ---------------------- | ------------------------------------------------------------- |
| `src/lib/history.ts`   | HistoryRecorder class and session management                  |
| `src/lib/db.ts`        | Database CRUD operations for history tables                   |
| `src/lib/schema.sql`   | SQLite schema including history tables                        |
| `src/actions/undo.ts`  | Undo action implementation                                    |
| `src/commands/undo.ts` | Undo command CLI definition                                   |
| `src/types/history.ts` | TypeScript types for history system                           |
| `src/types/db.ts`      | Database types including DbHistorySession, DbHistoryOperation |
| `src/types/config.ts`  | Configuration types including UndoConfigOptions               |

## Related Documentation

- [Tracking System](tracking-system.md) - Tracking database, resume, and range expansion
