// Pure zip-entry safety checks (no Electron import) so they can be unit-tested
// and reused. Security boundary: reject anything that could escape the target.
import { isAbsolute, normalize } from "node:path";

/** True if a zip entry path is unsafe to extract (traversal / absolute / drive). */
export function unsafeEntryPath(entryPath: string): boolean {
  if (!entryPath) return true;
  if (isAbsolute(entryPath)) return true;
  if (/^[a-zA-Z]:/.test(entryPath)) return true; // Windows drive letter
  const norm = normalize(entryPath).replace(/\\/g, "/");
  return norm === ".." || norm.startsWith("../") || norm.includes("/../");
}

/** True if the zip's external attributes mark the entry as a symlink. */
export function isSymlink(externalAttributes: number | undefined): boolean {
  if (!externalAttributes) return false;
  const unixMode = externalAttributes >>> 16;
  return (unixMode & 0o170000) === 0o120000;
}
