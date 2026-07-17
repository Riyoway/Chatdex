export type Runtime = "local" | "chatgpt" | "codex" | "api";
export type AccessMode = "read-only" | "workspace-write" | "full-access" | "ask";
export type BottomTab = "terminal" | "problems" | "changes" | "logs" | "artifacts" | "files";
export type ViewId = "home" | "task" | "scheduled" | "agents" | "connections" | "pull-requests" | "chatgpt" | "settings" | "about";

export interface TaskEventItem {
  id: string;
  at: string;
  kind: "user" | "assistant" | "command" | "output" | "file" | "artifact" | "status" | "error";
  messageId?: string;
  text?: string;
  html?: string;
  command?: string;
  stream?: "stdout" | "stderr";
  path?: string;
  fileStatus?: string;
  name?: string;
  url?: string;
  exitCode?: number | null;
}

export interface ProjectInspection {
  path: string;
  name: string;
  branch: string | null;
  packageManager: string | null;
  framework: string | null;
  languages: string[];
  scripts: Record<string, string>;
  gitChangedFiles: number;
}

export interface TreeNode {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: TreeNode[];
}

export interface TaskItem {
  id: string;
  prompt: string;
  runtime: Runtime;
  status: "running" | "completed" | "failed" | "cancelled" | "waiting";
  startedAt: string;
  exitCode?: number | null;
  projectPath?: string;
}

export interface ScheduledTask {
  id: string;
  projectPath: string;
  projectName: string;
  prompt: string;
  runtime: Exclude<Runtime, "api">;
  access: AccessMode;
  runAt: string;
  enabled: boolean;
  status: "scheduled" | "running" | "completed" | "failed" | "cancelled";
  lastRunAt?: string;
}

export interface TerminalEntry {
  id: string;
  taskId?: string;
  stream: "system" | "stdout" | "stderr" | "command";
  text: string;
  timestamp: string;
}

export interface ArtifactItem {
  id: string;
  name: string;
  path: string;
  size: number;
  createdAt: string;
  kind: "zip" | "handoff";
}

export interface AttachmentItem {
  path: string;
  relativePath: string;
  name: string;
  size: number;
}

export interface ProcessEvent {
  type: "started" | "output" | "completed";
  taskId: string;
  command?: string;
  stream?: "stdout" | "stderr";
  data?: string;
  exitCode?: number | null;
  signal?: string | null;
}

export interface CapabilityInfo {
  platform: NodeJS.Platform;
  node: string;
  shell?: string;
  codex: boolean;
  git: boolean;
  gh: boolean;
  npm: boolean;
  pnpm: boolean;
  bun: boolean;
}

export interface PullRequestItem {
  number: number;
  title: string;
  state: string;
  headRefName: string;
  url: string;
  updatedAt: string;
  author?: { login?: string; name?: string } | null;
}

export interface WorkbenchSettings {
  restoreLastProject: boolean;
  showAbsolutePaths: boolean;
  defaultRuntime: Exclude<Runtime, "api">;
  defaultAccess: AccessMode;
}
