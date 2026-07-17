import { Bug, Code2, FolderOpen, SearchCode, Sparkles } from "lucide-react";
import { useWorkbench } from "../state/workbench";
import logo from "../assets/chatdex-logo.png";

const suggestions = [
  { label: "Explore and understand code", prompt: "Inspect this project and explain its architecture, main entry points, and important risks.", icon: SearchCode, tone: "blue" },
  { label: "Build a new feature, app, or tool", prompt: "Inspect this project and implement a useful next feature while preserving the existing architecture.", icon: Sparkles, tone: "purple" },
  { label: "Review code and suggest changes", prompt: "Review the current code and Git diff. Identify bugs, maintainability issues, and concrete improvements.", icon: Code2, tone: "green" },
  { label: "Fix issues and failures", prompt: "Run the relevant checks, diagnose failures, implement fixes, and verify the result.", icon: Bug, tone: "orange" },
];

export function EmptyState({ onOpenProject }: { onOpenProject: () => void }) {
  const project = useWorkbench((state) => state.activeProject);
  const setPrompt = useWorkbench((state) => state.setPrompt);
  const requestComposerFocus = useWorkbench((state) => state.requestComposerFocus);

  return (
    <div className="empty-state">
      <div className="assistant-glyph" aria-hidden="true"><img src={logo} alt="" /></div>
      <h1>
        {project ? <>What should we build in <u>{project.name}</u>?</> : "Open a project to start building"}
      </h1>
      {!project && <button className="open-project-cta" onClick={onOpenProject}><FolderOpen size={15} /> Open a project</button>}
      <div className="suggestion-grid">
        {suggestions.map(({ label, prompt, icon: Icon, tone }) => (
          <button
            key={label}
            onClick={() => { if (!project) { onOpenProject(); return; } setPrompt(prompt); requestComposerFocus(); }}
            title={project ? undefined : "Open a project first"}
          >
            <Icon size={16} className={`tone-${tone}`} />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
