// Electron side of the Chatdex bridge (spec §7).
// Owns a per-session named pipe / unix socket that the Native Messaging Host
// connects to, validates a session token, and relays newline-delimited JSON
// envelopes between the Chrome extension and the renderer.
import { BrowserWindow } from "electron";
import net from "node:net";
import os from "node:os";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const bridgeDir = dirname(fileURLToPath(import.meta.url));

const HOST_NAME = "com.chatdex.host";
// The extension ships a fixed `key` in its manifest, so its ID is stable and we can
// register the native host automatically — no copy-paste of the ID by the user.
const DEFAULT_EXTENSION_ID = "jbhmgaodkioepgcpefdglngbjmgpnpno";
const isWin = process.platform === "win32";
const isMac = process.platform === "darwin";

const chatdexDir = join(os.homedir(), ".chatdex");
const bridgeFile = join(chatdexDir, "bridge.json");

const token = randomUUID();
const pipePath = isWin
  ? `\\\\.\\pipe\\chatdex-${token.slice(0, 8)}`
  : join(os.tmpdir(), `chatdex-${token.slice(0, 8)}.sock`);

let getWindow: () => BrowserWindow | null = () => null;
let hostSocket: net.Socket | null = null;
let authorized = false;
let lastExtensionId = "";

export interface BridgeStatus {
  running: boolean;
  connected: boolean;
  extensionId: string;
  hostInstalled: boolean;
}

export function startBridge(resolveWindow: () => BrowserWindow | null): void {
  getWindow = resolveWindow;
  mkdirSync(chatdexDir, { recursive: true });

  const server = net.createServer((socket) => {
    // Only the most recent connection is active (the host reconnects on Chrome restart).
    hostSocket = socket;
    authorized = false;
    let buffer = "";

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let index: number;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        let envelope: Record<string, unknown>;
        try { envelope = JSON.parse(line); } catch { continue; }
        handleFromHost(socket, envelope);
      }
    });
    socket.on("error", () => { if (hostSocket === socket) { hostSocket = null; authorized = false; emitStatus(); } });
    socket.on("close", () => { if (hostSocket === socket) { hostSocket = null; authorized = false; emitStatus(); } });
  });

  server.on("error", (error) => {
    getWindow()?.webContents.send("bridge:event", {
      protocol: "chatdex-bridge", version: "1.0", type: "bridge.error", source: "desktop",
      payload: { message: `Bridge server error: ${error.message}` },
    });
  });

  // Fresh socket path each run.
  try { if (!isWin && existsSync(pipePath)) execFileSync("rm", ["-f", pipePath]); } catch {}
  server.listen(pipePath, () => {
    writeFileSync(bridgeFile, JSON.stringify(isWin ? { pipe: pipePath, token } : { socket: pipePath, token }));
    // Auto-register the native host for our fixed extension ID (idempotent).
    try { installNativeHost(DEFAULT_EXTENSION_ID); } catch { /* surfaced via status */ }
  });
}

function handleFromHost(socket: net.Socket, envelope: Record<string, unknown>): void {
  if (!authorized) {
    if (envelope.type === "bridge.hello" && (envelope.payload as { token?: string } | undefined)?.token === token) {
      authorized = true;
      socket.write(JSON.stringify({ protocol: "chatdex-bridge", version: "1.0", type: "bridge.ready", source: "desktop", payload: {} }) + "\n");
      emitStatus();
    } else {
      socket.destroy(); // reject anything before a valid hello
    }
    return;
  }
  if (envelope.type === "bridge.ping") {
    socket.write(JSON.stringify({ protocol: "chatdex-bridge", version: "1.0", type: "bridge.pong", source: "desktop", payload: {} }) + "\n");
    return;
  }
  // Everything else is forwarded to the renderer, which parses/validates payloads.
  getWindow()?.webContents.send("bridge:event", envelope);
}

/** Renderer -> extension. Returns false if no authorized host is connected. */
export function sendToExtension(envelope: unknown): boolean {
  if (!hostSocket || !authorized) return false;
  hostSocket.write(JSON.stringify(envelope) + "\n");
  return true;
}

export function bridgeStatus(): BridgeStatus {
  return { running: true, connected: authorized, extensionId: lastExtensionId, hostInstalled: existsSync(manifestPath()) };
}

function emitStatus(): void {
  getWindow()?.webContents.send("bridge:status", bridgeStatus());
}

function hostScriptPath(): string {
  // Dev: source tree (bridgeDir = out/main). Packaged support is a later milestone.
  return join(bridgeDir, "../../src/native-host/host.mjs");
}

function manifestDir(): string {
  if (isWin) return chatdexDir;
  if (isMac) return join(os.homedir(), "Library/Application Support/Google/Chrome/NativeMessagingHosts");
  return join(os.homedir(), ".config/google-chrome/NativeMessagingHosts");
}

function manifestPath(): string {
  return join(manifestDir(), `${HOST_NAME}.json`);
}

/**
 * Register the native messaging host so Chrome can launch it for our extension.
 * The caller supplies the unpacked extension's ID (from chrome://extensions).
 * ponytail: dev-only registration for Chrome on the current user. Other browsers /
 * packaged builds are a later milestone.
 */
export function installNativeHost(extensionId: string): { ok: boolean; manifestPath: string; message: string } {
  const cleanId = extensionId.trim().toLowerCase();
  if (!/^[a-p]{32}$/.test(cleanId)) {
    return { ok: false, manifestPath: "", message: "Invalid extension ID. Copy the 32-letter ID from chrome://extensions." };
  }
  lastExtensionId = cleanId;
  mkdirSync(manifestDir(), { recursive: true });

  const script = hostScriptPath();
  // Wrapper so Chrome can launch a .mjs via the system Node.
  const wrapper = isWin ? join(chatdexDir, "host.bat") : join(chatdexDir, "host.sh");
  if (isWin) {
    writeFileSync(wrapper, `@echo off\r\nnode "${script}" %*\r\n`);
  } else {
    writeFileSync(wrapper, `#!/bin/sh\nexec node "${script}" "$@"\n`, { mode: 0o755 });
  }

  const manifest = {
    name: HOST_NAME,
    description: "Chatdex Native Messaging Host",
    path: wrapper,
    type: "stdio",
    allowed_origins: [`chrome-extension://${cleanId}/`],
  };
  writeFileSync(manifestPath(), JSON.stringify(manifest, null, 2));

  if (isWin) {
    // Chrome finds the manifest via this registry key.
    try {
      execFileSync("reg", ["add", `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`, "/ve", "/t", "REG_SZ", "/d", manifestPath(), "/f"], { windowsHide: true });
    } catch (error) {
      return { ok: false, manifestPath: manifestPath(), message: `Wrote manifest but failed to set registry key: ${(error as Error).message}` };
    }
  }
  emitStatus();
  return { ok: true, manifestPath: manifestPath(), message: "Native host registered. Reload the ChatGPT tab to connect." };
}
