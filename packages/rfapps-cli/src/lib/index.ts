/**
 * Library exports for rfapps CLI.
 *
 * Re-exports only the lib utilities that callers import through this barrel.
 * Import anything else directly from its source module.
 *
 * @module rfapps-cli/lib
 */

// Service utilities (now config-driven, no hardcoded constants)
export { expandServicesWithSidecars, autoDetectProfiles, isValidProfile } from "./services.js";

// Docker execution utilities
export {
  execDockerCompose,
  listContainers,
  getContainerStats,
  pullImages,
  buildImages,
  startServices,
  stopServices,
  downServices,
  removeServices,
  pruneImages,
  pruneVolumes,
  getComposeServices,
  getRunningContainers,
  getRunningServiceContainerMap,
  getComposeConfig,
  getCanonicalComposeConfigEvidence,
  removeImage,
  isImageInUse,
  imageExists,
  inspectContainers,
} from "./docker.js";

// Configuration utilities
export { loadConfig, applyCliOverrides, getStateDbPath } from "./config.js";

// Validation utilities
export { parseComposeFile } from "./validation.js";

// Unified service-targeting selector (`-s`, `--services`, `-g`, `--tag`)
export { applyTagAxis, explicitSelectorFlagNames } from "./selector.js";

// Hierarchical service tagging: grammar, index, and suggestions
export { findClosestTag, getTagIndex } from "./tags/index.js";

// Pre-deploy conflict validation
export { formatConflictValidationText } from "./conflict-validation.js";

// Plan utilities
export { generatePlan } from "./plan-generator.js";

// Compose project identity
export { resolveComposeProjectIdentity } from "./identity.js";

// Security audit utilities
export {
  evaluateSecurityAudit,
  formatAuditText,
  parseAuditFailOn,
  shouldFailAudit,
} from "./security-audit.js";

// Image vulnerability scanning utilities
export {
  formatScanText,
  resolveScanSettings,
  resolveScanTargets,
  runSecurityScan,
} from "./security-scan.js";

// Compose security hardening utilities
export {
  applyHardenPatches,
  buildHardenOverride,
  buildHardenSummary,
  detectReformat,
  evaluateHardening,
  filterWritableProposals,
  formatHardenRulesCatalog,
  formatHardenText,
  normalizeHardenSuppressions,
  parseHardenRuleIds,
} from "./hardening.js";

// Doctor utilities
export {
  buildDoctorSummary,
  formatDoctorText,
  parseDoctorFailOn,
  runDoctorChecks,
  shouldFailDoctor,
  sortDoctorFindings,
} from "./doctor/index.js";

// Dependency readiness utilities
export { waitForDependencyReadiness } from "./health.js";

// Interactive service resolution helper
export { resolveServicesWithInteractive } from "./interactive-selection.js";

// Database utilities
export { getDefaultDatabasePath, initializeDatabase, closeDatabase } from "./db.js";

export type { DbConnection } from "./db.js";

// State storage utilities
export {
  recordDeployment,
  recordDeployments,
  getLatestDeployment,
  GENERATION_ACTIONS,
} from "./state-storage.js";

// State database reconstruction primitives
export {
  probeStateDatabase,
  openReadOnlyStateDatabase,
  readLatestRecordedImageIds,
  backupStateDatabase,
  buildReplacementDatabasePath,
  defaultBackupPath,
  carryOverState,
  swapStateDatabase,
} from "./state-rebuild.js";

// Shared runtime observation engine (container -> state row)
export { captureRuntimeBaseline, toBaselineEntry } from "./runtime-baseline.js";
export type { RuntimeBaseline } from "./runtime-baseline.js";

// State query utilities
export {
  getDeploymentHistory,
  findRollbackTarget,
  findDeploymentById,
  getSuccessfulDeploymentCount,
  getDeploymentCount,
} from "./state-queries.js";

// Generation snapshot utilities (Nix-style generational state)
export {
  createGeneration,
  getGenerations,
  findGenerationByNumber,
  findLatestGenerationByImageId,
  findGenerationAtTime,
  getGenerationCount,
} from "./generations.js";

// Action helpers (shared utilities for deploy/rebuild actions)
export { inspectContainersWithRetry, resolveActionContext } from "./action-helpers.js";
export type { ActionContext, ActionContextRequest, ActionProfileMode } from "./action-helpers.js";

// Dependency graph utilities
export { computeExecutionPhases } from "./dependency-graph.js";

// Parallel executor utilities
export { executeParallelPhases, formatExecutionPlan } from "./parallel-executor.js";

// Staged rollout coordinator
export {
  planStagedBatches,
  executeStagedRollout,
  summarizeStagedRollout,
  formatStagedPlan,
  formatStagedEvent,
  formatStagedSummary,
  stagedExceedsLockStaleness,
} from "./staged-rollout.js";

// Staged batch health gate
export { waitForBatchReady, createBatchObserver } from "./staged-gate.js";

// Error classes and utilities
export * from "./errors.js";

// Formatter utilities
export { formatOutput } from "./formatters/index.js";
