import { useMemo, useState } from "react";
import "./App.css";
import {
  applyRename,
  createPreview,
  scanSource,
  undoLastRename,
  type CaseTransform,
  type PreviewRow,
  type RenameRules,
  type ScannedEntry,
} from "./lib/renamerApi";

const presets = ["Photo Archive", "Invoice Cleaner", "Podcast Batch"];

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

function App() {
  const [sourcePath, setSourcePath] = useState("");
  const [recursive, setRecursive] = useState(false);
  const [includeDirectories, setIncludeDirectories] = useState(false);
  const [entries, setEntries] = useState<ScannedEntry[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [rules, setRules] = useState<RenameRules>(defaultRules);
  const [statusMessage, setStatusMessage] = useState("Ready to scan a folder.");
  const [isBusy, setIsBusy] = useState(false);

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

  const updateRules = (updater: (previous: RenameRules) => RenameRules) => {
    setRules((previous) => updater(previous));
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
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <p className="eyebrow">Desktop Rename Studio</p>
            <h1>File Renamer</h1>
          </div>
        </div>
        <div className="topbar-actions">
          <button className="button ghost" disabled>
            Import Preset
          </button>
          <button className="button solid" onClick={() => void handlePreview()} disabled={isBusy}>
            {isBusy ? "Working..." : "Create Preview"}
          </button>
        </div>
      </header>

      <p className="status-text">{statusMessage}</p>

      <main className="workspace-grid">
        <aside className="panel rail">
          <section>
            <h2>Source</h2>
            <label className="field">
              <span>Folder Path</span>
              <input
                value={sourcePath}
                onChange={(event) => setSourcePath(event.target.value)}
                placeholder="/Users/you/Documents/files"
              />
            </label>
            <div className="switches">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={recursive}
                  onChange={(event) => setRecursive(event.target.checked)}
                />
                Recursive scan
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeDirectories}
                  onChange={(event) => setIncludeDirectories(event.target.checked)}
                />
                Include directories
              </label>
            </div>
            <button className="button solid block" onClick={handleScan} disabled={isBusy}>
              {isBusy ? "Scanning..." : "Scan Source"}
            </button>
          </section>

          <section>
            <h2>Saved Presets</h2>
            <ul className="list">
              {presets.map((preset) => (
                <li key={preset}>
                  <button
                    className="chip"
                    onClick={() => setStatusMessage(`Preset "${preset}" is placeholder in Phase 2.`)}
                  >
                    {preset}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="quick-metrics">
            <h2>Session</h2>
            <dl>
              <div>
                <dt>Files</dt>
                <dd>{metrics.files}</dd>
              </div>
              <div>
                <dt>Folders</dt>
                <dd>{metrics.folders}</dd>
              </div>
              <div>
                <dt>Issues</dt>
                <dd className={metrics.issues > 0 ? "warn" : ""}>{metrics.issues}</dd>
              </div>
            </dl>
          </section>
        </aside>

        <section className="panel pipeline">
          <div className="panel-header">
            <h2>Rule Pipeline</h2>
            <button
              className="button ghost"
              onClick={() => setRules(defaultRules)}
              disabled={isBusy}
            >
              Reset Rules
            </button>
          </div>
          <p className="subtle">
            Rules are applied in order: find/replace, trim, case transform, numbering, then
            prefix/suffix.
          </p>

          <div className="rule-form">
            <div className="field-row">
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
            </div>

            <div className="field-row">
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
              <label className="checkbox-row field checkbox-inline">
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
                Trim repeated spaces
              </label>
            </div>

            <label className="checkbox-row">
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
              Enable numbering
            </label>

            <div className="field-row">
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
        </section>

        <section className="panel preview">
          <div className="panel-header">
            <h2>Preview</h2>
            <div className="preview-actions">
              <button className="button ghost" onClick={handleUndo} disabled={isBusy}>
                Undo Last
              </button>
              <button className="button solid" onClick={handleApply} disabled={isBusy}>
                Apply Rename
              </button>
            </div>
          </div>
          <div className="status-strip">
            <span>{metrics.previewed} items previewed</span>
            <span>{metrics.issues} issue(s) need review</span>
            <span>{metrics.ready} ready to apply</span>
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
                    <td className="mono">{row.sourceName}</td>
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
                      No preview yet. Scan a folder and click Create Preview.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
