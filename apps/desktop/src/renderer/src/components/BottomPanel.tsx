import { useEffect, useMemo, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import {
  Box,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Download,
  FileCode2,
  Files,
  FolderOpen,
  GitCompareArrows,
  ListTree,
  Play,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useWorkbench } from "../state/workbench";
import type { BottomTab, TerminalEntry } from "../lib/types";
import { FileTree } from "./FileTree";

interface BottomPanelProps {
  onRunCommand: (command: string) => void;
  onOpenFile: (path: string) => void;
  onRefresh: () => void;
  onDownloadArtifact: (name: string, url: string) => void;
  onOpenProject: () => void;
}

const tabs: Array<{ id: BottomTab; label: string; icon: typeof Box }> = [
  { id: "terminal", label: "Terminal", icon: Box },
  { id: "problems", label: "Problems", icon: CircleAlert },
  { id: "changes", label: "Changes", icon: GitCompareArrows },
  { id: "logs", label: "Logs", icon: ListTree },
  { id: "artifacts", label: "Artifacts", icon: Files },
  { id: "files", label: "Files", icon: FileCode2 },
];

function terminalColor(stream: TerminalEntry["stream"]): string {
  if (stream === "stderr") return "\u001b[31m";
  if (stream === "command") return "\u001b[36m";
  if (stream === "system") return "\u001b[90m";
  return "\u001b[0m";
}

export function BottomPanel({ onRunCommand, onOpenFile, onRefresh, onDownloadArtifact, onOpenProject }: BottomPanelProps) {
  const bottomOpen = useWorkbench((state) => state.bottomOpen);
  const activeProject = useWorkbench((state) => state.activeProject);
  const setBottomOpen = useWorkbench((state) => state.setBottomOpen);
  const bottomTab = useWorkbench((state) => state.bottomTab);
  const setBottomTab = useWorkbench((state) => state.setBottomTab);
  const terminal = useWorkbench((state) => state.terminal);
  const clearTerminal = useWorkbench((state) => state.clearTerminal);
  const artifacts = useWorkbench((state) => state.artifacts);
  const showAbsolutePaths = useWorkbench((state) => state.settings.showAbsolutePaths);
  const changedFiles = useWorkbench((state) => state.changedFiles);
  const gitDiff = useWorkbench((state) => state.gitDiff);
  const tree = useWorkbench((state) => state.tree);
  const selectedFile = useWorkbench((state) => state.selectedFile);
  const [command, setCommand] = useState("");

  const problems = useMemo(() => terminal.filter((entry) => entry.stream === "stderr"), [terminal]);

  return (
    <section className={`bottom-panel ${bottomOpen ? "open" : "collapsed"}`}>
      <div className="bottom-tabs">
        <div className="bottom-tab-list">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} className={bottomTab === id ? "active" : ""} onClick={() => setBottomTab(id)}>
              <Icon size={13} />
              <span>{label}</span>
              {id === "problems" && problems.length > 0 && <b>{problems.length}</b>}
              {id === "changes" && changedFiles.length > 0 && <b>{changedFiles.length}</b>}
              {id === "artifacts" && artifacts.length > 0 && <b>{artifacts.length}</b>}
            </button>
          ))}
        </div>
        <div className="bottom-panel-actions">
          <button onClick={onRefresh} title="Refresh project state"><RotateCcw size={13} /></button>
          {bottomTab === "terminal" && <button onClick={clearTerminal} title="Clear terminal"><Trash2 size={13} /></button>}
          <button onClick={() => setBottomOpen(!bottomOpen)} title={bottomOpen ? "Collapse" : "Expand"}>
            {bottomOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
          {bottomOpen && <button onClick={() => setBottomOpen(false)} title="Close"><X size={14} /></button>}
        </div>
      </div>

      {bottomOpen && (
        <div className="bottom-content">
          {bottomTab === "terminal" && (
            <div className="terminal-view">
              <XtermOutput entries={terminal} />
              <form className="terminal-command" onSubmit={(event) => {
                event.preventDefault();
                if (!activeProject) { onOpenProject(); return; }
                const trimmed = command.trim();
                if (!trimmed) return;
                onRunCommand(trimmed);
                setCommand("");
              }}>
                <span>$</span>
                <input value={command} onChange={(event) => setCommand(event.target.value)} placeholder={activeProject ? "Run a command in the active workspace" : "Open a project first"} />
                <button type="submit" disabled={Boolean(activeProject) && !command.trim()} title={activeProject ? undefined : "Open a project first"}><Play size={13} /></button>
              </form>
            </div>
          )}

          {bottomTab === "problems" && (
            <div className="list-panel">
              {problems.length === 0 ? <PanelEmpty icon={CircleAlert} text="No captured stderr output" /> : problems.map((entry) => (
                <div className="problem-row" key={entry.id}><CircleAlert size={13} /><pre>{entry.text}</pre></div>
              ))}
            </div>
          )}

          {bottomTab === "changes" && (
            <div className="changes-layout">
              <div className="changed-file-list">
                {changedFiles.length === 0 ? <PanelEmpty icon={GitCompareArrows} text="No Git changes detected" /> : changedFiles.map((file) => (
                  <button key={file.path} onClick={() => onOpenFile(file.path)}>
                    <span className="git-status">{file.workingDir.trim() || file.index.trim() || "M"}</span>
                    <span>{file.path}</span>
                  </button>
                ))}
              </div>
              <pre className="diff-view">{gitDiff || "No diff available."}</pre>
            </div>
          )}

          {bottomTab === "logs" && (
            <div className="log-list">
              {terminal.length === 0 ? <PanelEmpty icon={ListTree} text="No workbench events yet" /> : terminal.map((entry) => (
                <div key={entry.id} className={`log-row log-${entry.stream}`}>
                  <time>{new Date(entry.timestamp).toLocaleTimeString()}</time>
                  <span>{entry.stream}</span>
                  <pre>{entry.text}</pre>
                </div>
              ))}
            </div>
          )}

          {bottomTab === "artifacts" && (
            <div className="artifact-list">
              {artifacts.length === 0 ? <PanelEmpty icon={Files} text="No exported artifacts" /> : artifacts.map((artifact) => (
                <div className="artifact-row" key={artifact.id}>
                  <div className="artifact-icon"><Files size={16} /></div>
                  <div className="artifact-meta">
                    <strong>{artifact.name}</strong>
                    <span>{formatBytes(artifact.size)} · {new Date(artifact.createdAt).toLocaleString()}</span>
                    <code>{showAbsolutePaths ? artifact.path : "Local artifact path hidden"}</code>
                  </div>
                  {artifact.path.startsWith("sandbox:") ? (
                    <button onClick={() => onDownloadArtifact(artifact.name, artifact.path)}><Download size={14} /> Download</button>
                  ) : (
                    <>
                      <button onClick={() => window.chatdex.artifact.open(artifact.path)}>Open</button>
                      <button onClick={() => window.chatdex.artifact.reveal(artifact.path)}><FolderOpen size={14} /> Reveal</button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}

          {bottomTab === "files" && (
            <div className="files-layout">
              <div className="tree-pane"><FileTree nodes={tree} onOpenFile={onOpenFile} /></div>
              <div className="preview-pane">
                {selectedFile ? (
                  <>
                    <div className="preview-header"><span>{selectedFile.relativePath}</span><small>{formatBytes(selectedFile.size)}</small></div>
                    <pre>{selectedFile.content}</pre>
                  </>
                ) : <PanelEmpty icon={FileCode2} text="Select a file to preview it" />}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function XtermOutput({ entries }: { entries: TerminalEntry[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const writtenCount = useRef(0);

  useEffect(() => {
    if (!containerRef.current || terminalRef.current) return;
    const term = new Terminal({
      convertEol: true,
      cursorBlink: false,
      disableStdin: true,
      fontFamily: '"Cascadia Code", "SFMono-Regular", Consolas, monospace',
      fontSize: 12,
      lineHeight: 1.35,
      theme: {
        background: "#141414",
        foreground: "#d6d6d6",
        cursor: "#9b9b9b",
        black: "#171717",
        red: "#ff6b6b",
        green: "#7bd88f",
        yellow: "#f6c177",
        blue: "#7aa2f7",
        magenta: "#c099ff",
        cyan: "#65d1ff",
        white: "#efefef",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(containerRef.current);
    fit.fit();
    terminalRef.current = term;
    fitRef.current = fit;

    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      term.dispose();
      terminalRef.current = null;
      fitRef.current = null;
      writtenCount.current = 0;
    };
  }, []);

  useEffect(() => {
    const term = terminalRef.current;
    if (!term) return;
    if (entries.length < writtenCount.current) {
      term.clear();
      term.write("\u001b[2J\u001b[H");
      writtenCount.current = 0;
    }
    for (const entry of entries.slice(writtenCount.current)) {
      const color = terminalColor(entry.stream);
      term.write(`${color}${entry.text.replace(/\n/g, "\r\n")}\u001b[0m`);
      if (!entry.text.endsWith("\n")) term.write("\r\n");
    }
    writtenCount.current = entries.length;
    term.scrollToBottom();
  }, [entries]);

  return <div className="xterm-host" ref={containerRef} />;
}

function PanelEmpty({ icon: Icon, text }: { icon: typeof Box; text: string }) {
  return <div className="panel-empty"><Icon size={22} /><span>{text}</span></div>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
