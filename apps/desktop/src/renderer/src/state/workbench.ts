import { create } from "zustand";
import type {
  AccessMode,
  ArtifactItem,
  AttachmentItem,
  BottomTab,
  CapabilityInfo,
  ProjectInspection,
  Runtime,
  ScheduledTask,
  TaskEventItem,
  TaskItem,
  TerminalEntry,
  TreeNode,
  ViewId,
  WorkbenchSettings,
} from "../lib/types";

const STORAGE_VERSION = 2;
function readJson<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "") as T;
  } catch {
    return fallback;
  }
}

function migrateStorage(): void {
  const version = Number(localStorage.getItem("workbench.storageVersion") ?? "0");
  if (version >= STORAGE_VERSION) return;

  // Version 1 shipped with preview state mixed into the production renderer.
  // Clear only Workbench UI metadata during this one-time migration; project files are untouched.
  localStorage.removeItem("workbench.projects");
  localStorage.removeItem("workbench.activeProject");
  localStorage.removeItem("workbench.schedules");
  localStorage.setItem("workbench.storageVersion", String(STORAGE_VERSION));
}

migrateStorage();

const defaultSettings: WorkbenchSettings = {
  restoreLastProject: true,
  showAbsolutePaths: false,
  defaultRuntime: "chatgpt",
  defaultAccess: "workspace-write",
};

const storedSettings = { ...defaultSettings, ...readJson<Partial<WorkbenchSettings>>("workbench.settings", {}) };
const storedProjects = readJson<ProjectInspection[]>("workbench.projects", []);
const storedSchedules = readJson<ScheduledTask[]>("workbench.schedules", []);
// Task history persists across sessions. Any task left "running" was interrupted by a restart.
const storedTasks = readJson<TaskItem[]>("chatdex.tasks", []).map((t) => (t.status === "running" ? { ...t, status: "cancelled" as const } : t));
const storedTaskEvents = readJson<Record<string, TaskEventItem[]>>("chatdex.taskEvents", {});
const storedConversations = readJson<Record<string, string>>("chatdex.projectConversations", {});

interface WorkbenchState {
  platform: NodeJS.Platform | null;
  capabilities: CapabilityInfo | null;
  projects: ProjectInspection[];
  activeProject: ProjectInspection | null;
  runtime: Runtime;
  access: AccessMode;
  model: string;
  prompt: string;
  tasks: TaskItem[];
  taskEvents: Record<string, TaskEventItem[]>;
  scheduledTasks: ScheduledTask[];
  activeTaskId: string | null;
  viewTaskId: string | null;
  terminal: TerminalEntry[];
  artifacts: ArtifactItem[];
  attachments: AttachmentItem[];
  tree: TreeNode[];
  selectedFile: { path: string; relativePath: string; content: string; size: number } | null;
  gitDiff: string;
  changedFiles: Array<{ path: string; index: string; workingDir: string }>;
  bottomTab: BottomTab;
  bottomOpen: boolean;
  sidebarOpen: boolean;
  activeView: ViewId;
  viewHistory: ViewId[];
  viewHistoryIndex: number;
  commandPaletteOpen: boolean;
  settings: WorkbenchSettings;
  composerFocusToken: number;
  chatgpt: ChatGptBridge;
  projectConversations: Record<string, string>;
  toasts: Toast[];
  setPlatform: (platform: NodeJS.Platform) => void;
  setCapabilities: (capabilities: CapabilityInfo) => void;
  setActiveProject: (project: ProjectInspection | null) => void;
  removeProject: (path: string) => void;
  setRuntime: (runtime: Runtime) => void;
  setAccess: (access: AccessMode) => void;
  setModel: (model: string) => void;
  setPrompt: (prompt: string) => void;
  addTask: (task: TaskItem) => void;
  updateTask: (id: string, changes: Partial<TaskItem>) => void;
  appendTaskEvent: (taskId: string, item: Omit<TaskEventItem, "id" | "at">) => void;
  upsertAssistantEvent: (taskId: string, messageId: string, html: string) => void;
  setViewTaskId: (id: string | null) => void;
  addScheduledTask: (task: ScheduledTask) => void;
  updateScheduledTask: (id: string, changes: Partial<ScheduledTask>) => void;
  removeScheduledTask: (id: string) => void;
  setActiveTaskId: (id: string | null) => void;
  appendTerminal: (entry: Omit<TerminalEntry, "id" | "timestamp">) => void;
  clearTerminal: () => void;
  addArtifact: (artifact: ArtifactItem) => void;
  setAttachments: (attachments: AttachmentItem[]) => void;
  removeAttachment: (path: string) => void;
  clearAttachments: () => void;
  setTree: (tree: TreeNode[]) => void;
  setSelectedFile: (file: WorkbenchState["selectedFile"]) => void;
  setGitState: (diff: string, files: WorkbenchState["changedFiles"]) => void;
  setBottomTab: (tab: BottomTab) => void;
  setBottomOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  navigate: (view: ViewId) => void;
  navigateBack: () => void;
  navigateForward: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  updateSettings: (changes: Partial<WorkbenchSettings>) => void;
  requestComposerFocus: () => void;
  setChatgpt: (changes: Partial<ChatGptBridge>) => void;
  bindProjectConversation: (projectPath: string, conversationId: string) => void;
  pushToast: (toast: Omit<Toast, "id"> & { id?: string }) => string;
  dismissToast: (id: string) => void;
  resetLocalState: () => void;
}

export interface Toast {
  id: string;
  kind: "info" | "success" | "error" | "progress";
  title: string;
  detail?: string;
  sticky?: boolean;
}

export interface ChatGptBridge {
  connected: boolean;
  extensionConnected: boolean;
  hostInstalled: boolean;
  extensionId: string;
  conversationId: string | null;
  title: string | null;
  mode: string | null;
  cwd: string | null;
  ready: boolean;
  bootstrapped: boolean;
  conversations: Array<{ id: string; title: string }>;
}

export const useWorkbench = create<WorkbenchState>((set) => ({
  platform: null,
  capabilities: null,
  projects: storedProjects,
  activeProject: null,
  runtime: storedSettings.defaultRuntime,
  access: storedSettings.defaultAccess,
  model: "",
  prompt: "",
  tasks: storedTasks,
  taskEvents: storedTaskEvents,
  scheduledTasks: storedSchedules,
  activeTaskId: null,
  viewTaskId: null,
  terminal: [],
  artifacts: [],
  attachments: [],
  tree: [],
  selectedFile: null,
  gitDiff: "",
  changedFiles: [],
  bottomTab: "terminal",
  bottomOpen: false,
  sidebarOpen: true,
  activeView: "home",
  viewHistory: ["home"],
  viewHistoryIndex: 0,
  commandPaletteOpen: false,
  settings: storedSettings,
  composerFocusToken: 0,
  chatgpt: {
    connected: false,
    extensionConnected: false,
    hostInstalled: false,
    extensionId: "",
    conversationId: null,
    title: null,
    mode: null,
    cwd: null,
    ready: false,
    bootstrapped: false,
    conversations: [],
  },
  projectConversations: storedConversations,
  toasts: [],
  setPlatform: (platform) => set({ platform }),
  setCapabilities: (capabilities) => set({ capabilities }),
  setActiveProject: (project) => set((state) => {
    if (!project) return { activeProject: null, tree: [], selectedFile: null, gitDiff: "", changedFiles: [] };
    const projects = [project, ...state.projects.filter((item) => item.path !== project.path)].slice(0, 12);
    localStorage.setItem("workbench.projects", JSON.stringify(projects));
    localStorage.setItem("workbench.activeProject", project.path);
    return { activeProject: project, projects };
  }),
  removeProject: (path) => set((state) => {
    const projects = state.projects.filter((project) => project.path !== path);
    localStorage.setItem("workbench.projects", JSON.stringify(projects));
    if (localStorage.getItem("workbench.activeProject") === path) localStorage.removeItem("workbench.activeProject");
    return state.activeProject?.path === path
      ? { projects, activeProject: null, tree: [], selectedFile: null, gitDiff: "", changedFiles: [] }
      : { projects };
  }),
  setRuntime: (runtime) => set({ runtime }),
  setAccess: (access) => set({ access }),
  setModel: (model) => set({ model }),
  setPrompt: (prompt) => set({ prompt }),
  addTask: (task) => set((state) => ({ tasks: [task, ...state.tasks] })),
  updateTask: (id, changes) => set((state) => ({
    tasks: state.tasks.map((task) => task.id === id ? { ...task, ...changes } : task),
  })),
  appendTaskEvent: (taskId, item) => set((state) => {
    const list = state.taskEvents[taskId] ?? [];
    const event: TaskEventItem = { ...item, id: crypto.randomUUID(), at: new Date().toISOString() };
    return { taskEvents: { ...state.taskEvents, [taskId]: [...list, event].slice(-500) } };
  }),
  // Live-stream an assistant message: update the matching event in place, or append it.
  upsertAssistantEvent: (taskId, messageId, html) => set((state) => {
    const list = state.taskEvents[taskId] ?? [];
    const index = list.findIndex((e) => e.kind === "assistant" && e.messageId === messageId);
    let next: TaskEventItem[];
    if (index >= 0) { next = list.slice(); next[index] = { ...next[index]!, html }; }
    else next = [...list, { id: crypto.randomUUID(), at: new Date().toISOString(), kind: "assistant", messageId, html }];
    return { taskEvents: { ...state.taskEvents, [taskId]: next.slice(-500) } };
  }),
  setViewTaskId: (viewTaskId) => set({ viewTaskId }),
  addScheduledTask: (task) => set((state) => {
    const scheduledTasks = [task, ...state.scheduledTasks];
    localStorage.setItem("workbench.schedules", JSON.stringify(scheduledTasks));
    return { scheduledTasks };
  }),
  updateScheduledTask: (id, changes) => set((state) => {
    const scheduledTasks = state.scheduledTasks.map((task) => task.id === id ? { ...task, ...changes } : task);
    localStorage.setItem("workbench.schedules", JSON.stringify(scheduledTasks));
    return { scheduledTasks };
  }),
  removeScheduledTask: (id) => set((state) => {
    const scheduledTasks = state.scheduledTasks.filter((task) => task.id !== id);
    localStorage.setItem("workbench.schedules", JSON.stringify(scheduledTasks));
    return { scheduledTasks };
  }),
  setActiveTaskId: (activeTaskId) => set({ activeTaskId }),
  appendTerminal: (entry) => set((state) => ({
    terminal: [
      ...state.terminal,
      { ...entry, id: crypto.randomUUID(), timestamp: new Date().toISOString() },
    ].slice(-2000),
  })),
  clearTerminal: () => set({ terminal: [] }),
  addArtifact: (artifact) => set((state) => ({ artifacts: [artifact, ...state.artifacts] })),
  setAttachments: (attachments) => set({ attachments }),
  removeAttachment: (path) => set((state) => ({ attachments: state.attachments.filter((item) => item.path !== path) })),
  clearAttachments: () => set({ attachments: [] }),
  setTree: (tree) => set({ tree }),
  setSelectedFile: (selectedFile) => set({ selectedFile }),
  setGitState: (gitDiff, changedFiles) => set({ gitDiff, changedFiles }),
  setBottomTab: (bottomTab) => set({ bottomTab, bottomOpen: true }),
  setBottomOpen: (bottomOpen) => set({ bottomOpen }),
  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
  navigate: (activeView) => set((state) => {
    if (state.activeView === activeView) return { activeView };
    const history = state.viewHistory.slice(0, state.viewHistoryIndex + 1);
    history.push(activeView);
    return { activeView, viewHistory: history.slice(-30), viewHistoryIndex: Math.min(history.length - 1, 29) };
  }),
  navigateBack: () => set((state) => {
    if (state.viewHistoryIndex <= 0) return {};
    const index = state.viewHistoryIndex - 1;
    return { viewHistoryIndex: index, activeView: state.viewHistory[index] };
  }),
  navigateForward: () => set((state) => {
    if (state.viewHistoryIndex >= state.viewHistory.length - 1) return {};
    const index = state.viewHistoryIndex + 1;
    return { viewHistoryIndex: index, activeView: state.viewHistory[index] };
  }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  updateSettings: (changes) => set((state) => {
    const settings = { ...state.settings, ...changes };
    localStorage.setItem("workbench.settings", JSON.stringify(settings));
    return { settings };
  }),
  requestComposerFocus: () => set((state) => ({ composerFocusToken: state.composerFocusToken + 1 })),
  setChatgpt: (changes) => set((state) => ({ chatgpt: { ...state.chatgpt, ...changes } })),
  bindProjectConversation: (projectPath, conversationId) => set((state) => {
    const projectConversations = { ...state.projectConversations, [projectPath]: conversationId };
    localStorage.setItem("chatdex.projectConversations", JSON.stringify(projectConversations));
    return { projectConversations };
  }),
  pushToast: (toast) => {
    const id = toast.id ?? crypto.randomUUID();
    set((state) => ({ toasts: [...state.toasts.filter((t) => t.id !== id), { ...toast, id }].slice(-4) }));
    return id;
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  resetLocalState: () => {
    for (const key of [
      "workbench.projects",
      "workbench.activeProject",
      "workbench.schedules",
      "workbench.settings",
      "workbench.storageVersion",
      "chatdex.tasks",
      "chatdex.taskEvents",
      "chatdex.projectConversations",
    ]) localStorage.removeItem(key);
    set({
      projects: [],
      activeProject: null,
      scheduledTasks: [],
      settings: defaultSettings,
      runtime: defaultSettings.defaultRuntime,
      access: defaultSettings.defaultAccess,
      tasks: [],
      taskEvents: {},
      projectConversations: {},
      viewTaskId: null,
      terminal: [],
      artifacts: [],
      attachments: [],
      tree: [],
      selectedFile: null,
      gitDiff: "",
      changedFiles: [],
      activeView: "home",
      viewHistory: ["home"],
      viewHistoryIndex: 0,
    });
    localStorage.setItem("workbench.storageVersion", String(STORAGE_VERSION));
  },
}));

// Persist task history + timelines (debounced — streaming updates fire rapidly). Keep the
// most recent 60 tasks and only their events, so localStorage stays within limits.
let persistTimer: ReturnType<typeof setTimeout> | null = null;
useWorkbench.subscribe((state) => {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try {
      const tasks = state.tasks.slice(0, 60);
      const keep = new Set(tasks.map((t) => t.id));
      const events: Record<string, TaskEventItem[]> = {};
      for (const [id, list] of Object.entries(state.taskEvents)) if (keep.has(id)) events[id] = list;
      localStorage.setItem("chatdex.tasks", JSON.stringify(tasks));
      localStorage.setItem("chatdex.taskEvents", JSON.stringify(events));
    } catch { /* quota — drop this write */ }
  }, 1200);
});
