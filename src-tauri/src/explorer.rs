use crate::services::notes::{default_store, recycle_path, AppError};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExplorerEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

fn explorer_error(code: &str, message: impl Into<String>) -> AppError {
    AppError::new(code, message.into())
}

fn configured_root() -> Result<PathBuf, AppError> {
    let store = default_store()?;
    let config = store.load_config()?;
    let raw = config.explorer_root_path.trim();
    if raw.is_empty() {
        return Err(explorer_error(
            "explorerRootNotSet",
            "尚未选择资源管理器目录",
        ));
    }
    canonical_root(Path::new(raw))
}

fn canonical_root(root: &Path) -> Result<PathBuf, AppError> {
    let canonical = fs::canonicalize(root).map_err(|error| {
        explorer_error(
            "explorerRootInvalid",
            format!("资源管理器目录不可用：{error}"),
        )
    })?;
    if !canonical.is_dir() {
        return Err(explorer_error(
            "explorerRootInvalid",
            "资源管理器路径不是文件夹",
        ));
    }
    Ok(canonical)
}

fn ensure_inside_root(root: &Path, path: &Path) -> Result<(), AppError> {
    if !path.starts_with(root) {
        return Err(explorer_error(
            "explorerOutsideRoot",
            "路径不在资源管理器目录内",
        ));
    }
    Ok(())
}

fn resolve_existing_in_root(root: &Path, raw_path: &str) -> Result<PathBuf, AppError> {
    let canonical = fs::canonicalize(raw_path)
        .map_err(|error| explorer_error("explorerNotFound", format!("路径不存在：{error}")))?;
    ensure_inside_root(root, &canonical)?;
    Ok(canonical)
}

fn validate_name(raw_name: &str) -> Result<String, AppError> {
    let name = raw_name.trim();
    if name.is_empty() {
        return Err(explorer_error("explorerNameEmpty", "名称不能为空"));
    }
    if name == "." || name == ".." {
        return Err(explorer_error("explorerNameInvalid", "名称无效"));
    }
    if name.ends_with('.') || name.ends_with(' ') {
        return Err(explorer_error(
            "explorerNameInvalid",
            "名称不能以空格或点结尾",
        ));
    }
    if name.chars().any(|ch| {
        ch.is_control() || matches!(ch, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*')
    }) {
        return Err(explorer_error(
            "explorerNameInvalid",
            "名称不能包含路径分隔符或非法字符",
        ));
    }
    Ok(name.to_string())
}

fn display_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    #[cfg(target_os = "windows")]
    {
        if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        if let Some(rest) = raw.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
    }
    raw.to_string()
}

fn entry_for(path: &Path, is_dir: bool) -> ExplorerEntry {
    ExplorerEntry {
        name: path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| display_path(path)),
        path: display_path(path),
        is_dir,
    }
}

fn list_dir_in_root(root: &Path, path: Option<&str>) -> Result<Vec<ExplorerEntry>, AppError> {
    let dir = match path.map(str::trim).filter(|value| !value.is_empty()) {
        Some(raw) => resolve_existing_in_root(root, raw)?,
        None => root.to_path_buf(),
    };
    if !dir.is_dir() {
        return Err(explorer_error("explorerNotDir", "目标不是文件夹，无法展开"));
    }

    let mut entries = Vec::new();
    let read_dir = fs::read_dir(&dir)
        .map_err(|error| explorer_error("explorerReadFailed", format!("读取目录失败：{error}")))?;
    for entry in read_dir.flatten() {
        let file_type = match entry.file_type() {
            Ok(file_type) => file_type,
            Err(_) => continue,
        };
        // 跳过符号链接，避免通过链接访问资源管理器目录之外的内容
        if file_type.is_symlink() {
            continue;
        }
        let entry_path = entry.path();
        entries.push(entry_for(&entry_path, file_type.is_dir()));
    }
    entries.sort_by(|left, right| {
        right
            .is_dir
            .cmp(&left.is_dir)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
    Ok(entries)
}

fn create_file_in_root(root: &Path, parent: &str, name: &str) -> Result<ExplorerEntry, AppError> {
    let parent_dir = resolve_existing_in_root(root, parent)?;
    if !parent_dir.is_dir() {
        return Err(explorer_error("explorerNotDir", "父路径不是文件夹"));
    }
    let name = validate_name(name)?;
    let target = parent_dir.join(&name);
    if target.exists() {
        return Err(explorer_error(
            "explorerAlreadyExists",
            format!("「{name}」已存在"),
        ));
    }
    fs::write(&target, b"")
        .map_err(|error| explorer_error("explorerWriteFailed", format!("创建文件失败：{error}")))?;
    Ok(entry_for(&target, false))
}

fn create_dir_in_root(root: &Path, parent: &str, name: &str) -> Result<ExplorerEntry, AppError> {
    let parent_dir = resolve_existing_in_root(root, parent)?;
    if !parent_dir.is_dir() {
        return Err(explorer_error("explorerNotDir", "父路径不是文件夹"));
    }
    let name = validate_name(name)?;
    let target = parent_dir.join(&name);
    if target.exists() {
        return Err(explorer_error(
            "explorerAlreadyExists",
            format!("「{name}」已存在"),
        ));
    }
    fs::create_dir(&target).map_err(|error| {
        explorer_error("explorerWriteFailed", format!("创建文件夹失败：{error}"))
    })?;
    Ok(entry_for(&target, true))
}

fn rename_in_root(root: &Path, path: &str, new_name: &str) -> Result<ExplorerEntry, AppError> {
    let source = resolve_existing_in_root(root, path)?;
    if source == root {
        return Err(explorer_error(
            "explorerRootImmutable",
            "不能重命名资源管理器根目录",
        ));
    }
    let new_name = validate_name(new_name)?;
    let parent = source
        .parent()
        .ok_or_else(|| explorer_error("explorerNameInvalid", "无法获取父目录"))?;
    let target = parent.join(&new_name);
    if target == source {
        return Ok(entry_for(&source, source.is_dir()));
    }
    if target.exists() {
        // Windows 大小写不敏感文件系统上，仅修改大小写的重命名会让 target.exists() 为真，
        // 但目标其实还是同一个文件，应允许重命名。
        let same_entry = fs::canonicalize(&target).ok().as_deref() == Some(source.as_path());
        if !same_entry {
            return Err(explorer_error(
                "explorerAlreadyExists",
                format!("「{new_name}」已存在"),
            ));
        }
    }
    fs::rename(&source, &target)
        .map_err(|error| explorer_error("explorerRenameFailed", format!("重命名失败：{error}")))?;
    Ok(entry_for(&target, target.is_dir()))
}

fn delete_in_root(root: &Path, path: &str) -> Result<(), AppError> {
    let source = resolve_existing_in_root(root, path)?;
    if source == root {
        return Err(explorer_error(
            "explorerRootImmutable",
            "不能删除资源管理器根目录",
        ));
    }
    recycle_path(&source)
}

fn move_in_root(
    root: &Path,
    source_path: &str,
    target_dir_path: &str,
) -> Result<ExplorerEntry, AppError> {
    let source = resolve_existing_in_root(root, source_path)?;
    if source == root {
        return Err(explorer_error(
            "explorerRootImmutable",
            "不能移动资源管理器根目录",
        ));
    }
    let target_dir = resolve_existing_in_root(root, target_dir_path)?;
    if !target_dir.is_dir() {
        return Err(explorer_error("explorerNotDir", "目标不是文件夹"));
    }
    if source.is_dir() && target_dir.starts_with(&source) {
        return Err(explorer_error(
            "explorerMoveIntoSelf",
            "不能把文件夹移动到它自己或子目录中",
        ));
    }
    let Some(file_name) = source.file_name() else {
        return Err(explorer_error("explorerNameInvalid", "无法获取名称"));
    };
    let target = target_dir.join(file_name);
    if target == source {
        return Ok(entry_for(&source, source.is_dir()));
    }
    if target.exists() {
        return Err(explorer_error(
            "explorerAlreadyExists",
            format!("目标位置已存在「{}」", file_name.to_string_lossy()),
        ));
    }
    fs::rename(&source, &target)
        .map_err(|error| explorer_error("explorerMoveFailed", format!("移动失败：{error}")))?;
    Ok(entry_for(&target, target.is_dir()))
}

fn with_root<T>(f: impl FnOnce(&Path) -> Result<T, AppError>) -> Result<T, AppError> {
    let root = configured_root()?;
    f(&root)
}

#[tauri::command]
pub fn explorer_list_dir(path: Option<String>) -> Result<Vec<ExplorerEntry>, AppError> {
    with_root(|root| list_dir_in_root(root, path.as_deref()))
}

#[tauri::command]
pub fn explorer_create_file(parent: String, name: String) -> Result<ExplorerEntry, AppError> {
    with_root(|root| create_file_in_root(root, &parent, &name))
}

#[tauri::command]
pub fn explorer_create_dir(parent: String, name: String) -> Result<ExplorerEntry, AppError> {
    with_root(|root| create_dir_in_root(root, &parent, &name))
}

#[tauri::command]
pub fn explorer_rename(path: String, new_name: String) -> Result<ExplorerEntry, AppError> {
    with_root(|root| rename_in_root(root, &path, &new_name))
}

#[tauri::command]
pub fn explorer_delete(path: String) -> Result<(), AppError> {
    with_root(|root| delete_in_root(root, &path))
}

#[tauri::command]
pub fn explorer_move(source: String, target_dir: String) -> Result<ExplorerEntry, AppError> {
    with_root(|root| move_in_root(root, &source, &target_dir))
}

#[tauri::command]
pub fn explorer_open_path(app: AppHandle, path: String) -> Result<(), AppError> {
    let target = with_root(|root| resolve_existing_in_root(root, &path))?;
    app.opener()
        .open_path(target.to_string_lossy().to_string(), None::<&str>)
        .map_err(|error| explorer_error("explorerOpenFailed", format!("打开文件失败：{error}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir()
            .join("floral-notepaper-explorer-tests")
            .join(format!("{name}-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).expect("create temp root");
        fs::canonicalize(root).expect("canonicalize temp root")
    }

    #[test]
    fn lists_directories_first_then_files_sorted() {
        let root = temp_root("list");
        fs::create_dir(root.join("zeta")).unwrap();
        fs::write(root.join("b.md"), "").unwrap();
        fs::write(root.join("A.txt"), "").unwrap();

        let entries = list_dir_in_root(&root, None).expect("list root");
        let names: Vec<_> = entries.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, vec!["zeta", "A.txt", "b.md"]);
        assert!(entries[0].is_dir);
        assert!(!entries[1].is_dir);
    }

    #[test]
    fn creates_renames_and_moves_entries() {
        let root = temp_root("mutate");
        let dir = create_dir_in_root(&root, root.to_string_lossy().as_ref(), "notes").unwrap();
        let file = create_file_in_root(&root, &dir.path, "a.md").unwrap();
        assert_eq!(file.name, "a.md");
        assert!(Path::new(&file.path).exists());

        let renamed = rename_in_root(&root, &file.path, "b.md").unwrap();
        assert_eq!(renamed.name, "b.md");
        assert!(!Path::new(&file.path).exists());

        let moved = move_in_root(&root, &renamed.path, root.to_string_lossy().as_ref()).unwrap();
        assert_eq!(moved.name, "b.md");
        assert!(Path::new(&moved.path).exists());
        assert!(!Path::new(&renamed.path).exists());
    }

    #[test]
    fn rejects_invalid_names_and_paths_outside_root() {
        let root = temp_root("security");
        assert_eq!(
            validate_name("../escape").unwrap_err().code,
            "explorerNameInvalid"
        );
        assert_eq!(validate_name("   ").unwrap_err().code, "explorerNameEmpty");

        let outside = temp_root("outside");
        let outside_file = outside.join("secret.txt");
        fs::write(&outside_file, "secret").unwrap();
        assert_eq!(
            resolve_existing_in_root(&root, outside_file.to_string_lossy().as_ref())
                .unwrap_err()
                .code,
            "explorerOutsideRoot"
        );
    }

    #[test]
    fn refuses_moving_directory_into_its_own_child() {
        let root = temp_root("self-move");
        let parent = create_dir_in_root(&root, root.to_string_lossy().as_ref(), "parent").unwrap();
        let child = create_dir_in_root(&root, &parent.path, "child").unwrap();
        assert_eq!(
            move_in_root(&root, &parent.path, &child.path)
                .unwrap_err()
                .code,
            "explorerMoveIntoSelf"
        );
    }
}
