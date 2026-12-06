use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::file_service::{fingerprint_file, FileFingerprint};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverySnapshotMeta {
    pub snapshot_id: String,
    pub file_id: String,
    pub source_path_hint: String,
    pub source_path: String,
    pub created_at_unix: i64,
    pub source_fingerprint: FileFingerprint,
    pub edit_generation: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum RecoveryConflictKind {
    SourceChanged,
    SourceMissing,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryListing {
    pub snapshot_id: String,
    pub file_id: String,
    pub source_path_hint: String,
    pub source_path: String,
    pub conflict: Option<RecoveryConflictKind>,
}

pub struct RecoveryStore {
    root: PathBuf,
}

impl RecoveryStore {
    pub fn new(root: PathBuf) -> Self {
        let _ = fs::create_dir_all(&root);
        Self { root }
    }

    fn snapshot_dir(&self, snapshot_id: &str) -> PathBuf {
        self.root.join(snapshot_id)
    }

    pub fn write_snapshot(
        &self,
        file_id: &str,
        source_path: &Path,
        bytes: &[u8],
        edit_generation: u64,
    ) -> std::io::Result<RecoverySnapshotMeta> {
        let snapshot_id = uuid::Uuid::new_v4().to_string();
        let dir = self.snapshot_dir(&snapshot_id);
        fs::create_dir_all(&dir)?;
        fs::write(dir.join("content.bin"), bytes)?;
        let source_fingerprint = fingerprint_file(source_path)?;
        let hint = source_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("document")
            .to_string();
        let meta = RecoverySnapshotMeta {
            snapshot_id: snapshot_id.clone(),
            file_id: file_id.to_string(),
            source_path_hint: hint,
            source_path: source_path.to_string_lossy().into_owned(),
            created_at_unix: chrono::Utc::now().timestamp(),
            source_fingerprint,
            edit_generation,
        };
        let meta_json = serde_json::to_vec_pretty(&meta)?;
        fs::write(dir.join("meta.json"), meta_json)?;
        Ok(meta)
    }

    pub fn list_snapshots(&self) -> std::io::Result<Vec<RecoveryListing>> {
        let mut out = Vec::new();
        if !self.root.exists() {
            return Ok(out);
        }
        for entry in fs::read_dir(&self.root)? {
            let entry = entry?;
            if !entry.file_type()?.is_dir() {
                continue;
            }
            let meta_path = entry.path().join("meta.json");
            if !meta_path.exists() {
                continue;
            }
            let meta: RecoverySnapshotMeta =
                serde_json::from_slice(&fs::read(meta_path)?)?;
            let conflict = resolve_conflict(&meta);
            out.push(RecoveryListing {
                snapshot_id: meta.snapshot_id,
                file_id: meta.file_id,
                source_path_hint: meta.source_path_hint,
                source_path: meta.source_path,
                conflict,
            });
        }
        Ok(out)
    }

    pub fn read_snapshot_content(&self, snapshot_id: &str) -> std::io::Result<Vec<u8>> {
        fs::read(self.snapshot_dir(snapshot_id).join("content.bin"))
    }

    pub fn remove_snapshot(&self, snapshot_id: &str) -> std::io::Result<()> {
        fs::remove_dir_all(self.snapshot_dir(snapshot_id))
    }

    /// Drop every recovery snapshot for a session after a successful save to disk.
    pub fn remove_snapshots_for_file(&self, file_id: &str) -> std::io::Result<u32> {
        let mut removed = 0u32;
        if !self.root.exists() {
            return Ok(removed);
        }
        for entry in fs::read_dir(&self.root)? {
            let entry = entry?;
            if !entry.file_type()?.is_dir() {
                continue;
            }
            let meta_path = entry.path().join("meta.json");
            if !meta_path.exists() {
                continue;
            }
            let meta: RecoverySnapshotMeta =
                serde_json::from_slice(&fs::read(&meta_path)?)?;
            if meta.file_id == file_id {
                fs::remove_dir_all(entry.path())?;
                removed += 1;
            }
        }
        Ok(removed)
    }
}

fn resolve_conflict(meta: &RecoverySnapshotMeta) -> Option<RecoveryConflictKind> {
    compare_source_fingerprint(Path::new(&meta.source_path), &meta.source_fingerprint)
}

pub fn compare_source_fingerprint(
    source_path: &Path,
    baseline: &FileFingerprint,
) -> Option<RecoveryConflictKind> {
    if !source_path.exists() {
        return Some(RecoveryConflictKind::SourceMissing);
    }
    let current = fingerprint_file(source_path).ok()?;
    if current.sha256 != baseline.sha256 {
        return Some(RecoveryConflictKind::SourceChanged);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn compare_source_detects_change() {
        let dir = TempDir::new().unwrap();
        let source = dir.path().join("doc.md");
        fs::write(&source, b"a").unwrap();
        let baseline = fingerprint_file(&source).unwrap();
        fs::write(&source, b"b").unwrap();
        assert_eq!(
            compare_source_fingerprint(&source, &baseline),
            Some(RecoveryConflictKind::SourceChanged)
        );
    }

    #[test]
    fn roundtrip_snapshot() {
        let dir = TempDir::new().unwrap();
        let source = dir.path().join("doc.md");
        fs::write(&source, b"content").unwrap();
        let store = RecoveryStore::new(dir.path().join("recovery"));
        let meta = store
            .write_snapshot("fid", &source, b"snapshot body", 1)
            .unwrap();
        let listed = store.list_snapshots().unwrap();
        assert_eq!(listed.len(), 1);
        let bytes = store.read_snapshot_content(&meta.snapshot_id).unwrap();
        assert_eq!(bytes, b"snapshot body");
        store.remove_snapshot(&meta.snapshot_id).unwrap();
        assert!(store.list_snapshots().unwrap().is_empty());
    }

    #[test]
    fn remove_snapshots_for_file_clears_all_for_session() {
        let dir = TempDir::new().unwrap();
        let source = dir.path().join("doc.md");
        fs::write(&source, b"v1").unwrap();
        let store = RecoveryStore::new(dir.path().join("recovery"));
        store
            .write_snapshot("fid-a", &source, b"snap-a", 1)
            .unwrap();
        store
            .write_snapshot("fid-a", &source, b"snap-b", 2)
            .unwrap();
        store
            .write_snapshot("fid-b", &source, b"other", 1)
            .unwrap();
        assert_eq!(store.remove_snapshots_for_file("fid-a").unwrap(), 2);
        let listed = store.list_snapshots().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].file_id, "fid-b");
    }
}