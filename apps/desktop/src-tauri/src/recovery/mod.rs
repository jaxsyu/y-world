use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::file_service::{
    fingerprint_file, FileFingerprint, FileSessionStore, RecoveryWriteAction, SaveResultDto,
};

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
            let meta: RecoverySnapshotMeta = serde_json::from_slice(&fs::read(meta_path)?)?;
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
            let meta: RecoverySnapshotMeta = serde_json::from_slice(&fs::read(&meta_path)?)?;
            if meta.file_id == file_id {
                fs::remove_dir_all(entry.path())?;
                removed += 1;
            }
        }
        Ok(removed)
    }
}

/// Save, then delete this file's snapshots, before releasing the save lock.
pub fn save_and_drop_snapshots(
    sessions: &FileSessionStore,
    recovery: &RecoveryStore,
    file_id: &str,
    bytes: Vec<u8>,
    edit_generation: u64,
) -> Result<SaveResultDto, String> {
    sessions
        .save_with(file_id, bytes, edit_generation, || {
            let _ = recovery.remove_snapshots_for_file(file_id);
        })
        .map_err(|e| e.to_string())
}

/// Admit a recovery write under the save lock.
///
/// A generation at or below the last successful save is discarded, even when
/// the bytes differ from the file (the PDF timer sends the bytes from open).
/// Bytes that match the baseline delete any snapshot for this file instead of
/// writing one, and retire that generation so an in-flight edit cannot put it back.
pub fn commit_recovery_snapshot(
    sessions: &FileSessionStore,
    recovery: &RecoveryStore,
    file_id: &str,
    bytes: &[u8],
    edit_generation: u64,
) -> Result<(), String> {
    let permit = sessions
        .begin_recovery_write(file_id, bytes, edit_generation)
        .map_err(|e| e.to_string())?;
    match permit.action() {
        RecoveryWriteAction::DropStale => Ok(()),
        RecoveryWriteAction::ClearBaseline => {
            recovery
                .remove_snapshots_for_file(file_id)
                .map_err(|e| e.to_string())?;
            permit
                .accept_baseline(file_id, edit_generation)
                .map_err(|e| e.to_string())
        }
        RecoveryWriteAction::Write { path } => {
            let path = path.clone();
            recovery
                .remove_snapshots_for_file(file_id)
                .map_err(|e| e.to_string())?;
            let meta = recovery
                .write_snapshot(file_id, &path, bytes, edit_generation)
                .map_err(|e| e.to_string())?;
            if sessions.path_for_session(file_id).is_err() {
                let _ = recovery.remove_snapshot(&meta.snapshot_id);
            }
            Ok(())
        }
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
    use std::sync::Arc;
    use std::thread;

    use super::*;
    use tempfile::TempDir;

    struct Fixture {
        sessions: FileSessionStore,
        recovery: RecoveryStore,
        file_id: String,
        _dir: TempDir,
    }

    fn fixture(name: &str, bytes: &[u8]) -> Fixture {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join(name);
        fs::write(&path, bytes).unwrap();
        let sessions = FileSessionStore::new(dir.path().join("backups"));
        let recovery = RecoveryStore::new(dir.path().join("recovery"));
        let file_id = sessions.open_path(path).unwrap().file_id;
        Fixture {
            sessions,
            recovery,
            file_id,
            _dir: dir,
        }
    }

    fn snapshot_bodies(recovery: &RecoveryStore) -> Vec<Vec<u8>> {
        recovery
            .list_snapshots()
            .unwrap()
            .into_iter()
            .map(|item| recovery.read_snapshot_content(&item.snapshot_id).unwrap())
            .collect()
    }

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
        store.write_snapshot("fid-b", &source, b"other", 1).unwrap();
        assert_eq!(store.remove_snapshots_for_file("fid-a").unwrap(), 2);
        let listed = store.list_snapshots().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].file_id, "fid-b");
    }

    #[test]
    fn in_flight_pdf_bytes_after_save_do_not_recreate_snapshot() {
        // The PDF timer sends the bytes from open, which are not the saved
        // annotation. A fingerprint check would accept them. The generation
        // captured before the save must be discarded once that save lands.
        let original = b"%PDF-1.4 original";
        let annotated = b"%PDF-1.4 annotated";
        let fx = fixture("note.pdf", original);
        let gen = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        let saved = save_and_drop_snapshots(
            &fx.sessions,
            &fx.recovery,
            &fx.file_id,
            annotated.to_vec(),
            gen,
        )
        .unwrap();
        assert!(saved.ok);
        assert!(fx.recovery.list_snapshots().unwrap().is_empty());

        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, original, gen).unwrap();
        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, annotated, gen).unwrap();
        assert!(fx.recovery.list_snapshots().unwrap().is_empty());
    }

    #[test]
    fn save_completing_while_snapshot_write_is_in_flight_leaves_no_directory() {
        let original = b"%PDF-1.4 original";
        let annotated = b"%PDF-1.4 annotated";
        for _ in 0..24 {
            let dir = TempDir::new().unwrap();
            let path = dir.path().join("note.pdf");
            fs::write(&path, original).unwrap();
            let sessions = Arc::new(FileSessionStore::new(dir.path().join("backups")));
            let recovery = Arc::new(RecoveryStore::new(dir.path().join("recovery")));
            let file_id = sessions.open_path(path).unwrap().file_id;
            let gen = sessions.bump_edit_generation(&file_id).unwrap();

            let sessions_save = Arc::clone(&sessions);
            let recovery_save = Arc::clone(&recovery);
            let id_save = file_id.clone();
            let saver = thread::spawn(move || {
                save_and_drop_snapshots(
                    &sessions_save,
                    &recovery_save,
                    &id_save,
                    annotated.to_vec(),
                    gen,
                )
                .unwrap();
            });

            let sessions_write = Arc::clone(&sessions);
            let recovery_write = Arc::clone(&recovery);
            let id_write = file_id.clone();
            let writer = thread::spawn(move || {
                commit_recovery_snapshot(
                    &sessions_write,
                    &recovery_write,
                    &id_write,
                    original,
                    gen,
                )
                .unwrap();
            });

            saver.join().unwrap();
            writer.join().unwrap();
            assert!(
                recovery.list_snapshots().unwrap().is_empty(),
                "in-flight snapshot write recreated a directory after save"
            );
        }
    }

    #[test]
    fn edit_after_save_can_write_a_new_snapshot() {
        let fx = fixture("doc.md", b"original");
        let gen = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        save_and_drop_snapshots(
            &fx.sessions,
            &fx.recovery,
            &fx.file_id,
            b"saved".to_vec(),
            gen,
        )
        .unwrap();
        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, b"saved", gen).unwrap();
        assert!(fx.recovery.list_snapshots().unwrap().is_empty());

        let next = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, b"edited", next).unwrap();
        assert_eq!(snapshot_bodies(&fx.recovery), vec![b"edited".to_vec()]);
    }

    #[test]
    fn bytes_matching_baseline_delete_existing_snapshot() {
        let original = b"original";
        let fx = fixture("doc.md", original);
        let gen = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, b"edited", gen).unwrap();
        assert_eq!(fx.recovery.list_snapshots().unwrap().len(), 1);

        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, original, gen).unwrap();
        assert!(fx.recovery.list_snapshots().unwrap().is_empty());

        // The undo retired this generation. A write that was already in
        // flight must not put the undone edit back.
        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, b"edited", gen).unwrap();
        assert!(fx.recovery.list_snapshots().unwrap().is_empty());

        let next = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        commit_recovery_snapshot(
            &fx.sessions,
            &fx.recovery,
            &fx.file_id,
            b"edited again",
            next,
        )
        .unwrap();
        assert_eq!(
            snapshot_bodies(&fx.recovery),
            vec![b"edited again".to_vec()]
        );
    }

    #[test]
    fn stale_generation_does_not_delete_a_newer_snapshot() {
        let fx = fixture("doc.md", b"original");
        let gen = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        save_and_drop_snapshots(
            &fx.sessions,
            &fx.recovery,
            &fx.file_id,
            b"saved".to_vec(),
            gen,
        )
        .unwrap();
        let next = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, b"newer", next).unwrap();
        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, b"original", gen)
            .unwrap();
        assert_eq!(snapshot_bodies(&fx.recovery), vec![b"newer".to_vec()]);
    }

    #[test]
    fn failed_save_does_not_drop_snapshot() {
        let fx = fixture("doc.md", b"original");
        let gen = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        commit_recovery_snapshot(&fx.sessions, &fx.recovery, &fx.file_id, b"edited", gen).unwrap();
        let path = fx.sessions.path_for_session(&fx.file_id).unwrap();
        fs::write(&path, b"tampered").unwrap();
        let result = save_and_drop_snapshots(
            &fx.sessions,
            &fx.recovery,
            &fx.file_id,
            b"ours".to_vec(),
            gen,
        )
        .unwrap();
        assert!(!result.ok);
        assert_eq!(snapshot_bodies(&fx.recovery), vec![b"edited".to_vec()]);
    }

    #[test]
    fn missing_session_rejects_snapshot_write() {
        let fx = fixture("doc.md", b"original");
        let error = commit_recovery_snapshot(&fx.sessions, &fx.recovery, "missing", b"edited", 1);
        assert!(error.is_err());
        assert!(fx.recovery.list_snapshots().unwrap().is_empty());
    }

    #[test]
    fn adopt_disk_baseline_allows_a_later_snapshot() {
        let fx = fixture("doc.md", b"original");
        let gen = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        save_and_drop_snapshots(
            &fx.sessions,
            &fx.recovery,
            &fx.file_id,
            b"saved".to_vec(),
            gen,
        )
        .unwrap();
        fx.sessions.adopt_disk_baseline(&fx.file_id).unwrap();
        let next = fx.sessions.bump_edit_generation(&fx.file_id).unwrap();
        commit_recovery_snapshot(
            &fx.sessions,
            &fx.recovery,
            &fx.file_id,
            b"after adopt",
            next,
        )
        .unwrap();
        assert_eq!(snapshot_bodies(&fx.recovery), vec![b"after adopt".to_vec()]);
    }
}
