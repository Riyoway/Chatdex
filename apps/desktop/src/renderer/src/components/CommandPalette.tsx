import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, CalendarClock, Download, FileArchive, Files, FolderOpen, GitPullRequest, Link2, Search, Settings2, TerminalSquare } from "lucide-react";
import { useWorkbench } from "../state/workbench";
import type { TitleCommand } from "./TitleBar";
import type { ViewId } from "../lib/types";

interface CommandPaletteProps {
  onCommand: (command: TitleCommand) => void;
  onNavigate: (view: ViewId) => void;
}

const commands: Array<{ label: string; keywords: string; icon: typeof Search; command?: TitleCommand; view?: ViewId }> = [
  { label: "Open project", keywords: "folder workspace", icon: FolderOpen, command: "open-project" },
  { label: "New task", keywords: "home composer", icon: TerminalSquare, view: "home" },
  { label: "Show files", keywords: "tree preview", icon: Files, command: "show-files" },
  { label: "Show terminal", keywords: "shell logs", icon: TerminalSquare, command: "show-terminal" },
  { label: "Export source ZIP", keywords: "archive download", icon: Download, command: "export-zip" },
  { label: "Create handoff package", keywords: "chatgpt codex zip", icon: FileArchive, command: "handoff" },
  { label: "Scheduled tasks", keywords: "automation later", icon: CalendarClock, view: "scheduled" },
  { label: "Agents", keywords: "runtime codex local chatgpt", icon: Bot, view: "agents" },
  { label: "Connections", keywords: "git gh codex diagnostics", icon: Link2, view: "connections" },
  { label: "Pull requests", keywords: "github gh pr", icon: GitPullRequest, view: "pull-requests" },
  { label: "Settings", keywords: "preferences privacy", icon: Settings2, view: "settings" },
];

export function CommandPalette({ onCommand, onNavigate }: CommandPaletteProps) {
  const open = useWorkbench((state) => state.commandPaletteOpen);
  const setOpen = useWorkbench((state) => state.setCommandPaletteOpen);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter((item) => `${item.label} ${item.keywords}`.toLowerCase().includes(needle));
  }, [query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key === "Enter" && filtered[0]) {
        event.preventDefault();
        const item = filtered[0];
        setOpen(false);
        if (item.command) onCommand(item.command);
        if (item.view) onNavigate(item.view);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered, onCommand, onNavigate, open, setOpen]);

  if (!open) return null;

  return (
    <div className="palette-backdrop" onMouseDown={() => setOpen(false)}>
      <section className="command-palette" onMouseDown={(event) => event.stopPropagation()}>
        <div className="palette-input"><Search size={16} /><input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search commands" /></div>
        <div className="palette-results">
          {filtered.length === 0 ? <div className="palette-empty">No matching commands</div> : filtered.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.label} onClick={() => {
                setOpen(false);
                if (item.command) onCommand(item.command);
                if (item.view) onNavigate(item.view);
              }}>
                <Icon size={15} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
