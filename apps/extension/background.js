// Chatdex extension background service worker.
// Bridges the Native Messaging Host (-> Chatdex desktop) and the ChatGPT content
// scripts. It runs no logic of its own; it only relays envelopes both ways.

const HOST = "com.chatdex.host";
let nativePort = null;
const contentTabs = new Set();

function broadcastToTabs(message) {
  for (const tabId of [...contentTabs]) {
    chrome.tabs.sendMessage(tabId, message).catch(() => contentTabs.delete(tabId));
  }
}

function connectNative() {
  try {
    nativePort = chrome.runtime.connectNative(HOST);
  } catch (error) {
    nativePort = null;
    broadcastToTabs({ protocol: "chatdex-bridge", version: "1.0", type: "bridge.error", source: "extension", payload: { message: String(error) } });
    setTimeout(connectNative, 3000);
    return;
  }

  nativePort.onMessage.addListener((message) => {
    // The cookie export is handled by the background (needs chrome.cookies), not a tab.
    if (message && message.type === "chatgpt.cookies.export") { exportCookies(); return; }
    // Desktop -> ChatGPT tabs
    broadcastToTabs(message);
  });

  nativePort.onDisconnect.addListener(() => {
    const err = chrome.runtime.lastError;
    nativePort = null;
    broadcastToTabs({ protocol: "chatdex-bridge", version: "1.0", type: "bridge.error", source: "extension", payload: { message: err ? err.message : "Native host disconnected" } });
    // Retry so the bridge recovers after the desktop app restarts.
    setTimeout(connectNative, 3000);
  });
}

// Read ChatGPT session cookies (including HttpOnly) from the logged-in browser and hand
// them to the desktop app, which imports them into its embedded browserless session.
async function exportCookies() {
  const envelope = (type, payload) => ({ protocol: "chatdex-bridge", version: "1.0", id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, type, source: "extension", payload });
  try {
    const cookies = await chrome.cookies.getAll({ domain: "chatgpt.com" });
    const slim = cookies.map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly }));
    if (nativePort) nativePort.postMessage(envelope("chatgpt.cookies", { cookies: slim }));
  } catch (error) {
    if (nativePort) nativePort.postMessage(envelope("chatgpt.cookies.error", { message: String(error) }));
  }
}

connectNative();

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.tab && typeof sender.tab.id === "number") contentTabs.add(sender.tab.id);
  if (message && message.__chatdex_register) return; // tab just announcing itself
  // ChatGPT tab -> desktop
  if (nativePort) {
    try { nativePort.postMessage(message); } catch { /* dropped; reconnect will recover */ }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => contentTabs.delete(tabId));
