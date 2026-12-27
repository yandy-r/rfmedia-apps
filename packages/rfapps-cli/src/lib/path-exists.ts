import { access, constants } from "node:fs/promises";

/** Returns whether a path exists. Any access failure, not only ENOENT, counts as missing. */
export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}
