import { useEffect, useRef, useState } from "react";
import { RefreshCw, ExternalLink, Cookie, Puzzle, Mail, HelpCircle, X } from "lucide-react";
import { attachChatgptWebview } from "../lib/chatgptTransport";
import { useWorkbench } from "../state/workbench";

// Ask the Chrome extension (in the user's logged-in browser) to hand over ChatGPT's
// cookies. Progress + result are shown as toasts (id "cookie-import" so they replace).
async function importFromExtension(): Promise<void> {
  const store = useWorkbench.getState();
  store.pushToast({ id: "cookie-import", kind: "progress", title: "Importing ChatGPT session…", detail: "Reading cookies from the Chrome extension" });
  const delivered = await window.chatdex.bridge.send({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.cookies.export", source: "desktop", payload: {} });
  if (!delivered) {
    store.pushToast({ id: "cookie-import", kind: "error", title: "Chrome extension not connected", detail: "Install/reload the Chatdex extension and open a logged-in chatgpt.com tab, then retry. Or use Email login / Paste cookie." });
    return;
  }
  // The extension may be an old build (no cookies support) or have no logged-in tab.
  window.setTimeout(() => {
    const pending = useWorkbench.getState().toasts.find((t) => t.id === "cookie-import" && t.kind === "progress");
    if (pending) store.pushToast({ id: "cookie-import", kind: "error", title: "No response from the extension", detail: "Reload it in chrome://extensions (it needs the new cookies permission) and open a logged-in chatgpt.com tab, then retry." });
  }, 5000);
}

export function ChatGptView({ active }: { active: boolean }) {
  const ref = useRef<any>(null); // Electron <webview> has methods not in the DOM type
  const [preload, setPreload] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(true);
  const [cookieText, setCookieText] = useState("");
  // Mount the <webview> only after the panel is first shown — loading chatgpt.com while the
  // container is display:none aborts the navigation (ERR_ABORTED -3).
  const [mounted, setMounted] = useState(false);
  const extensionConnected = useWorkbench((state) => state.chatgpt.extensionConnected);

  useEffect(() => { void window.chatdex.system.chatgptPreload().then(setPreload); }, []);
  useEffect(() => { if (active) setMounted(true); }, [active]);
  useEffect(() => { if (mounted && preload && ref.current) attachChatgptWebview(ref.current); }, [mounted, preload]);

  const applyCookies = async () => {
    if (!cookieText.trim()) return;
    const result = await window.chatdex.chatgpt.importCookies(cookieText.trim());
    useWorkbench.getState().pushToast({ kind: result.count ? "success" : "error", title: result.count ? `Imported ${result.count} cookie(s)` : "Nothing imported", detail: result.count ? "Reloading embedded ChatGPT…" : "Check the pasted value." });
    setCookieText("");
    setImportOpen(false);
    if (result.count) ref.current?.loadURL("https://chatgpt.com");
  };

  return (
    <div className="chatgpt-view" style={{ display: active ? "flex" : "none" }}>
      <div className="chatgpt-toolbar">
        <span>ChatGPT</span>
        <span className={`chatgpt-dot ${extensionConnected ? "on" : ""}`} title={extensionConnected ? "Extension connected" : "Extension not connected"} />
        <button className="chatgpt-help-toggle" onClick={() => setHelpOpen((v) => !v)} title="How to sign in"><HelpCircle size={14} /></button>
        <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
          <button onClick={() => ref.current?.reload()} title="Reload"><RefreshCw size={13} /></button>
          <button onClick={() => ref.current?.loadURL("https://chatgpt.com")} title="ChatGPT home"><ExternalLink size={13} /></button>
        </div>
      </div>

      {helpOpen && (
        <div className="chatgpt-onboard">
          <button className="chatgpt-onboard-close" onClick={() => setHelpOpen(false)} aria-label="Dismiss"><X size={13} /></button>
          <strong>Sign in to ChatGPT</strong>
          <p>Google sign-in is blocked inside embedded browsers. Pick one:</p>
          <div className="chatgpt-options">
            <div className="chatgpt-option">
              <div className="chatgpt-option-head"><Puzzle size={15} /> <b>Import from extension</b> <span className={extensionConnected ? "ok" : "warn"}>{extensionConnected ? "ready" : "needs extension"}</span></div>
              <p>One click. Pulls your session from the Chrome extension (works with Google login).</p>
              <button className="accent-button" onClick={() => void importFromExtension()}>Import from extension</button>
            </div>
            <div className="chatgpt-option">
              <div className="chatgpt-option-head"><Mail size={15} /> <b>Email + password</b></div>
              <p>Log in directly here. If your account is Google-only, set a password via “Forgot password?”.</p>
              <button onClick={() => ref.current?.loadURL("https://auth.openai.com/log-in")}>Go to email login</button>
            </div>
            <div className="chatgpt-option">
              <div className="chatgpt-option-head"><Cookie size={15} /> <b>Paste cookie</b></div>
              <p>Copy <code>__Secure-next-auth.session-token</code> from your browser’s DevTools.</p>
              <button onClick={() => setImportOpen((v) => !v)}>Paste cookie manually</button>
            </div>
          </div>
          {!extensionConnected && (
            <p className="chatgpt-onboard-note">
              Extension not detected. In Chrome: <b>chrome://extensions → Developer mode → Load unpacked → apps/extension</b>,
              then open a logged-in chatgpt.com tab. (Connections → “Open extension folder” reveals it.)
            </p>
          )}
        </div>
      )}

      {importOpen && (
        <div className="cookie-import">
          <p>
            DevTools (F12) → <b>Application → Cookies → https://chatgpt.com</b>. Copy the value of
            <code> __Secure-next-auth.session-token</code> and paste it below. If Cloudflare challenges, also add
            <code> cf_clearance</code> as a <code>name=value</code> line.
          </p>
          <textarea value={cookieText} onChange={(event) => setCookieText(event.target.value)} placeholder="Paste the session-token value (or name=value pairs, one per line)" spellCheck={false} />
          <div className="cookie-import-actions">
            <button onClick={() => setImportOpen(false)}>Cancel</button>
            <button className="accent-button" onClick={() => void applyCookies()} disabled={!cookieText.trim()}>Apply & reload</button>
          </div>
        </div>
      )}

      {preload && mounted
        ? <webview ref={ref} src="https://chatgpt.com" preload={preload} partition="persist:chatgpt" allowpopups={true} style={{ flex: 1, width: "100%", border: 0 }} />
        : <div className="view-empty">Loading ChatGPT…</div>}
    </div>
  );
}
