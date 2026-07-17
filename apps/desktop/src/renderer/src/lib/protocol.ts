// Chatdex Event Protocol — parsing + validation of ChatGPT assistant output.
// Trust boundary: everything here comes from a language model via the extension,
// so nothing is trusted. We validate types, cap sizes, and ignore unknown fields.
// ponytail: hand validators instead of zod — no runtime dep, and the schema is small.

export type ChatdexEventType =
  | "session.state"
  | "mode.changed"
  | "command.started"
  | "command.output"
  | "command.completed"
  | "task.started"
  | "task.progress"
  | "task.completed"
  | "files.changed"
  | "file.tree"
  | "file.content"
  | "problem.detected"
  | "artifact.created"
  | "network.requested"
  | "handoff.created"
  | "runtime.error";

const KNOWN_TYPES = new Set<ChatdexEventType>([
  "session.state", "mode.changed", "command.started", "command.output",
  "command.completed", "task.started", "task.progress", "task.completed",
  "files.changed", "file.tree", "file.content", "problem.detected",
  "artifact.created", "network.requested", "handoff.created", "runtime.error",
]);

export interface ChatdexEvent {
  protocol: "chatdex";
  version: string;
  type: ChatdexEventType;
  requestId?: string;
  runtime?: string;
  cwd?: string;
  mode?: "terminal" | "code" | "chat";
  command?: string;
  stream?: "stdout" | "stderr";
  data?: string;
  status?: string;
  exitCode?: number | null;
  title?: string;
  message?: string;
  severity?: "info" | "warning" | "error";
  path?: string;
  content?: string;
  files?: Array<{ path: string; status?: string }>;
  tree?: unknown;
  name?: string;
  url?: string;
  size?: number;
  method?: string;
}

const MAX_EVENT_BYTES = 200_000; // guard against a runaway model dumping a whole file into one event
const MAX_STRING = 100_000;

function str(value: unknown, max = MAX_STRING): string | undefined {
  return typeof value === "string" ? value.slice(0, max) : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Validate one parsed object into a ChatdexEvent, or null if it is not a valid event. */
export function validateEvent(raw: unknown): ChatdexEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.protocol !== "chatdex") return null;
  const type = o.type;
  if (typeof type !== "string" || !KNOWN_TYPES.has(type as ChatdexEventType)) return null;

  const event: ChatdexEvent = {
    protocol: "chatdex",
    version: str(o.version, 20) ?? "1.0",
    type: type as ChatdexEventType,
  };
  const rid = str(o.requestId, 200); if (rid) event.requestId = rid;
  const runtime = str(o.runtime, 60); if (runtime) event.runtime = runtime;
  const cwd = str(o.cwd, 4000); if (cwd) event.cwd = cwd;
  if (o.mode === "terminal" || o.mode === "code" || o.mode === "chat") event.mode = o.mode;
  const command = str(o.command, 8000); if (command) event.command = command;
  if (o.stream === "stdout" || o.stream === "stderr") event.stream = o.stream;
  const data = str(o.data); if (data !== undefined) event.data = data;
  const status = str(o.status, 60); if (status) event.status = status;
  if (o.exitCode === null) event.exitCode = null;
  else { const ec = num(o.exitCode); if (ec !== undefined) event.exitCode = ec; }
  const title = str(o.title, 400); if (title) event.title = title;
  const message = str(o.message, 8000); if (message) event.message = message;
  if (o.severity === "info" || o.severity === "warning" || o.severity === "error") event.severity = o.severity;
  const path = str(o.path, 4000); if (path) event.path = path;
  const content = str(o.content); if (content !== undefined) event.content = content;
  const name = str(o.name, 400); if (name) event.name = name;
  const url = str(o.url, 4000); if (url) event.url = url;
  const size = num(o.size); if (size !== undefined) event.size = size;
  const method = str(o.method, 12); if (method) event.method = method;
  if (Array.isArray(o.files)) {
    event.files = o.files
      .filter((f): f is Record<string, unknown> => Boolean(f) && typeof f === "object")
      .slice(0, 2000)
      .map((f) => ({ path: str(f.path, 4000) ?? "", status: str(f.status, 12) }))
      .filter((f) => f.path);
  }
  if (o.tree !== undefined) event.tree = o.tree;
  return event;
}

export interface ParsedAssistant {
  events: ChatdexEvent[];
  artifacts: Array<{ name: string; url: string }>;
  text: string; // human-readable remainder with event blocks stripped
}

const EVENT_TAG = /<chatdex-event>([\s\S]*?)<\/chatdex-event>/gi;
const EVENT_FENCE = /```(?:chatdex-event|chatdex)\s*([\s\S]*?)```/gi;
// sandbox download links ChatGPT emits, e.g. [project.zip](sandbox:/mnt/data/project.zip)
const SANDBOX_LINK = /\[([^\]]+)\]\((sandbox:[^\s)]+)\)/gi;

function collectEvents(source: string, regex: RegExp, into: ChatdexEvent[]): void {
  regex.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    const body = match[1]?.trim();
    if (!body || body.length > MAX_EVENT_BYTES) continue;
    try {
      const event = validateEvent(JSON.parse(body));
      if (event) into.push(event);
    } catch {
      // Not JSON, or invalid — ignore per §9.4 (unknown/garbage is dropped, not fatal).
    }
  }
}

/** Extract structured events + artifact links from a raw assistant message. */
export function parseAssistantText(raw: string): ParsedAssistant {
  const text = typeof raw === "string" ? raw.slice(0, 2_000_000) : "";
  const events: ChatdexEvent[] = [];
  collectEvents(text, EVENT_TAG, events);
  collectEvents(text, EVENT_FENCE, events);

  const artifacts: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();
  SANDBOX_LINK.lastIndex = 0;
  let link: RegExpExecArray | null;
  while ((link = SANDBOX_LINK.exec(text)) !== null) {
    const name = link[1]?.trim();
    const url = link[2]?.trim();
    if (name && url && !seen.has(url)) { seen.add(url); artifacts.push({ name, url }); }
  }

  const human = text
    .replace(EVENT_TAG, "")
    .replace(EVENT_FENCE, "")
    .trim();

  return { events, artifacts, text: human };
}
