/**
 * The config error type, kept apart from the zod schemas so that error
 * formatting does not load them.
 */

/**
 * Custom error class for configuration validation errors.
 */
export class ConfigError extends Error {
  /** Path to the config file that caused the error */
  readonly configPath: string;
  /** JSON path to the invalid property (e.g., "copy.workers") */
  readonly propertyPath?: string;

  constructor(message: string, configPath: string, propertyPath?: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ConfigError";
    this.configPath = configPath;
    this.propertyPath = propertyPath;
  }
}

/**
 * Returns a human-readable type description for error messages.
 * Handles JavaScript quirks where typeof null === 'object'.
 */
export function describeType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
