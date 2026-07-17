// M5: import a ChatGPT sandbox artifact (zip) back to disk — safely (spec §13.4).
// We validate every entry BEFORE writing anything, extract to a temp staging dir,
// diff against the chosen target, and only overwrite on explicit user apply.
import { dialog, type BrowserWindow } from "electron";
import { Open } from "unzipper";
import { mkdtemp, mkdir, writeFile, readFile, rm, cp, readdir } from "node:fs/promises";
import { join, dirname, sep } from "node:path";
import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import { unsafeEntryPath, isSymlink } from "./importSafety";

const MAX_FILES = 20_000;
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;

export interface ImportChange { path: string; status: "added" | "modified" | "unchanged"; }
export interface ImportPreview { canceled: boolean; staging?: string; target?: string; changes?: ImportChange[]; }

async function walk(root: string, base = root): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full, base));
    else out.push(full.slice(base.length + 1).replace(/\\/g, "/"));
  }
  return out;
}

export async function importArtifact(win: BrowserWindow | null, name: string, base64: string): Promise<ImportPreview> {
  const buffer = Buffer.from(base64, "base64");
  const directory = await Open.buffer(buffer);
  const files = directory.files.filter((file) => file.type === "File");

  if (files.length > MAX_FILES) throw new Error("Archive has too many files.");
  let total = 0;
  for (const file of files) {
    if (unsafeEntryPath(file.path)) throw new Error(`Unsafe path in archive: ${file.path}`);
    if (isSymlink(file.externalFileAttributes)) throw new Error(`Archive contains a symlink: ${file.path}`);
    total += file.uncompressedSize ?? 0;
    if (total > MAX_TOTAL_BYTES) throw new Error("Archive is too large to extract.");
  }

  const picked = await dialog.showOpenDialog(win!, {
    title: "Import ChatGPT project into…",
    properties: ["openDirectory", "createDirectory"],
  });
  if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
  const target = picked.filePaths[0];

  // Extract to a temp staging dir. Re-check each resolved path can't escape staging.
  const staging = await mkdtemp(join(tmpdir(), "chatdex-import-"));
  for (const file of files) {
    const dest = join(staging, file.path);
    if (dest !== staging && !dest.startsWith(staging + sep)) throw new Error(`Path escaped staging: ${file.path}`);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, await file.buffer());
  }

  // Diff staging against target (nothing in target changes yet).
  const changes: ImportChange[] = [];
  for (const rel of await walk(staging)) {
    const targetPath = join(target, rel);
    if (!existsSync(targetPath)) { changes.push({ path: rel, status: "added" }); continue; }
    const [a, b] = await Promise.all([readFile(join(staging, rel)), readFile(targetPath)]);
    changes.push({ path: rel, status: a.equals(b) ? "unchanged" : "modified" });
  }
  return { canceled: false, staging, target, changes };
}

export async function applyImport(staging: string, target: string): Promise<{ ok: boolean }> {
  await cp(staging, target, { recursive: true, force: true });
  await rm(staging, { recursive: true, force: true });
  return { ok: true };
}
