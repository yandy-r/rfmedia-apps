/**
 * rfmedia logger: the @rfmedia/common logger, initialized with the
 * rfmedia-specific RF_MEDIA_DEBUG environment variable.
 *
 * All log output goes to stderr to keep stdout clean for data output.
 */

import { initLogger } from "@rfmedia/common";

initLogger({ debugEnvVar: "RF_MEDIA_DEBUG" });

export {
  setDebugMode,
  isDebugMode,
  setJsonMode,
  isJsonMode,
  formatDryRun,
  logInfo,
  logSuccess,
  logWarn,
  logError,
  logDebug,
  outputJson,
  output,
  outputSuccess,
  outputInlineSuccess,
  colors,
} from "@rfmedia/common";
