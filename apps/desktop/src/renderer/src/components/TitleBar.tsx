import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, PanelLeft, Search, Square, X } from "lucide-react";
import { useWorkbench } from "../state/workbench";

export type TitleCommand =
  | "open-project"
  | "refresh"
  | "export-zip"
  | "handoff"
  | "quit"
  | "focus-prompt"
  | "clear-prompt"
  | "clear-terminal"
  | "toggle-sidebar"
  | "toggle-bottom"
  | "show-terminal"
  | "show-files"
  | "search"
  | "connections"
  | "about";

interface TitleBarProps {
  onCommand: (command: TitleCommand) => void;
}

type MenuName = "File" | "Edit" | "View" | "Help";

const menuItems: Record<MenuName, Array<{ label: string; command?: TitleCommand; separator?: boolean }>> = {
  File: [
    { label: "Open project…", command: "open-project" },
    { label: "Refresh project", command: "refresh" },
    { label: "", separator: true },
    { label: "Export source ZIP…", command: "export-zip" },
    { label: "Create handoff…", command: "handoff" },
    { label: "", separator: true },
    { label: "Quit", command: "quit" },
  ],
  Edit: [
    { label: "Focus task input", command: "focus-prompt" },
    { label: "Clear task input", command: "clear-prompt" },
    { label: "Clear terminal", command: "clear-terminal" },
  ],
  View: [
    { label: "Toggle sidebar", command: "toggle-sidebar" },
    { label: "Toggle bottom panel", command: "toggle-bottom" },
    { label: "Show terminal", command: "show-terminal" },
    { label: "Show files", command: "show-files" },
    { label: "Command palette…", command: "search" },
  ],
  Help: [
    { label: "Connections & diagnostics", command: "connections" },
    { label: "About Chatdex", command: "about" },
  ],
};

export function TitleBar({ onCommand }: TitleBarProps) {
  const platform = useWorkbench((state) => state.platform);
  const navigateBack = useWorkbench((state) => state.navigateBack);
  const navigateForward = useWorkbench((state) => state.navigateForward);
  const historyIndex = useWorkbench((state) => state.viewHistoryIndex);
  const historyLength = useWorkbench((state) => state.viewHistory.length);
  const isMac = platform === "darwin";
  const [openMenu, setOpenMenu] = useState<MenuName | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpenMenu(null);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  return (
    <header className={`titlebar ${isMac ? "titlebar-mac" : ""}`}>
      <div className="titlebar-left">
        {!isMac && <button className="titlebar-icon" aria-label="Toggle sidebar" onClick={() => onCommand("toggle-sidebar")}><PanelLeft size={15} strokeWidth={1.7} /></button>}
        <button className="titlebar-icon" aria-label="Back" disabled={historyIndex <= 0} onClick={navigateBack}><ChevronLeft size={15} /></button>
        <button className="titlebar-icon" aria-label="Forward" disabled={historyIndex >= historyLength - 1} onClick={navigateForward}><ChevronRight size={15} /></button>
        <nav className="app-menu" aria-label="Application menu" ref={menuRef}>
          {(Object.keys(menuItems) as MenuName[]).map((name) => (
            <div className="menu-wrap" key={name}>
              <button className={openMenu === name ? "open" : ""} onClick={() => setOpenMenu(openMenu === name ? null : name)}>{name}</button>
              {openMenu === name && (
                <div className="menu-dropdown">
                  {menuItems[name].map((item, index) => item.separator ? (
                    <div className="menu-separator" key={`separator-${index}`} />
                  ) : (
                    <button key={item.label} onClick={() => {
                      setOpenMenu(null);
                      if (item.command) onCommand(item.command);
                    }}>{item.label}</button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
      </div>
      <div className="titlebar-drag" />
      <button className="titlebar-search" aria-label="Open command palette" onClick={() => onCommand("search")}><Search size={14} /></button>
      {!isMac && (
        <div className="window-controls">
          <button onClick={() => window.chatdex.window.minimize()} aria-label="Minimize"><Minus size={15} /></button>
          <button onClick={() => window.chatdex.window.maximize()} aria-label="Maximize"><Square size={12} /></button>
          <button className="window-close" onClick={() => window.chatdex.window.close()} aria-label="Close"><X size={15} /></button>
        </div>
      )}
    </header>
  );
}
