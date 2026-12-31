/**
 * Hardened filesystem primitives for private documents and plan artifacts.
 *
 * This is the canonical home for the private-file/private-directory mode
 * constants, the safe-path machinery, strict-default bounded readers, atomic
 * writers, and the `link()`-based exclusive lock. Plan I/O selects explicit
 * compatibility policies for foreign read bits and final-parent hardening;
 * credential, lock, and preset consumers retain the strict defaults.
 *
 * What stays outside it is a decision, not an omission. Domain serializers,
 * validators, error translation, and append-only audit behavior remain local.
 * `filesystem.ts`'s `0o600` is a transient staging floor that is later relaxed,
 * not a private-document mode, and must never import `PRIVATE_FILE_MODE`.
 *
 * Import from this barrel; the submodules have no supported deep-import path.
 */

export { hasErrorCode, SecureStoreError } from "./errors.js";
export type { SecureStoreErrorCode } from "./errors.js";

export {
  prepareSafeParent,
  PRIVATE_FILE_MODE,
  readBoundedPrivateFile,
  readBoundedPrivateFileSync,
  sameIdentity,
  SECURE_STORE_MAX_PATH_LENGTH,
} from "./paths.js";
export type { FileIdentity } from "./paths.js";

export {
  createPrivateFileAtomically,
  removeOrphanedTemporaryFiles,
  replacePrivateFileAtomically,
  syncDirectory,
} from "./atomic.js";
export {
  acquireExclusiveLock,
  SECURE_STORE_LOCK_MAX_AGE_MS,
  SECURE_STORE_UUID_PATTERN,
} from "./lock.js";
export type { SecureStoreLock, SecureStoreLockRecord } from "./lock.js";
