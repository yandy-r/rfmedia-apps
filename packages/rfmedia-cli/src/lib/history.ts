/** Records filesystem operations in SQLite for later undo. */
import { randomUUID } from "node:crypto";

import { logDebug, logWarn } from "./logger.js";
import { getLoadedConfig } from "./loaded-config.js";
import {
  createHistorySession as createHistorySessionInDb,
  recordHistoryOperation,
  closeHistorySession as closeHistorySessionInDb,
  findHistorySession,
  getHistorySessions,
  getHistoryOperations,
  updateHistorySessionStatus as updateHistorySessionStatusInDb,
} from "./db.js";
import type {
  DbConnection,
  RecordHistoryOperationParams,
  DbHistoryOperation,
  HistorySessionFilter,
} from "../types/db.js";
import type {
  ConvertFormat,
  HistoryEntry,
  HistorySession,
  ListSessionsOptions,
  SessionStatus,
} from "../types/index.js";

/**
 * Current history format version.
 * Increment when making breaking changes to the format.
 */
const HISTORY_VERSION = "1";

export function isHistoryEnabled(): boolean {
  const config = getLoadedConfig();
  return config.undo?.enabled !== false;
}

/**
 * Generates a session ID from the current timestamp, command, and PID.
 *
 * @param command - Command name (e.g., "copy", "clean")
 * @returns Session ID (unique per invocation)
 */
function generateSessionId(command: string): string {
  const now = new Date();
  const timestamp = now
    .toISOString()
    .replace(/:/g, "-")
    .replace(/\.\d{3}Z$/, "Z");
  return `${timestamp}-${command}-${randomUUID()}`;
}

export class HistoryRecorder {
  private operationCount = 0;
  private closed = false;

  constructor(
    private readonly sessionId: string,
    private readonly db: DbConnection,
    private readonly dbSessionId: number,
  ) {}

  getId(): string {
    return this.sessionId;
  }

  getOperationCount(): number {
    return this.operationCount;
  }

  /**
   * Records a copy operation.
   *
   * @param src - Source file path
   * @param dest - Destination file path
   */
  async recordCopy(src: string, dest: string): Promise<void> {
    await this.recordEntry({
      op: "copy",
      at: new Date().toISOString(),
      src,
      dest,
    });
  }

  /**
   * Records a hardlink operation.
   *
   * @param src - Source file path
   * @param dest - Destination file path (the link)
   */
  async recordHardlink(src: string, dest: string): Promise<void> {
    await this.recordEntry({
      op: "hardlink",
      at: new Date().toISOString(),
      src,
      dest,
    });
  }

  /**
   * Records a file conversion operation.
   *
   * @param src - Source file path
   * @param dest - Destination file path (converted file)
   * @param format - Target audio format
   */
  async recordConvert(src: string, dest: string, format: ConvertFormat): Promise<void> {
    await this.recordEntry({
      op: "convert",
      at: new Date().toISOString(),
      src,
      dest,
      fmt: format,
    });
  }

  /**
   * Records a directory creation operation.
   *
   * @param path - Directory path
   * @param wasCreated - True if directory was actually created (didn't exist)
   */
  async recordMkdir(path: string, wasCreated: boolean): Promise<void> {
    await this.recordEntry({
      op: "mkdir",
      at: new Date().toISOString(),
      dest: path,
      created: wasCreated,
    });
  }

  /**
   * Records a file/directory removal operation.
   *
   * @param path - Path that was removed
   */
  async recordRemove(path: string): Promise<void> {
    await this.recordEntry({
      op: "remove",
      at: new Date().toISOString(),
      dest: path,
    });
  }

  /**
   * Records a file/directory trash operation.
   *
   * @param path - Path that was moved to trash
   */
  async recordTrash(path: string): Promise<void> {
    await this.recordEntry({
      op: "trash",
      at: new Date().toISOString(),
      dest: path,
    });
  }

  private async recordEntry(entry: HistoryEntry): Promise<void> {
    if (this.closed) return;

    try {
      this.recordEntryToDb(entry);
      this.operationCount++;
    } catch (error) {
      logWarn(`Failed to record history entry: ${(error as Error).message}`);
    }
  }

  private recordEntryToDb(entry: HistoryEntry): void {
    const params: RecordHistoryOperationParams = {
      sessionId: this.dbSessionId,
      operationType: entry.op,
      occurredAt: entry.at,
      destPath: entry.dest,
    };

    // Add operation-specific fields
    if ("src" in entry) params.sourcePath = entry.src;
    if ("fmt" in entry) params.convertFormat = entry.fmt;
    if ("created" in entry) params.createdDir = entry.created;

    recordHistoryOperation(this.db, params);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;

    try {
      closeHistorySessionInDb(
        this.db,
        this.dbSessionId,
        new Date().toISOString(),
        this.operationCount,
      );
      logDebug(`Closed history session: ${this.sessionId} (${this.operationCount} operations)`);
    } catch (error) {
      logWarn(`Failed to close history session: ${(error as Error).message}`);
    }
  }
}

export function createHistorySession(command: string, db: DbConnection): HistoryRecorder {
  const sessionId = generateSessionId(command);
  const dbSessionId = createHistorySessionInDb(db, {
    sessionId,
    version: HISTORY_VERSION,
    command,
    startedAt: new Date().toISOString(),
    cwd: process.cwd(),
  });
  return new HistoryRecorder(sessionId, db, dbSessionId);
}

/**
 * Converts a database history operation to a HistoryEntry.
 *
 * @param dbOp - Database operation record
 * @returns History entry
 */
function convertDbOperationToEntry(dbOp: DbHistoryOperation): HistoryEntry {
  switch (dbOp.operation_type) {
    case "copy":
      return {
        op: "copy",
        at: dbOp.occurred_at,
        src: dbOp.source_path!,
        dest: dbOp.dest_path,
      };
    case "hardlink":
      return {
        op: "hardlink",
        at: dbOp.occurred_at,
        src: dbOp.source_path!,
        dest: dbOp.dest_path,
      };
    case "convert":
      return {
        op: "convert",
        at: dbOp.occurred_at,
        src: dbOp.source_path!,
        dest: dbOp.dest_path,
        fmt: dbOp.convert_format! as ConvertFormat,
      };
    case "mkdir":
      return {
        op: "mkdir",
        at: dbOp.occurred_at,
        dest: dbOp.dest_path,
        created: dbOp.created_dir === 1,
      };
    case "remove":
      return {
        op: "remove",
        at: dbOp.occurred_at,
        dest: dbOp.dest_path,
      };
    case "trash":
      return {
        op: "trash",
        at: dbOp.occurred_at,
        dest: dbOp.dest_path,
      };
  }
}

/**
 * Lists sessions from database.
 *
 * @param db - Database connection
 * @param options - Filter and limit options
 * @returns Array of session info objects (header + metadata)
 */
export function listSessions(db: DbConnection, options?: ListSessionsOptions): HistorySession[] {
  const filter: HistorySessionFilter = {
    status: options?.status,
    command: options?.command,
    limit: options?.limit,
  };

  const dbSessions = getHistorySessions(db, filter);

  return dbSessions.map((dbSession) => ({
    id: dbSession.session_id,
    header: {
      _header: true,
      version: dbSession.version,
      command: dbSession.command,
      startedAt: dbSession.started_at,
      endedAt: dbSession.ended_at ?? undefined,
      status: dbSession.status,
      cwd: dbSession.cwd,
      operationCount: dbSession.operation_count,
    },
    entries: [],
    dbSessionId: dbSession.id,
  }));
}

export function loadSession(db: DbConnection, sessionIdStr: string): HistorySession {
  const dbSession = findHistorySession(db, sessionIdStr);
  if (!dbSession) {
    throw new Error(`Session not found: ${sessionIdStr}`);
  }

  // Load operations and convert to HistoryEntry format
  const dbOperations = getHistoryOperations(db, dbSession.id);
  const entries: HistoryEntry[] = dbOperations.map(convertDbOperationToEntry);

  return {
    id: dbSession.session_id,
    header: {
      _header: true,
      version: dbSession.version,
      command: dbSession.command,
      startedAt: dbSession.started_at,
      endedAt: dbSession.ended_at ?? undefined,
      status: dbSession.status,
      cwd: dbSession.cwd,
      operationCount: dbSession.operation_count,
    },
    entries,
    dbSessionId: dbSession.id,
  };
}

export function updateSessionStatus(
  db: DbConnection,
  sessionId: string,
  status: SessionStatus,
): void {
  updateHistorySessionStatusInDb(db, sessionId, status);
}
