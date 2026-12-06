use std::fs;
use std::path::{Path, PathBuf};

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

pub struct RecentsStore {
    path: PathBuf,
}

impl RecentsStore {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&app_data_dir);
        Self {
            path: app_data_dir.join("recents.json"),
        }
    }

    pub fn list(&self) -> Result<Vec<RecentEntryDto>, std::io::Error> {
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

        let mut entries = self.list().unwrap_or_default();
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
        let json = serde_json::to_vec_pretty(&file)?;
        fs::write(&self.path, json)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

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
}