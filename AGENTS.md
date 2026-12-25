# AGENTS.md - ccusage Desktop

Electron + React + TypeScript shell for the `ccusage` CLI. This repository owns
**only the shell**. The analysis kernel is the published `ccusage` npm package,
consumed as a pinned dependency; there is no Rust source here and the shell must
never be built against a local kernel checkout.

## Kernel Boundary

- `package.json` has two fields that must agree: `ccusageVersion` and the
  `ccusage` devDependency. `scripts/stage-kernel.mjs` rejects a mismatch.
- `pnpm stage:kernel` resolves the native binary through the launcher's own
  `resolveCliRuntime` export, copies it to
  `resources/binaries/ccusage-<platform>-<arch>/bin/`, and writes
  `resources/binaries/kernel.json` (version + sha256).
- `resources/binaries/` is generated and gitignored. Never commit a binary.
- `cli-bridge.ts` only spawns the staged binary (dev fallback: the installed
  native package, then PATH). Do not add another binary source without updating
  `scripts/stage-kernel.mjs` and this file.
- The kernel is pinned, not floating. GUI-visible JSON changes arrive by bumping
  the pin, never by building from source.

## Module Boundaries

```
src/
├── main/           Electron main process (CommonJS output)
│   ├── main.ts           App entry, single-instance lock, CSP setup
│   ├── cli-bridge.ts     Spawns the staged kernel, env + path resolution
│   ├── window-manager.ts BrowserWindow creation, state, dev/prod loading
│   ├── menu-manager.ts   Standard app menu (macOS/Win/Linux templates)
│   ├── tray-manager.ts   System tray icon and context menu
│   ├── auto-updater.ts   electron-updater orchestration (disabled in dev)
│   ├── config-manager.ts Persists settings to userData/config.json
│   └── ipc-handlers.ts   IPC contracts registered via ipcMain.handle
├── preload/        contextBridge only — no Node access in renderer
├── renderer/       React SPA (Vite + React Router, HashRouter)
│   ├── index.html        Hardened CSP meta tag
│   └── src/
│       ├── components/   TitleBar, Sidebar
│       ├── pages/        Dashboard, Reports, Agents, Settings, About
│       └── styles/       global.css — CSS variables for theming
└── shared/         Types + constants imported by both processes
scripts/            stage-kernel.mjs, bump-kernel.mjs
build/              electron-builder resources (icons, entitlements)
```

## Key Rules

- **Never add Node APIs to the renderer.** The renderer runs with
  `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`. New
  capabilities go through `ipcMain.handle` in `ipc-handlers.ts` and a typed
  wrapper in `preload.ts`.
- **Close-to-tray is the default.** Don't call `app.quit()` on window close
  unless the user opted out or triggered Quit from the tray/menu. The
  `isQuitting` flag in `main.ts` gates this.
- **Single-instance** is enforced via `app.requestSingleInstanceLock()` before
  the `ready` event.
- **Themes.** The renderer reads `data-theme` on `<html>`: `dark` (default
  CSS), `light` (variable overrides), `system`.
- **Localization.** All user-facing strings live in `src/shared/i18n.ts`
  (`en` is the source of truth and `zh-CN` is a complete typed dictionary).
  The renderer reads them through `I18nProvider` / `useI18n`; the main process
  passes `config.language` to `MenuManager` and `TrayManager`. Add copy as a
  translation key, never as a literal string. First launch follows
  `app.getLocale()`.
- **Telemetry.** The published kernel is compiled with telemetry enabled;
  `cli-bridge.ts` sets `CCUSAGE_TELEMETRY_DISABLED=1` for every child process.
  Changing that is a product decision, not a refactor.

## Build / Pack

- `pnpm dev` stages the kernel, then runs `tsc --watch`, Vite on
  `http://localhost:5173`, and Electron (via `wait-on`).
- `pnpm build` stages the kernel, compiles main/preload with tsc, and emits
  `dist/renderer/` with Vite.
- `pnpm test` runs the Vitest synthetic tests in `tests/` (no personal report
  data, paths, or session IDs).
- electron-builder packages `dist/**/*` plus `resources/binaries` as
  `extraResources`. Only the host platform is ever staged, so an artifact ships
  exactly one kernel.
- Publish is GitHub-based (`publish: github`). Provide `GH_TOKEN` for
  `pnpm release`.

## Security Checklist (non-negotiable)

- `webPreferences` in `window-manager.ts` keeps
  `contextIsolation + sandbox + nodeIntegration:false + webSecurity:true`.
- CSP in `index.html` **and** the runtime header injection in `main.ts`. Keep
  both.
- `will-navigate` rejects cross-origin navigations.
- `setWindowOpenHandler` routes `<a target=_blank>` to `shell.openExternal`.
- IPC handlers validate inputs. `cli-bridge.ts` spawns a whitelisted binary
  only; never forward renderer strings to a shell.
