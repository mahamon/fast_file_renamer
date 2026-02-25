# File Renamer App Project Plan (Windows + macOS)

## 1) Product Goal
Build a fast, safe, and modern desktop app that batch-renames files/folders on Windows and macOS with a clear preview-first workflow and reliable undo.

## 2) Research Summary (Framework + Platform)

### Recommended stack: **Tauri 2 + React + TypeScript + Rust**

Why this is the best fit:
- Tauri supports Windows and macOS targets from one codebase.
- Tauri uses the OS web renderer (smaller runtime footprint vs bundling Chromium).
- Tauri has a permissions/capabilities model that allows tightly scoped filesystem access.
- Rust is a strong fit for safe, deterministic rename operations and good testability.

Alternatives considered:
- Electron: excellent ecosystem and maturity, but ships Chromium + Node in-app (usually larger footprint).
- Flutter: strong cross-platform UI story, but plugin parity/desktop ergonomics can vary by package.
- .NET MAUI: viable if C# is preferred, but macOS target runs via Mac Catalyst rather than a pure AppKit-native stack.

## 3) Product Scope

### MVP (v1)
- Select folder or drag-drop files.
- Rule pipeline (ordered):
  - Find/replace (plain text).
  - Prefix/suffix.
  - Case transform (lower/upper/title/sentence).
  - Numbering (start, step, padding).
  - Trim and whitespace normalization.
- Live preview table: `Current Name -> New Name`.
- Conflict detection before apply:
  - Duplicate destination names.
  - Illegal characters/reserved names.
  - Max-length/path issues.
- Apply + Undo last operation.
- Presets: save/load/delete naming rule sets.
- Dark/light theme and keyboard shortcuts.

### Post-MVP (v1.1+)
- Regex rename mode.
- Metadata tokens (date/time, EXIF where relevant).
- Recursive mode with filters and depth control.
- Smart conflict resolution strategies.
- Multi-language localization.

## 4) UX/UI Direction (Modern, Clean, Minimalist)

### Visual language
- Neutral, high-contrast base with one accent color (avoid visual noise).
- Generous spacing scale and consistent 8px rhythm.
- Typography:
  - Primary: `Manrope` (UI text)
  - Monospace/token text: `JetBrains Mono`
- Subtle surfaces/elevation; avoid heavy borders.

### Layout
- Three-zone desktop layout:
  1. Left rail: source selection + saved presets.
  2. Center: rename rules pipeline.
  3. Right/main: preview table, warnings, apply/undo actions.
- Mobile-like responsiveness is still required for small desktop windows.

### Interaction principles
- Preview-first: no destructive change without visible diff.
- Inline validation with exact error reason and fix suggestion.
- Determinate progress for large batches.
- Calm motion only (150-220ms, ease-out), no decorative animation.

### Accessibility baseline
- Keyboard-first navigation for all controls.
- Visible focus ring and sufficient color contrast.
- Screen-reader labels for controls and results.

## 5) Technical Architecture

### App layers
- Frontend (React/TypeScript): UI, state, validation messaging.
- Domain layer (Rust): rename planning, conflict analysis, execution, undo log.
- Tauri bridge: typed commands/events between UI and Rust.

### Core modules
- `scanner`: reads selected files/folders and metadata needed for rules.
- `rule_engine`: applies ordered transforms to produce proposed names.
- `validator`: checks illegal names, duplicates, reserved words, path limits.
- `planner`: computes a safe execution plan (including temporary names for swaps/cycles).
- `executor`: executes rename operations and writes undo transaction logs.
- `preset_store`: persists user presets in app data.

### Rename safety strategy
- Two-phase rename for cycle/collision cases:
  1. Move colliding items to temporary unique names.
  2. Commit final target names.
- For cross-device rename failures, fallback copy-then-remove workflow (where appropriate).
- Transaction log includes old/new paths + timestamps to support undo.

## 6) Platform Constraints to Handle Explicitly
- Windows:
  - Reserved filename characters and device names (`CON`, `NUL`, etc.).
  - `MAX_PATH` considerations and long-path behavior.
- macOS:
  - Finder naming constraints (notably colon restrictions).
- Cross-platform:
  - Case sensitivity differences.
  - Path normalization and Unicode handling.

## 7) Security, Privacy, and Distribution
- Restrict filesystem access to user-selected paths only (least privilege).
- Keep all rename processing local (no cloud dependency).
- Signing/distribution:
  - macOS: sign + notarize for smooth installation.
  - Windows: code-sign installers to reduce SmartScreen warnings.
- Optional auto-update in v1.1 via Tauri updater plugin.

## 8) Delivery Plan (10 Weeks)

### Phase 0 (Week 1): Product spec + UX prototype
- Finalize MVP requirements and error-handling rules.
- Design clickable wireframes and tokenized design system.
- Exit criteria: approved flows and component inventory.

### Phase 1 (Weeks 2-3): Foundation
- Scaffold Tauri app, command bridge, project structure.
- Build base UI shell + theme tokens + navigation.
- Set up CI for macOS + Windows builds and tests.
- Exit criteria: app boots cross-platform; baseline CI green.

### Phase 2 (Weeks 4-5): Core rename engine
- Implement scanner, rule engine, validator, planner, executor.
- Add preview diff generation and dry-run mode.
- Unit tests for rename rules and collision planning.
- Exit criteria: core rename flow works end-to-end with tests.

### Phase 3 (Weeks 6-7): UX completion + presets + undo
- Build full rule pipeline UI and preset management.
- Implement transaction log + undo.
- Add high-quality error messaging and recovery states.
- Exit criteria: MVP feature-complete.

### Phase 4 (Week 8): Hardening
- Large-batch performance pass.
- Accessibility pass (keyboard/screen reader/contrast).
- Cross-platform edge-case test matrix.
- Exit criteria: release candidate quality.

### Phase 5 (Weeks 9-10): Release prep
- Installer packaging (MSI/DMG).
- Code signing and notarization pipeline.
- Beta testing and bugfix sprint.
- Exit criteria: v1.0 release.

## 9) QA Strategy
- Unit tests (Rust): rule transforms, validators, planner, rollback logic.
- Integration tests: real filesystem scenarios (nested dirs, collisions, illegal names).
- End-to-end tests: key user flows (select source, preview, apply, undo).
- Manual smoke on:
  - Windows 10/11
  - macOS (Intel + Apple Silicon)

## 10) Success Metrics
- Rename success rate > 99.9% on valid plans.
- Zero unrecoverable partial operations in tested scenarios.
- Undo success rate > 99% for last transaction.
- Time-to-rename 10k files under target benchmark on reference hardware.

## 11) Suggested Initial Backlog (First Sprint)
1. Create Tauri + React app shell.
2. Define typed command contract (`scan`, `preview`, `apply`, `undo`).
3. Implement rule engine v0 (replace/prefix/suffix/case/numbering).
4. Build preview table with diff highlighting.
5. Add validator for Windows/macOS filename restrictions.
6. Add dry-run and apply flow with operation log.

## Sources (Primary)
- Tauri (overview, security, fs plugin, distribution/signing):
  - https://tauri.app/
  - https://v2.tauri.app/security/permissions/
  - https://v2.tauri.app/plugin/file-system/
  - https://v2.tauri.app/distribute/
  - https://v2.tauri.app/distribute/sign/macos/
  - https://v2.tauri.app/distribute/sign/windows/
- Electron (overview, updates, code signing):
  - https://www.electronjs.org/
  - https://www.electronjs.org/docs/latest/api/auto-updater
  - https://www.electronjs.org/docs/latest/tutorial/code-signing
- Flutter desktop support:
  - https://docs.flutter.dev/platform-integration/desktop
- .NET MAUI overview:
  - https://learn.microsoft.com/en-us/dotnet/maui/what-is-maui
- File operation behavior:
  - https://doc.rust-lang.org/std/fs/fn.rename.html
  - https://doc.rust-lang.org/std/fs/
  - https://nodejs.org/api/fs.html
- OS filename/path constraints:
  - https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file
  - https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation
  - https://support.apple.com/en-tj/guide/mac-help/mchlp1144/mac
- Design/accessibility guidance:
  - https://developer.apple.com/design/human-interface-guidelines/
  - https://developer.apple.com/design/human-interface-guidelines/designing-for-macos
  - https://fluent2.microsoft.design/design-principles
  - https://www.w3.org/TR/WCAG22/
