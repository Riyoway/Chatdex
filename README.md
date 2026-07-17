# Workbench

A cross-platform Electron workbench for local development, Codex CLI tasks, and privacy-filtered ChatGPT handoff workflows.

## Current build

- Codex-inspired desktop UI for Windows, macOS, and Linux
- Local project picker with recent-project history
- Project metadata, file tree, text preview, Git status, and diff
- Local command execution with streamed stdout and stderr
- Codex CLI task execution
- ChatGPT handoff ZIP generation with task instructions and relative metadata
- Source ZIP export excluding dependencies, build output, caches, Git metadata, and common secret files
- Scheduled one-time tasks while Workbench is running
- GitHub pull-request listing through `gh`
- Runtime, access, model, attachment, and voice-input controls
- Functional File/Edit/View/Help menus and command palette
- Local settings, diagnostics, connections, agents, artifacts, logs, changes, problems, files, and terminal views

No account name, sample project, or absolute local path is injected into the UI. Absolute paths are hidden by default and can be enabled in Settings.

## Development

```bash
npm install
npm run dev
```

Node.js 20 or newer is supported. The lockfile uses the public npm registry.

## Validation

```bash
npm run typecheck
npm run build
npm audit
```

## Package

```bash
npm run package:dir
npm run package
```

`npm run package` builds the installer for the current operating system. Signed Windows and macOS releases require the relevant signing credentials and host tooling.

## Architecture

```text
apps/desktop      Electron application
packages/protocol Shared event and runtime types
packages/prompt   ChatGPT Sandbox Workbench system prompt
```

The desktop application is the persistent local host. A later Chrome extension can adapt ChatGPT.com and communicate with Workbench through a native bridge.

## Security and privacy model

- Renderer code has no direct Node.js access.
- The preload bridge is bundled as CommonJS so it works inside Electron's sandboxed renderer.
- Context isolation and renderer sandboxing remain enabled.
- Filesystem, process, Git, export, shell, and window operations use a narrow IPC surface.
- Workspace file operations are restricted to the selected project.
- Absolute paths are hidden from the UI by default.
- Handoff metadata excludes the local project path.
- Source and handoff exports exclude common secrets and generated directories.
- External links are restricted to HTTP and HTTPS.

## Electron installation repair on Windows

If `electron-vite` reports that Electron was not installed correctly:

```powershell
PowerShell -ExecutionPolicy Bypass -File .\scripts\repair-electron.ps1
```

Then run:

```powershell
npm run dev
```
