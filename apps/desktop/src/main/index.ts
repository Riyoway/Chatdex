import { app, BrowserWindow, dialog, ipcMain, Menu, shell, session } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile, cp, rm } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import archiver from "archiver";
import simpleGit from "simple-git";
import { startBridge, sendToExtension, installNativeHost, bridgeStatus } from "./bridge";
import { importArtifact, applyImport } from "./import";

const __dirname = dirname(fileURLToPath(import.meta.url));

const processes = new Map<string, ChildProcessWithoutNullStreams>();
let mainWindow: BrowserWindow | null = null;
let activeWorkspace: string | null = null;

// A clean desktop-Chrome identity. Google blocks OAuth from anything that looks like an
// embedded/Electron browser ("This browser or app may not be secure"), including the login
// popup — which otherwise used Electron's default UA. We present real Chrome everywhere.
// Derived from Electron's actual Chromium version so the claimed version matches the engine.
const CHROME_VERSION = process.versions.chrome || "131.0.0.0";
const CHROME_MAJOR = CHROME_VERSION.split(".")[0];
const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_VERSION} Safari/537.36`;

function applyChromeIdentity(): void {
  // Affects every window (including the Google OAuth popup) by default.
  app.userAgentFallback = CHROME_UA;
  const spoof = (sess: Electron.Session): void => {
    sess.setUserAgent(CHROME_UA); // clean UA for the whole session (no request tampering)
    // Client-hint rewrite ONLY for Google auth — that's the only place it's needed, and we
    // must not touch chatgpt.com's own requests (avoids interfering with Cloudflare/Envoy).
    sess.webRequest.onBeforeSendHeaders((details, callback) => {
      let host = "";
      try { host = new URL(details.url).hostname; } catch { /* leave blank */ }
      if (!host.endsWith("google.com")) { callback({ requestHeaders: details.requestHeaders }); return; }
      const headers = details.requestHeaders;
      headers["User-Agent"] = CHROME_UA;
      headers["sec-ch-ua"] = `"Google Chrome";v="${CHROME_MAJOR}", "Chromium";v="${CHROME_MAJOR}", "Not_A Brand";v="24"`;
      headers["sec-ch-ua-mobile"] = "?0";
      headers["sec-ch-ua-platform"] = '"Windows"';
      callback({ requestHeaders: headers });
    });
  };
  spoof(session.fromPartition("persist:chatgpt"));
  spoof(session.defaultSession); // covers a login popup opened in the default session
}

const EXCLUDED_DIRECTORY_NAMES = new Set([
  ".git",
  "node_modules",
  ".next",
  ".nuxt",
  ".output",
  "dist",
  "build",
  "out",
  "target",
  "coverage",
  ".cache",
  ".parcel-cache",
  ".turbo",
  "__pycache__",
  ".venv",
  "venv",
  ".gradle",
  ".idea",
]);

const SENSITIVE_FILE_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^id_rsa$/i,
  /^id_ed25519$/i,
  /^credentials\.json$/i,
  /^service-account.*\.json$/i,
  /^cookies\.txt$/i,
  /^\.npmrc$/i,
  /^\.pypirc$/i,
];

interface TreeNode {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: TreeNode[];
}

interface ProjectInspection {
  path: string;
  name: string;
  branch: string | null;
  packageManager: string | null;
  framework: string | null;
  languages: string[];
  scripts: Record<string, string>;
  gitChangedFiles: number;
}

interface ProcessRunRequest {
  command: string;
  cwd: string;
  taskId?: string;
}

interface CodexRunRequest {
  prompt: string;
  cwd: string;
  access: "read-only" | "workspace-write" | "full-access" | "ask";
  model?: string;
  taskId?: string;
}

interface HandoffRequest {
  path: string;
  instruction?: string;
  attachments?: string[];
}

interface PullRequestItem {
  number: number;
  title: string;
  state: string;
  headRefName: string;
  url: string;
  updatedAt: string;
  author?: { login?: string; name?: string } | null;
}

function isSensitiveFile(name: string): boolean {
  return SENSITIVE_FILE_PATTERNS.some((pattern) => pattern.test(name));
}

// Parse pasted cookie input: either a bare session-token value, or `name=value` pairs
// separated by `;` / newlines (e.g. copied from DevTools or a cookie exporter).
function parseCookieInput(raw: string): Array<{ name: string; value: string }> {
  const text = raw.trim();
  if (!text) return [];
  if (!text.includes("=")) return [{ name: "__Secure-next-auth.session-token", value: text }];
  return text.split(/[;\n]+/).map((pair) => pair.trim()).filter(Boolean).map((pair) => {
    const idx = pair.indexOf("=");
    return { name: pair.slice(0, idx).trim(), value: pair.slice(idx + 1).trim() };
  }).filter((cookie) => cookie.name && cookie.value);
}

// Relay deny-list (spec §12.4): localhost, loopback, link-local, and private ranges.
const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i, /^127\./, /^0\.0\.0\.0$/, /^169\.254\./,
  /^10\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^\[?::1\]?$/,
];
function isBlockedHost(host: string): boolean {
  return BLOCKED_HOST_PATTERNS.some((pattern) => pattern.test(host));
}

function isPathInside(parent: string, target: string): boolean {
  const parentResolved = resolve(parent);
  const targetResolved = resolve(target);
  return targetResolved === parentResolved || targetResolved.startsWith(`${parentResolved}${sep}`);
}

function assertWorkspacePath(target: string): string {
  if (!activeWorkspace) {
    throw new Error("No workspace is currently selected.");
  }
  const resolved = resolve(target);
  if (!isPathInside(activeWorkspace, resolved)) {
    throw new Error("The requested path is outside the selected workspace.");
  }
  return resolved;
}

async function detectCommand(command: string): Promise<boolean> {
  return await new Promise((resolveCommand) => {
    const detector = process.platform === "win32" ? "where" : "which";
    const child = spawn(detector, [command], { windowsHide: true });
    child.on("error", () => resolveCommand(false));
    child.on("exit", (code) => resolveCommand(code === 0));
  });
}

async function runCapture(executable: string, args: string[], cwd?: string): Promise<{ stdout: string; stderr: string; code: number }> {
  return await new Promise((resolveRun, rejectRun) => {
    const child = spawn(executable, args, { cwd, env: process.env, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on("error", rejectRun);
    child.on("close", (code) => resolveRun({ stdout, stderr, code: code ?? 1 }));
  });
}

async function buildTree(root: string, maxDepth = 4, currentDepth = 0): Promise<TreeNode[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const nodes: TreeNode[] = [];

  for (const entry of entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name);
  })) {
    if (entry.isDirectory() && EXCLUDED_DIRECTORY_NAMES.has(entry.name)) continue;
    if (isSensitiveFile(entry.name)) continue;

    const fullPath = join(root, entry.name);
    const node: TreeNode = {
      name: entry.name,
      path: fullPath,
      type: entry.isDirectory() ? "directory" : "file",
    };

    if (entry.isDirectory() && currentDepth < maxDepth) {
      try {
        node.children = await buildTree(fullPath, maxDepth, currentDepth + 1);
      } catch {
        node.children = [];
      }
    }
    nodes.push(node);
  }

  return nodes;
}

function detectPackageManager(projectPath: string): string | null {
  if (existsSync(join(projectPath, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(projectPath, "yarn.lock"))) return "yarn";
  if (existsSync(join(projectPath, "bun.lock")) || existsSync(join(projectPath, "bun.lockb"))) return "bun";
  if (existsSync(join(projectPath, "package-lock.json"))) return "npm";
  if (existsSync(join(projectPath, "Cargo.lock"))) return "cargo";
  if (existsSync(join(projectPath, "uv.lock"))) return "uv";
  if (existsSync(join(projectPath, "poetry.lock"))) return "poetry";
  return null;
}

function detectFramework(packageJson: Record<string, unknown>): string | null {
  const dependencies = {
    ...((packageJson.dependencies as Record<string, string> | undefined) ?? {}),
    ...((packageJson.devDependencies as Record<string, string> | undefined) ?? {}),
  };
  if (dependencies.next) return "Next.js";
  if (dependencies.electron) return "Electron";
  if (dependencies["@tauri-apps/api"]) return "Tauri";
  if (dependencies.vite && dependencies.react) return "React + Vite";
  if (dependencies.vue) return "Vue";
  if (dependencies.svelte) return "Svelte";
  if (dependencies.express) return "Express";
  return null;
}

async function inspectProject(projectPath: string): Promise<ProjectInspection> {
  const resolved = assertWorkspacePath(projectPath);
  let packageJson: Record<string, unknown> = {};
  const packagePath = join(resolved, "package.json");

  if (existsSync(packagePath)) {
    try {
      packageJson = JSON.parse(await readFile(packagePath, "utf8")) as Record<string, unknown>;
    } catch {
      packageJson = {};
    }
  }

  const languageExtensions = new Set<string>();
  const extensionLanguage: Record<string, string> = {
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".rs": "Rust",
    ".py": "Python",
    ".go": "Go",
    ".java": "Java",
    ".kt": "Kotlin",
    ".swift": "Swift",
    ".cpp": "C++",
    ".c": "C",
  };

  async function scanLanguages(dir: string, depth: number): Promise<void> {
    if (depth > 3 || languageExtensions.size >= 5) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && EXCLUDED_DIRECTORY_NAMES.has(entry.name)) continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        await scanLanguages(fullPath, depth + 1);
      } else {
        const language = extensionLanguage[extname(entry.name).toLowerCase()];
        if (language) languageExtensions.add(language);
      }
    }
  }

  await scanLanguages(resolved, 0);

  let branch: string | null = null;
  let gitChangedFiles = 0;
  try {
    const git = simpleGit(resolved);
    const isRepo = await git.checkIsRepo();
    if (isRepo) {
      branch = (await git.branchLocal()).current || null;
      gitChangedFiles = (await git.status()).files.length;
    }
  } catch {
    branch = null;
  }

  return {
    path: resolved,
    name: typeof packageJson.name === "string" ? packageJson.name : basename(resolved),
    branch,
    packageManager: detectPackageManager(resolved),
    framework: detectFramework(packageJson),
    languages: [...languageExtensions],
    scripts: (packageJson.scripts as Record<string, string> | undefined) ?? {},
    gitChangedFiles,
  };
}

// Resolved once at startup to the user's real default shell. On Windows we prefer
// PowerShell 7 (pwsh) — the modern default many devs use — over Windows PowerShell,
// falling back to cmd. On Unix we honor $SHELL. Profile IS loaded so aliases/functions
// behave like the user's own terminal. ponytail: detect-once; add a Settings override if
// someone needs a shell the heuristic misses.
let resolvedShell: { executable: string; prefix: string[] } | null = null;

async function detectShell(): Promise<void> {
  if (process.platform === "win32") {
    if (await detectCommand("pwsh")) resolvedShell = { executable: "pwsh", prefix: ["-NoLogo", "-Command"] };
    else if (await detectCommand("powershell")) resolvedShell = { executable: "powershell.exe", prefix: ["-NoLogo", "-Command"] };
    else resolvedShell = { executable: process.env.COMSPEC || "cmd.exe", prefix: ["/d", "/s", "/c"] };
    return;
  }
  const shellPath = process.env.SHELL || "/bin/bash";
  resolvedShell = { executable: shellPath, prefix: ["-lc"] };
}

function shellInvocation(command: string): { executable: string; args: string[] } {
  const shell = resolvedShell ?? (process.platform === "win32"
    ? { executable: "powershell.exe", prefix: ["-NoLogo", "-Command"] }
    : { executable: process.env.SHELL || "/bin/bash", prefix: ["-lc"] });
  return { executable: shell.executable, args: [...shell.prefix, command] };
}

function startTrackedProcess(
  command: string,
  executable: string,
  args: string[],
  cwd: string,
  taskId: string = randomUUID(),
): string {
  if (!mainWindow) throw new Error("The application window is unavailable.");

  const child = spawn(executable, args, {
    cwd,
    env: process.env,
    windowsHide: true,
  });
  processes.set(taskId, child);

  mainWindow.webContents.send("process:event", {
    type: "started",
    taskId,
    command,
  });

  child.stdout.on("data", (chunk: Buffer) => {
    mainWindow?.webContents.send("process:event", {
      type: "output",
      taskId,
      stream: "stdout",
      data: chunk.toString(),
    });
  });

  child.stderr.on("data", (chunk: Buffer) => {
    mainWindow?.webContents.send("process:event", {
      type: "output",
      taskId,
      stream: "stderr",
      data: chunk.toString(),
    });
  });

  child.on("error", (error) => {
    mainWindow?.webContents.send("process:event", {
      type: "output",
      taskId,
      stream: "stderr",
      data: `${error.message}\n`,
    });
  });

  child.on("close", (code, signal) => {
    processes.delete(taskId);
    mainWindow?.webContents.send("process:event", {
      type: "completed",
      taskId,
      exitCode: code,
      signal,
    });
  });

  return taskId;
}

async function createArchive(sourcePath: string, destination: string): Promise<{ files: number; size: number }> {
  await mkdir(dirname(destination), { recursive: true });

  return await new Promise((resolveArchive, rejectArchive) => {
    let fileCount = 0;
    const output = createWriteStream(destination);
    const archive = archiver("zip", { zlib: { level: 9 } });

    output.on("close", async () => {
      const fileStat = await stat(destination);
      resolveArchive({ files: fileCount, size: fileStat.size });
    });
    output.on("error", rejectArchive);
    archive.on("error", rejectArchive);
    archive.on("entry", () => {
      fileCount += 1;
    });

    archive.pipe(output);
    archive.glob("**/*", {
      cwd: sourcePath,
      dot: true,
      ignore: [
        ...[...EXCLUDED_DIRECTORY_NAMES].flatMap((name) => [`${name}/**`, `**/${name}/**`]),
        "**/.env",
        "**/.env.*",
        "**/*.pem",
        "**/*.key",
        "**/*.p12",
        "**/*.pfx",
        "**/id_rsa",
        "**/id_ed25519",
        "**/credentials.json",
        "**/service-account*.json",
        "**/cookies.txt",
        "**/.npmrc",
        "**/.pypirc",
      ],
      follow: false,
    });
    void archive.finalize();
  });
}

async function exportProject(sourcePath: string, handoff = false, instruction = "", attachments: string[] = []): Promise<{
  canceled: boolean;
  path?: string;
  files?: number;
  size?: number;
}> {
  const source = assertWorkspacePath(sourcePath);
  const inspection = await inspectProject(source);
  const suggestedName = `${inspection.name.replace(/[^a-z0-9._-]+/gi, "-")}${handoff ? "-handoff" : ""}.zip`;
  const result = await dialog.showSaveDialog(mainWindow!, {
    title: handoff ? "Export handoff package" : "Export source ZIP",
    defaultPath: join(app.getPath("downloads"), suggestedName),
    filters: [{ name: "ZIP archive", extensions: ["zip"] }],
  });

  if (result.canceled || !result.filePath) return { canceled: true };

  if (!handoff) {
    const archive = await createArchive(source, result.filePath);
    return { canceled: false, path: result.filePath, ...archive };
  }

  const stagingRoot = join(app.getPath("temp"), `chatdex-handoff-${randomUUID()}`);
  const stagingProject = join(stagingRoot, "project");
  await mkdir(stagingProject, { recursive: true });

  async function copyFiltered(from: string, to: string): Promise<void> {
    const entries = await readdir(from, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && EXCLUDED_DIRECTORY_NAMES.has(entry.name)) continue;
      if (!entry.isDirectory() && isSensitiveFile(entry.name)) continue;
      const fromPath = join(from, entry.name);
      const toPath = join(to, entry.name);
      if (entry.isDirectory()) {
        await mkdir(toPath, { recursive: true });
        await copyFiltered(fromPath, toPath);
      } else if (entry.isFile()) {
        await cp(fromPath, toPath);
      }
    }
  }

  await copyFiltered(source, stagingProject);

  let diff = "";
  try {
    const git = simpleGit(source);
    if (await git.checkIsRepo()) diff = await git.diff();
  } catch {
    diff = "";
  }

  const { path: _privateProjectPath, ...portableInspection } = inspection;
  const metadata = {
    version: 1,
    source: "chatdex-local",
    target: "chatgpt-or-codex",
    createdAt: new Date().toISOString(),
    project: portableInspection,
    instruction: instruction.trim() || undefined,
    attachments: attachments.map((filePath) => relative(source, filePath)).filter((filePath) => !filePath.startsWith("..")),
    excluded: ["dependencies", "build output", "caches", "Git metadata", "secrets", "absolute local paths"],
  };

  await writeFile(join(stagingRoot, "chatdex.json"), JSON.stringify(metadata, null, 2));
  await writeFile(
    join(stagingRoot, "HANDOFF.md"),
    `# Development Handoff\n\n## Project\n\n${inspection.name}\n\n## Requested task\n\n${instruction.trim() || "No task was supplied. Inspect the project and wait for instructions."}\n\n## Environment\n\n- Package manager: ${inspection.packageManager ?? "Not detected"}\n- Framework: ${inspection.framework ?? "Not detected"}\n- Branch: ${inspection.branch ?? "Not a Git repository"}\n- Languages: ${inspection.languages.join(", ") || "Not detected"}\n\n## Instructions\n\nInspect the repository before making changes. Preserve the current architecture, run the relevant validation commands, and report any checks that cannot be completed.\n`,
  );
  await writeFile(
    join(stagingRoot, "AGENTS.md"),
    `# Repository Instructions\n\n- Inspect existing code before editing.\n- Use ${inspection.packageManager ?? "the repository's existing package manager"}.\n- Do not expose secrets or include environment files in output.\n- Do not commit, push, publish, or deploy unless explicitly requested.\n- Run the narrowest relevant checks after changes.\n`,
  );
  await writeFile(join(stagingRoot, "changes.patch"), diff || "# No Git diff was available.\n");

  const archive = await createArchive(stagingRoot, result.filePath);
  await rm(stagingRoot, { recursive: true, force: true });
  return { canceled: false, path: result.filePath, ...archive };
}

function createWindow(): void {
  const isMac = process.platform === "darwin";
  // In dev the window/taskbar icon isn't set by the packager, so point it at the source icon.
  // In production this path is absent (build/ is buildResources, not bundled) and the exe icon is used.
  const devIcon = join(__dirname, "../../build/icon.png");
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 660,
    show: false,
    backgroundColor: "#171717",
    frame: isMac,
    titleBarStyle: isMac ? "hiddenInset" : "hidden",
    trafficLightPosition: isMac ? { x: 14, y: 14 } : undefined,
    ...(existsSync(devIcon) ? { icon: devIcon } : {}),
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: true, // for the embedded, browserless ChatGPT panel
    },
  });

  if (!isMac) Menu.setApplicationMenu(null);

  mainWindow.once("ready-to-show", () => mainWindow?.show());

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

function registerIpc(): void {
  ipcMain.handle("app:platform", () => process.platform);
  ipcMain.handle("app:version", () => app.getVersion());
  ipcMain.handle("app:quit", () => app.quit());
  ipcMain.handle("window:minimize", () => mainWindow?.minimize());
  ipcMain.handle("window:maximize", () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle("window:close", () => mainWindow?.close());

  ipcMain.handle("workspace:select", async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "Open project",
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    activeWorkspace = resolve(result.filePaths[0]);
    return await inspectProject(activeWorkspace);
  });

  ipcMain.handle("workspace:select-files", async (_event, workspacePath: string) => {
    const workspace = assertWorkspacePath(workspacePath);
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "Attach workspace files",
      defaultPath: workspace,
      properties: ["openFile", "multiSelections"],
    });
    if (result.canceled) return [];

    const attachments = [];
    for (const selectedPath of result.filePaths) {
      const resolved = resolve(selectedPath);
      if (!isPathInside(workspace, resolved)) {
        throw new Error("Attachments must be inside the selected workspace.");
      }
      const fileStat = await stat(resolved);
      if (!fileStat.isFile()) continue;
      attachments.push({
        path: resolved,
        relativePath: relative(workspace, resolved),
        name: basename(resolved),
        size: fileStat.size,
      });
    }
    return attachments;
  });

  ipcMain.handle("workspace:restore", async (_event, workspacePath: string) => {
    if (!existsSync(workspacePath)) return null;
    activeWorkspace = resolve(workspacePath);
    return await inspectProject(activeWorkspace);
  });

  ipcMain.handle("workspace:inspect", async (_event, workspacePath: string) => {
    return await inspectProject(workspacePath);
  });

  ipcMain.handle("workspace:tree", async (_event, workspacePath: string, depth = 4) => {
    return await buildTree(assertWorkspacePath(workspacePath), Math.min(Math.max(depth, 1), 8));
  });

  ipcMain.handle("workspace:read", async (_event, filePath: string) => {
    const resolved = assertWorkspacePath(filePath);
    const fileStat = await stat(resolved);
    if (fileStat.isDirectory()) throw new Error("Cannot preview a directory.");
    if (fileStat.size > 2_000_000) throw new Error("File is too large to preview.");
    const content = await readFile(resolved, "utf8");
    return { content, size: fileStat.size, relativePath: relative(activeWorkspace!, resolved) };
  });

  ipcMain.handle("workspace:reveal", async (_event, targetPath: string) => {
    const resolved = assertWorkspacePath(targetPath);
    shell.showItemInFolder(resolved);
  });

  ipcMain.handle("git:diff", async (_event, workspacePath: string) => {
    const resolved = assertWorkspacePath(workspacePath);
    try {
      const git = simpleGit(resolved);
      if (!(await git.checkIsRepo())) return { diff: "", changedFiles: [] };
      const [diff, status] = await Promise.all([git.diff(), git.status()]);
      return {
        diff,
        changedFiles: status.files.map((file) => ({ path: file.path, index: file.index, workingDir: file.working_dir })),
      };
    } catch (error) {
      return { diff: "", changedFiles: [], error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle("process:run", async (_event, request: ProcessRunRequest) => {
    const cwd = assertWorkspacePath(request.cwd);
    const invocation = shellInvocation(request.command);
    return startTrackedProcess(request.command, invocation.executable, invocation.args, cwd, request.taskId);
  });

  ipcMain.handle("codex:available", async () => await detectCommand("codex"));

  ipcMain.handle("codex:run", async (_event, request: CodexRunRequest) => {
    const cwd = assertWorkspacePath(request.cwd);
    if (!(await detectCommand("codex"))) {
      throw new Error("Codex CLI was not found in PATH. Install and authenticate Codex before using this runtime.");
    }

    const sandbox = request.access === "read-only"
      ? "read-only"
      : request.access === "full-access"
        ? "danger-full-access"
        : "workspace-write";

    const args = ["exec", "--json", "--cd", cwd, "--sandbox", sandbox];
    if (request.model?.trim()) args.push("--model", request.model.trim());
    args.push(request.prompt);

    return startTrackedProcess(`codex ${args.slice(0, -1).join(" ")} <prompt>`, "codex", args, cwd, request.taskId);
  });

  ipcMain.handle("process:stop", (_event, taskId: string) => {
    const child = processes.get(taskId);
    if (!child) return false;
    child.kill(process.platform === "win32" ? undefined : "SIGTERM");
    return true;
  });

  ipcMain.handle("artifact:export", async (_event, workspacePath: string) => {
    return await exportProject(workspacePath, false);
  });

  ipcMain.handle("artifact:handoff", async (_event, request: HandoffRequest | string) => {
    if (typeof request === "string") return await exportProject(request, true);
    const attachmentPaths = (request.attachments ?? []).map((filePath) => assertWorkspacePath(filePath));
    return await exportProject(request.path, true, request.instruction ?? "", attachmentPaths);
  });

  ipcMain.handle("artifact:open", async (_event, artifactPath: string) => {
    if (!existsSync(artifactPath)) throw new Error("Artifact no longer exists.");
    return await shell.openPath(artifactPath);
  });

  ipcMain.handle("artifact:reveal", (_event, artifactPath: string) => {
    if (!existsSync(artifactPath)) throw new Error("Artifact no longer exists.");
    shell.showItemInFolder(artifactPath);
  });

  ipcMain.handle("artifact:import", (_event, name: string, base64: string) => importArtifact(mainWindow, name, base64));
  ipcMain.handle("artifact:apply", (_event, staging: string, target: string) => applyImport(staging, target));

  ipcMain.handle("shell:open-external", async (_event, url: string) => {
    const parsed = new URL(url);
    if (!["https:", "http:"].includes(parsed.protocol)) throw new Error("Only HTTP and HTTPS links are allowed.");
    await shell.openExternal(parsed.toString());
  });

  ipcMain.handle("system:open-data-folder", async () => {
    return await shell.openPath(app.getPath("userData"));
  });

  ipcMain.handle("system:reveal-extension", async () => {
    const dir = join(__dirname, "../../../extension");
    if (!existsSync(dir)) throw new Error("Extension folder not found (packaged build?). See docs/BRIDGE-SETUP.md.");
    return await shell.openPath(dir);
  });

  // Absolute file:// URL of the embedded-ChatGPT webview preload adapter.
  ipcMain.handle("system:chatgpt-preload", () => pathToFileURL(join(__dirname, "../../src/preload/chatgpt-adapter.cjs")).href);

  // Import ChatGPT session cookies (from the user's already-logged-in browser) into the
  // embedded partition, so the webview is authenticated without an in-app Google login.
  ipcMain.handle("chatgpt:import-cookies", async (_event, raw: string) => {
    const chat = session.fromPartition("persist:chatgpt");
    const expirationDate = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
    let count = 0;
    for (const { name, value } of parseCookieInput(raw)) {
      try {
        await chat.cookies.set({ url: "https://chatgpt.com", name, value, domain: ".chatgpt.com", path: "/", secure: true, httpOnly: true, sameSite: "lax", expirationDate });
        count += 1;
      } catch { /* skip a malformed cookie */ }
    }
    return { count };
  });

  // Structured import from the Chrome extension (preserves each cookie's real flags).
  ipcMain.handle("chatgpt:set-cookies", async (_event, cookies: Array<{ name: string; value: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean }>) => {
    const chat = session.fromPartition("persist:chatgpt");
    const expirationDate = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
    let count = 0;
    for (const cookie of cookies ?? []) {
      try {
        await chat.cookies.set({
          url: "https://chatgpt.com",
          name: cookie.name,
          value: cookie.value,
          domain: cookie.domain || ".chatgpt.com",
          path: cookie.path || "/",
          secure: cookie.secure !== false,
          httpOnly: Boolean(cookie.httpOnly),
          sameSite: "lax",
          expirationDate,
        });
        count += 1;
      } catch { /* skip */ }
    }
    return { count };
  });

  // Run a CLI version/availability check with no project required (neutral cwd).
  ipcMain.handle("system:check", async (_event, command: string) => {
    const invocation = shellInvocation(command);
    return await runCapture(invocation.executable, invocation.args, app.getPath("home"));
  });

  ipcMain.handle("github:pull-requests", async (_event, workspacePath: string): Promise<PullRequestItem[]> => {
    const cwd = assertWorkspacePath(workspacePath);
    if (!(await detectCommand("gh"))) throw new Error("GitHub CLI was not found in PATH.");
    const result = await runCapture("gh", [
      "pr", "list",
      "--limit", "30",
      "--json", "number,title,state,headRefName,url,author,updatedAt",
    ], cwd);
    if (result.code !== 0) throw new Error(result.stderr.trim() || "GitHub CLI failed to list pull requests.");
    try {
      return JSON.parse(result.stdout) as PullRequestItem[];
    } catch {
      throw new Error("GitHub CLI returned an invalid pull request response.");
    }
  });

  ipcMain.handle("bridge:send", (_event, envelope: unknown) => sendToExtension(envelope));
  ipcMain.handle("bridge:status", () => bridgeStatus());
  ipcMain.handle("bridge:install", (_event, extensionId: string) => installNativeHost(extensionId));

  ipcMain.handle("net:fetch", async (_event, request: { method?: string; url: string }) => {
    const url = new URL(request.url);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only http and https are allowed.");
    if (isBlockedHost(url.hostname)) throw new Error(`Destination ${url.hostname} is blocked by relay policy.`);
    // Cookies and Authorization are intentionally not forwarded (spec §12.4).
    const response = await fetch(url, { method: request.method ?? "GET", redirect: "follow" });
    const body = (await response.text()).slice(0, 100_000);
    return { status: response.status, contentType: response.headers.get("content-type") ?? "", body };
  });

  ipcMain.handle("system:capabilities", async () => {
    if (!resolvedShell) await detectShell();
    return {
      platform: process.platform,
      node: process.version,
      shell: resolvedShell?.executable ?? "",
      codex: await detectCommand("codex"),
      git: await detectCommand("git"),
      gh: await detectCommand("gh"),
      npm: await detectCommand("npm"),
      pnpm: await detectCommand("pnpm"),
      bun: await detectCommand("bun"),
    };
  });
}

app.whenReady().then(() => {
  applyChromeIdentity();
  void detectShell();
  registerIpc();
  createWindow();
  startBridge(() => mainWindow);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  for (const child of processes.values()) child.kill();
  processes.clear();
});
