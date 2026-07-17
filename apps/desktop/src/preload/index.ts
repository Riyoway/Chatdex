import { contextBridge, ipcRenderer } from "electron";

const api = {
  app: {
    platform: (): Promise<NodeJS.Platform> => ipcRenderer.invoke("app:platform"),
    version: (): Promise<string> => ipcRenderer.invoke("app:version"),
    quit: (): Promise<void> => ipcRenderer.invoke("app:quit"),
  },
  window: {
    minimize: (): Promise<void> => ipcRenderer.invoke("window:minimize"),
    maximize: (): Promise<void> => ipcRenderer.invoke("window:maximize"),
    close: (): Promise<void> => ipcRenderer.invoke("window:close"),
  },
  workspace: {
    select: () => ipcRenderer.invoke("workspace:select"),
    selectFiles: (path: string) => ipcRenderer.invoke("workspace:select-files", path),
    restore: (path: string) => ipcRenderer.invoke("workspace:restore", path),
    inspect: (path: string) => ipcRenderer.invoke("workspace:inspect", path),
    tree: (path: string, depth?: number) => ipcRenderer.invoke("workspace:tree", path, depth),
    read: (path: string) => ipcRenderer.invoke("workspace:read", path),
    reveal: (path: string) => ipcRenderer.invoke("workspace:reveal", path),
  },
  git: {
    diff: (path: string) => ipcRenderer.invoke("git:diff", path),
  },
  github: {
    pullRequests: (path: string) => ipcRenderer.invoke("github:pull-requests", path),
  },
  process: {
    run: (request: { command: string; cwd: string; taskId?: string }) => ipcRenderer.invoke("process:run", request),
    stop: (taskId: string) => ipcRenderer.invoke("process:stop", taskId),
    onEvent: (callback: (event: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
      ipcRenderer.on("process:event", listener);
      return () => { ipcRenderer.removeListener("process:event", listener); };
    },
  },
  codex: {
    available: (): Promise<boolean> => ipcRenderer.invoke("codex:available"),
    run: (request: {
      prompt: string;
      cwd: string;
      access: "read-only" | "workspace-write" | "full-access" | "ask";
      model?: string;
      taskId?: string;
    }) => ipcRenderer.invoke("codex:run", request),
  },
  artifact: {
    exportZip: (path: string) => ipcRenderer.invoke("artifact:export", path),
    createHandoff: (request: string | { path: string; instruction?: string; attachments?: string[] }) => ipcRenderer.invoke("artifact:handoff", request),
    open: (path: string) => ipcRenderer.invoke("artifact:open", path),
    reveal: (path: string) => ipcRenderer.invoke("artifact:reveal", path),
    import: (name: string, base64: string): Promise<{ canceled: boolean; staging?: string; target?: string; changes?: Array<{ path: string; status: "added" | "modified" | "unchanged" }> }> => ipcRenderer.invoke("artifact:import", name, base64),
    applyImport: (staging: string, target: string): Promise<{ ok: boolean }> => ipcRenderer.invoke("artifact:apply", staging, target),
  },
  shell: {
    openExternal: (url: string) => ipcRenderer.invoke("shell:open-external", url),
  },
  net: {
    fetch: (request: { method?: string; url: string }): Promise<{ status: number; contentType: string; body: string }> => ipcRenderer.invoke("net:fetch", request),
  },
  chatgpt: {
    importCookies: (raw: string): Promise<{ count: number }> => ipcRenderer.invoke("chatgpt:import-cookies", raw),
    setCookies: (cookies: Array<{ name: string; value: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean }>): Promise<{ count: number }> => ipcRenderer.invoke("chatgpt:set-cookies", cookies),
  },
  system: {
    capabilities: () => ipcRenderer.invoke("system:capabilities"),
    openDataFolder: () => ipcRenderer.invoke("system:open-data-folder"),
    revealExtension: (): Promise<string> => ipcRenderer.invoke("system:reveal-extension"),
    chatgptPreload: (): Promise<string> => ipcRenderer.invoke("system:chatgpt-preload"),
    check: (command: string): Promise<{ stdout: string; stderr: string; code: number }> => ipcRenderer.invoke("system:check", command),
  },
  bridge: {
    send: (envelope: unknown): Promise<boolean> => ipcRenderer.invoke("bridge:send", envelope),
    status: (): Promise<{ running: boolean; connected: boolean; extensionId: string; hostInstalled: boolean }> => ipcRenderer.invoke("bridge:status"),
    install: (extensionId: string): Promise<{ ok: boolean; manifestPath: string; message: string }> => ipcRenderer.invoke("bridge:install", extensionId),
    onEvent: (callback: (envelope: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
      ipcRenderer.on("bridge:event", listener);
      return () => { ipcRenderer.removeListener("bridge:event", listener); };
    },
    onStatus: (callback: (status: unknown) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload);
      ipcRenderer.on("bridge:status", listener);
      return () => { ipcRenderer.removeListener("bridge:status", listener); };
    },
  },
};

contextBridge.exposeInMainWorld("chatdex", api);
export type WorkbenchApi = typeof api;
