import { useEffect, useMemo, useState } from "react";
import "./App.css";
import {
  applyRename,
  createPreview,
  pickFolder,
  scanSource,
  undoLastRename,
  type CaseTransform,
  type PreviewRow,
  type RenameRules,
  type ScannedEntry,
} from "./lib/renamerApi";

const THEME_KEY = "file-renamer-theme-preference";

type ThemePreference = "system" | "light" | "dark";
type ThemeMode = "light" | "dark";

const defaultRules: RenameRules = {
  find: "",
  replace: "",
  prefix: "",
  suffix: "",
  caseTransform: "none",
  trimWhitespace: false,
  numbering: {
    enabled: false,
    start: 1,
    step: 1,
    padding: 0,
    separator: "-",
  },
};

function formatError(error: unknown): string {
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Unexpected error.";
}

function isThemePreference(value: string | null): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function systemTheme(): ThemeMode {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveTheme(themePreference: ThemePreference): ThemeMode {
  return themePreference === "system" ? systemTheme() : themePreference;
}

function visiblePreviewRows(rows: PreviewRow[]): PreviewRow[] {
  return rows.filter((row) => row.status !== "unchanged");
}

function App() {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    const stored = window.localStorage.getItem(THEME_KEY);
    return isThemePreference(stored) ? stored : "system";
  });
  const [resolvedTheme, setResolvedTheme] = useState<ThemeMode>(() =>
    resolveTheme(
      isThemePreference(window.localStorage.getItem(THEME_KEY))
        ? (window.localStorage.getItem(THEME_KEY) as ThemePreference)
        : "system",
    ),
  );

  const [sourcePath, setSourcePath] = useState("");
  const [recursive, setRecursive] = useState(true);
  const includeDirectories = true;
  const [entries, setEntries] = useState<ScannedEntry[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [hiddenUnchangedCount, setHiddenUnchangedCount] = useState(0);
  const [hasPreview, setHasPreview] = useState(false);
  const [rules, setRules] = useState<RenameRules>(defaultRules);
  const [statusMessage, setStatusMessage] = useState("Choose a folder to begin.");
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = (nextPreference: ThemePreference) => {
      const nextMode = resolveTheme(nextPreference);
      setResolvedTheme(nextMode);
      document.documentElement.dataset.theme = nextMode;
      window.localStorage.setItem(THEME_KEY, nextPreference);
    };

    applyTheme(themePreference);

    const onMediaChange = () => {
      if (themePreference === "system") {
        applyTheme("system");
      }
    };

    media.addEventListener("change", onMediaChange);
    return () => {
      media.removeEventListener("change", onMediaChange);
    };
  }, [themePreference]);

  const metrics = useMemo(() => {
    const files = entries.filter((entry) => !entry.isDir).length;
    const folders = entries.filter((entry) => entry.isDir).length;
    const conflicts = previewRows.filter((row) => row.status === "conflict").length;
    const invalid = previewRows.filter((row) => row.status === "invalid").length;
    const ready = previewRows.filter((row) => row.status === "ready").length;

    return {
      files,
      folders,
      ready,
      issues: conflicts + invalid,
      previewed: previewRows.length,
    };
  }, [entries, previewRows]);

  const summaryCards = [
    { label: "Files", value: metrics.files },
    { label: "Folders", value: metrics.folders },
    { label: "Ready", value: metrics.ready },
    { label: "Issues", value: metrics.issues },
  ];

  const updateRules = (updater: (previous: RenameRules) => RenameRules) => {
    setRules((previous) => updater(previous));
  };

  const scanCurrentSource = async () => {
    if (!sourcePath.trim()) {
      throw new Error("Enter a folder path first.");
    }

    return scanSource({
      rootPath: sourcePath.trim(),
      recursive,
      includeDirectories,
    });
  };

  const handlePickFolder = async () => {
    setIsBusy(true);
    try {
      const selected = await pickFolder();
      if (!selected) {
        setStatusMessage("Folder selection was canceled.");
        return;
      }
      setSourcePath(selected);
      setStatusMessage(`Selected source: ${selected}`);
    } catch (error) {
      setStatusMessage(`Folder picker failed: ${formatError(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleScan = async () => {
    setIsBusy(true);
    try {
      const response = await scanCurrentSource();
      setEntries(response.entries);
      setPreviewRows([]);
      setHiddenUnchangedCount(0);
      setHasPreview(false);
      setStatusMessage(`Scanned ${response.entries.length} item(s).`);
    } catch (error) {
      setStatusMessage(`Scan failed: ${formatError(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handlePreview = async () => {
    setIsBusy(true);
    try {
      const scanned = await scanCurrentSource();
      setEntries(scanned.entries);

      const response = await createPreview({
        entries: scanned.entries,
        rules,
      });
      const visibleRows = visiblePreviewRows(response.rows);
      setPreviewRows(visibleRows);
      setHiddenUnchangedCount(response.rows.length - visibleRows.length);
      setHasPreview(true);
      setStatusMessage(
        `Preview ready: ${response.summary.ready} ready, ${response.summary.conflicts + response.summary.invalid} issue(s).`,
      );
    } catch (error) {
      setStatusMessage(`Preview failed: ${formatError(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const refreshAfterMutation = async () => {
    if (!sourcePath.trim()) {
      return;
    }

    const scanned = await scanCurrentSource();
    setEntries(scanned.entries);

    const preview = await createPreview({
      entries: scanned.entries,
      rules,
    });
    const visibleRows = visiblePreviewRows(preview.rows);
    setPreviewRows(visibleRows);
    setHiddenUnchangedCount(preview.rows.length - visibleRows.length);
    setHasPreview(true);
  };

  const handleApply = async () => {
    if (previewRows.length === 0) {
      setStatusMessage("Create a preview before applying changes.");
      return;
    }

    setIsBusy(true);
    try {
      const response = await applyRename({ rows: previewRows });
      const errorSummary =
        response.errors.length > 0 ? ` First error: ${response.errors[0]}` : "";
      setStatusMessage(
        `Applied ${response.applied}, skipped ${response.skipped}, failed ${response.failed}.${errorSummary}`,
      );
      if (response.applied > 0) {
        await refreshAfterMutation();
      }
    } catch (error) {
      setStatusMessage(`Apply failed: ${formatError(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleUndo = async () => {
    setIsBusy(true);
    try {
      const response = await undoLastRename();
      if (!response.hadTransaction) {
        setStatusMessage("No rename transaction available to undo.");
      } else {
        const errorSummary =
          response.errors.length > 0 ? ` First error: ${response.errors[0]}` : "";
        setStatusMessage(
          `Undo complete: reverted ${response.reverted}, failed ${response.failed}.${errorSummary}`,
        );
      }
      await refreshAfterMutation();
    } catch (error) {
      setStatusMessage(`Undo failed: ${formatError(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-copy">
          <p className="eyebrow">Minimal batch rename</p>
          <h1>File Renamer</h1>
          <p className="header-note">
            Scan a folder, define the rename pattern, review the results, and apply changes.
          </p>
        </div>

        <div className="header-actions">
          <label className="field compact-field">
            <span>Theme</span>
            <select
              value={themePreference}
              onChange={(event) => setThemePreference(event.target.value as ThemePreference)}
              aria-label="Theme mode"
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </div>
      </header>

      <section className="status-strip">
        <span className="status-message">{statusMessage}</span>
        <span className="status-theme">Theme {resolvedTheme}</span>
      </section>

      <section className="summary-grid" aria-label="Rename summary">
        {summaryCards.map((card) => (
          <article key={card.label} className="summary-card">
            <span>{card.label}</span>
            <strong>{card.value}</strong>
          </article>
        ))}
      </section>

      <main className="main-layout">
        <section className="control-column">
          <article className="panel-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Source</p>
                <h2>Choose folder</h2>
              </div>
              <span className="badge">Folders included</span>
            </div>

            <label className="field">
              <span>Folder path</span>
              <input
                value={sourcePath}
                onChange={(event) => setSourcePath(event.target.value)}
                placeholder="/Users/you/Documents/files"
              />
            </label>

            <div className="source-options">
              <label className={`toggle-row toggle-chip${recursive ? " checked" : ""}`}>
                <input
                  type="checkbox"
                  checked={recursive}
                  onChange={(event) => setRecursive(event.target.checked)}
                />
                Include Subfolder
              </label>
            </div>

            <p className="panel-note">Folders are always included in the scan results.</p>

            <div className="stack-actions">
              <button className="ui-button ghost" onClick={() => void handlePickFolder()} disabled={isBusy}>
                Choose Folder
              </button>
              <button className="ui-button subtle" onClick={handleScan} disabled={isBusy}>
                {isBusy ? "Working..." : "Scan Source"}
              </button>
            </div>
          </article>

          <article className="panel-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Rules</p>
                <h2>Rename setup</h2>
              </div>
              <button className="ui-button ghost small" onClick={() => setRules(defaultRules)} disabled={isBusy}>
                Reset
              </button>
            </div>

            <div className="rule-grid">
              <label className="field">
                <span>Find</span>
                <input
                  value={rules.find}
                  onChange={(event) =>
                    updateRules((previous) => ({
                      ...previous,
                      find: event.target.value,
                    }))
                  }
                  placeholder="IMG_"
                />
              </label>
              <label className="field">
                <span>Replace</span>
                <input
                  value={rules.replace}
                  onChange={(event) =>
                    updateRules((previous) => ({
                      ...previous,
                      replace: event.target.value,
                    }))
                  }
                  placeholder="trip-"
                />
              </label>
              <label className="field">
                <span>Prefix</span>
                <input
                  value={rules.prefix}
                  onChange={(event) =>
                    updateRules((previous) => ({
                      ...previous,
                      prefix: event.target.value,
                    }))
                  }
                  placeholder="vac-"
                />
              </label>
              <label className="field">
                <span>Suffix</span>
                <input
                  value={rules.suffix}
                  onChange={(event) =>
                    updateRules((previous) => ({
                      ...previous,
                      suffix: event.target.value,
                    }))
                  }
                  placeholder="-2026"
                />
              </label>
              <label className="field field-wide">
                <span>Case transform</span>
                <select
                  value={rules.caseTransform}
                  onChange={(event) =>
                    updateRules((previous) => ({
                      ...previous,
                      caseTransform: event.target.value as CaseTransform,
                    }))
                  }
                >
                  <option value="none">None</option>
                  <option value="lower">Lowercase</option>
                  <option value="upper">Uppercase</option>
                  <option value="title">Title Case</option>
                </select>
              </label>
            </div>

            <div className="numbering-panel">
              <div className="section-heading compact">
                <div>
                  <p className="eyebrow">Optional</p>
                  <h3>Numbering</h3>
                </div>
                <label className={`toggle-row toggle-chip${rules.numbering.enabled ? " checked" : ""}`}>
                  <input
                    type="checkbox"
                    checked={rules.numbering.enabled}
                    onChange={(event) =>
                      updateRules((previous) => ({
                        ...previous,
                        numbering: {
                          ...previous.numbering,
                          enabled: event.target.checked,
                        },
                      }))
                    }
                  />
                  Enable
                </label>
              </div>

              <div className="rule-grid rule-grid-small">
                <label className="field">
                  <span>Start</span>
                  <input
                    type="number"
                    value={rules.numbering.start}
                    onChange={(event) =>
                      updateRules((previous) => ({
                        ...previous,
                        numbering: {
                          ...previous.numbering,
                          start: Number.parseInt(event.target.value, 10) || 1,
                        },
                      }))
                    }
                    disabled={!rules.numbering.enabled}
                  />
                </label>
                <label className="field">
                  <span>Step</span>
                  <input
                    type="number"
                    value={rules.numbering.step}
                    onChange={(event) =>
                      updateRules((previous) => ({
                        ...previous,
                        numbering: {
                          ...previous.numbering,
                          step: Number.parseInt(event.target.value, 10) || 1,
                        },
                      }))
                    }
                    disabled={!rules.numbering.enabled}
                  />
                </label>
                <label className="field">
                  <span>Padding</span>
                  <input
                    type="number"
                    value={rules.numbering.padding}
                    onChange={(event) =>
                      updateRules((previous) => ({
                        ...previous,
                        numbering: {
                          ...previous.numbering,
                          padding: Math.max(0, Number.parseInt(event.target.value, 10) || 0),
                        },
                      }))
                    }
                    disabled={!rules.numbering.enabled}
                  />
                </label>
              </div>
            </div>
          </article>
        </section>

        <section className="preview-column">
          <article className="panel-card preview-panel">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Preview</p>
                <h2>Review changes</h2>
              </div>
              <div className="stack-actions">
                <button className="ui-button ghost small" onClick={handleUndo} disabled={isBusy}>
                  Undo Last
                </button>
                <button className="ui-button subtle small" onClick={() => void handlePreview()} disabled={isBusy}>
                  Create Preview
                </button>
                <button className="ui-button accent small" onClick={handleApply} disabled={isBusy}>
                  Apply Rename
                </button>
              </div>
            </div>

            <div className="preview-meta">
              <span>{metrics.previewed} item(s) in preview</span>
              <span>{hiddenUnchangedCount} unchanged hidden</span>
            </div>

            <div className="table-wrap">
              <table aria-label="Rename preview table">
                <thead>
                  <tr>
                    <th>Current name</th>
                    <th>New name</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row) => (
                    <tr key={row.sourcePath} className={row.status}>
                      <td>
                        <div className="name-stack">
                          <span className="mono">{row.sourceName}</span>
                          <span className="path-hint">{row.sourcePath}</span>
                        </div>
                      </td>
                      <td className="mono">{row.targetName}</td>
                      <td>
                        <span className={`status-pill ${row.status}`}>{row.status}</span>
                        {row.issues[0] ? <p className="issue-text">{row.issues[0]}</p> : null}
                      </td>
                    </tr>
                  ))}
                  {previewRows.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="empty-row">
                        {hasPreview
                          ? "No pending rename changes. The current rules only produced unchanged items."
                          : "Create a preview to review the proposed rename results."}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </article>
        </section>
      </main>
    </div>
  );
}

export default App;
