/**
 * Types for interactive service selection feature.
 *
 * Provides type definitions for the interactive multi-select service menu
 * that triggers when no service targeting flags are provided in a TTY environment.
 */

import type { ContainerState, HealthStatus } from "./results.js";

/**
 * Service display information for interactive selection UI.
 *
 * Contains all the data needed to render a service in the multi-select menu,
 * including its current state and a pre-formatted display label.
 */
export interface ServiceDisplayInfo {
  /** Service name from compose file */
  name: string;
  /** Current container state (running/exited/created/etc) */
  state: ContainerState;
  /** Health check status (healthy/unhealthy/starting/none) */
  health: HealthStatus;
  /** Formatted string for UI display with status indicator */
  displayLabel: string;
}
