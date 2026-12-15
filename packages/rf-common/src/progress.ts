/**
 * Progress reporting utilities using listr2.
 *
 * Provides task list wrappers for long-running operations with:
 * - Visual spinners for scanning operations
 * - Automatic suppression in JSON mode
 */

import { Listr, PRESET_TIMER } from "listr2";
import type { ListrTask } from "listr2";

import { isMachineFormat } from "./output.js";

/**
 * Options for creating a task list.
 */
export interface TaskListOptions<T = Record<string, unknown>> {
  /** Whether to run tasks concurrently (default: false) */
  concurrent?: boolean;
  /** Whether to exit on error (default: true) */
  exitOnError?: boolean;
  /** Initial context object to pass to tasks */
  ctx?: T;
}

/**
 * Creates and runs a listr2 task list.
 *
 * Automatically uses silent renderer when JSON mode is enabled.
 *
 * @param tasks - Array of tasks to execute
 * @param options - Task list options
 * @returns Promise that resolves when all tasks complete
 */
export async function runTasks<T = Record<string, unknown>>(
  tasks: ListrTask<T>[],
  options: TaskListOptions<T> = {},
): Promise<void> {
  const { concurrent = false, exitOnError = true, ctx } = options;

  // Use silent renderer in machine-readable mode to suppress progress output
  if (isMachineFormat()) {
    const listr = new Listr<T, "silent">(tasks, {
      concurrent,
      exitOnError,
      renderer: "silent",
      ctx,
    });
    await listr.run();
    return;
  }

  // Default renderer with timer for non-JSON mode
  const listr = new Listr<T, "default">(tasks, {
    concurrent,
    exitOnError,
    renderer: "default",
    rendererOptions: {
      timer: PRESET_TIMER,
      collapseSubtasks: false,
    },
    ctx,
  });

  await listr.run();
}

/**
 * Wraps an async operation with a simple spinner task.
 *
 * Convenience function for single-operation progress display.
 * Automatically suppressed in JSON mode.
 *
 * @param title - Title to display while operation runs
 * @param operation - Async operation to execute
 * @returns Result of the operation
 */
export async function withSpinner<T>(title: string, operation: () => Promise<T>): Promise<T> {
  let result: T;

  await runTasks([
    {
      title,
      task: async () => {
        result = await operation();
      },
    },
  ]);

  return result!;
}
