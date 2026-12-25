<div align="center">

<img src="docs/assets/icon.png" width="96" height="96" alt="ccusage Desktop icon" />

# ccusage Desktop

**A local-first desktop dashboard for the [`ccusage`](https://github.com/ccusage/ccusage) CLI — token usage, cache efficiency, and cost across the coding agents you already use.**

[![CI](https://github.com/The-time-forever/ccusage--desktop/actions/workflows/ci.yaml/badge.svg)](https://github.com/The-time-forever/ccusage--desktop/actions/workflows/ci.yaml)
[![Latest release](https://img.shields.io/github/v/release/The-time-forever/ccusage--desktop)](https://github.com/The-time-forever/ccusage--desktop/releases/latest)
[![License](https://img.shields.io/github/license/The-time-forever/ccusage--desktop)](LICENSE)

[Download](#download) · [Features](#features)

</div>

![ccusage Desktop dashboard with token metrics, usage trend, and heat map](docs/assets/demo.gif)

<p align="center"><em>Scroll down to see the full dashboard.</em></p>

## What it is

ccusage Desktop puts a native window around the published `ccusage` kernel. It reads the same local agent logs as the CLI and turns them into dashboards, reports, and comparisons — no separate `ccusage` install required.

The kernel is a pinned npm dependency copied into the app bundle as a sidecar. This repository contains no Rust and never builds ccusage from source. The renderer is sandboxed and talks to the main process only through typed IPC.

## Features

| Area | What you get |
| --- | --- |
| **Dashboard** | Fixed today/month summary, today's breakdown, range/granularity/metric trend views, agent usage ranking, model breakdowns, and an on-demand agent-scoped 12-month heat map |
| **Reports** | Daily, weekly, monthly, session, and billing-block views with capability-aware filters, sortable detail table, charts, raw JSON/output, and CSV/JSON export |
| **Agent coverage** | Every harness the pinned kernel supports, discovered from the CLI itself — Claude Code, Codex, OpenCode, Antigravity, Grok Build, ZCode, DeepSeek Harness, and more |
| **Cost visibility** | Model token totals, cache reads/writes, reasoning tokens, and USD cost |
| **Desktop integration** | Tray, close-to-tray, always-on-top, launch at startup, and auto-update |
| **Localized UI** | English and Simplified Chinese, with light, dark, and system themes; theme-aware charts |
| **Local-first** | Agent logs stay on your machine; the bundled kernel runs with `CCUSAGE_TELEMETRY_DISABLED=1` |

## Download

Grab the latest build from [Releases](https://github.com/The-time-forever/ccusage--desktop/releases/latest):

- **Windows x64** — NSIS installer (`ccusage-*-x64-installer.exe`)
- **macOS arm64** — `.dmg` or `.zip`
- **Linux x64** — `.AppImage` or `.deb`

The current builds are unsigned. Windows may show a SmartScreen prompt, and macOS Gatekeeper requires a manual open. Signing and notarization can be added once the required secrets are configured.

## Development

```bash
pnpm install
pnpm dev        # Electron + Vite dev server
pnpm test       # Vitest synthetic tests
pnpm typecheck
pnpm lint
pnpm build      # stage kernel, compile main/preload, build renderer
```

The built-in browser preview can also run against Vite alone with `pnpm dev:renderer` (`http://localhost:5173`).

## Contributing

Issues and pull requests are welcome. Please open an issue before a larger change so the approach can be agreed on first. For bug reports, include your OS, the app version, and the steps to reproduce. Keep pull requests focused, describe the user-facing change, and include a screenshot for UI work.

## Related

- [ccusage CLI](https://github.com/ccusage/ccusage) — the analysis kernel
- [ccusage documentation](https://ccusage.com/guide/) — supported agents and CLI options

## License

[MIT](LICENSE) © 2025 ryoppippi
