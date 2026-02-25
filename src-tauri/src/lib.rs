#![cfg_attr(mobile, tauri::mobile_entry_point)]

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default)]
struct AppState {
    last_transaction: Mutex<Option<RenameTransaction>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanRequest {
    root_path: String,
    #[serde(default)]
    recursive: bool,
    #[serde(default)]
    include_directories: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScannedEntry {
    path: String,
    relative_path: String,
    name: String,
    is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanResponse {
    root_path: String,
    entries: Vec<ScannedEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewRequest {
    #[serde(default)]
    entries: Vec<ScannedEntry>,
    #[serde(default)]
    rules: RenameRules,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenameRules {
    #[serde(default)]
    find: String,
    #[serde(default)]
    replace: String,
    #[serde(default)]
    prefix: String,
    #[serde(default)]
    suffix: String,
    #[serde(default)]
    case_transform: CaseTransform,
    #[serde(default)]
    trim_whitespace: bool,
    #[serde(default)]
    numbering: NumberingRule,
}

impl Default for RenameRules {
    fn default() -> Self {
        Self {
            find: String::new(),
            replace: String::new(),
            prefix: String::new(),
            suffix: String::new(),
            case_transform: CaseTransform::None,
            trim_whitespace: false,
            numbering: NumberingRule::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
enum CaseTransform {
    #[default]
    None,
    Lower,
    Upper,
    Title,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NumberingRule {
    #[serde(default)]
    enabled: bool,
    #[serde(default = "default_start")]
    start: i64,
    #[serde(default = "default_step")]
    step: i64,
    #[serde(default)]
    padding: usize,
    #[serde(default = "default_separator")]
    separator: String,
}

impl Default for NumberingRule {
    fn default() -> Self {
        Self {
            enabled: false,
            start: default_start(),
            step: default_step(),
            padding: 0,
            separator: default_separator(),
        }
    }
}

const fn default_start() -> i64 {
    1
}

const fn default_step() -> i64 {
    1
}

fn default_separator() -> String {
    "-".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewResponse {
    rows: Vec<PreviewRow>,
    summary: PreviewSummary,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewSummary {
    total: usize,
    ready: usize,
    unchanged: usize,
    conflicts: usize,
    invalid: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewRow {
    source_path: String,
    source_name: String,
    target_path: String,
    target_name: String,
    status: PreviewStatus,
    issues: Vec<String>,
}

impl PreviewRow {
    fn is_ready_to_apply(&self) -> bool {
        self.status == PreviewStatus::Ready && self.source_path != self.target_path
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum PreviewStatus {
    Ready,
    Conflict,
    Invalid,
    Unchanged,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ApplyRequest {
    #[serde(default)]
    rows: Vec<PreviewRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApplyResponse {
    applied: usize,
    skipped: usize,
    failed: usize,
    has_undo: bool,
    errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UndoResponse {
    had_transaction: bool,
    reverted: usize,
    failed: usize,
    errors: Vec<String>,
}

#[derive(Debug, Clone)]
struct RenameTransaction {
    operations: Vec<RenameOperation>,
}

#[derive(Debug, Clone)]
struct RenameOperation {
    from: String,
    to: String,
}

#[tauri::command]
fn scan(request: ScanRequest) -> Result<ScanResponse, String> {
    let root_path = PathBuf::from(request.root_path.trim());
    if request.root_path.trim().is_empty() {
        return Err("Path is required.".to_string());
    }
    if !root_path.exists() {
        return Err("Selected path does not exist.".to_string());
    }
    if !root_path.is_dir() {
        return Err("Selected path must be a directory.".to_string());
    }

    let mut entries = Vec::new();
    collect_entries(
        &root_path,
        &root_path,
        request.recursive,
        request.include_directories,
        &mut entries,
    )?;
    entries.sort_by(|left, right| left.path.cmp(&right.path));

    Ok(ScanResponse {
        root_path: root_path_to_string(&root_path),
        entries,
    })
}

#[tauri::command]
fn preview(request: PreviewRequest) -> Result<PreviewResponse, String> {
    let mut entries = request.entries;
    entries.sort_by(|left, right| left.path.cmp(&right.path));

    let mut rows = Vec::with_capacity(entries.len());

    for (index, entry) in entries.iter().enumerate() {
        let source_path = PathBuf::from(&entry.path);
        if source_path.file_name().is_none() {
            continue;
        }

        let source_name = if entry.name.is_empty() {
            source_path
                .file_name()
                .map(|value| value.to_string_lossy().into_owned())
                .unwrap_or_default()
        } else {
            entry.name.clone()
        };
        let target_name = build_target_name(
            &source_path,
            &source_name,
            entry.is_dir,
            &request.rules,
            index,
        );
        let target_path = source_path.with_file_name(&target_name);

        let mut issues = validate_target_name(&target_name);
        let mut status = if source_name == target_name {
            PreviewStatus::Unchanged
        } else {
            PreviewStatus::Ready
        };
        if !issues.is_empty() {
            status = PreviewStatus::Invalid;
        } else if source_path != target_path && target_path.exists() {
            issues.push("Target already exists on disk.".to_string());
            status = PreviewStatus::Conflict;
        }

        rows.push(PreviewRow {
            source_path: root_path_to_string(&source_path),
            source_name,
            target_path: root_path_to_string(&target_path),
            target_name,
            status,
            issues,
        });
    }

    mark_duplicate_targets(&mut rows);
    let summary = build_summary(&rows);
    Ok(PreviewResponse { rows, summary })
}

#[tauri::command]
fn apply(request: ApplyRequest, state: tauri::State<AppState>) -> Result<ApplyResponse, String> {
    let mut applied = 0usize;
    let mut skipped = 0usize;
    let mut failed = 0usize;
    let mut errors = Vec::new();
    let mut operations = Vec::new();

    for row in request.rows {
        if !row.is_ready_to_apply() {
            skipped += 1;
            continue;
        }

        let source_path = PathBuf::from(&row.source_path);
        let target_path = PathBuf::from(&row.target_path);

        if !source_path.exists() {
            failed += 1;
            errors.push(format!("Source missing: {}", row.source_path));
            continue;
        }
        if target_path.exists() {
            failed += 1;
            errors.push(format!("Target already exists: {}", row.target_path));
            continue;
        }

        match fs::rename(&source_path, &target_path) {
            Ok(_) => {
                applied += 1;
                operations.push(RenameOperation {
                    from: row.source_path,
                    to: row.target_path,
                });
            }
            Err(error) => {
                failed += 1;
                errors.push(format!(
                    "Rename failed for {}: {}",
                    source_path.to_string_lossy(),
                    error
                ));
            }
        }
    }

    let has_undo = !operations.is_empty();
    let mut guard = state
        .last_transaction
        .lock()
        .map_err(|_| "Failed to lock transaction state.".to_string())?;
    *guard = if has_undo {
        Some(RenameTransaction { operations })
    } else {
        None
    };

    Ok(ApplyResponse {
        applied,
        skipped,
        failed,
        has_undo,
        errors,
    })
}

#[tauri::command]
fn undo(state: tauri::State<AppState>) -> Result<UndoResponse, String> {
    let transaction = {
        let mut guard = state
            .last_transaction
            .lock()
            .map_err(|_| "Failed to lock transaction state.".to_string())?;
        guard.take()
    };

    let Some(transaction) = transaction else {
        return Ok(UndoResponse {
            had_transaction: false,
            reverted: 0,
            failed: 0,
            errors: Vec::new(),
        });
    };

    let mut reverted = 0usize;
    let mut failed = 0usize;
    let mut errors = Vec::new();

    for operation in transaction.operations.iter().rev() {
        let previous_target = PathBuf::from(&operation.to);
        let previous_source = PathBuf::from(&operation.from);

        if !previous_target.exists() {
            failed += 1;
            errors.push(format!("Cannot undo, target missing: {}", operation.to));
            continue;
        }
        if previous_source.exists() {
            failed += 1;
            errors.push(format!(
                "Cannot restore because source exists: {}",
                operation.from
            ));
            continue;
        }

        match fs::rename(&previous_target, &previous_source) {
            Ok(_) => reverted += 1,
            Err(error) => {
                failed += 1;
                errors.push(format!("Undo failed for {}: {}", operation.to, error));
            }
        }
    }

    Ok(UndoResponse {
        had_transaction: true,
        reverted,
        failed,
        errors,
    })
}

fn collect_entries(
    root: &Path,
    current_dir: &Path,
    recursive: bool,
    include_directories: bool,
    output: &mut Vec<ScannedEntry>,
) -> Result<(), String> {
    let mut entries = fs::read_dir(current_dir)
        .map_err(|error| {
            format!(
                "Failed to read directory {}: {}",
                current_dir.to_string_lossy(),
                error
            )
        })?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| {
            format!(
                "Failed to inspect entries in {}: {}",
                current_dir.to_string_lossy(),
                error
            )
        })?;
    entries.sort_by_key(|entry| entry.path());

    for entry in entries {
        let path = entry.path();
        let file_type = entry.file_type().map_err(|error| {
            format!(
                "Failed to read file type for {}: {}",
                path.to_string_lossy(),
                error
            )
        })?;

        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            if include_directories {
                output.push(build_scanned_entry(root, &path, true));
            }
            if recursive {
                collect_entries(root, &path, recursive, include_directories, output)?;
            }
            continue;
        }
        if file_type.is_file() {
            output.push(build_scanned_entry(root, &path, false));
        }
    }

    Ok(())
}

fn build_scanned_entry(root: &Path, path: &Path, is_dir: bool) -> ScannedEntry {
    let relative_path = path
        .strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .into_owned();
    let name = path
        .file_name()
        .map(|value| value.to_string_lossy().into_owned())
        .unwrap_or_default();

    ScannedEntry {
        path: root_path_to_string(path),
        relative_path,
        name,
        is_dir,
    }
}

fn build_target_name(
    source_path: &Path,
    source_name: &str,
    is_dir: bool,
    rules: &RenameRules,
    index: usize,
) -> String {
    let (base_name, extension) = if is_dir {
        (source_name.to_string(), String::new())
    } else {
        let extension = source_path
            .extension()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_default();
        let file_stem = source_path
            .file_stem()
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_else(|| source_name.to_string());
        (file_stem, extension)
    };

    let mut transformed = apply_base_rules(base_name, rules, index);
    if !is_dir && !extension.is_empty() {
        transformed.push('.');
        transformed.push_str(&extension);
    }
    transformed
}

fn apply_base_rules(input: String, rules: &RenameRules, index: usize) -> String {
    let mut output = input;

    if !rules.find.is_empty() {
        output = output.replace(&rules.find, &rules.replace);
    }
    if rules.trim_whitespace {
        output = output.split_whitespace().collect::<Vec<_>>().join(" ");
    }
    output = match rules.case_transform {
        CaseTransform::None => output,
        CaseTransform::Lower => output.to_lowercase(),
        CaseTransform::Upper => output.to_uppercase(),
        CaseTransform::Title => to_title_case(&output),
    };
    if rules.numbering.enabled {
        let number = rules.numbering.start + (index as i64 * rules.numbering.step);
        let formatted_number = if rules.numbering.padding > 0 {
            format!("{number:0width$}", width = rules.numbering.padding)
        } else {
            number.to_string()
        };
        if output.is_empty() {
            output = formatted_number;
        } else {
            output = format!("{output}{}{formatted_number}", rules.numbering.separator);
        }
    }

    format!("{}{}{}", rules.prefix, output, rules.suffix)
}

fn to_title_case(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut capitalize = true;

    for character in input.chars() {
        if character.is_alphanumeric() {
            if capitalize {
                for transformed in character.to_uppercase() {
                    result.push(transformed);
                }
                capitalize = false;
            } else {
                for transformed in character.to_lowercase() {
                    result.push(transformed);
                }
            }
        } else {
            capitalize = true;
            result.push(character);
        }
    }

    result
}

fn validate_target_name(name: &str) -> Vec<String> {
    let mut issues = Vec::new();

    if name.is_empty() {
        issues.push("Name cannot be empty.".to_string());
        return issues;
    }
    if name == "." || name == ".." {
        issues.push("Name cannot be '.' or '..'.".to_string());
    }
    if name.chars().any(|character| character.is_control()) {
        issues.push("Name contains control characters.".to_string());
    }
    if name.contains('/') || name.contains('\\') {
        issues.push("Name cannot contain path separators.".to_string());
    }
    if name.ends_with(' ') || name.ends_with('.') {
        issues.push("Name cannot end with a space or period.".to_string());
    }

    let invalid_characters = ['<', '>', ':', '"', '|', '?', '*'];
    if name
        .chars()
        .any(|character| invalid_characters.contains(&character))
    {
        issues.push("Name contains Windows-reserved characters.".to_string());
    }

    let stem = name.split('.').next().unwrap_or(name);
    let uppercase = stem.to_ascii_uppercase();
    if windows_reserved_names().contains(uppercase.as_str()) {
        issues.push("Name uses a Windows-reserved word.".to_string());
    }

    issues
}

fn windows_reserved_names() -> HashSet<&'static str> {
    HashSet::from([
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ])
}

fn mark_duplicate_targets(rows: &mut [PreviewRow]) {
    let mut by_target: HashMap<String, Vec<usize>> = HashMap::new();
    for (index, row) in rows.iter().enumerate() {
        by_target
            .entry(row.target_path.to_lowercase())
            .or_default()
            .push(index);
    }

    for indexes in by_target.values() {
        if indexes.len() < 2 {
            continue;
        }
        for index in indexes {
            let row = &mut rows[*index];
            if row.status != PreviewStatus::Invalid {
                row.status = PreviewStatus::Conflict;
            }
            if !row
                .issues
                .iter()
                .any(|issue| issue == "Duplicate target name in this batch.")
            {
                row.issues
                    .push("Duplicate target name in this batch.".to_string());
            }
        }
    }
}

fn build_summary(rows: &[PreviewRow]) -> PreviewSummary {
    let mut summary = PreviewSummary {
        total: rows.len(),
        ready: 0,
        unchanged: 0,
        conflicts: 0,
        invalid: 0,
    };

    for row in rows {
        match row.status {
            PreviewStatus::Ready => summary.ready += 1,
            PreviewStatus::Unchanged => summary.unchanged += 1,
            PreviewStatus::Conflict => summary.conflicts += 1,
            PreviewStatus::Invalid => summary.invalid += 1,
        }
    }

    summary
}

fn root_path_to_string(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![scan, preview, apply, undo])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_rules_and_keeps_file_extension() {
        let path = PathBuf::from("/tmp/IMG_001.JPG");
        let rules = RenameRules {
            find: "IMG_".to_string(),
            replace: "trip ".to_string(),
            prefix: "vac-".to_string(),
            suffix: String::new(),
            case_transform: CaseTransform::Lower,
            trim_whitespace: true,
            numbering: NumberingRule {
                enabled: true,
                start: 3,
                step: 1,
                padding: 3,
                separator: "-".to_string(),
            },
        };

        let target = build_target_name(&path, "IMG_001.JPG", false, &rules, 0);
        assert_eq!(target, "vac-trip 001-003.JPG");
    }

    #[test]
    fn marks_duplicate_target_names_as_conflicts() {
        let entry_one = ScannedEntry {
            path: "/tmp/a.txt".to_string(),
            relative_path: "a.txt".to_string(),
            name: "a.txt".to_string(),
            is_dir: false,
        };
        let entry_two = ScannedEntry {
            path: "/tmp/b.txt".to_string(),
            relative_path: "b.txt".to_string(),
            name: "b.txt".to_string(),
            is_dir: false,
        };
        let rules = RenameRules {
            find: "a".to_string(),
            replace: "b".to_string(),
            prefix: String::new(),
            suffix: String::new(),
            case_transform: CaseTransform::None,
            trim_whitespace: false,
            numbering: NumberingRule {
                enabled: false,
                ..NumberingRule::default()
            },
        };

        let response = preview(PreviewRequest {
            entries: vec![entry_one, entry_two],
            rules,
        })
        .expect("preview should work");

        assert_eq!(response.summary.conflicts, 2);
        assert!(response
            .rows
            .iter()
            .all(|row| row.status == PreviewStatus::Conflict));
    }

    #[test]
    fn validates_windows_reserved_names() {
        let issues = validate_target_name("con.txt");
        assert!(!issues.is_empty());
    }
}
