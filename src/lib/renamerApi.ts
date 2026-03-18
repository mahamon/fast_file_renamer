import { invoke } from "@tauri-apps/api/core";

export type CaseTransform = "none" | "lower" | "upper" | "title";
export type PreviewStatus = "ready" | "conflict" | "invalid" | "unchanged";

export interface ScannedEntry {
  path: string;
  relativePath: string;
  name: string;
  isDir: boolean;
}

export interface ScanRequest {
  rootPath: string;
  recursive: boolean;
  includeDirectories: boolean;
}

export interface ScanResponse {
  rootPath: string;
  entries: ScannedEntry[];
}

export interface NumberingRule {
  enabled: boolean;
  start: number;
  step: number;
  padding: number;
  separator: string;
}

export interface RenameRules {
  find: string;
  replace: string;
  prefix: string;
  suffix: string;
  caseTransform: CaseTransform;
  trimWhitespace: boolean;
  numbering: NumberingRule;
}

export interface PreviewRequest {
  entries: ScannedEntry[];
  rules: RenameRules;
}

export interface PreviewRow {
  sourcePath: string;
  sourceName: string;
  targetPath: string;
  targetName: string;
  status: PreviewStatus;
  issues: string[];
}

export interface PreviewSummary {
  total: number;
  ready: number;
  unchanged: number;
  conflicts: number;
  invalid: number;
}

export interface PreviewResponse {
  rows: PreviewRow[];
  summary: PreviewSummary;
}

export interface ApplyRequest {
  rows: PreviewRow[];
}

export interface ApplyResponse {
  applied: number;
  skipped: number;
  failed: number;
  hasUndo: boolean;
  errors: string[];
}

export interface UndoResponse {
  hadTransaction: boolean;
  reverted: number;
  failed: number;
  errors: string[];
}

export function scanSource(request: ScanRequest): Promise<ScanResponse> {
  return invoke("scan", { request });
}

export function createPreview(request: PreviewRequest): Promise<PreviewResponse> {
  return invoke("preview", { request });
}

export function applyRename(request: ApplyRequest): Promise<ApplyResponse> {
  return invoke("apply", { request });
}

export function undoLastRename(): Promise<UndoResponse> {
  return invoke("undo");
}

export function pickFolder(): Promise<string | null> {
  return invoke("pick_folder");
}
