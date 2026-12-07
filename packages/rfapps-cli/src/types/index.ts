/**
 * Type exports for rfapps CLI.
 *
 * Re-exports only the types that callers import through this barrel. Import
 * anything else directly from its source module (`./options.js`, `./plan.js`, etc.).
 *
 * @module rfapps-cli/types
 */

// Option types
export type {
  GlobalOptions,
  ServiceTargetOptions,
  ComposeOptions,
  PullOptions,
  BuildOptions,
  DeployOptions,
  StopOptions,
  RebuildOptions,
  DeleteOptions,
  PruneOptions,
  StatusOptions,
  HealthOptions,
  Profile,
  EnvToolExecConfig,
} from "./options.js";

// Helper functions
export { getEnvToolExecConfig } from "./options.js";

// Result types
export type {
  HealthStatus,
  ContainerState,
  ServiceStatus,
  ResourceStats,
  StatusResult,
  PullResult,
  BuildResult,
  DeployResult,
  StopResult,
  RebuildResult,
  DeleteResult,
  PruneResult,
  FailedOperation,
  HealthCommandResult,
} from "./results.js";

// Pre-deploy conflict validation types
export { CONFLICT_VALIDATION_SCHEMA_VERSION } from "./validation.js";
export type {
  ConflictValidationCheckKind,
  ConflictValidationFailure,
  ConflictValidationCheck,
  PortInterval,
  DesiredPortClaim,
  ConflictMountProjection,
  ConflictValidationScope,
  DesiredServiceProjection,
  ConflictDesiredState,
  ConflictValidationInput,
  ConflictValidationResult,
} from "./validation.js";

// Config types
export type { RfappsConfig, PartialRfappsConfig } from "./config.js";
export type { TagPath, TagIndex } from "./tags.js";

// Plan types
export type { ServiceChange, PlanSummary, DeploymentPlan, ApplyResult } from "./plan.js";
export type {
  ChangeDimension,
  PlanProvenance,
  PlanIntelligence,
  PlanBaselineResult,
} from "./plan-intelligence.js";

// Drift types
export type { DriftCategory, ServiceDrift, DriftResult } from "./drift.js";

// Reconciliation types
export {
  RECONCILE_MAX_SERVICES,
  RECONCILE_MAX_SERVICE_NAME_LENGTH,
  RECONCILE_SCHEMA_VERSION,
} from "./reconcile.js";
export type {
  ReconcileOutcome,
  ReconcileDriftProjection,
  ReconcileAutomationDecision,
  ReconcileResult,
} from "./reconcile.js";

// Lint types
export type {
  LintSeverity,
  LintFailOn,
  LintRuleId,
  LintFindingGroup,
  LintFinding,
  LintSummary,
  LintResult,
  LintIgnoreEntry,
  LintComposeConfig,
} from "./lint.js";

// Parallel execution types
export type { DependencyGraph } from "./parallel.js";

// Staged rollout types
export type {
  StagedExecutionContext,
  StagedPlan,
  StagedRolloutReport,
  StagedRolloutSummary,
} from "./staged.js";
export { isStagedFailurePolicy } from "./staged.js";

// State types
export type {
  DeploymentAction,
  ConfigSnapshot,
  StateEntry,
  GenerationEntry,
  GenerationsOptions,
  GenerationsResult,
  HistoryOptions,
  RollbackOptions,
  RollbackResult,
  HistoryResult,
} from "./state.js";
