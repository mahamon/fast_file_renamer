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
  const [recursive, setRecursive] = useState(false);
  const [includeDirectories, setIncludeDirectories] = useState(false);
  const [entries, setEntries] = useState<ScannedEntry[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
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
    const unchanged = previewRows.filter((row) => row.status === "unchanged").length;

    return {
      files,
      folders,
      ready,
      unchanged,
      issues: conflicts + invalid,
      previewed: previewRows.length,
    };
  }, [entries, previewRows]);

  const workflowSteps = [
    {
      label: "Source",
      detail: entries.length > 0 ? `${entries.length} items scanned` : "Pick a folder to scan",
      active: entries.length > 0,
    },
    {
      label: "Rules",
      detail: previewRows.length > 0 ? `${metrics.ready} ready after preview` : "Shape the rename plan",
      active: previewRows.length > 0,
    },
    {
      label: "Apply",
      detail: metrics.ready > 0 ? `${metrics.ready} changes can be applied` : "Review before commit",
      active: metrics.ready > 0,
    },
  ];

  const updateRules = (updater: (previous: RenameRules) => RenameRules) => {
    setRules((previous) => updater(previous));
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
    if (!sourcePath.trim()) {
      setStatusMessage("Enter a folder path first.");
      return;
    }

    setIsBusy(true);
    try {
      const response = await scanSource({
        rootPath: sourcePath.trim(),
        recursive,
        includeDirectories,
      });
      setEntries(response.entries);
      setPreviewRows([]);
      setStatusMessage(`Scanned ${response.entries.length} item(s).`);
    } catch (error) {
      setStatusMessage(`Scan failed: ${formatError(error)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handlePreview = async (scannedEntries = entries) => {
    if (scannedEntries.length === 0) {
      setStatusMessage("Scan files first before creating a preview.");
      return;
    }

    setIsBusy(true);
    try {
      const response = await createPreview({
        entries: scannedEntries,
        rules,
      });
      setPreviewRows(response.rows);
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

    const scanned = await scanSource({
      rootPath: sourcePath.trim(),
      recursive,
      includeDirectories,
    });
    setEntries(scanned.entries);

    const preview = await createPreview({
      entries: scanned.entries,
      rules,
    });
    setPreviewRows(preview.rows);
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
    <div className="studio-app">
      <div className="studio-glow studio-glow-top" aria-hidden="true" />
      <div className="studio-glow studio-glow-bottom" aria-hidden="true" />

      <header className="studio-header">
        <div className="brand-block">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <p className="eyebrow">Desktop Rename Workflow</p>
            <h1>File Renamer</h1>
          </div>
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
          <button className="ui-button ghost" onClick={handleUndo} disabled={isBusy}>
            Undo Last
          </button>
          <button className="ui-button accent" onClick={() => void handlePreview()} disabled={isBusy}>
            Create Preview
          </button>
        </div>
      </header>

      <section className="headline-panel">
        <div className="headline-copy">
          <p className="eyebrow">Rethought UI / UX</p>
          <h2>From folder selection to final rename, the workflow now reads left to right.</h2>
          <p>
            Source setup stays anchored, rule composition stays central, and the review stage gets
            the most space because that is where confidence matters.
          </p>
        </div>

        <div className="headline-stats">
          <div className="metric-card">
            <span>Previewed</span>
            <strong>{metrics.previewed}</strong>
          </div>
          <div className="metric-card">
            <span>Ready</span>
            <strong>{metrics.ready}</strong>
          </div>
          <div className="metric-card">
            <span>Issues</span>
            <strong>{metrics.issues}</strong>
          </div>
        </div>
      </section>

      <section className="status-bar">
        <span>{statusMessage}</span>
        <span className="status-theme">Theme: {resolvedTheme}</span>
      </section>

      <main className="workspace-layout">
        <aside className="sidebar-column">
          <article className="panel-card panel-source">
            <div className="panel-top">
              <h3>Source Setup</h3>
              <span className="badge">Step 1</span>
            </div>

            <label className="field">
              <span>Folder Path</span>
              <input
                value={sourcePath}
                onChange={(event) => setSourcePath(event.target.value)}
                placeholder="/Users/you/Documents/files"
              />
            </label>

            <div className="toggle-group">
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={recursive}
                  onChange={(event) => setRecursive(event.target.checked)}
                />
                Recursive scan
              </label>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={includeDirectories}
                  onChange={(event) => setIncludeDirectories(event.target.checked)}
                />
                Include directories
              </label>
            </div>

            <div className="stack-actions">
              <button className="ui-button ghost" onClick={() => void handlePickFolder()} disabled={isBusy}>
                Choose Folder
              </button>
              <button className="ui-button accent" onClick={handleScan} disabled={isBusy}>
                {isBusy ? "Working..." : "Scan Source"}
              </button>
            </div>
          </article>

          <article className="panel-card panel-progress">
            <div className="panel-top">
              <h3>Workflow</h3>
              <span className="badge subtle">Live</span>
            </div>
            <ul className="step-list">
              {workflowSteps.map((step, index) => (
                <li key={step.label} className={`step-item${step.active ? " active" : ""}`}>
                  <span className="step-index">{index + 1}</span>
                  <div>
                    <strong>{step.label}</strong>
                    <p>{step.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </article>

          <article className="panel-card panel-session">
            <div className="panel-top">
              <h3>Session</h3>
              <span className="badge subtle">Now</span>
            </div>
            <dl className="session-grid">
              <div>
                <dt>Files</dt>
                <dd>{metrics.files}</dd>
              </div>
              <div>
                <dt>Folders</dt>
                <dd>{metrics.folders}</dd>
              </div>
              <div>
                <dt>Unchanged</dt>
                <dd>{metrics.unchanged}</dd>
              </div>
            </dl>
          </article>
        </aside>

        <section className="rules-column">
          <article className="panel-card panel-rules">
            <div className="panel-top">
              <div>
                <h3>Rule Composer</h3>
                <p className="panel-note">Build transformations in the order they should happen.</p>
              </div>
              <button className="ui-button ghost small" onClick={() => setRules(defaultRules)} disabled={isBusy}>
                Reset Rules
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
                <span>Case Transform</span>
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
              <label className="toggle-tile">
                <input
                  type="checkbox"
                  checked={rules.trimWhitespace}
                  onChange={(event) =>
                    updateRules((previous) => ({
                      ...previous,
                      trimWhitespace: event.target.checked,
                    }))
                  }
                />
                <span>Trim repeated spaces</span>
              </label>
            </div>

            <div className="numbering-panel">
              <div className="panel-top compact-top">
                <div>
                  <h4>Numbering</h4>
                  <p className="panel-note">Optional sequence appended after the transformed name.</p>
                </div>
                <label className="toggle-row">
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
          <article className="panel-card panel-preview">
            <div className="panel-top">
              <div>
                <h3>Review & Apply</h3>
                <p className="panel-note">
                  The preview is the decision surface. Conflicts and invalid names stay visible here.
                </p>
              </div>
              <button className="ui-button accent small" onClick={handleApply} disabled={isBusy}>
                Apply Rename
              </button>
            </div>

            <div className="preview-summary">
              <div className="summary-card">
                <span>Ready</span>
                <strong>{metrics.ready}</strong>
              </div>
              <div className="summary-card">
                <span>Issues</span>
                <strong>{metrics.issues}</strong>
              </div>
              <div className="summary-card">
                <span>Unchanged</span>
                <strong>{metrics.unchanged}</strong>
              </div>
            </div>

            <div className="table-wrap">
              <table aria-label="Rename preview table">
                <thead>
                  <tr>
                    <th>Current Name</th>
                    <th>New Name</th>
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
                        No preview yet. Scan a folder, compose the rule set, then generate a preview.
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
