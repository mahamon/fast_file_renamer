# File Renamer

Cross-platform desktop app for batch file renaming on Windows and macOS.

Phase 1 foundation includes:
- Tauri 2 + React + TypeScript scaffold
- Modern minimalist three-panel app shell
- Shared design tokens and responsive desktop layout
- CI checks for Windows + macOS builds

## Tech Stack
- Frontend: React 19, TypeScript, Vite
- Desktop runtime: Tauri 2
- Backend/runtime logic: Rust

## Getting Started
Requirements:
- Node.js 20+
- Rust stable toolchain

Install dependencies:
```bash
npm install
```

Run in desktop dev mode:
```bash
npm run tauri dev
```

Run checks:
```bash
npm run lint
npm run typecheck
npm run test:rust
```

Create production build:
```bash
npm run tauri build
```

## Project Plan
Detailed roadmap and milestones are in [PROJECT_PLAN.md](./PROJECT_PLAN.md).
