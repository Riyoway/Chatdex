import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Renderer root element was not found.");

if (!window.chatdex) {
  root.innerHTML = `
    <main style="height:100vh;display:grid;place-items:center;background:#151515;color:#eee;font:14px system-ui;padding:32px">
      <section style="max-width:620px;border:1px solid #333;border-radius:12px;padding:24px;background:#1d1d1d">
        <h1 style="font-size:18px;margin:0 0 10px">Chatdex failed to connect to the desktop runtime</h1>
        <p style="color:#aaa;line-height:1.6;margin:0">The Electron preload bridge is unavailable. Restart the desktop app from <code>npm run dev</code>. Preview data is never injected into the production UI.</p>
      </section>
    </main>`;
} else {
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
