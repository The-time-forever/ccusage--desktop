# ccusage Desktop

Electron shell for [ccusage](https://github.com/ccusage/ccusage) — the CLI that
analyzes AI coding agent token usage and costs.

The kernel is **not** built here. This repository consumes the published
`ccusage` npm package, pins one version, stages its native binary into the app
bundle, and ships it as a sidecar. That keeps the shell's release independent
from the kernel's release.

## Requirements

- Node ≥ 20.19, pnpm 12
- Network access for the first install (the native kernel package is ~20 MB)

## Quick Start

```bash
pnpm install      # installs the shell + the pinned kernel
pnpm dev          # stages the kernel, then Vite + tsc --watch + Electron
```

`pnpm dev` and `pnpm build` both run `pnpm stage:kernel` first. To refresh the
staged binary manually:

```bash
pnpm stage:kernel
```

## Kernel Pinning

Two fields in `package.json` must match:

```json
"ccusageVersion": "20.1.3",
"devDependencies": { "ccusage": "20.1.3" }
```

Bump them together:

```bash
node scripts/bump-kernel.mjs 20.2.0
pnpm install
pnpm stage:kernel
```

`stage:kernel` fails loudly when they disagree or when the platform's optional
native package is missing. Staging writes:

```
resources/binaries/
├── kernel.json                       # { version, target, binary, sha256 }
└── ccusage-win32-x64/bin/ccusage.exe
```

`resources/binaries/` is gitignored; `extraResources` copies only the staged
platform into the packaged app.

### Telemetry

The published kernel is compiled with telemetry enabled, unlike the binaries
that `ccusage` ships for a source build. The desktop app opts out per child
process (`CCUSAGE_TELEMETRY_DISABLED=1` in `cli-bridge.ts`) so an app update
never starts reporting silently. Delete that line to inherit the kernel default.

## Scripts

| Script | Description |
| --- | --- |
| `pnpm stage:kernel` | Resolve, copy, and hash the pinned kernel binary |
| `pnpm dev` | Stage + main watch + Vite HMR + Electron |
| `pnpm build` | Stage + tsc main/preload + Vite renderer → `dist/` |
| `pnpm start` | Launch Electron against the built `dist/` |
| `pnpm pack` | Build + electron-builder `--dir` (unpacked app) |
| `pnpm dist:win` | Windows NSIS installer (portable target intentionally omitted) |
| `pnpm dist:mac` | macOS DMG + zip |
| `pnpm dist:linux` | Linux AppImage + deb + rpm |
| `pnpm typecheck` | `tsc --noEmit` for both configs |
| `pnpm lint` | ESLint |

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│ Renderer (sandboxed React)  window.electronAPI            │
└──────────────────────────┬───────────────────────────────┘
                           │ IPC
┌──────────────────────────▼───────────────────────────────┐
│ Main process                                             │
│  tray / menu / window / updater / config / ipc            │
│  cli-bridge.ts ──► child_process                         │
└──────────────────────────┬───────────────────────────────┘
                           │
                  resources/binaries/ccusage-<platform>-<arch>
                  (staged from the pinned npm package)
```

The kernel remains a separate process: no Node APIs leak to the renderer and no
Rust is compiled in this repository.

## Releasing

Tag a commit to publish:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The workflow in `.github/workflows/release.yaml` builds Windows x64, macOS
arm64, and Linux x64 in parallel. Each runner stages its own platform's
`ccusage` kernel, packages with electron-builder, and the final job publishes
every artifact to one GitHub Release in
[`The-time-forever/ccusage--desktop`](https://github.com/The-time-forever/ccusage--desktop).

Windows and Linux builds are unsigned. The macOS build is unsigned and not
notarized, so Gatekeeper requires a manual open until signing secrets are
configured. Intel macOS and Linux arm64 artifacts can be added later with
dedicated runners.

## Related

- [`AGENTS.md`](./AGENTS.md) — module rules and the security checklist
- [ccusage CLI](https://github.com/ccusage/ccusage) — the kernel
- [ccusage docs](https://ccusage.com/guide/)
