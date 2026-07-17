import { useEffect, useMemo, useState } from "react";
import {
  Bot,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Cloud,
  Code2,
  ExternalLink,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  HardDrive,
  Link2,
  Play,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { EmptyState } from "./EmptyState";
import { useWorkbench } from "../state/workbench";
import { SYSTEM_PROMPT } from "../lib/systemPrompt";
import { sendChatgpt } from "../lib/chatgptTransport";
import logo from "../assets/chatdex-logo.png";

function bridgeSend(text: string): Promise<boolean> {
  return sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.send", source: "desktop", payload: { text } });
}
import type { PullRequestItem, Runtime, ScheduledTask, ViewId } from "../lib/types";

interface WorkspaceViewsProps {
  onOpenProject: () => void;
  onRunScheduled: (task: ScheduledTask) => void;
  onRunCommand: (command: string) => void;
  onRefreshCapabilities: () => void;
  onSelectRuntime: (runtime: Runtime) => void;
}

export function WorkspaceViews(props: WorkspaceViewsProps) {
  const activeView = useWorkbench((state) => state.activeView);
  if (activeView === "task") return null; // TaskView is rendered by App
  if (activeView === "home") return <EmptyState onOpenProject={props.onOpenProject} />;
  if (activeView === "scheduled") return <ScheduledView onRun={props.onRunScheduled} />;
  if (activeView === "agents") return <AgentsView onSelectRuntime={props.onSelectRuntime} />;
  if (activeView === "connections") return <ConnectionsView onRefresh={props.onRefreshCapabilities} />;
  if (activeView === "pull-requests") return <PullRequestsView />;
  if (activeView === "settings") return <SettingsView />;
  if (activeView === "about") return <AboutView />;
  return <EmptyState onOpenProject={props.onOpenProject} />;
}

function ViewHeader({ icon: Icon, title, description, action }: { icon: typeof Bot; title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="view-header">
      <div className="view-header-icon"><Icon size={18} /></div>
      <div><h2>{title}</h2><p>{description}</p></div>
      {action && <div className="view-header-action">{action}</div>}
    </div>
  );
}

function ScheduledView({ onRun }: { onRun: (task: ScheduledTask) => void }) {
  const project = useWorkbench((state) => state.activeProject);
  const runtime = useWorkbench((state) => state.runtime);
  const access = useWorkbench((state) => state.access);
  const tasks = useWorkbench((state) => state.scheduledTasks);
  const addTask = useWorkbench((state) => state.addScheduledTask);
  const updateTask = useWorkbench((state) => state.updateScheduledTask);
  const removeTask = useWorkbench((state) => state.removeScheduledTask);
  const [prompt, setPrompt] = useState("");
  const [runAt, setRunAt] = useState(() => {
    const date = new Date(Date.now() + 60 * 60 * 1000);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });

  const create = () => {
    if (!project || !prompt.trim() || !runAt) return;
    const selectedRuntime = runtime === "api" ? "local" : runtime;
    addTask({
      id: crypto.randomUUID(),
      projectPath: project.path,
      projectName: project.name,
      prompt: prompt.trim(),
      runtime: selectedRuntime,
      access,
      runAt: new Date(runAt).toISOString(),
      enabled: true,
      status: "scheduled",
    });
    setPrompt("");
  };

  return (
    <div className="workspace-view">
      <ViewHeader icon={CalendarClock} title="Scheduled tasks" description="Tasks run while Chatdex is open. Schedules are stored only on this device." />
      <div className="schedule-create card-panel">
        <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder={project ? `Task for ${project.name}` : "Open a project before scheduling a task"} disabled={!project} />
        <input type="datetime-local" value={runAt} onChange={(event) => setRunAt(event.target.value)} disabled={!project} />
        <button className="accent-button" onClick={create} disabled={!project || !prompt.trim()}><CalendarClock size={14} /> Schedule</button>
      </div>
      <div className="schedule-list">
        {tasks.length === 0 ? <ViewEmpty icon={Clock3} text="No scheduled tasks" /> : tasks.map((task) => (
          <div className="schedule-row card-panel" key={task.id}>
            <button className={`schedule-toggle ${task.enabled ? "enabled" : ""}`} onClick={() => updateTask(task.id, { enabled: !task.enabled })} title={task.enabled ? "Disable" : "Enable"}>
              {task.enabled ? <CheckCircle2 size={17} /> : <XCircle size={17} />}
            </button>
            <div className="schedule-copy">
              <strong>{task.prompt}</strong>
              <span>{task.projectName} · {task.runtime} · {new Date(task.runAt).toLocaleString()}</span>
            </div>
            <span className={`schedule-status status-${task.status}`}>{task.status}</span>
            <button onClick={() => onRun(task)} disabled={task.status === "running"}><Play size={13} /> Run now</button>
            <button className="icon-danger" onClick={() => removeTask(task.id)} title="Delete schedule"><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

function AgentsView({ onSelectRuntime }: { onSelectRuntime: (runtime: Runtime) => void }) {
  const capabilities = useWorkbench((state) => state.capabilities);
  const agents: Array<{ runtime: Runtime; name: string; description: string; ready: boolean; icon: typeof Bot }> = [
    { runtime: "local", name: "Local shell", description: "Run commands directly in the selected workspace.", ready: true, icon: HardDrive },
    { runtime: "codex", name: "Codex CLI", description: "Run natural-language coding tasks through the installed Codex CLI.", ready: Boolean(capabilities?.codex), icon: Code2 },
    { runtime: "chatgpt", name: "ChatGPT handoff", description: "Package source, instructions, diff, and metadata for upload to ChatGPT.", ready: true, icon: Cloud },
    { runtime: "api", name: "API container", description: "Direct OpenAI API container integration is planned but not configured.", ready: false, icon: Bot },
  ];

  return (
    <div className="workspace-view">
      <ViewHeader icon={Bot} title="Agents" description="Choose the runtime that should handle the next task." />
      <div className="agent-grid">
        {agents.map((agent) => {
          const Icon = agent.icon;
          return (
            <div className="agent-card card-panel" key={agent.runtime}>
              <div className="agent-icon"><Icon size={18} /></div>
              <div><h3>{agent.name}</h3><p>{agent.description}</p></div>
              <div className={agent.ready ? "agent-ready" : "agent-unavailable"}>{agent.ready ? "Ready" : "Unavailable"}</div>
              <button onClick={() => onSelectRuntime(agent.runtime)} disabled={!agent.ready}>Use agent</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ConnectionsView({ onRefresh }: { onRefresh: () => void }) {
  const capabilities = useWorkbench((state) => state.capabilities);
  const appendTerminal = useWorkbench((state) => state.appendTerminal);
  const setBottomTab = useWorkbench((state) => state.setBottomTab);

  const test = async (name: string, command: string) => {
    setBottomTab("terminal");
    appendTerminal({ stream: "command", text: `$ ${command}\n` });
    try {
      const result = await window.chatdex.system.check(command);
      if (result.stdout) appendTerminal({ stream: "stdout", text: result.stdout });
      if (result.stderr) appendTerminal({ stream: "stderr", text: result.stderr });
      appendTerminal({ stream: "system", text: `${name}: ${result.code === 0 ? "available" : `exit code ${result.code}`}\n` });
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${error instanceof Error ? error.message : String(error)}\n` });
    }
  };

  const connections = [
    { name: "Git", ready: Boolean(capabilities?.git), detail: "Repository status and diff", command: "git --version" },
    { name: "GitHub CLI", ready: Boolean(capabilities?.gh), detail: "Pull request listing", command: "gh --version" },
    { name: "Codex CLI", ready: Boolean(capabilities?.codex), detail: "Autonomous coding runtime", command: "codex --version" },
    { name: "npm", ready: Boolean(capabilities?.npm), detail: "Node package manager", command: "npm --version" },
    { name: "pnpm", ready: Boolean(capabilities?.pnpm), detail: "Alternative package manager", command: "pnpm --version" },
    { name: "Bun", ready: Boolean(capabilities?.bun), detail: "JavaScript runtime", command: "bun --version" },
  ];

  return (
    <div className="workspace-view">
      <ViewHeader icon={Link2} title="Connections" description="ChatGPT bridge and detected command-line integrations." action={<button onClick={onRefresh}><RefreshCw size={13} /> Refresh</button>} />
      <ChatGptBridgeCard />
      <div className="connection-list">
        {connections.map((connection) => (
          <div className="connection-row card-panel" key={connection.name}>
            <div className={connection.ready ? "connection-dot ready" : "connection-dot"} />
            <div><strong>{connection.name}</strong><span>{connection.detail}</span></div>
            <span>{connection.ready ? "Detected" : "Not found"}</span>
            <button onClick={() => void test(connection.name, connection.command)} title="Run the version check in the terminal">Test</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function ChatGptBridgeCard() {
  const chatgpt = useWorkbench((state) => state.chatgpt);
  const setChatgpt = useWorkbench((state) => state.setChatgpt);
  const [message, setMessage] = useState("");

  const revealExtension = async () => {
    try { await window.chatdex.system.revealExtension(); setMessage("Opened the extension folder. In Chrome: chrome://extensions → Developer mode → Load unpacked → select it."); }
    catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
  };
  const bootstrap = async () => {
    const ok = await bridgeSend(SYSTEM_PROMPT);
    setChatgpt({ bootstrapped: ok });
    setMessage(ok ? "Bootstrap prompt sent to ChatGPT." : "ChatGPT tab is not reachable. Open chatgpt.com and reload.");
  };
  const sync = async () => {
    const ok = await bridgeSend(":status");
    setMessage(ok ? "Sent :status to ChatGPT." : "ChatGPT tab is not reachable. Open chatgpt.com and reload.");
  };
  const refreshChats = () => sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.conversations.list", source: "desktop", payload: {} });
  const openChat = (id: string) => sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.open", source: "desktop", payload: { id } });

  return (
    <div className="settings-group card-panel" style={{ marginTop: 18 }}>
      <h3>ChatGPT bridge</h3>
      <div className="connection-row" style={{ padding: "8px 0", borderTop: "1px solid #282828" }}>
        <div className={chatgpt.connected ? "connection-dot ready" : "connection-dot"} />
        <div>
          <strong>{chatgpt.connected ? "Connected" : "Not connected"}</strong>
          <span>{chatgpt.conversationId ? `${chatgpt.title ?? "conversation"} · mode ${chatgpt.mode ?? "?"} · cwd ${chatgpt.cwd ?? "?"}` : "No ChatGPT tab attached"}</span>
        </div>
        <span>{chatgpt.hostInstalled ? "Host registered" : "Host not registered"}</span>
        <button onClick={sync}><RefreshCw size={13} /> Sync</button>
      </div>

      <p style={{ color: "#858585", fontSize: "var(--fs-xs)", lineHeight: 1.6, margin: "4px 0 0" }}>
        The native host is registered automatically. One-time: install the extension, then log into ChatGPT.<br />
        1. <b>Open extension folder</b> below → Chrome <code>chrome://extensions</code> → Developer mode → <b>Load unpacked</b> → select it.<br />
        2. Open <code>chatgpt.com</code>, log in, and reload the tab. The status above turns green.
      </p>
      <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={revealExtension}><FolderOpen size={13} /> Open extension folder</button>
        <button onClick={bootstrap}><Bot size={13} /> Send bootstrap</button>
      </div>

      {chatgpt.connected && (
        <div style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "center" }}>
          <span style={{ color: "#858585", fontSize: "var(--fs-xs)" }}>Chat:</span>
          <select
            value={chatgpt.conversationId ?? ""}
            onChange={(event) => event.target.value && openChat(event.target.value)}
            style={{ flex: 1, height: 30, border: "1px solid #363636", borderRadius: 6, background: "#242424", color: "#ddd", padding: "0 7px", fontSize: "var(--fs-sm)" }}
          >
            {!chatgpt.conversations.some((c) => c.id === chatgpt.conversationId) && (
              <option value={chatgpt.conversationId ?? ""}>{chatgpt.title ?? "Current conversation"}</option>
            )}
            {chatgpt.conversations.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
          <button onClick={refreshChats} title="Refresh chat list"><RefreshCw size={13} /></button>
        </div>
      )}

      {message && <p style={{ color: "#8dbdff", fontSize: "var(--fs-xs)", margin: "8px 0 0" }}>{message}</p>}
    </div>
  );
}

function PullRequestsView() {
  const project = useWorkbench((state) => state.activeProject);
  const capabilities = useWorkbench((state) => state.capabilities);
  const [items, setItems] = useState<PullRequestItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refresh = async () => {
    if (!project) return;
    setLoading(true);
    setError("");
    try {
      setItems(await window.chatdex.github.pullRequests(project.path) as PullRequestItem[]);
    } catch (reason) {
      setItems([]);
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (project && capabilities?.gh) void refresh();
  }, [project?.path, capabilities?.gh]);

  return (
    <div className="workspace-view">
      <ViewHeader icon={GitPullRequest} title="Pull requests" description="Open pull requests for the selected repository, loaded through GitHub CLI." action={<button onClick={() => void refresh()} disabled={!project || !capabilities?.gh || loading}><RefreshCw size={13} className={loading ? "spin" : ""} /> Refresh</button>} />
      {!project ? <ViewEmpty icon={FolderOpen} text="Open a project first" /> : !capabilities?.gh ? <ViewEmpty icon={TriangleAlert} text="GitHub CLI is not installed or not available in PATH" /> : error ? <ViewEmpty icon={TriangleAlert} text={error} /> : items.length === 0 && !loading ? <ViewEmpty icon={GitPullRequest} text="No open pull requests were returned" /> : (
        <div className="pr-list">
          {items.map((item) => (
            <button className="pr-row card-panel" key={item.number} onClick={() => window.chatdex.shell.openExternal(item.url)}>
              <span className="pr-number">#{item.number}</span>
              <div><strong>{item.title}</strong><span>{item.headRefName} · {item.author?.login ?? item.author?.name ?? "unknown"} · updated {new Date(item.updatedAt).toLocaleString()}</span></div>
              <ExternalLink size={14} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SettingsView() {
  const settings = useWorkbench((state) => state.settings);
  const updateSettings = useWorkbench((state) => state.updateSettings);
  const resetLocalState = useWorkbench((state) => state.resetLocalState);

  return (
    <div className="workspace-view settings-view">
      <ViewHeader icon={Settings2} title="Settings" description="Preferences are stored locally. Chatdex does not display an account name by default." />
      <div className="settings-group card-panel">
        <h3>Startup</h3>
        <SettingToggle label="Restore the last project" description="Reopen the last valid workspace when Chatdex starts." checked={settings.restoreLastProject} onChange={(checked) => updateSettings({ restoreLastProject: checked })} />
        <SettingToggle label="Show absolute paths" description="Absolute local paths may contain personal information, so they are hidden by default." checked={settings.showAbsolutePaths} onChange={(checked) => updateSettings({ showAbsolutePaths: checked })} />
      </div>
      <div className="settings-group card-panel">
        <h3>Task defaults</h3>
        <label className="setting-select"><span><strong>Default runtime</strong><small>Used for new sessions.</small></span><select value={settings.defaultRuntime} onChange={(event) => updateSettings({ defaultRuntime: event.target.value as WorkbenchSettingsRuntime })}><option value="chatgpt">ChatGPT sandbox</option><option value="local">Local</option><option value="codex">Codex</option></select></label>
        <label className="setting-select"><span><strong>Default access</strong><small>Applied to coding runtimes.</small></span><select value={settings.defaultAccess} onChange={(event) => updateSettings({ defaultAccess: event.target.value as never })}><option value="read-only">Read only</option><option value="workspace-write">Workspace</option><option value="full-access">Full access</option><option value="ask">Ask every time</option></select></label>
      </div>
      <div className="settings-group card-panel danger-zone">
        <h3>Local data</h3>
        <p>Recent projects, schedules, and preferences are local to this app. Project files are never deleted by this action.</p>
        <div><button onClick={() => window.chatdex.system.openDataFolder()}><FolderOpen size={13} /> Open app data folder</button><button className="danger-button" onClick={() => { if (window.confirm("Reset Chatdex local UI data? Project files will not be deleted.")) resetLocalState(); }}><Trash2 size={13} /> Reset local UI data</button></div>
      </div>
    </div>
  );
}

type WorkbenchSettingsRuntime = "local" | "chatgpt" | "codex";

function SettingToggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="setting-toggle"><span><strong>{label}</strong><small>{description}</small></span><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /></label>;
}

function AboutView() {
  const [version, setVersion] = useState("…");
  useEffect(() => { void window.chatdex.app.version().then(setVersion); }, []);
  return (
    <div className="workspace-view about-view">
      <ViewHeader icon={ShieldCheck} title="About Chatdex" description="A local-first development workbench for Local, Codex, and ChatGPT handoff workflows." />
      <div className="about-card card-panel">
        <div className="about-logo"><img src={logo} alt="Chatdex" /></div>
        <h3>Chatdex {version}</h3>
        <p>The desktop app keeps the project on your machine. Absolute paths and user identity are hidden from the interface by default.</p>
        <div className="about-facts"><span><GitBranch size={13} /> Git-aware</span><span><ShieldCheck size={13} /> Context-isolated renderer</span><span><HardDrive size={13} /> Local workspace</span></div>
      </div>
    </div>
  );
}

function ViewEmpty({ icon: Icon, text }: { icon: typeof Bot; text: string }) {
  return <div className="view-empty"><Icon size={28} /><span>{text}</span></div>;
}
