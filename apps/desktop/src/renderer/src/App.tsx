import { useCallback, useEffect, useMemo, useRef } from "react";
import { Box, Download, FileArchive, FolderOpen, GitBranch, RefreshCw, ShieldCheck } from "lucide-react";
import { TitleBar, type TitleCommand } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { Composer } from "./components/Composer";
import { BottomPanel } from "./components/BottomPanel";
import { WorkspaceViews } from "./components/WorkspaceViews";
import { CommandPalette } from "./components/CommandPalette";
import { ChatGptView } from "./components/ChatGptView";
import { TaskView } from "./components/TaskView";
import { Toaster } from "./components/Toaster";
import { useWorkbench } from "./state/workbench";
import { useBridge } from "./lib/useBridge";
import { sendChatgpt } from "./lib/chatgptTransport";
import { SYSTEM_PROMPT } from "./lib/systemPrompt";
import type { ProcessEvent, ProjectInspection, Runtime, ScheduledTask, TaskItem, ViewId } from "./lib/types";

function chatgptEnvelope(text: string) {
  return { protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.send", source: "desktop", payload: { text } };
}

export function App() {
  const platform = useWorkbench((state) => state.platform);
  const capabilities = useWorkbench((state) => state.capabilities);
  const activeProject = useWorkbench((state) => state.activeProject);
  const runtime = useWorkbench((state) => state.runtime);
  const access = useWorkbench((state) => state.access);
  const model = useWorkbench((state) => state.model);
  const prompt = useWorkbench((state) => state.prompt);
  const tasks = useWorkbench((state) => state.tasks);
  const scheduledTasks = useWorkbench((state) => state.scheduledTasks);
  const attachments = useWorkbench((state) => state.attachments);
  const activeTaskId = useWorkbench((state) => state.activeTaskId);
  const sidebarOpen = useWorkbench((state) => state.sidebarOpen);
  const activeView = useWorkbench((state) => state.activeView);
  const bottomOpen = useWorkbench((state) => state.bottomOpen);
  const settings = useWorkbench((state) => state.settings);
  const setPlatform = useWorkbench((state) => state.setPlatform);
  const setCapabilities = useWorkbench((state) => state.setCapabilities);
  const setActiveProject = useWorkbench((state) => state.setActiveProject);
  const setRuntime = useWorkbench((state) => state.setRuntime);
  const setAccess = useWorkbench((state) => state.setAccess);
  const setPrompt = useWorkbench((state) => state.setPrompt);
  const addTask = useWorkbench((state) => state.addTask);
  const updateTask = useWorkbench((state) => state.updateTask);
  const updateScheduledTask = useWorkbench((state) => state.updateScheduledTask);
  const setActiveTaskId = useWorkbench((state) => state.setActiveTaskId);
  const appendTerminal = useWorkbench((state) => state.appendTerminal);
  const clearTerminal = useWorkbench((state) => state.clearTerminal);
  const addArtifact = useWorkbench((state) => state.addArtifact);
  const setAttachments = useWorkbench((state) => state.setAttachments);
  const clearAttachments = useWorkbench((state) => state.clearAttachments);
  const setTree = useWorkbench((state) => state.setTree);
  const setSelectedFile = useWorkbench((state) => state.setSelectedFile);
  const setGitState = useWorkbench((state) => state.setGitState);
  const setBottomTab = useWorkbench((state) => state.setBottomTab);
  const setBottomOpen = useWorkbench((state) => state.setBottomOpen);
  const toggleSidebar = useWorkbench((state) => state.toggleSidebar);
  const navigate = useWorkbench((state) => state.navigate);
  const setCommandPaletteOpen = useWorkbench((state) => state.setCommandPaletteOpen);
  const requestComposerFocus = useWorkbench((state) => state.requestComposerFocus);
  const setChatgpt = useWorkbench((state) => state.setChatgpt);
  const appendTaskEvent = useWorkbench((state) => state.appendTaskEvent);
  const bindProjectConversation = useWorkbench((state) => state.bindProjectConversation);
  const setViewTaskId = useWorkbench((state) => state.setViewTaskId);
  const viewTaskId = useWorkbench((state) => state.viewTaskId);
  const pushToast = useWorkbench((state) => state.pushToast);

  useBridge();
  const noResponseTimers = useRef(new Map<string, number>());

  const scheduledTaskByProcess = useRef(new Map<string, string>());
  const busy = activeTaskId !== null;
  const activeTask = useMemo(() => tasks.find((task) => task.id === activeTaskId) ?? null, [tasks, activeTaskId]);

  const refreshCapabilities = useCallback(async () => {
    try {
      setCapabilities(await window.chatdex.system.capabilities());
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${toMessage(error)}\n` });
    }
  }, [appendTerminal, setCapabilities]);

  const refreshWorkspace = useCallback(async (projectOverride?: ProjectInspection) => {
    const project = projectOverride ?? activeProject;
    if (!project) {
      appendTerminal({ stream: "system", text: "Open a project before refreshing workspace state.\n" });
      setBottomTab("terminal");
      return;
    }
    try {
      const [inspection, tree, git] = await Promise.all([
        window.chatdex.workspace.inspect(project.path),
        window.chatdex.workspace.tree(project.path, 5),
        window.chatdex.git.diff(project.path),
      ]);
      setActiveProject(inspection as ProjectInspection);
      setTree(tree);
      setGitState(git.diff, git.changedFiles);
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${toMessage(error)}\n` });
      setBottomTab("terminal");
    }
  }, [activeProject, appendTerminal, setActiveProject, setBottomTab, setGitState, setTree]);

  // Switch the embedded ChatGPT to the conversation bound to this project (if any).
  const switchProjectConversation = useCallback((projectPath: string) => {
    const convId = useWorkbench.getState().projectConversations[projectPath];
    if (!convId || convId === useWorkbench.getState().chatgpt.conversationId) return;
    void sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.open", source: "desktop", payload: { id: convId } });
  }, []);

  const activateProject = useCallback(async (project: ProjectInspection) => {
    try {
      const restored = await window.chatdex.workspace.restore(project.path);
      if (!restored) throw new Error("The project folder no longer exists.");
      setActiveProject(restored as ProjectInspection);
      await refreshWorkspace(restored as ProjectInspection);
      switchProjectConversation((restored as ProjectInspection).path);
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${toMessage(error)}\n` });
      setBottomTab("terminal");
    }
  }, [appendTerminal, refreshWorkspace, setActiveProject, setBottomTab, switchProjectConversation]);

  const openProject = useCallback(async () => {
    try {
      const project = await window.chatdex.workspace.select();
      if (!project) return;
      setActiveProject(project as ProjectInspection);
      navigate("home");
      await refreshWorkspace(project as ProjectInspection);
      requestComposerFocus();
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${toMessage(error)}\n` });
      setBottomTab("terminal");
    }
  }, [appendTerminal, navigate, refreshWorkspace, requestComposerFocus, setActiveProject, setBottomTab]);

  const openFile = useCallback(async (filePath: string) => {
    if (!activeProject) return;
    const absolutePath = filePath.startsWith(activeProject.path)
      ? filePath
      : `${activeProject.path}/${filePath.replace(/^[/\\]+/, "")}`;
    try {
      const file = await window.chatdex.workspace.read(absolutePath);
      setSelectedFile(file);
      setBottomTab("files");
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${toMessage(error)}\n` });
      setBottomTab("terminal");
    }
  }, [activeProject, appendTerminal, setBottomTab, setSelectedFile]);

  const createTask = useCallback((taskPrompt: string, taskRuntime: Runtime): TaskItem => {
    const task: TaskItem = {
      id: crypto.randomUUID(),
      prompt: taskPrompt,
      runtime: taskRuntime,
      status: "running",
      startedAt: new Date().toISOString(),
      projectPath: activeProject?.path,
    };
    addTask(task);
    setActiveTaskId(task.id);
    return task;
  }, [activeProject, addTask, setActiveTaskId]);

  const runCommand = useCallback(async (command: string, scheduleId?: string, projectOverride?: ProjectInspection) => {
    const project = projectOverride ?? activeProject;
    if (!project || busy) return;
    const task = createTask(`$ ${command}`, "local");
    if (scheduleId) scheduledTaskByProcess.current.set(task.id, scheduleId);
    setBottomTab("terminal");
    try {
      await window.chatdex.process.run({ command, cwd: project.path, taskId: task.id });
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${toMessage(error)}\n`, taskId: task.id });
      updateTask(task.id, { status: "failed", exitCode: 1 });
      if (scheduleId) updateScheduledTask(scheduleId, { status: "failed", lastRunAt: new Date().toISOString() });
      setActiveTaskId(null);
    }
  }, [activeProject, appendTerminal, busy, createTask, setActiveTaskId, setBottomTab, updateScheduledTask, updateTask]);

  const armNoResponse = useCallback((taskId: string) => {
    const existing = noResponseTimers.current.get(taskId);
    if (existing) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      noResponseTimers.current.delete(taskId);
      const state = useWorkbench.getState();
      const task = state.tasks.find((t) => t.id === taskId);
      const events = state.taskEvents[taskId] ?? [];
      const responded = events.some((e) => e.kind === "assistant" || e.kind === "command" || e.kind === "output");
      if (task?.status === "running" && !responded) {
        appendTaskEvent(taskId, { kind: "status", text: "No response yet. Make sure the embedded ChatGPT is signed in (sidebar → ChatGPT) and not rate-limited." });
        pushToast({ kind: "error", title: "ChatGPT isn't responding", detail: "Open the ChatGPT view and check you're signed in." });
      }
    }, 25000);
    noResponseTimers.current.set(taskId, timer);
  }, [appendTaskEvent, pushToast]);

  const executeTask = useCallback(async (
    taskPrompt: string,
    taskRuntime: Runtime,
    options?: { scheduleId?: string; taskAccess?: typeof access; attachmentPaths?: string[]; projectOverride?: ProjectInspection },
  ) => {
    const project = options?.projectOverride ?? activeProject;
    if (!project || busy) return;
    const taskAccess = options?.taskAccess ?? access;
    const attachmentPaths = options?.attachmentPaths ?? attachments.map((item) => item.path);
    const attachmentContext = attachmentPaths.length > 0
      ? `\n\nAttached workspace files:\n${attachmentPaths.map((filePath) => `- ${filePath.startsWith(project.path) ? filePath.slice(project.path.length).replace(/^[/\\]+/, "") : filePath}`).join("\n")}`
      : "";

    // Create the task and open its Codex-style timeline for every runtime.
    const task = createTask(taskPrompt, taskRuntime);
    setViewTaskId(task.id);
    appendTaskEvent(task.id, { kind: "user", text: taskPrompt });
    navigate("task");
    if (options?.scheduleId) { scheduledTaskByProcess.current.set(task.id, options.scheduleId); updateScheduledTask(options.scheduleId, { status: "running" }); }

    const fail = (message: string) => {
      appendTaskEvent(task.id, { kind: "error", text: message });
      updateTask(task.id, { status: "failed", exitCode: 1 });
      if (options?.scheduleId) updateScheduledTask(options.scheduleId, { status: "failed", lastRunAt: new Date().toISOString() });
      setActiveTaskId(null);
    };

    if (taskRuntime === "local") {
      const command = taskPrompt.startsWith("$") ? taskPrompt.slice(1).trim() : taskPrompt.trim();
      try {
        await window.chatdex.process.run({ command, cwd: project.path, taskId: task.id });
      } catch (error) { fail(toMessage(error)); }
      return;
    }

    if (taskRuntime === "api") {
      fail("API Container runtime is not configured. Choose Local, Codex, or ChatGPT Sandbox.");
      return;
    }

    if (taskRuntime === "chatgpt") {
      const chatgpt = useWorkbench.getState().chatgpt;
      if (!chatgpt.connected) {
        appendTaskEvent(task.id, { kind: "status", text: "ChatGPT isn't connected. Open the ChatGPT view and sign in, then retry." });
        updateTask(task.id, { status: "failed" });
        setActiveTaskId(null);
        pushToast({ kind: "error", title: "ChatGPT not connected", detail: "Open the ChatGPT view (sidebar) and sign in first." });
        navigate("chatgpt");
        return;
      }
      try {
        // First task in a conversation carries the system prompt so ChatGPT actually
        // behaves as the Chatdex agent — sent as ONE message (one reliable submit).
        const needsBootstrap = !chatgpt.bootstrapped;
        const message = needsBootstrap
          ? `${SYSTEM_PROMPT}\n\n----- Session bootstrap complete. Your first task: -----\n\n:task ${taskPrompt}${attachmentContext}`
          : `:task ${taskPrompt}${attachmentContext}`;
        const delivered = await sendChatgpt(chatgptEnvelope(message));
        if (!delivered) throw new Error("The embedded ChatGPT isn't reachable. Open the ChatGPT view and sign in.");
        if (needsBootstrap) setChatgpt({ bootstrapped: true });
        // Bind this conversation to the project so it reopens on the next visit.
        const conversationId = useWorkbench.getState().chatgpt.conversationId;
        if (project.path && conversationId && !useWorkbench.getState().projectConversations[project.path]) bindProjectConversation(project.path, conversationId);
        armNoResponse(task.id);
      } catch (error) { fail(toMessage(error)); }
      return;
    }

    try {
      await window.chatdex.codex.run({ prompt: `${taskPrompt}${attachmentContext}`, cwd: project.path, access: taskAccess, model: model || undefined, taskId: task.id });
    } catch (error) { fail(toMessage(error)); }
  }, [access, activeProject, appendTaskEvent, armNoResponse, attachments, bindProjectConversation, busy, createTask, model, navigate, pushToast, setActiveTaskId, setChatgpt, setViewTaskId, updateScheduledTask, updateTask]);

  const followUpTask = useCallback(async (text: string) => {
    const state = useWorkbench.getState();
    const task = state.tasks.find((t) => t.id === state.viewTaskId);
    if (!task) return;
    setActiveTaskId(task.id);
    updateTask(task.id, { status: "running" });
    appendTaskEvent(task.id, { kind: "user", text });
    const fail = (message: string) => { appendTaskEvent(task.id, { kind: "error", text: message }); updateTask(task.id, { status: "failed" }); setActiveTaskId(null); };
    if (task.runtime === "chatgpt") {
      const delivered = await sendChatgpt(chatgptEnvelope(text));
      if (!delivered) return fail("The embedded ChatGPT isn't reachable. Open the ChatGPT view and sign in.");
      armNoResponse(task.id);
    } else if (task.runtime === "local") {
      if (!activeProject) return fail("No project open.");
      const command = text.startsWith("$") ? text.slice(1).trim() : text.trim();
      try { await window.chatdex.process.run({ command, cwd: activeProject.path, taskId: task.id }); } catch (error) { fail(toMessage(error)); }
    } else if (task.runtime === "codex") {
      if (!activeProject) return fail("No project open.");
      try { await window.chatdex.codex.run({ prompt: text, cwd: activeProject.path, access, model: model || undefined, taskId: task.id }); } catch (error) { fail(toMessage(error)); }
    }
  }, [access, activeProject, appendTaskEvent, armNoResponse, model, setActiveTaskId, updateTask]);

  const submitTask = useCallback(async () => {
    const taskPrompt = prompt.trim();
    if (!activeProject || !taskPrompt || busy) return;
    setPrompt("");
    await executeTask(taskPrompt, runtime);
    clearAttachments();
  }, [activeProject, busy, clearAttachments, executeTask, prompt, runtime, setPrompt]);

  const stopTask = useCallback(async () => {
    if (!activeTaskId) return;
    if (activeTask?.runtime === "chatgpt") {
      await sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.stop", source: "desktop", payload: {} });
      updateTask(activeTaskId, { status: "cancelled" });
      setActiveTaskId(null);
      appendTerminal({ stream: "system", taskId: activeTaskId, text: "Requested ChatGPT to stop generating.\n" });
      return;
    }
    const stopped = await window.chatdex.process.stop(activeTaskId);
    if (stopped) {
      updateTask(activeTaskId, { status: "cancelled" });
      const scheduleId = scheduledTaskByProcess.current.get(activeTaskId);
      if (scheduleId) updateScheduledTask(scheduleId, { status: "cancelled", lastRunAt: new Date().toISOString() });
      appendTerminal({ stream: "system", taskId: activeTaskId, text: "Task cancellation requested.\n" });
    }
  }, [activeTask, activeTaskId, appendTerminal, setActiveTaskId, updateScheduledTask, updateTask]);

  const exportZip = useCallback(async (handoff: boolean) => {
    if (!activeProject) {
      appendTerminal({ stream: "system", text: "Open a project before exporting.\n" });
      setBottomTab("terminal");
      return;
    }
    try {
      const result = handoff
        ? await window.chatdex.artifact.createHandoff({ path: activeProject.path, instruction: prompt.trim(), attachments: attachments.map((item) => item.path) })
        : await window.chatdex.artifact.exportZip(activeProject.path);
      if (result.canceled || !result.path) return;
      addArtifact({
        id: crypto.randomUUID(),
        name: result.path.split(/[\\/]/).pop() ?? "project.zip",
        path: result.path,
        size: result.size ?? 0,
        createdAt: new Date().toISOString(),
        kind: handoff ? "handoff" : "zip",
      });
      appendTerminal({ stream: "system", text: `Exported ${result.files ?? 0} files to ${result.path}\n` });
      setBottomTab("artifacts");
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${toMessage(error)}\n` });
      setBottomTab("terminal");
    }
  }, [activeProject, addArtifact, appendTerminal, attachments, prompt, setBottomTab]);

  const attachFiles = useCallback(async () => {
    if (!activeProject) return;
    try {
      const selected = await window.chatdex.workspace.selectFiles(activeProject.path);
      setAttachments(selected);
    } catch (error) {
      appendTerminal({ stream: "stderr", text: `${toMessage(error)}\n` });
      setBottomTab("terminal");
    }
  }, [activeProject, appendTerminal, setAttachments, setBottomTab]);

  const startVoice = useCallback(() => {
    const SpeechRecognitionCtor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      appendTerminal({ stream: "system", text: "Voice recognition is unavailable in this Electron runtime. Use keyboard input instead.\n" });
      setBottomTab("terminal");
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = navigator.language;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) setPrompt([prompt.trim(), transcript].filter(Boolean).join(" "));
    };
    recognition.onerror = (event) => {
      appendTerminal({ stream: "stderr", text: `Voice input failed: ${event.error}\n` });
      setBottomTab("terminal");
    };
    recognition.start();
  }, [appendTerminal, prompt, setBottomTab, setPrompt]);

  const runScheduled = useCallback(async (scheduled: ScheduledTask) => {
    if (busy) return;
    updateScheduledTask(scheduled.id, { status: "running" });
    let project = activeProject;
    if (!project || project.path !== scheduled.projectPath) {
      const restored = await window.chatdex.workspace.restore(scheduled.projectPath);
      if (!restored) {
        updateScheduledTask(scheduled.id, { status: "failed", lastRunAt: new Date().toISOString() });
        appendTerminal({ stream: "stderr", text: `Scheduled project no longer exists: ${scheduled.projectName}\n` });
        return;
      }
      project = restored as ProjectInspection;
      setActiveProject(project);
      await refreshWorkspace(project);
    }
    setRuntime(scheduled.runtime);
    setAccess(scheduled.access);
    navigate("home");
    await executeTask(scheduled.prompt, scheduled.runtime, { scheduleId: scheduled.id, taskAccess: scheduled.access, attachmentPaths: [], projectOverride: project });
  }, [activeProject, appendTerminal, busy, executeTask, navigate, refreshWorkspace, setAccess, setActiveProject, setRuntime, updateScheduledTask]);

  const downloadSandboxArtifact = useCallback((name: string, url: string) => {
    void sendChatgpt({ protocol: "chatdex-bridge", version: "1.0", id: crypto.randomUUID(), type: "chatgpt.download", source: "desktop", payload: { name, url } });
    appendTerminal({ stream: "system", text: `Requesting ${name} from the ChatGPT tab…\n` });
    setBottomTab("artifacts");
  }, [appendTerminal, setBottomTab]);

  // Project-gated controls stay clickable: with no project open, the click routes to the
  // project picker instead of doing nothing — so users see why and are unblocked in one step.
  const withProject = useCallback((action: () => void) => () => {
    if (activeProject) action();
    else void openProject();
  }, [activeProject, openProject]);

  const handleNavigate = useCallback((view: ViewId) => {
    navigate(view);
    if (view === "home") requestComposerFocus();
  }, [navigate, requestComposerFocus]);

  const selectRuntime = useCallback((nextRuntime: Runtime) => {
    if (nextRuntime === "api") return;
    setRuntime(nextRuntime);
    navigate("home");
    requestComposerFocus();
  }, [navigate, requestComposerFocus, setRuntime]);

  const handleTitleCommand = useCallback((command: TitleCommand) => {
    if (command === "open-project") void openProject();
    else if (command === "refresh") void refreshWorkspace();
    else if (command === "export-zip") void exportZip(false);
    else if (command === "handoff") void exportZip(true);
    else if (command === "quit") void window.chatdex.app.quit();
    else if (command === "focus-prompt") requestComposerFocus();
    else if (command === "clear-prompt") setPrompt("");
    else if (command === "clear-terminal") clearTerminal();
    else if (command === "toggle-sidebar") toggleSidebar();
    else if (command === "toggle-bottom") setBottomOpen(!bottomOpen);
    else if (command === "show-terminal") setBottomTab("terminal");
    else if (command === "show-files") setBottomTab("files");
    else if (command === "search") setCommandPaletteOpen(true);
    else if (command === "connections") navigate("connections");
    else if (command === "about") navigate("about");
  }, [bottomOpen, clearTerminal, exportZip, navigate, openProject, refreshWorkspace, requestComposerFocus, setBottomOpen, setBottomTab, setCommandPaletteOpen, setPrompt, toggleSidebar]);

  useEffect(() => {
    void Promise.all([window.chatdex.app.platform(), window.chatdex.system.capabilities()]).then(([os, info]) => {
      setPlatform(os);
      setCapabilities(info);
      const preferred = settings.defaultRuntime === "codex" && !info.codex ? "local" : settings.defaultRuntime;
      setRuntime(preferred);
      setAccess(settings.defaultAccess);
    });

    const previousPath = localStorage.getItem("workbench.activeProject");
    if (settings.restoreLastProject && previousPath) {
      void window.chatdex.workspace.restore(previousPath).then((project: ProjectInspection | null) => {
        if (project) void activateProject(project);
        else localStorage.removeItem("workbench.activeProject");
      });
    }
  }, []);

  useEffect(() => window.chatdex.process.onEvent((rawEvent: unknown) => {
    const event = rawEvent as ProcessEvent;
    if (event.type === "started") {
      appendTerminal({ stream: "command", taskId: event.taskId, text: `$ ${event.command ?? "command"}\n` });
      appendTaskEvent(event.taskId, { kind: "command", command: event.command ?? "command" });
    } else if (event.type === "output") {
      appendTerminal({ stream: event.stream ?? "stdout", taskId: event.taskId, text: event.data ?? "" });
      appendTaskEvent(event.taskId, { kind: "output", stream: event.stream ?? "stdout", text: event.data ?? "" });
    } else if (event.type === "completed") {
      const status = event.exitCode === 0 ? "completed" : event.signal ? "cancelled" : "failed";
      updateTask(event.taskId, { status, exitCode: event.exitCode });
      appendTaskEvent(event.taskId, { kind: "status", text: `Process ${status}${event.exitCode === null ? "" : ` (exit ${event.exitCode})`}` });
      appendTerminal({
        stream: event.exitCode === 0 ? "system" : "stderr",
        taskId: event.taskId,
        text: `Process ${status}${event.exitCode === null ? "" : ` with exit code ${event.exitCode}`}.\n`,
      });
      const scheduleId = scheduledTaskByProcess.current.get(event.taskId);
      if (scheduleId) {
        updateScheduledTask(scheduleId, {
          status: status === "completed" ? "completed" : status === "cancelled" ? "cancelled" : "failed",
          enabled: false,
          lastRunAt: new Date().toISOString(),
        });
        scheduledTaskByProcess.current.delete(event.taskId);
      }
      setActiveTaskId(null);
      void refreshWorkspace();
    }
  }), [appendTerminal, appendTaskEvent, refreshWorkspace, setActiveTaskId, updateScheduledTask, updateTask]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (busy) return;
      const due = scheduledTasks.find((task) => task.enabled && task.status === "scheduled" && new Date(task.runAt).getTime() <= Date.now());
      if (due) void runScheduled(due);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [busy, runScheduled, scheduledTasks]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "k") { event.preventDefault(); setCommandPaletteOpen(true); }
      if (modifier && event.key.toLowerCase() === "o") { event.preventDefault(); void openProject(); }
      if (modifier && event.key === "`") { event.preventDefault(); setBottomTab("terminal"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openProject, setBottomTab, setCommandPaletteOpen]);

  const displayPath = activeProject
    ? settings.showAbsolutePaths ? activeProject.path : activeProject.name
    : "No project selected";

  return (
    <div className={`app-shell platform-${platform ?? "unknown"} ${sidebarOpen ? "sidebar-visible" : "sidebar-hidden"}`}>
      <TitleBar onCommand={handleTitleCommand} />
      <div className="app-body">
        {sidebarOpen && (
          <Sidebar
            onOpenProject={openProject}
            onSelectProject={activateProject}
            onNavigate={handleNavigate}
            onChat={() => selectRuntime("chatgpt")}
            onSearch={() => setCommandPaletteOpen(true)}
          />
        )}
        <main className="workspace">
          <header className="workspace-toolbar">
            <div className="workspace-summary" title={settings.showAbsolutePaths ? activeProject?.path : undefined}>
              <FolderOpen size={14} />
              <span>{displayPath}</span>
              {activeProject?.framework && <b>{activeProject.framework}</b>}
              {activeProject?.packageManager && <b>{activeProject.packageManager}</b>}
            </div>
            <div className="workspace-actions">
              <button onClick={withProject(() => void refreshWorkspace())} title={activeProject ? "Refresh" : "Open a project first"}><RefreshCw size={14} /></button>
              <button onClick={withProject(() => setBottomTab("files"))} title={activeProject ? undefined : "Open a project first"}><Box size={14} /> Files</button>
              <button onClick={withProject(() => void exportZip(true))} title={activeProject ? undefined : "Open a project first"}><FileArchive size={14} /> Handoff</button>
              <button className="primary-action" onClick={withProject(() => void exportZip(false))} title={activeProject ? undefined : "Open a project first"}><Download size={14} /> Export ZIP</button>
            </div>
          </header>

          <div className="workspace-main">
            <WorkspaceViews
              onOpenProject={openProject}
              onRunScheduled={runScheduled}
              onRunCommand={(command) => void runCommand(command)}
              onRefreshCapabilities={() => void refreshCapabilities()}
              onSelectRuntime={selectRuntime}
            />
            <ChatGptView active={activeView === "chatgpt"} />
            {activeView === "task" && <TaskView onFollowUp={(text) => void followUpTask(text)} onStop={() => void stopTask()} onBack={() => navigate("home")} onDownloadArtifact={downloadSandboxArtifact} />}
            {activeTask && activeView !== "task" && (
              <div className="active-task-card">
                <div className="task-spinner" />
                <div><strong>{activeTask.runtime === "codex" ? "Codex is working" : "Task is running"}</strong><span>{activeTask.prompt}</span></div>
                <div className="task-runtime"><ShieldCheck size={13} /> {access}</div>
              </div>
            )}
          </div>

          {activeView === "home" && <Composer onSubmit={withProject(() => void submitTask())} onStop={() => void stopTask()} onAttach={withProject(() => void attachFiles())} onVoice={withProject(startVoice)} busy={busy} />}
          <BottomPanel onRunCommand={(command) => void runCommand(command)} onOpenFile={(path) => void openFile(path)} onRefresh={() => void refreshWorkspace()} onDownloadArtifact={downloadSandboxArtifact} onOpenProject={() => void openProject()} />
        </main>
      </div>
      <div className="statusbar">
        <span><GitBranch size={11} /> {activeProject?.branch ?? "no branch"}</span>
        <span>{capabilities?.codex ? "Codex ready" : "Codex not found"}</span>
        <span>{capabilities?.git ? "Git ready" : "Git unavailable"}</span>
        <span className="status-spacer" />
        {capabilities?.shell && <span title="Shell used for Local commands">{capabilities.shell.split(/[\\/]/).pop()?.replace(/\.exe$/i, "")}</span>}
        <span>{platform ?? "detecting"}</span>
        <span>{capabilities?.node ?? ""}</span>
      </div>
      <Toaster />
      <CommandPalette onCommand={handleTitleCommand} onNavigate={handleNavigate} />
    </div>
  );
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
