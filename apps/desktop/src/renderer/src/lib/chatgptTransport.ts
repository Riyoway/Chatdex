// Unified ChatGPT transport. Prefers the embedded <webview> (browserless, no external
// Chrome/extension); falls back to the Chrome-extension bridge if a webview isn't attached.
// Both feed the same envelope protocol, so useBridge's handlers don't care which is live.

interface WebviewLike {
  send(channel: string, ...args: unknown[]): void;
  loadURL(url: string): void;
  addEventListener(type: "ipc-message", handler: (event: { channel: string; args: unknown[] }) => void): void;
  removeEventListener(type: "ipc-message", handler: (event: { channel: string; args: unknown[] }) => void): void;
}

let webview: WebviewLike | null = null;
let ipcHandler: ((event: { channel: string; args: unknown[] }) => void) | null = null;
const listeners = new Set<(envelope: unknown) => void>();

export function attachChatgptWebview(el: WebviewLike | null): void {
  if (webview === el) return;
  if (webview && ipcHandler) webview.removeEventListener("ipc-message", ipcHandler);
  webview = el;
  ipcHandler = null;
  if (!el) return;
  ipcHandler = (event) => {
    if (event.channel === "chatdex-event") listeners.forEach((listener) => listener(event.args[0]));
  };
  el.addEventListener("ipc-message", ipcHandler);
}

/** Send a command envelope to ChatGPT. Returns true if delivered. */
export function sendChatgpt(envelope: unknown): Promise<boolean> {
  if (webview) {
    try { webview.send("chatdex-cmd", envelope); return Promise.resolve(true); }
    catch { /* fall back to the extension bridge */ }
  }
  return window.chatdex.bridge.send(envelope);
}

/** Reload the embedded ChatGPT webview (e.g. after importing session cookies). */
export function reloadChatgptWebview(): void {
  if (webview) { try { webview.loadURL("https://chatgpt.com"); } catch { /* not ready */ } }
}

/** Subscribe to ChatGPT events from whichever transport is active (webview and/or extension). */
export function subscribeChatgpt(callback: (envelope: unknown) => void): () => void {
  listeners.add(callback);
  const offBridge = window.chatdex.bridge.onEvent(callback);
  return () => { listeners.delete(callback); offBridge(); };
}
