import {
  Bot,
  CalendarClock,
  ChevronRight,
  CircleDot,
  Folder,
  GitPullRequest,
  Link2,
  MessageCircle,
  Plus,
  Search,
  Settings2,
  TerminalSquare,
  X,
} from "lucide-react";
import { useWorkbench } from "../state/workbench";
import type { ProjectInspection, ViewId } from "../lib/types";

interface SidebarProps {
  onOpenProject: () => void;
  onSelectProject: (project: ProjectInspection) => void;
  onNavigate: (view: ViewId) => void;
  onChat: () => void;
  onSearch: () => void;
}

const navItems: Array<{ label: string; view?: ViewId; icon: typeof Plus }> = [
  { label: "New task", view: "home", icon: Plus },
  { label: "Scheduled", view: "scheduled", icon: CalendarClock },
  { label: "Agents", view: "agents", icon: Bot },
  { label: "Connections", view: "connections", icon: Link2 },
  { label: "Pull requests", view: "pull-requests", icon: GitPullRequest },
  { label: "ChatGPT", view: "chatgpt", icon: MessageCircle },
];

export function Sidebar({ onOpenProject, onSelectProject, onNavigate, onChat, onSearch }: SidebarProps) {
  const projects = useWorkbench((state) => state.projects);
  const activeProject = useWorkbench((state) => state.activeProject);
  const tasks = useWorkbench((state) => state.tasks);
  const activeView = useWorkbench((state) => state.activeView);
  const removeProject = useWorkbench((state) => state.removeProject);
  const setViewTaskId = useWorkbench((state) => state.setViewTaskId);
  const openTask = (id: string) => { setViewTaskId(id); onNavigate("task"); };
  const projectTasks = activeProject ? tasks.filter((task) => task.projectPath === activeProject.path) : tasks;

  return (
    <aside className="sidebar">
      <div className="brand-row">
        <div className="brand"><span>Chatdex</span></div>
        <button className="sidebar-search" aria-label="Open command palette" onClick={onSearch}><Search size={15} /></button>
      </div>

      <nav className="sidebar-nav">
        {navItems.map(({ label, view, icon: Icon }) => {
          const active = view ? activeView === view : false;
          return (
            <button
              key={label}
              className={active ? "active-nav" : ""}
              onClick={() => view ? onNavigate(view) : onChat()}
            >
              <Icon size={15} strokeWidth={1.8} />
              <span>{label}</span>
              {label === "ChatGPT" && <span className="status-dot" title="Embedded ChatGPT (browserless)" />}
            </button>
          );
        })}
      </nav>

      <section className="sidebar-section">
        <div className="sidebar-section-title">
          <span>Projects</span>
          <button onClick={onOpenProject} aria-label="Open project"><Plus size={14} /></button>
        </div>
        <div className="project-list">
          {projects.length === 0 ? (
            <button className="empty-project" onClick={onOpenProject}><Folder size={14} /> Open a project</button>
          ) : projects.map((project) => (
            <div className="project-row" key={project.path}>
              <button
                className={activeProject?.path === project.path ? "project-item active" : "project-item"}
                onClick={() => onSelectProject(project)}
              >
                <Folder size={14} />
                <span>{project.name}</span>
                <ChevronRight size={13} className="project-chevron" />
              </button>
              <button
                className="project-remove"
                aria-label={`Remove ${project.name} from recent projects`}
                title="Remove from recent projects"
                onClick={() => removeProject(project.path)}
              ><X size={12} /></button>
            </div>
          ))}
        </div>
      </section>

      <section className="sidebar-section tasks-section">
        <div className="sidebar-section-title"><span>Tasks</span></div>
        {projectTasks.length === 0 ? <p className="muted-label">No tasks yet</p> : (
          <div className="task-mini-list">
            {projectTasks.slice(0, 10).map((task) => (
              <button key={task.id} className="task-mini-item" title={task.prompt} onClick={() => openTask(task.id)}>
                <CircleDot size={12} className={`task-${task.status}`} />
                <span>{task.prompt}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <footer className="sidebar-footer">
        <div className="local-indicator"><TerminalSquare size={14} /></div>
        <span>Local workspace</span>
        <div className="sidebar-footer-actions">
          <button aria-label="Connections" title="Connections" onClick={() => onNavigate("connections")}><Link2 size={14} /></button>
          <button aria-label="Settings" title="Settings" onClick={() => onNavigate("settings")}><Settings2 size={14} /></button>
        </div>
      </footer>
    </aside>
  );
}
