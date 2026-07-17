import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, FileCode2, Globe, Download, StopCircle, Loader2, CircleAlert, ShieldCheck, Plus, Mic, ChevronLeft, ChevronRight } from "lucide-react";
import { useWorkbench } from "../state/workbench";
import type { TaskEventItem } from "../lib/types";

// Codex-style task timeline: user turns, "Worked for Xs" work blocks on a timeline rail,
// flowing assistant text with inline code/links, file & preview cards, and a follow-up box.
export function TaskView({ onFollowUp, onStop, onBack, onDownloadArtifact }: {
  onFollowUp: (text: string) => void;
  onStop: () => void;
  onBack: () => void;
  onDownloadArtifact: (name: string, url: string) => void;
}) {
  const viewTaskId = useWorkbench((state) => state.viewTaskId);
  const task = useWorkbench((state) => state.tasks.find((t) => t.id === state.viewTaskId) ?? null);
  const events = useWorkbench((state) => (state.viewTaskId ? state.taskEvents[state.viewTaskId] : undefined));
  const activeTaskId = useWorkbench((state) => state.activeTaskId);
  const access = useWorkbench((state) => state.access);
  const [text, setText] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const running = task?.status === "running" && activeTaskId === task?.id;
  const groups = useMemo(() => groupEvents(events ?? []), [events]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }); }, [events?.length, running]);

  if (!task || !viewTaskId) return <div className="view-empty"><CircleAlert size={26} /><span>No task selected</span></div>;

  const send = () => { const value = text.trim(); if (!value) return; onFollowUp(value); setText(""); };

  return (
    <div className="task-view">
      <div className="task-view-header">
        <button className="task-back" onClick={onBack} title="Back"><ChevronLeft size={16} /></button>
        <FileCode2 size={15} className="task-head-icon" />
        <strong className="task-head-title">{task.prompt}</strong>
      </div>

      <div className="task-timeline" ref={scrollRef} onClick={interceptLinks}>
        {groups.map((group, index) => (
          <div className="task-turn" key={index}>
            {group.user && <div className="tl-user"><div>{group.user.text}</div></div>}
            {group.work.length > 0 && (
              <div className="task-work">
                <div className="work-head">
                  {running && index === groups.length - 1
                    ? <><Loader2 size={13} className="spin" /> Working…</>
                    : <>Worked for {elapsed(group.work[0]!.at, group.work[group.work.length - 1]!.at)} <ChevronRight size={13} /></>}
                </div>
                {group.work.map((event) => <TimelineItem key={event.id} event={event} onDownloadArtifact={onDownloadArtifact} />)}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="task-composer">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="Ask for follow-up changes"
          rows={1}
        />
        <div className="task-composer-bar">
          <span className="task-access"><ShieldCheck size={13} /> {access}</span>
          <span className="task-runtime-chip">{task.runtime === "chatgpt" ? "ChatGPT Sandbox" : task.runtime}</span>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            {running
              ? <button className="task-send stop" onClick={onStop} title="Stop"><StopCircle size={18} /></button>
              : <button className="task-send" onClick={send} disabled={!text.trim()} title="Send"><ArrowUp size={18} /></button>}
          </div>
        </div>
      </div>
    </div>
  );
}

// Links inside sanitized assistant HTML open in the system browser, never in-app.
function interceptLinks(event: React.MouseEvent): void {
  const anchor = (event.target as HTMLElement).closest("a");
  if (!anchor) return;
  event.preventDefault();
  const href = anchor.getAttribute("href");
  if (href && /^https?:\/\//i.test(href)) window.chatdex.shell.openExternal(href);
}

interface Group { user?: TaskEventItem; work: TaskEventItem[]; }

function groupEvents(events: TaskEventItem[]): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  for (const event of events) {
    if (event.kind === "user") { current = { user: event, work: [] }; groups.push(current); }
    else { if (!current) { current = { work: [] }; groups.push(current); } current.work.push(event); }
  }
  return groups;
}

function elapsed(from: string, to: string): string {
  const s = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

function TimelineItem({ event, onDownloadArtifact }: { event: TaskEventItem; onDownloadArtifact: (name: string, url: string) => void }) {
  switch (event.kind) {
    case "assistant":
      return <div className="tl-assistant markdown" dangerouslySetInnerHTML={{ __html: event.html ?? "" }} />;
    case "command":
      return <div className="tl-command">$ <code>{event.command}</code></div>;
    case "output":
      return event.text?.trim() ? <pre className={`tl-output ${event.stream === "stderr" ? "tl-stderr" : ""}`}>{event.text}</pre> : null;
    case "file":
      return (
        <div className="tl-card">
          <div className="tl-card-icon"><FileCode2 size={15} /></div>
          <div className="tl-card-body"><strong>Edited {event.path}</strong>{event.fileStatus && <span className="tl-diffstat">{event.fileStatus}</span>}</div>
        </div>
      );
    case "artifact": {
      const url = event.url ?? "";
      const isWeb = /^https?:\/\//.test(url);
      return (
        <div className="tl-card">
          <div className="tl-card-icon">{isWeb ? <Globe size={15} /> : <Download size={15} />}</div>
          <div className="tl-card-body"><strong>{isWeb ? "Web preview" : event.name}</strong><span>{isWeb ? url : "Artifact"}</span></div>
          {isWeb
            ? <button className="tl-card-action" onClick={() => window.chatdex.shell.openExternal(url)}>Open</button>
            : url.startsWith("sandbox:") && <button className="tl-card-action" onClick={() => onDownloadArtifact(event.name ?? "artifact.zip", url)}>Download</button>}
        </div>
      );
    }
    case "error":
      return <div className="tl-error"><CircleAlert size={14} /> <Inline text={event.text ?? ""} /></div>;
    case "status":
    default:
      return <div className="tl-status">{event.text}</div>;
  }
}

// Lightweight inline renderer: `code` chips and http(s) links, rest plain text.
function Inline({ text }: { text: string }) {
  const nodes: React.ReactNode[] = [];
  const regex = /(`[^`]+`)|(https?:\/\/[^\s)]+)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const code = match[1];
    const url = match[2];
    if (code) nodes.push(<code key={nodes.length} className="tl-chip">{code.slice(1, -1)}</code>);
    else if (url) nodes.push(<a key={nodes.length} className="tl-link" onClick={() => window.chatdex.shell.openExternal(url)}>{url}</a>);
    last = regex.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}
