//! Only the main window may claim or acknowledge a transfer. All transitions
//! take the shell lock before the session lock, never across a window call.
use super::{create_main, owns_preview, shell, shell_log, ShellInner, HANDOFF_TIMEOUT};
use crate::{commands::AppState, file_service::FileSessionStore};
use tauri::{
    async_runtime::{channel, Receiver, Sender},
    AppHandle, Emitter, Manager,
};

pub(super) struct Wait {
    pub label: String,
    preview: String,
    editor: String,
    claimed: bool,
    reply: Sender<bool>,
}

impl ShellInner {
    fn reserve(
        &mut self,
        sessions: &FileSessionStore,
        label: &str,
        preview: &str,
    ) -> Result<(String, Receiver<bool>), &'static str> {
        if !owns_preview(&self.slots, label, preview) {
            return Err("not allowed");
        }
        let editor = sessions
            .reserve_editor(preview)
            .map_err(|_| "not allowed")?;
        let (reply, result) = channel(1);
        self.handoffs.push_back(Wait {
            label: label.into(),
            preview: preview.into(),
            editor: editor.clone(),
            claimed: false,
            reply,
        });
        Ok((editor, result))
    }

    pub(super) fn claim(&mut self, caller: &str) -> Option<String> {
        let wait = self.handoffs.front_mut()?;
        if caller != "main" || wait.claimed {
            return None;
        }
        wait.claimed = true;
        Some(wait.editor.clone())
    }

    fn settle(
        &mut self,
        sessions: &FileSessionStore,
        editor: &str,
        success: bool,
    ) -> Option<(Wait, bool)> {
        let index = self.handoffs.iter().position(|w| w.editor == editor)?;
        if success && !self.handoffs[index].claimed {
            return None;
        }
        let wait = self.handoffs.remove(index)?;
        let commit = success && owns_preview(&self.slots, &wait.label, &wait.preview);
        let applied = sessions
            .finish_editor(&wait.preview, editor, commit)
            .is_ok()
            && commit;
        if applied {
            self.slots.remove(&wait.label);
            self.book.forget(&wait.label);
        }
        Some((wait, applied))
    }
}

pub(super) fn begin(
    app: &AppHandle,
    label: &str,
    preview: &str,
) -> Result<(String, Receiver<bool>), &'static str> {
    let state = shell(app);
    let sessions = app.state::<AppState>();
    let (id, result) = state
        .inner
        .lock()
        .unwrap()
        .reserve(&sessions.sessions, label, preview)?;
    if create_main(app, "handoff").is_err() {
        finish(app, &id, false);
        return Err("main unavailable");
    }
    // This event is just a wakeup. Startup also drains the queue after subscribing.
    let _ = app.emit_to("main", "editor-handoff", ());
    let app = app.clone();
    let editor = id.clone();
    std::thread::spawn(move || {
        std::thread::sleep(HANDOFF_TIMEOUT);
        if finish(&app, &id, false).is_some() {
            shell_log("handoff_timeout");
        }
    });
    Ok((editor, result))
}

pub(super) fn finish(app: &AppHandle, editor: &str, success: bool) -> Option<bool> {
    let state = shell(app);
    let sessions = app.state::<AppState>();
    let (wait, applied) =
        state
            .inner
            .lock()
            .unwrap()
            .settle(&sessions.sessions, editor, success)?;
    if applied {
        state.assets.lock().unwrap().revoke_window(&wait.label);
        if let Some(window) = app.get_webview_window(&wait.label) {
            if window.destroy().is_err() {
                let _ = window.close();
            }
        }
        shell_log("handoff_closed_preview");
    } else {
        if wait.claimed {
            let _ = app.emit_to("main", "editor-handoff-cancelled", editor);
        }
        shell_log("handoff_cancelled");
    }
    let _ = wait.reply.try_send(applied);
    Some(applied)
}

pub(super) fn cancel_window(app: &AppHandle, label: &str) {
    let ids: Vec<_> = shell(app)
        .inner
        .lock()
        .unwrap()
        .handoffs
        .iter()
        .filter(|w| label == "main" || w.label == label)
        .map(|w| w.editor.clone())
        .collect();
    for id in ids {
        finish(app, &id, false);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shell::HandshakeSlot;
    use tempfile::TempDir;

    fn setup() -> (TempDir, ShellInner, FileSessionStore) {
        let dir = TempDir::new().unwrap();
        let sessions = FileSessionStore::new(dir.path().join("backups"));
        (dir, ShellInner::default(), sessions)
    }

    fn preview(
        dir: &TempDir,
        inner: &mut ShellInner,
        sessions: &FileSessionStore,
        label: &str,
    ) -> String {
        let path = dir.path().join(format!("{label}.md"));
        std::fs::write(&path, b"hello").unwrap();
        let id = sessions.open_preview(path).unwrap().file_id;
        let mut slot = HandshakeSlot {
            ready: true,
            file_id: Some(id.clone()),
            ..Default::default()
        };
        slot.deliver().unwrap();
        inner.slots.insert(label.to_owned(), slot);
        id
    }

    #[test]
    fn only_claimed_current_transfer_can_replace_the_read_only_owner() {
        let (dir, mut inner, sessions) = setup();
        let id = preview(&dir, &mut inner, &sessions, "pv1");
        let path = sessions.path_for_session(&id).unwrap();
        let (edit, _) = inner.reserve(&sessions, "pv1", &id).unwrap();
        assert!(inner.reserve(&sessions, "pv1", &id).is_err());
        assert!(inner.claim("pv1").is_none());
        assert!(inner.settle(&sessions, &edit, true).is_none());
        assert_eq!(inner.claim("main").unwrap(), edit);
        assert!(inner.claim("main").is_none());
        assert_eq!(sessions.find_id_for_path(&path).unwrap(), id);
        assert!(sessions.is_read_only(&id).unwrap());
        assert!(sessions.is_read_only(&edit).unwrap());
        assert_eq!(sessions.read_bytes(&edit).unwrap(), b"hello");
        assert_eq!(sessions.peek_meta(&edit).unwrap().file_id, edit);
        assert!(inner.settle(&sessions, &edit, true).unwrap().1);
        assert!(!sessions.is_read_only(&edit).unwrap());
        assert!(sessions.read_bytes(&id).is_err());
        assert_eq!(sessions.find_id_for_path(&path).unwrap(), edit);
        assert!(inner.settle(&sessions, &edit, false).is_none());
        assert!(sessions.reserve_editor(&edit).is_err());
        assert!(!inner.slots.contains_key("pv1"));
    }

    #[test]
    fn failure_and_timeout_preserve_preview_and_late_ack_cannot_commit_retry() {
        let (dir, mut inner, sessions) = setup();
        let id = preview(&dir, &mut inner, &sessions, "pv1");
        for claimed in [false, true] {
            let (old, _) = inner.reserve(&sessions, "pv1", &id).unwrap();
            if claimed {
                inner.claim("main").unwrap();
            }
            assert!(!inner.settle(&sessions, &old, false).unwrap().1);
            assert!(sessions.is_read_only(&id).unwrap());
            assert_eq!(sessions.read_bytes(&id).unwrap(), b"hello");
            assert!(sessions.peek_meta(&old).is_err());
            let (retry, _) = inner.reserve(&sessions, "pv1", &id).unwrap();
            assert_ne!(old, retry);
            assert_eq!(inner.claim("main").unwrap(), retry);
            assert!(inner.settle(&sessions, &old, true).is_none());
            assert!(sessions.finish_editor(&id, &old, true).is_err());
            assert!(sessions.is_read_only(&retry).unwrap());
            inner.settle(&sessions, &retry, false).unwrap();
        }
    }

    #[test]
    fn windows_queue_separately_and_destroyed_source_cannot_complete() {
        let (dir, mut inner, sessions) = setup();
        let a = preview(&dir, &mut inner, &sessions, "pv1");
        let b = preview(&dir, &mut inner, &sessions, "pv2");
        assert!(inner.reserve(&sessions, "pv1", &b).is_err());
        assert!(inner.reserve(&sessions, "pv2", &a).is_err());
        let (first, _) = inner.reserve(&sessions, "pv1", &a).unwrap();
        let (second, _) = inner.reserve(&sessions, "pv2", &b).unwrap();
        assert_eq!(inner.claim("main").unwrap(), first);
        assert!(inner.claim("main").is_none());
        inner.slots.remove("pv1");
        assert!(!inner.settle(&sessions, &first, true).unwrap().1);
        assert!(sessions.read_bytes(&first).is_err());
        assert_eq!(inner.claim("main").unwrap(), second);
        sessions.read_bytes(&second).unwrap();
        assert!(inner.settle(&sessions, &second, true).unwrap().1);
        assert!(sessions.is_read_only(&a).unwrap());
        assert!(!sessions.is_read_only(&second).unwrap());
    }
}
