import { useEffect, useRef } from "react";
import { ArrowUp, Box, ChevronDown, FileText, Folder, GitBranch, Mic, Plus, Shield, StopCircle, X } from "lucide-react";
import { useWorkbench } from "../state/workbench";
import type { AccessMode, Runtime } from "../lib/types";

interface ComposerProps {
  onSubmit: () => void;
  onStop: () => void;
  onAttach: () => void;
  onVoice: () => void;
  busy: boolean;
}

const runtimeLabels: Record<Runtime, string> = {
  local: "Local",
  chatgpt: "ChatGPT Sandbox",
  codex: "Codex",
  api: "API Container",
};

const accessLabels: Record<AccessMode, string> = {
  "read-only": "Read only",
  "workspace-write": "Workspace",
  "full-access": "Full access",
  ask: "Ask every time",
};

export function Composer({ onSubmit, onStop, onAttach, onVoice, busy }: ComposerProps) {
  const project = useWorkbench((state) => state.activeProject);
  const runtime = useWorkbench((state) => state.runtime);
  const access = useWorkbench((state) => state.access);
  const model = useWorkbench((state) => state.model);
  const prompt = useWorkbench((state) => state.prompt);
  const attachments = useWorkbench((state) => state.attachments);
  const capabilities = useWorkbench((state) => state.capabilities);
  const focusToken = useWorkbench((state) => state.composerFocusToken);
  const setRuntime = useWorkbench((state) => state.setRuntime);
  const setAccess = useWorkbench((state) => state.setAccess);
  const setModel = useWorkbench((state) => state.setModel);
  const setPrompt = useWorkbench((state) => state.setPrompt);
  const removeAttachment = useWorkbench((state) => state.removeAttachment);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => textareaRef.current?.focus(), [focusToken]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      // onSubmit routes to the project picker when no project is open.
      if (!busy && prompt.trim()) onSubmit();
    }
  };

  return (
    <div className="composer-wrap">
      <div className="composer-context">
        <div><Folder size={14} /><span>{project?.name ?? "No project"}</span></div>
        <label className="inline-select">
          <Box size={14} />
          <select value={runtime} onChange={(event) => setRuntime(event.target.value as Runtime)}>
            <option value="local">{runtimeLabels.local}</option>
            <option value="chatgpt">{runtimeLabels.chatgpt}</option>
            <option value="codex" disabled={!capabilities?.codex}>{runtimeLabels.codex}{capabilities?.codex ? "" : " (not found)"}</option>
            <option value="api" disabled>{runtimeLabels.api} (not configured)</option>
          </select>
          <ChevronDown size={12} />
        </label>
        <div><GitBranch size={14} /><span>{project?.branch ?? "no branch"}</span></div>
      </div>

      <div className={`composer ${busy ? "composer-busy" : ""}`}>
        {attachments.length > 0 && (
          <div className="attachment-strip">
            {attachments.map((attachment) => (
              <div className="attachment-chip" key={attachment.path} title={attachment.relativePath}>
                <FileText size={12} />
                <span>{attachment.name}</span>
                <button onClick={() => removeAttachment(attachment.path)} aria-label={`Remove ${attachment.name}`}><X size={11} /></button>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={textareaRef}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={project ? "Describe a task, or prefix a local command with $" : "Open a project first"}
          disabled={busy}
          rows={3}
        />
        <div className="composer-toolbar">
          <button className="tool-icon" aria-label="Attach workspace files" title={project ? "Attach workspace files" : "Open a project first"} onClick={onAttach} disabled={busy}><Plus size={17} /></button>
          <label className={`access-select access-${access}`}>
            <Shield size={14} />
            <select value={access} onChange={(event) => setAccess(event.target.value as AccessMode)}>
              {Object.entries(accessLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
            <ChevronDown size={12} />
          </label>
          <div className="composer-spacer" />
          <input
            className="model-input"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder={runtime === "codex" ? "Configured Codex model" : "Default model"}
            aria-label="Model override"
            disabled={runtime !== "codex"}
          />
          <button className="tool-icon" aria-label="Voice input" title={project ? "Voice input" : "Open a project first"} onClick={onVoice} disabled={busy}><Mic size={16} /></button>
          {busy ? (
            <button className="submit-button stop" onClick={onStop} aria-label="Stop task"><StopCircle size={18} /></button>
          ) : (
            <button className="submit-button" onClick={onSubmit} disabled={!prompt.trim()} aria-label="Run task"><ArrowUp size={18} /></button>
          )}
        </div>
      </div>
    </div>
  );
}
