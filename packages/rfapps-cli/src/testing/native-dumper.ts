/** Skip helper for tests that need the static busybox used by captureEffectiveEnvironment. */

import type { TestContext } from "vitest";

import { resolveConfiguredEnvironmentDumper } from "../lib/env-tools.js";

const SKIP_REASON =
  "no safe static busybox at /usr/bin/busybox or /bin/busybox (see docs/lefthook-usage.md)";

async function shouldSkip(): Promise<boolean> {
  // GitHub Actions must run these tests, so a missing dumper fails there instead of skipping.
  if (process.env["GITHUB_ACTIONS"] === "true") return false;
  try {
    await resolveConfiguredEnvironmentDumper();
    return false;
  } catch {
    process.stderr.write(`Skipping native environment dumper tests: ${SKIP_REASON}\n`);
    return true;
  }
}

const skip = await shouldSkip();

/** Call first in a test that captures the effective environment. */
export function skipWithoutNativeDumper(context: TestContext): void {
  context.skip(skip, SKIP_REASON);
}
