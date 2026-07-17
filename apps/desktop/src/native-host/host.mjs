#!/usr/bin/env node
// Chatdex Native Messaging Host.
// Chrome launches this process and speaks the native-messaging framing on
// stdin/stdout ([uint32 LE length][JSON]). We relay newline-delimited JSON to the
// running Electron app over a per-session named pipe / unix socket.
//
// Electron writes ~/.chatdex/bridge.json = { pipe|socket, token } while running.
// This host is intentionally dumb: it never runs shell commands. All privileged
// work happens in the Electron main process behind a typed API (spec §7.3).

import net from "node:net";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";

const BRIDGE_FILE = path.join(os.homedir(), ".chatdex", "bridge.json");

function writeToChrome(message) {
  const json = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]));
}

function fail(message) {
  try { writeToChrome({ protocol: "chatdex-bridge", version: "1.0", type: "bridge.error", source: "native-host", payload: { message } }); } catch {}
  process.exit(1);
}

let bridge;
try {
  bridge = JSON.parse(fs.readFileSync(BRIDGE_FILE, "utf8"));
} catch {
  fail("Chatdex desktop app is not running (no bridge file). Start Chatdex and try again.");
}

const target = bridge.pipe ?? bridge.socket;
if (!target) fail("Malformed bridge file.");

const socket = net.connect(target);
let electronBuffer = "";

socket.on("connect", () => {
  // Announce ourselves to Electron; it validates the session token.
  socket.write(JSON.stringify({ protocol: "chatdex-bridge", version: "1.0", type: "bridge.hello", source: "native-host", payload: { token: bridge.token } }) + "\n");
});

// Electron -> Chrome
socket.on("data", (chunk) => {
  electronBuffer += chunk.toString("utf8");
  let index;
  while ((index = electronBuffer.indexOf("\n")) >= 0) {
    const line = electronBuffer.slice(0, index).trim();
    electronBuffer = electronBuffer.slice(index + 1);
    if (!line) continue;
    try { writeToChrome(JSON.parse(line)); } catch {}
  }
});
socket.on("error", (error) => fail(`Bridge connection failed: ${error.message}`));
socket.on("close", () => process.exit(0));

// Chrome -> Electron (parse the 4-byte-length framing)
let stdinBuffer = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  stdinBuffer = Buffer.concat([stdinBuffer, chunk]);
  while (stdinBuffer.length >= 4) {
    const length = stdinBuffer.readUInt32LE(0);
    if (length > 64 * 1024 * 1024) fail("Message from Chrome too large.");
    if (stdinBuffer.length < 4 + length) break;
    const body = stdinBuffer.slice(4, 4 + length).toString("utf8");
    stdinBuffer = stdinBuffer.slice(4 + length);
    socket.write(body + "\n");
  }
});
process.stdin.on("end", () => socket.end());
