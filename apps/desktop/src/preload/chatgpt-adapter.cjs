// Preload for the EMBEDDED ChatGPT <webview> (browserless path).
// Same adapter logic as the Chrome extension's content.js, but talks to the host
// renderer via ipcRenderer.sendToHost / ipcRenderer.on instead of chrome.runtime.
// This lets Chatdex drive ChatGPT entirely inside Electron — no external browser.
const { ipcRenderer } = require("electron");

// ponytail: ChatGPT DOM is not an API — all selectors live here (one-spot fix).
const SEL = {
  composer: ["#prompt-textarea", 'div[contenteditable="true"]', "textarea"],
  send: ['button[data-testid="send-button"]', "#composer-submit-button", 'button[data-testid="composer-send-button"]', 'button[type="submit"]', 'button[aria-label*="Send" i]', 'button[aria-label*="送信"]'],
  stop: ['button[data-testid="stop-button"]', 'button[aria-label*="Stop" i]', 'button[aria-label*="停止"]', 'button[aria-label*="中止"]'],
  assistant: '[data-message-author-role="assistant"]',
};

const pick = (list) => { for (const s of list) { const el = document.querySelector(s); if (el) return el; } return null; };
const envelope = (type, payload) => ({ protocol: "chatdex-bridge", version: "1.0", id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, type, source: "webview", payload });
const toHost = (type, payload) => { try { ipcRenderer.sendToHost("chatdex-event", envelope(type, payload)); } catch {} };

function conversation() {
  const match = location.pathname.match(/\/c\/([\w-]+)/);
  return { conversationId: match ? match[1] : null, title: document.title.replace(/^ChatGPT\s*[-–]?\s*/, "").trim() || null, url: location.href };
}

function listConversations() {
  const anchors = [...document.querySelectorAll('nav a[href^="/c/"]')];
  const seen = new Set();
  const items = [];
  for (const a of anchors) {
    const match = (a.getAttribute("href") || "").match(/\/c\/([\w-]+)/);
    if (!match || seen.has(match[1])) continue;
    seen.add(match[1]);
    items.push({ id: match[1], title: (a.textContent || "").trim().slice(0, 200) || match[1] });
  }
  return items;
}

function setComposerText(text) {
  const el = pick(SEL.composer);
  if (!el) return false;
  el.focus();
  if (el.tagName === "TEXTAREA") {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand("insertText", false, text);
  }
  return true;
}

// Submit the composer, language-agnostically. Waits briefly for the send button to enable,
// then falls back to submitting the form / pressing Enter (handles non-English UIs).
function clickSend() {
  const el = pick(SEL.composer);
  const form = el && el.closest ? el.closest("form") : null;
  let tries = 0;
  const timer = setInterval(() => {
    const btn = (form && form.querySelector('button[data-testid="send-button"], button[type="submit"]')) || pick(SEL.send);
    if (btn && !btn.disabled && btn.offsetParent !== null) { btn.click(); clearInterval(timer); return; }
    if (++tries >= 12) {
      clearInterval(timer);
      if (form && typeof form.requestSubmit === "function") { try { form.requestSubmit(); return; } catch {} }
      if (el) el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    }
  }, 120);
}

const isGenerating = () => Boolean(pick(SEL.stop));

function base64FromBuffer(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(binary);
}

async function downloadArtifact(sandboxUrl, name) {
  const nodes = document.querySelectorAll(SEL.assistant);
  const last = nodes[nodes.length - 1];
  let href = null;
  if (last) {
    const anchors = [...last.querySelectorAll("a[href]")];
    const wanted = name || (sandboxUrl || "").split("/").pop();
    const match = anchors.find((a) => (a.textContent || "").trim() === wanted)
      || anchors.find((a) => (a.getAttribute("href") || "").includes(wanted || ""))
      || anchors[anchors.length - 1];
    if (match) href = match.href;
  }
  if (!href || href.startsWith("sandbox:")) {
    toHost("chatgpt.artifact.error", { name, message: "Could not resolve a downloadable link. Ask ChatGPT to re-share the file." });
    return;
  }
  try {
    const response = await fetch(href, { credentials: "include" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > 24 * 1024 * 1024) { toHost("chatgpt.artifact.error", { name, message: "Artifact exceeds the 24MB limit." }); return; }
    toHost("chatgpt.artifact.data", { name: name || "artifact.zip", base64: base64FromBuffer(buffer), size: buffer.byteLength });
  } catch (error) {
    toHost("chatgpt.artifact.error", { name, message: String(error) });
  }
}

function lastAssistant() {
  const nodes = document.querySelectorAll(SEL.assistant);
  return nodes[nodes.length - 1] || null;
}
// The rendered markdown container holds the actual answer (lists, code, links) — and
// excludes the reasoning/"Thinking" indicator that lives outside it.
function markdownEl(node) { return node.querySelector(".markdown") || node; }
function messageIdOf(node) {
  return (node.getAttribute && node.getAttribute("data-message-id"))
    || (node.closest && node.closest("[data-message-id]") && node.closest("[data-message-id]").getAttribute("data-message-id"))
    || String(document.querySelectorAll(SEL.assistant).length);
}

function start() {
  let throttle = null;
  let wasGenerating = false;
  let lastStreamKey = "";

  // Stream the last assistant message live (rendered HTML, keyed by message id).
  function emitStream() {
    const node = lastAssistant();
    if (!node) return;
    const md = markdownEl(node);
    const messageId = messageIdOf(node);
    const html = md.innerHTML || "";
    const text = md.innerText || "";
    if (!text.trim()) return;
    const key = messageId + ":" + html.length;
    if (key === lastStreamKey) return;
    lastStreamKey = key;
    toHost("chatgpt.stream", { messageId, html, text });
  }

  function tick() {
    const generating = isGenerating();
    if (generating !== wasGenerating) {
      wasGenerating = generating;
      toHost("chatgpt.generation", { state: generating ? "generating" : "idle" });
      if (!generating) {
        // Generation finished: send the final message text for structured-event extraction.
        setTimeout(() => { const node = lastAssistant(); if (node) toHost("chatgpt.message", { text: markdownEl(node).innerText || "", conversation: conversation() }); }, 250);
      }
    }
    emitStream();
  }

  new MutationObserver(() => { if (!throttle) throttle = setTimeout(() => { throttle = null; tick(); }, 200); })
    .observe(document.body, { childList: true, subtree: true, characterData: true });

  ipcRenderer.on("chatdex-cmd", (_event, message) => {
    if (!message || typeof message.type !== "string") return;
    switch (message.type) {
      case "chatgpt.send": {
        const text = message.payload && message.payload.text;
        if (typeof text === "string" && setComposerText(text)) { clickSend(); wasGenerating = false; }
        break;
      }
      case "chatgpt.stop": { const btn = pick(SEL.stop); if (btn) btn.click(); break; }
      case "chatgpt.download": downloadArtifact(message.payload && message.payload.url, message.payload && message.payload.name); break;
      case "chatgpt.conversations.list": toHost("chatgpt.conversations", { conversations: listConversations() }); break;
      case "chatgpt.open": { const id = message.payload && message.payload.id; if (id) location.assign("/c/" + id); break; }
      case "chatgpt.tabs.list":
      case "chatgpt.attach":
        toHost("chatgpt.tabs", { conversation: conversation(), ready: Boolean(pick(SEL.composer)) });
        break;
      default: break;
    }
  });

  // Announce readiness so the host flips to Connected.
  toHost("bridge.ready", {});
  toHost("chatgpt.tabs", { conversation: conversation(), ready: Boolean(pick(SEL.composer)) });
  setTimeout(() => toHost("chatgpt.conversations", { conversations: listConversations() }), 1500);
}

if (document.readyState === "complete" || document.readyState === "interactive") start();
else window.addEventListener("DOMContentLoaded", start);
