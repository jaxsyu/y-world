use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

const MAX_RECENTS: usize = 20;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentEntryDto {
    pub path: String,
    pub display_name: String,
    pub opened_at_unix: i64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct RecentsFile {
    entries: Vec<RecentEntryDto>,
}

#[cfg(target_os = "macos")]
pub(crate) enum RecentChange<'a> {
    Opened(&'a Path),
    Forgotten(&'a Path),
}

pub struct RecentsStore {
    #[cfg(target_os = "macos")]
    pub(crate) on_change: std::sync::OnceLock<fn(RecentChange<'_>)>,
    path: PathBuf,
    access: Mutex<()>,
}

impl RecentsStore {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&app_data_dir);
        Self {
            path: app_data_dir.join("recents.json"),
            access: Mutex::new(()),
            #[cfg(target_os = "macos")]
            on_change: Default::default(),
        }
    }

    pub fn list(&self) -> Result<Vec<RecentEntryDto>, std::io::Error> {
        let _access = self.access.lock().unwrap();
        self.read_entries()
    }

    fn read_entries(&self) -> Result<Vec<RecentEntryDto>, std::io::Error> {
        let file = match fs::read_to_string(&self.path) {
            Ok(s) => s,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Ok(vec![]);
            }
            Err(e) => return Err(e),
        };
        let parsed: RecentsFile = serde_json::from_str(&file).unwrap_or_default();
        let mut entries = parsed.entries;
        entries.retain(|e| Path::new(&e.path).is_file());
        Ok(entries)
    }

    pub fn add(&self, file_path: &Path) -> Result<(), std::io::Error> {
        if !file_path.is_file() {
            return Ok(());
        }
        let canonical = file_path
            .canonicalize()
            .unwrap_or_else(|_| file_path.to_path_buf());
        let path_str = canonical.to_string_lossy().into_owned();
        let display_name = canonical
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("document")
            .to_string();
        let now = chrono::Utc::now().timestamp();

        let _access = self.access.lock().unwrap();
        let mut entries = self.read_entries()?;
        entries.retain(|e| e.path != path_str);
        entries.insert(
            0,
            RecentEntryDto {
                path: path_str,
                display_name,
                opened_at_unix: now,
            },
        );
        entries.truncate(MAX_RECENTS);

        let file = RecentsFile { entries };
        self.write_entries(&file)?;
        #[cfg(target_os = "macos")]
        if let Some(notify) = self.on_change.get() {
            notify(RecentChange::Opened(&canonical));
        }
        Ok(())
    }

    /// Remove one normalized path from the list. Does not touch the file on disk.
    pub fn forget(&self, file_path: &Path) -> Result<(), std::io::Error> {
        let canonical = file_path
            .canonicalize()
            .unwrap_or_else(|_| file_path.to_path_buf());
        let path_str = canonical.to_string_lossy().into_owned();
        let raw = file_path.to_string_lossy().into_owned();
        let _access = self.access.lock().unwrap();
        let mut entries = self.read_entries()?;
        entries.retain(|entry| entry.path != path_str && entry.path != raw);
        self.write_entries(&RecentsFile { entries })?;
        #[cfg(target_os = "macos")]
        if let Some(notify) = self.on_change.get() {
            notify(RecentChange::Forgotten(&canonical));
        }
        Ok(())
    }

    fn write_entries(&self, file: &RecentsFile) -> Result<(), std::io::Error> {
        let json = serde_json::to_vec_pretty(file)?;
        fs::write(&self.path, json)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[cfg(target_os = "macos")]
    #[test]
    fn only_successful_recent_changes_are_published() {
        static EVENTS: Mutex<Vec<(bool, PathBuf)>> = Mutex::new(Vec::new());
        let dir = TempDir::new().unwrap();
        let store = RecentsStore::new(dir.path().join("data"));
        store
            .on_change
            .set(|change| {
                let event = match change {
                    RecentChange::Opened(path) => (true, path.to_owned()),
                    RecentChange::Forgotten(path) => (false, path.to_owned()),
                };
                EVENTS.lock().unwrap().push(event);
            })
            .unwrap();
        let doc = dir.path().join("测试 #1.md");
        store.add(&doc).unwrap();
        fs::write(&doc, b"# hello").unwrap();
        store.add(&doc).unwrap();
        store.forget(&doc).unwrap();
        let canonical = doc.canonicalize().unwrap();
        fs::remove_file(&store.path).unwrap();
        fs::create_dir(&store.path).unwrap();
        assert!(store.add(&doc).is_err());
        assert!(store.forget(&doc).is_err());
        assert_eq!(
            *EVENTS.lock().unwrap(),
            vec![(true, canonical.clone()), (false, canonical)]
        );
    }

    #[test]
    fn recents_roundtrip_and_dedup() {
        let dir = TempDir::new().unwrap();
        let doc = dir.path().join("a.md");
        fs::write(&doc, b"# hi").unwrap();
        let store = RecentsStore::new(dir.path().join("data"));
        store.add(&doc).unwrap();
        store.add(&doc).unwrap();
        let list = store.list().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].display_name, "a.md");
    }

    #[test]
    fn forget_removes_list_entry_and_keeps_file() {
        let dir = TempDir::new().unwrap();
        let keep = dir.path().join("keep.md");
        let removed = dir.path().join("drop.md");
        fs::write(&keep, b"keep").unwrap();
        fs::write(&removed, b"drop").unwrap();
        let store = RecentsStore::new(dir.path().join("data"));
        store.add(&keep).unwrap();
        store.add(&removed).unwrap();
        store.forget(&removed).unwrap();
        let list = store.list().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].display_name, "keep.md");
        assert_eq!(fs::read(&removed).unwrap(), b"drop");
    }
}
