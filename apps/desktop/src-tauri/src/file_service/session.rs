use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use super::atomic_save::{atomic_write, backup_original, check_conflict};
use super::fingerprint::{fingerprint_bytes, fingerprint_file, FileFingerprint};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DocumentFormat {
    Markdown,
    Docx,
    Pdf,
    Unknown,
}

impl DocumentFormat {
    pub fn from_path(path: &std::path::Path) -> Self {
        match path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref()
        {
            Some("md" | "markdown") => Self::Markdown,
            Some("docx") => Self::Docx,
            Some("pdf") => Self::Pdf,
            _ => Self::Unknown,
        }
    }
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFileDto {
    pub file_id: String,
    pub display_name: String,
    /// Last path component of the parent directory. Display only.
    pub parent_name: String,
    pub format: DocumentFormat,
    pub size_bytes: u64,
    pub fingerprint: FileFingerprint,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResultDto {
    pub ok: bool,
    pub fingerprint: Option<FileFingerprint>,
    pub error: Option<SaveErrorKind>,
    pub still_dirty: bool,
}

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SaveErrorKind {
    Conflict,
    Io,
    EditGenerationMismatch,
}

#[derive(Error, Debug)]
pub enum SessionError {
    #[error("file not found in session")]
    NotFound,
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

fn parent_display_name(path: &std::path::Path) -> String {
    path.parent()
        .and_then(|parent| parent.file_name())
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

// An editor alias owns exactly one version, even if the file is replaced
// between fetching metadata, loading the engine and acknowledging the tab.
struct PendingEditor {
    id: String,
    markdown: Option<Arc<MarkdownVersion>>,
    read_markdown: bool,
}

struct MarkdownVersion {
    bytes: Vec<u8>,
    fingerprint: FileFingerprint,
}

struct FileSession {
    path: PathBuf,
    display_name: String,
    parent_name: String,
    format: DocumentFormat,
    last_known_fingerprint: FileFingerprint,
    edit_generation: u64,
    save_generation: u64,
    /// Edit generation retired by the last successful save, or by a later
    /// snapshot whose bytes already matched that baseline. A recovery write
    /// at or below this floor is stale. Zero means "the bytes we opened".
    last_saved_edit_generation: u64,
    backup_created: bool,
    read_only: bool,
    // A loading editor can read through this alias. The path still has one owner.
    pending_editor: Option<PendingEditor>,
    preview_target: Option<PathBuf>,
}

fn readable<'a>(
    sessions: &'a HashMap<String, FileSession>,
    id: &str,
) -> Result<&'a FileSession, SessionError> {
    sessions
        .get(id)
        .or_else(|| {
            sessions
                .values()
                .find(|s| s.pending_editor.as_ref().is_some_and(|p| p.id == id))
        })
        .ok_or(SessionError::NotFound)
}

pub struct FileSessionStore {
    sessions: Mutex<HashMap<String, FileSession>>,
    backups_dir: PathBuf,
    save_lock: Mutex<()>,
}

pub enum RecoveryWriteAction {
    /// Request generation is at or below the last retired generation.
    DropStale,
    /// Bytes match the session baseline. Delete any snapshot; do not write.
    ClearBaseline,
    Write {
        path: PathBuf,
    },
}

/// Holds the save lock until dropped.
pub struct RecoveryWritePermit<'a> {
    sessions: &'a FileSessionStore,
    _guard: std::sync::MutexGuard<'a, ()>,
    action: RecoveryWriteAction,
}

impl RecoveryWritePermit<'_> {
    pub fn action(&self) -> &RecoveryWriteAction {
        &self.action
    }

    /// Record that this generation's bytes are the on-disk baseline, so an
    /// in-flight write of the same generation cannot recreate the snapshot.
    pub fn accept_baseline(&self, file_id: &str, edit_generation: u64) -> Result<(), SessionError> {
        self.sessions
            .note_baseline_generation(file_id, edit_generation)
    }
}

impl FileSessionStore {
    pub fn new(backups_dir: PathBuf) -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            backups_dir,
            save_lock: Mutex::new(()),
        }
    }

    fn canonical_key(path: &std::path::Path) -> String {
        path.canonicalize()
            .unwrap_or_else(|_| path.to_path_buf())
            .to_string_lossy()
            .into_owned()
    }

    pub fn open_path(&self, path: PathBuf) -> Result<OpenedFileDto, SessionError> {
        self.open_path_mode(path, false)
    }

    /// Preview sessions cannot be saved. An existing session for the path is reused as-is.
    pub fn open_preview(&self, path: PathBuf) -> Result<OpenedFileDto, SessionError> {
        self.open_path_mode(path, true)
    }

    pub(crate) fn reserve_editor(&self, preview: &str) -> Result<String, SessionError> {
        let mut sessions = self.sessions.lock().unwrap();
        let session = sessions
            .get_mut(preview)
            .filter(|s| s.read_only && s.pending_editor.is_none())
            .ok_or(SessionError::NotFound)?;
        let id = Uuid::new_v4().to_string();
        session.pending_editor = Some(PendingEditor {
            id: id.clone(),
            markdown: None,
            read_markdown: false,
        });
        Ok(id)
    }

    pub(crate) fn finish_editor(
        &self,
        preview: &str,
        editor: &str,
        commit: bool,
    ) -> Result<(), SessionError> {
        let mut sessions = self.sessions.lock().unwrap();
        let session = sessions
            .get_mut(preview)
            .filter(|s| s.read_only && s.pending_editor.as_ref().is_some_and(|p| p.id == editor))
            .ok_or(SessionError::NotFound)?;
        let pending = session.pending_editor.take().unwrap();
        if commit {
            if session.format == DocumentFormat::Markdown {
                let version = pending
                    .markdown
                    .filter(|_| pending.read_markdown)
                    .ok_or(SessionError::NotFound)?;
                session.last_known_fingerprint = version.fingerprint.clone();
            }
            session.preview_target = None;
            // Rekey and enable writes under the same lock. The preview id expires here.
            let mut session = sessions.remove(preview).unwrap();
            session.read_only = false;
            sessions.insert(editor.to_string(), session);
        }
        Ok(())
    }

    pub fn is_read_only(&self, file_id: &str) -> Result<bool, SessionError> {
        let sessions = self.sessions.lock().unwrap();
        let session = readable(&sessions, file_id)?;
        Ok(session.read_only)
    }

    fn open_path_mode(
        &self,
        path: PathBuf,
        read_only: bool,
    ) -> Result<OpenedFileDto, SessionError> {
        let key = Self::canonical_key(&path);
        {
            let sessions = self.sessions.lock().unwrap();
            for (file_id, session) in sessions.iter() {
                if Self::canonical_key(&session.path) == key {
                    return Ok(OpenedFileDto {
                        file_id: file_id.clone(),
                        display_name: session.display_name.clone(),
                        parent_name: session.parent_name.clone(),
                        format: session.format,
                        size_bytes: session.last_known_fingerprint.size_bytes,
                        fingerprint: session.last_known_fingerprint.clone(),
                    });
                }
            }
        }

        let fingerprint = fingerprint_file(&path)?;
        let display_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("document")
            .to_string();
        let format = DocumentFormat::from_path(&path);
        let parent_name = parent_display_name(&path);
        let file_id = Uuid::new_v4().to_string();
        let dto = OpenedFileDto {
            file_id: file_id.clone(),
            display_name: display_name.clone(),
            parent_name: parent_name.clone(),
            format,
            size_bytes: fingerprint.size_bytes,
            fingerprint: fingerprint.clone(),
        };
        self.sessions.lock().unwrap().insert(
            file_id,
            FileSession {
                path,
                display_name,
                parent_name,
                format,
                last_known_fingerprint: fingerprint,
                edit_generation: 0,
                save_generation: 0,
                last_saved_edit_generation: 0,
                backup_created: false,
                read_only,
                pending_editor: None,
                preview_target: read_only.then(|| PathBuf::from(key)),
            },
        );
        Ok(dto)
    }

    // Never hold the session lock over I/O. A cancelled alias cannot populate
    // a later transfer, and simultaneous readers use the first published copy.
    fn pending_markdown(&self, id: &str) -> Result<Option<Arc<MarkdownVersion>>, SessionError> {
        let (path, target) = {
            let sessions = self.sessions.lock().unwrap();
            if sessions.contains_key(id) {
                return Ok(None);
            }
            let session = readable(&sessions, id)?;
            if session.format != DocumentFormat::Markdown {
                return Ok(None);
            }
            if let Some(version) = &session.pending_editor.as_ref().unwrap().markdown {
                return Ok(Some(version.clone()));
            }
            (
                session.path.clone(),
                session
                    .preview_target
                    .clone()
                    .ok_or(SessionError::NotFound)?,
            )
        };
        if path.canonicalize()? != target
            || DocumentFormat::from_path(&target) != DocumentFormat::Markdown
            || !target.is_file()
        {
            return Err(SessionError::NotFound);
        }
        let bytes = std::fs::read(&target)?;
        let fingerprint = fingerprint_bytes(&bytes);
        if std::str::from_utf8(&bytes).is_err()
            || fingerprint_file(&target)?.sha256 != fingerprint.sha256
            || path.canonicalize()? != target
        {
            return Err(SessionError::NotFound);
        }
        let mut sessions = self.sessions.lock().unwrap();
        let pending = sessions
            .values_mut()
            .filter_map(|s| s.pending_editor.as_mut())
            .find(|p| p.id == id)
            .ok_or(SessionError::NotFound)?;
        let version = pending
            .markdown
            .get_or_insert_with(|| Arc::new(MarkdownVersion { bytes, fingerprint }));
        Ok(Some(version.clone()))
    }

    pub fn read_bytes(&self, file_id: &str) -> Result<Vec<u8>, SessionError> {
        if let Some(version) = self.pending_markdown(file_id)? {
            let bytes = version.bytes.clone();
            let mut sessions = self.sessions.lock().unwrap();
            let pending = sessions
                .values_mut()
                .filter_map(|s| s.pending_editor.as_mut())
                .find(|p| p.id == file_id)
                .ok_or(SessionError::NotFound)?;
            pending.read_markdown = true;
            return Ok(bytes);
        }
        // Slow reads must not hold the session lock needed to cancel a transfer.
        let path = self.path_for_session(file_id)?;
        Ok(std::fs::read(path)?)
    }

    pub fn peek_meta(&self, file_id: &str) -> Result<OpenedFileDto, SessionError> {
        let version = self.pending_markdown(file_id)?;
        let sessions = self.sessions.lock().unwrap();
        let session = readable(&sessions, file_id)?;
        let fingerprint = version
            .as_ref()
            .map_or(&session.last_known_fingerprint, |v| &v.fingerprint);
        Ok(OpenedFileDto {
            file_id: file_id.to_string(),
            display_name: session.display_name.clone(),
            parent_name: session.parent_name.clone(),
            format: session.format,
            size_bytes: fingerprint.size_bytes,
            fingerprint: fingerprint.clone(),
        })
    }

    #[cfg(test)]
    pub fn save(
        &self,
        file_id: &str,
        bytes: Vec<u8>,
        client_edit_generation: u64,
    ) -> Result<SaveResultDto, SessionError> {
        self.save_with(file_id, bytes, client_edit_generation, || {})
    }

    /// `on_success` runs before the save lock is released, so snapshot
    /// deletion cannot race a recovery write that is still deciding.
    pub fn save_with<F>(
        &self,
        file_id: &str,
        bytes: Vec<u8>,
        client_edit_generation: u64,
        on_success: F,
    ) -> Result<SaveResultDto, SessionError>
    where
        F: FnOnce(),
    {
        let _guard = self.save_lock.lock().unwrap();
        let result = self.save_locked(file_id, bytes, client_edit_generation)?;
        if result.ok {
            on_success();
        }
        Ok(result)
    }

    fn save_locked(
        &self,
        file_id: &str,
        bytes: Vec<u8>,
        client_edit_generation: u64,
    ) -> Result<SaveResultDto, SessionError> {
        let mut sessions = self.sessions.lock().unwrap();
        let session = sessions.get_mut(file_id).ok_or(SessionError::NotFound)?;

        if client_edit_generation != session.edit_generation {
            return Ok(SaveResultDto {
                ok: false,
                fingerprint: None,
                error: Some(SaveErrorKind::EditGenerationMismatch),
                still_dirty: true,
            });
        }

        if let Err(e) = check_conflict(&session.path, &session.last_known_fingerprint) {
            return Ok(SaveResultDto {
                ok: false,
                fingerprint: Some(session.last_known_fingerprint.clone()),
                error: Some(e),
                still_dirty: true,
            });
        }

        let needs_backup = matches!(session.format, DocumentFormat::Docx | DocumentFormat::Pdf)
            && !session.backup_created
            && session.path.exists();

        if needs_backup {
            let _ = backup_original(&session.path, &self.backups_dir);
            session.backup_created = true;
        }

        let save_generation = session.save_generation;
        match atomic_write(&session.path, &bytes) {
            Ok(result) => {
                session.last_known_fingerprint = result.fingerprint.clone();
                session.save_generation = save_generation + 1;
                session.last_saved_edit_generation = client_edit_generation;
                let still_dirty = client_edit_generation != session.edit_generation;
                Ok(SaveResultDto {
                    ok: true,
                    fingerprint: Some(result.fingerprint),
                    error: None,
                    still_dirty,
                })
            }
            Err(_) => Ok(SaveResultDto {
                ok: false,
                fingerprint: None,
                error: Some(SaveErrorKind::Io),
                still_dirty: true,
            }),
        }
    }

    pub fn bump_edit_generation(&self, file_id: &str) -> Result<u64, SessionError> {
        let mut sessions = self.sessions.lock().unwrap();
        let session = sessions.get_mut(file_id).ok_or(SessionError::NotFound)?;
        session.edit_generation += 1;
        Ok(session.edit_generation)
    }

    pub fn find_id_for_path(&self, path: &std::path::Path) -> Option<String> {
        let key = Self::canonical_key(path);
        let sessions = self.sessions.lock().unwrap();
        sessions.iter().find_map(|(file_id, session)| {
            if Self::canonical_key(&session.path) == key {
                Some(file_id.clone())
            } else {
                None
            }
        })
    }

    /// Point the session baseline at the bytes currently on disk. Does not write.
    pub fn adopt_disk_baseline(&self, file_id: &str) -> Result<(), SessionError> {
        let mut sessions = self.sessions.lock().unwrap();
        let session = sessions.get_mut(file_id).ok_or(SessionError::NotFound)?;
        let fingerprint = fingerprint_file(&session.path)?;
        session.last_known_fingerprint = fingerprint;
        session.edit_generation = 0;
        session.save_generation = 0;
        session.last_saved_edit_generation = 0;
        Ok(())
    }

    /// Decide a recovery write while holding the same lock as `save`.
    /// The permit must stay alive until the snapshot directory is written
    /// or removed; dropping it releases the lock.
    pub fn begin_recovery_write<'a>(
        &'a self,
        file_id: &str,
        bytes: &[u8],
        edit_generation: u64,
    ) -> Result<RecoveryWritePermit<'a>, SessionError> {
        let guard = self.save_lock.lock().unwrap();
        let sessions = self.sessions.lock().unwrap();
        let session = sessions.get(file_id).ok_or(SessionError::NotFound)?;
        let action = if edit_generation <= session.last_saved_edit_generation {
            RecoveryWriteAction::DropStale
        } else {
            let incoming = fingerprint_bytes(bytes);
            let baseline = &session.last_known_fingerprint;
            if incoming.sha256 == baseline.sha256 && incoming.size_bytes == baseline.size_bytes {
                RecoveryWriteAction::ClearBaseline
            } else {
                RecoveryWriteAction::Write {
                    path: session.path.clone(),
                }
            }
        };
        Ok(RecoveryWritePermit {
            sessions: self,
            _guard: guard,
            action,
        })
    }

    fn note_baseline_generation(
        &self,
        file_id: &str,
        edit_generation: u64,
    ) -> Result<(), SessionError> {
        let mut sessions = self.sessions.lock().unwrap();
        let Some(session) = sessions.get_mut(file_id) else {
            return Ok(());
        };
        if edit_generation > session.last_saved_edit_generation {
            session.last_saved_edit_generation = edit_generation;
        }
        Ok(())
    }

    pub fn path_for_session(&self, file_id: &str) -> Result<PathBuf, SessionError> {
        let sessions = self.sessions.lock().unwrap();
        let session = readable(&sessions, file_id)?;
        Ok(session.path.clone())
    }

    pub fn close_session(&self, file_id: &str) -> Result<(), SessionError> {
        let mut sessions = self.sessions.lock().unwrap();
        if sessions.remove(file_id).is_some() {
            Ok(())
        } else {
            Err(SessionError::NotFound)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn refreshed_handoff_uses_loaded_bytes_then_protects_later_external_edits() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("交接.md");
        let store = FileSessionStore::new(dir.path().join("backups"));
        std::fs::write(&file, b"first").unwrap();
        let id = store.open_preview(file.clone()).unwrap().file_id;
        std::fs::write(&file, b"second").unwrap();
        let editor = store.reserve_editor(&id).unwrap();
        let meta = store.peek_meta(&editor).unwrap();
        assert_eq!(meta.fingerprint, fingerprint_bytes(b"second"));
        assert_eq!(store.read_bytes(&editor).unwrap(), b"second");
        store.finish_editor(&id, &editor, true).unwrap();
        assert!(store.save(&editor, b"mine".to_vec(), 0).unwrap().ok);
        std::fs::write(&file, b"external").unwrap();
        let result = store.save(&editor, b"late".to_vec(), 0).unwrap();
        assert!(matches!(result.error, Some(SaveErrorKind::Conflict)));
        assert_eq!(std::fs::read(file).unwrap(), b"external");
    }

    #[test]
    fn cancelled_alias_and_changes_during_loading_cannot_adopt_newer_bytes() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("test.markdown");
        let store = FileSessionStore::new(dir.path().join("backups"));
        std::fs::write(&file, b"before").unwrap();
        let preview = store.open_preview(file.clone()).unwrap();
        let id = &preview.file_id;
        let old = store.reserve_editor(id).unwrap();
        std::fs::write(&file, b"changed").unwrap();
        store.read_bytes(&old).unwrap();
        store.finish_editor(id, &old, false).unwrap();
        assert_eq!(
            store.peek_meta(id).unwrap().fingerprint,
            preview.fingerprint
        );
        let editor = store.reserve_editor(id).unwrap();
        store.peek_meta(&editor).unwrap();
        std::fs::write(&file, b"newer").unwrap();
        assert_eq!(store.read_bytes(&editor).unwrap(), b"changed");
        assert!(store.read_bytes(&old).is_err());
        store.finish_editor(id, &editor, true).unwrap();
        let r = store.save(&editor, b"mine".to_vec(), 0).unwrap();
        assert!(matches!(r.error, Some(SaveErrorKind::Conflict)));
        assert_eq!(std::fs::read(file).unwrap(), b"newer");
    }

    #[test]
    fn unreadable_handoff_never_becomes_writable() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("test.md");
        let store = FileSessionStore::new(dir.path().join("backups"));
        std::fs::write(&file, b"initial").unwrap();
        let id = store.open_preview(file.clone()).unwrap().file_id;
        let metadata_only = store.reserve_editor(&id).unwrap();
        store.peek_meta(&metadata_only).unwrap();
        assert!(store.finish_editor(&id, &metadata_only, true).is_err());
        let editor = store.reserve_editor(&id).unwrap();
        std::fs::write(&file, [0xff]).unwrap();
        assert!(store.peek_meta(&editor).is_err());
        assert!(store.finish_editor(&id, &editor, true).is_err());
        assert!(store.is_read_only(&id).unwrap());
        assert!(store.read_bytes(&editor).is_err());
    }

    #[test]
    fn save_updates_fingerprint() {
        let dir = TempDir::new().unwrap();
        let file_path = dir.path().join("test.md");
        std::fs::write(&file_path, b"original").unwrap();
        let store = FileSessionStore::new(dir.path().join("backups"));
        let opened = store.open_path(file_path.clone()).unwrap();
        let result = store.save(&opened.file_id, b"updated".to_vec(), 0).unwrap();
        assert!(result.ok);
        assert_eq!(std::fs::read(&file_path).unwrap(), b"updated");
    }

    #[test]
    fn conflict_when_external_change() {
        let dir = TempDir::new().unwrap();
        let file_path = dir.path().join("test.md");
        std::fs::write(&file_path, b"original").unwrap();
        let store = FileSessionStore::new(dir.path().join("backups"));
        let opened = store.open_path(file_path.clone()).unwrap();
        std::fs::write(&file_path, b"tampered").unwrap();
        let result = store
            .save(&opened.file_id, b"our edit".to_vec(), 0)
            .unwrap();
        assert!(!result.ok);
        assert_eq!(result.error, Some(SaveErrorKind::Conflict));
    }

    #[test]
    fn doc_extension_is_unknown() {
        assert_eq!(
            DocumentFormat::from_path(std::path::Path::new("old.doc")),
            DocumentFormat::Unknown
        );
        assert_eq!(
            DocumentFormat::from_path(std::path::Path::new("notes.md")),
            DocumentFormat::Markdown
        );
    }

    #[test]
    fn parent_name_is_display_only() {
        let dir = TempDir::new().unwrap();
        let folder = dir.path().join("Work");
        std::fs::create_dir(&folder).unwrap();
        let file_path = folder.join("a.md");
        std::fs::write(&file_path, b"hi").unwrap();
        let store = FileSessionStore::new(dir.path().join("backups"));
        let opened = store.open_path(file_path).unwrap();
        assert_eq!(opened.parent_name, "Work");
    }

    #[test]
    fn adopt_disk_baseline_then_save_uses_new_fingerprint() {
        let dir = TempDir::new().unwrap();
        let file_path = dir.path().join("test.md");
        std::fs::write(&file_path, b"original").unwrap();
        let store = FileSessionStore::new(dir.path().join("backups"));
        let opened = store.open_path(file_path.clone()).unwrap();
        std::fs::write(&file_path, b"tampered").unwrap();
        store.adopt_disk_baseline(&opened.file_id).unwrap();
        let result = store.save(&opened.file_id, b"ours".to_vec(), 0).unwrap();
        assert!(result.ok);
        assert_eq!(std::fs::read(&file_path).unwrap(), b"ours");
    }
}
