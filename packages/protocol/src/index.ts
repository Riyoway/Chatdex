export type WorkbenchRuntime = "local" | "chatgpt" | "codex" | "api";
export type AccessMode = "read-only" | "workspace-write" | "full-access" | "ask";
export type TaskStatus = "idle" | "queued" | "running" | "completed" | "failed" | "cancelled";

export interface WorkbenchProject {
  id: string;
  name: string;
  path: string;
  branch: string | null;
  packageManager: string | null;
  framework: string | null;
  languages: string[];
}

export interface WorkbenchTask {
  id: string;
  prompt: string;
  runtime: WorkbenchRuntime;
  access: AccessMode;
  status: TaskStatus;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
}

export interface WorkbenchArtifact {
  id: string;
  name: string;
  path: string;
  size: number;
  createdAt: string;
  kind: "zip" | "handoff" | "file";
}

export type WorkbenchEvent =
  | { type: "process.started"; taskId: string; command: string }
  | { type: "process.output"; taskId: string; stream: "stdout" | "stderr"; data: string }
  | { type: "process.completed"; taskId: string; exitCode: number | null }
  | { type: "artifact.created"; artifact: WorkbenchArtifact }
  | { type: "workspace.changed"; project: WorkbenchProject };
