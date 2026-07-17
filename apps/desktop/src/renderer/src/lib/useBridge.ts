import { useEffect } from "react";
import { useWorkbench } from "../state/workbench";
import { parseAssistantText, type ChatdexEvent } from "./protocol";
import { sendChatgpt, subscribeChatgpt, reloadChatgptWebview } from "./chatgptTransport";
import { sanitizeHtml } from "./sanitizeHtml";
import type { TreeNode, TaskEventItem } from "./types";

// Attribute an incoming ChatGPT event to the task currently being run/viewed, so it
// shows up in the Codex-style task timeline.
function taskEvent(item: Omit<TaskEventItem, "id" | "at">): void {
  const store = useWorkbench.getState();
  const tid = store.activeTaskId ?? store.viewTaskId;
  if (tid) store.appendTaskEvent(tid, item);
}

function bridgeSend(text: string): Promise<boolean> {
  return sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.send", source: "desktop", payload: { text } });
}

// Subscribes to the Chatdex bridge and turns ChatGPT sandbox output into the same
// Terminal / Changes / Files / Artifacts panels the Local runtime feeds. Mount once.
export function useBridge(): void {
  useEffect(() => {
    const store = useWorkbench.getState();

    void window.chatdex.bridge.status().then((status) => {
      store.setChatgpt({ extensionConnected: status.connected, hostInstalled: status.hostInstalled, extensionId: status.extensionId });
    });

    const offStatus = window.chatdex.bridge.onStatus((raw) => {
      const status = raw as { connected: boolean; hostInstalled: boolean; extensionId: string };
      useWorkbench.getState().setChatgpt({ extensionConnected: status.connected, hostInstalled: status.hostInstalled, extensionId: status.extensionId });
    });

    // Events arrive from the embedded webview and/or the extension bridge.
    const offEvent = subscribeChatgpt((raw) => handleEnvelope(raw));
    return () => { offStatus(); offEvent(); };
  }, []);
}

function handleEnvelope(raw: unknown): void {
  const env = raw as { type?: string; payload?: Record<string, unknown> };
  const store = useWorkbench.getState();
  switch (env.type) {
    case "bridge.ready":
      store.setChatgpt({ connected: true });
      // Pull the attached conversation + chat list once the bridge is up.
      void sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.tabs.list", source: "desktop", payload: {} });
      void sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.conversations.list", source: "desktop", payload: {} });
      break;
    case "bridge.error":
      store.pushToast({ id: "bridge-error", kind: "info", title: "ChatGPT bridge", detail: String(env.payload?.message ?? "disconnected") });
      break;
    case "chatgpt.tabs": {
      const c = (env.payload?.conversation ?? {}) as { conversationId?: string | null; title?: string | null };
      const id = c.conversationId ?? null;
      // A different conversation hasn't been bootstrapped yet — reset so the next task re-sends it.
      const changed = id !== store.chatgpt.conversationId;
      store.setChatgpt({ connected: true, conversationId: id, title: c.title ?? null, ready: Boolean(env.payload?.ready), ...(changed ? { bootstrapped: false } : {}) });
      break;
    }
    case "chatgpt.conversations": {
      const list = (env.payload?.conversations ?? []) as Array<{ id: string; title: string }>;
      if (Array.isArray(list)) store.setChatgpt({ conversations: list });
      break;
    }
    case "chatgpt.generation":
      // When generation stops, end the "Working…" state for a plain chat turn.
      if (env.payload?.state === "idle") finishChatgptTurn();
      break;
    case "chatgpt.stream": {
      // Live assistant HTML (rendered markdown) — sanitize and update the timeline in place.
      const messageId = String(env.payload?.messageId ?? "");
      const raw = String(env.payload?.html ?? env.payload?.text ?? "");
      const html = sanitizeHtml(raw);
      const tid = store.activeTaskId ?? store.viewTaskId;
      if (tid && html.trim()) store.upsertAssistantEvent(tid, messageId, html);
      break;
    }
    case "chatgpt.message":
      // Final full message — extract structured events + artifacts (prose already streamed).
      applyAssistant(String(env.payload?.text ?? ""));
      break;
    case "chatgpt.artifact.data":
      void importSandboxArtifact(env.payload ?? {});
      break;
    case "chatgpt.artifact.error":
      store.appendTerminal({ stream: "stderr", text: `Download failed: ${String((env.payload as { message?: string } | undefined)?.message ?? "unknown")}\n` });
      break;
    case "chatgpt.cookies":
      void importCookiesFromExtension((env.payload?.cookies ?? []) as Array<{ name: string; value: string }>);
      break;
    case "chatgpt.cookies.error":
      store.pushToast({ id: "cookie-import", kind: "error", title: "Cookie import failed", detail: String((env.payload as { message?: string } | undefined)?.message ?? "unknown") });
      break;
    default:
      break;
  }
}

// One-click auth: the extension read ChatGPT's cookies from the logged-in browser; seed
// them into the embedded browserless session and reload it.
async function importCookiesFromExtension(cookies: Array<{ name: string; value: string }>): Promise<void> {
  const store = useWorkbench.getState();
  if (!cookies.length) {
    store.pushToast({ id: "cookie-import", kind: "error", title: "Not logged in", detail: "No ChatGPT cookies in the browser. Log into chatgpt.com there first, then retry." });
    return;
  }
  const result = await window.chatdex.chatgpt.setCookies(cookies);
  store.pushToast({ id: "cookie-import", kind: "success", title: "Signed in", detail: `${result.count} cookie(s) imported. Reloading ChatGPT.` });
  reloadChatgptWebview();
}

// Receive a downloaded sandbox artifact, safely stage+diff it, then apply on confirm (§13.4).
async function importSandboxArtifact(payload: Record<string, unknown>): Promise<void> {
  const store = useWorkbench.getState();
  const name = String(payload.name ?? "artifact.zip");
  const base64 = String(payload.base64 ?? "");
  if (!base64) return;
  store.appendTerminal({ stream: "system", text: `Downloaded ${name} (${Number(payload.size ?? 0)} bytes). Choose an import location…\n` });
  try {
    const preview = await window.chatdex.artifact.import(name, base64);
    if (preview.canceled || !preview.staging || !preview.target) return;
    const changes = preview.changes ?? [];
    const added = changes.filter((c) => c.status === "added").length;
    const modified = changes.filter((c) => c.status === "modified").length;
    const approved = window.confirm(`Import ${name} into:\n${preview.target}\n\n${added} new, ${modified} modified file(s). Existing files will be overwritten. Continue?`);
    if (!approved) { store.appendTerminal({ stream: "system", text: "Import cancelled.\n" }); return; }
    await window.chatdex.artifact.applyImport(preview.staging, preview.target);
    store.appendTerminal({ stream: "system", text: `Imported ${name} → ${preview.target} (${added} new, ${modified} modified)\n` });
  } catch (error) {
    store.appendTerminal({ stream: "stderr", text: `Import failed: ${error instanceof Error ? error.message : String(error)}\n` });
  }
}

// Final message: apply structured events + artifacts only. The prose is already shown
// live via chatgpt.stream (upsertAssistantEvent), so we don't append it again here.
function applyAssistant(text: string): void {
  const { events, artifacts } = parseAssistantText(text);
  const store = useWorkbench.getState();
  for (const event of events) applyEvent(event);
  for (const artifact of artifacts) {
    taskEvent({ kind: "artifact", name: artifact.name, url: artifact.url });
    store.addArtifact({ id: crypto.randomUUID(), name: artifact.name, path: artifact.url, size: 0, createdAt: new Date().toISOString(), kind: "zip" });
  }
}

// End the "Working…" state when ChatGPT stops generating (plain replies have no task.completed).
function finishChatgptTurn(): void {
  const store = useWorkbench.getState();
  const id = store.activeTaskId;
  if (!id) return;
  const task = store.tasks.find((t) => t.id === id);
  if (task?.runtime === "chatgpt" && task.status === "running") {
    store.updateTask(id, { status: "completed" });
    store.setActiveTaskId(null);
  }
}

function applyEvent(event: ChatdexEvent): void {
  const store = useWorkbench.getState();
  switch (event.type) {
    case "session.state":
      store.setChatgpt({ connected: true, mode: event.mode ?? store.chatgpt.mode, cwd: event.cwd ?? store.chatgpt.cwd });
      break;
    case "mode.changed":
      store.setChatgpt({ mode: event.mode ?? store.chatgpt.mode });
      break;
    case "command.started":
      store.appendTerminal({ stream: "command", text: `$ ${event.command ?? ""}\n` });
      taskEvent({ kind: "command", command: event.command ?? "" });
      break;
    case "command.output":
      store.appendTerminal({ stream: event.stream ?? "stdout", text: event.data ?? "" });
      taskEvent({ kind: "output", stream: event.stream ?? "stdout", text: event.data ?? "" });
      break;
    case "command.completed":
      store.appendTerminal({ stream: event.exitCode === 0 ? "system" : "stderr", text: `Exit code ${event.exitCode ?? "?"}${event.status ? ` (${event.status})` : ""}\n` });
      taskEvent({ kind: "status", text: `Command finished (exit ${event.exitCode ?? "?"})` });
      break;
    case "task.started":
      store.appendTerminal({ stream: "system", text: `Task: ${event.title ?? "started"}\n` });
      taskEvent({ kind: "status", text: event.title ?? "Task started" });
      break;
    case "task.progress":
      if (event.message) { store.appendTerminal({ stream: "system", text: `${event.message}\n` }); taskEvent({ kind: "status", text: event.message }); }
      break;
    case "task.completed":
      store.appendTerminal({ stream: "system", text: `Task ${event.status ?? "completed"}.\n` });
      taskEvent({ kind: "status", text: `Task ${event.status ?? "completed"}` });
      finishTask();
      break;
    case "files.changed":
      store.setGitState("", (event.files ?? []).map((f) => ({ path: f.path, index: "", workingDir: f.status ?? "M" })));
      for (const f of event.files ?? []) taskEvent({ kind: "file", path: f.path, fileStatus: f.status });
      break;
    case "file.tree":
      if (Array.isArray(event.tree)) store.setTree(event.tree as TreeNode[]);
      break;
    case "file.content":
      if (event.path) {
        store.setSelectedFile({ path: event.path, relativePath: event.path, content: event.content ?? "", size: (event.content ?? "").length });
        store.setBottomTab("files");
      }
      break;
    case "problem.detected":
      store.appendTerminal({ stream: "stderr", text: `${event.severity ?? "problem"}: ${event.message ?? ""}${event.path ? ` (${event.path})` : ""}\n` });
      taskEvent({ kind: "error", text: `${event.message ?? "problem"}${event.path ? ` (${event.path})` : ""}` });
      break;
    case "artifact.created":
      taskEvent({ kind: "artifact", name: event.name ?? "artifact", url: event.url });
      store.addArtifact({
        id: crypto.randomUUID(),
        name: event.name ?? "artifact",
        path: event.url ?? event.name ?? "",
        size: event.size ?? 0,
        createdAt: new Date().toISOString(),
        kind: "zip",
      });
      break;
    case "handoff.created":
      store.addArtifact({
        id: crypto.randomUUID(),
        name: event.name ?? "handoff.zip",
        path: event.url ?? event.name ?? "",
        size: event.size ?? 0,
        createdAt: new Date().toISOString(),
        kind: "handoff",
      });
      break;
    case "network.requested":
      void handleRelay(event);
      break;
    case "runtime.error":
      store.appendTerminal({ stream: "stderr", text: `[sandbox] ${event.message ?? "error"}\n` });
      taskEvent({ kind: "error", text: event.message ?? "sandbox error" });
      finishTask();
      break;
    default:
      break;
  }
}

// Network Relay (spec §12): the sandbox asks us to perform a request it cannot.
// We require explicit user approval, run it locally, and feed the result back.
async function handleRelay(event: ChatdexEvent): Promise<void> {
  const store = useWorkbench.getState();
  const url = event.url;
  const method = (event.method ?? "GET").toUpperCase();
  if (!url) return;
  const approved = window.confirm(`ChatGPT sandbox requests a network call from your machine:\n\n${method} ${url}\n\nCookies and Authorization are NOT sent. Allow?`);
  if (!approved) {
    store.appendTerminal({ stream: "system", text: `Relay denied: ${method} ${url}\n` });
    void bridgeSend(`Network relay for ${url} was denied by the user.`);
    return;
  }
  try {
    const result = await window.chatdex.net.fetch({ method, url });
    store.appendTerminal({ stream: "system", text: `Relayed ${method} ${url} → HTTP ${result.status}\n` });
    void bridgeSend(`Network relay result for ${url} (HTTP ${result.status}, ${result.contentType}):\n\n${result.body}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    store.appendTerminal({ stream: "stderr", text: `Relay failed: ${message}\n` });
    void bridgeSend(`Network relay for ${url} failed: ${message}`);
  }
}

function finishTask(): void {
  const store = useWorkbench.getState();
  const id = store.activeTaskId;
  if (id) {
    store.updateTask(id, { status: "completed" });
    store.setActiveTaskId(null);
  }
}
