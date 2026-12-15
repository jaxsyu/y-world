//! Poll only while a Markdown page is alive. No paths, timer handles or file
//! contents are kept in the window slot. Confirm before retiring image grants.
use super::{document, external_apps::verify_owner, shell, Result, DENIED};
use crate::file_service::DocumentFormat;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant, SystemTime};
use tauri::{Manager, WebviewWindow};

const UNAVAILABLE: &str = "unavailable";
const RECHECK: Duration = Duration::from_secs(15);

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RefreshAction {
    Check,
    Confirm,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum RefreshResult {
    Unchanged,
    Content { revision: String, text: String },
    Confirmed,
    Retry,
}

#[derive(Clone, PartialEq, Eq)]
struct Stamp {
    len: u64,
    modified: SystemTime,
    #[cfg(unix)]
    identity: (u64, u64, i64, i64),
}

fn stamp(path: &Path) -> Result<Stamp> {
    #[cfg(unix)]
    use std::os::unix::fs::MetadataExt;
    let meta = fs::metadata(path).map_err(|_| UNAVAILABLE)?;
    if !meta.is_file() || DocumentFormat::from_path(path) != DocumentFormat::Markdown {
        return Err(DENIED);
    }
    Ok(Stamp {
        len: meta.len(),
        modified: meta.modified().map_err(|_| UNAVAILABLE)?,
        #[cfg(unix)]
        identity: (meta.dev(), meta.ino(), meta.ctime(), meta.ctime_nsec()),
    })
}

#[derive(Clone, Default)]
pub(in crate::shell) struct Watch {
    seen: Option<(Stamp, Instant)>,
    revision: Option<String>,
}

impl Watch {
    pub(super) fn accepts_image(&self, revision: Option<&str>) -> bool {
        self.revision.as_deref() == revision
    }

    fn inspect(
        &mut self,
        path: &Path,
        action: RefreshAction,
        revision: Option<&str>,
    ) -> Result<RefreshResult> {
        let before = stamp(path)?;
        match action {
            RefreshAction::Check if revision.is_some() => {
                if revision == self.revision.as_deref()
                    && self
                        .seen
                        .as_ref()
                        .is_some_and(|(old, at)| *old == before && at.elapsed() < RECHECK)
                {
                    return Ok(RefreshResult::Unchanged);
                }
                // A writer may truncate and refill the same file, or replace it.
                if self.seen.as_ref().is_none_or(|(old, _)| *old != before) {
                    std::thread::sleep(Duration::from_millis(150));
                    if stamp(path)? != before {
                        return Ok(RefreshResult::Retry);
                    }
                }
            }
            RefreshAction::Confirm if revision.is_none() => return Err(DENIED),
            _ => {}
        }
        let bytes = fs::read(path).map_err(|_| UNAVAILABLE)?;
        if bytes.len() as u64 != before.len || stamp(path)? != before {
            return Ok(RefreshResult::Retry);
        }
        let digest = format!("{:x}", Sha256::digest(&bytes));
        let same = Some(digest.as_str()) == revision;
        let result = match action {
            RefreshAction::Confirm if !same => return Ok(RefreshResult::Retry),
            RefreshAction::Confirm => RefreshResult::Confirmed,
            RefreshAction::Check if same && revision == self.revision.as_deref() => {
                RefreshResult::Unchanged
            }
            RefreshAction::Check => {
                let mut text = String::from_utf8(bytes).map_err(|_| "encoding")?;
                if text.starts_with('\u{feff}') {
                    text.remove(0);
                }
                let content = RefreshResult::Content {
                    revision: digest.clone(),
                    text,
                };
                // The first load has no old view. Later changes stay provisional
                // until the WebView has prepared a replacement successfully.
                if revision.is_some() {
                    return Ok(content);
                }
                content
            }
        };
        self.seen = Some((before, Instant::now()));
        self.revision = Some(digest);
        Ok(result)
    }
}

pub(super) fn run(
    window: &WebviewWindow,
    id: &str,
    action: RefreshAction,
    revision: Option<&str>,
) -> Result<RefreshResult> {
    let doc = document(window, id)?;
    let real = doc.canonicalize().map_err(|_| UNAVAILABLE)?;
    if DocumentFormat::from_path(&doc) != DocumentFormat::Markdown {
        return Err(DENIED);
    }
    let state = shell(window.app_handle());
    let label = window.label();
    let mut watch = {
        let inner = state.inner.lock().unwrap();
        verify_owner(&inner, label, id, &real)?;
        inner.slots[label].refresh.clone()
    };
    let original = watch.revision.clone();
    let result = watch.inspect(&real, action, revision)?;
    if doc.canonicalize().map_err(|_| UNAVAILABLE)? != real {
        return Err(DENIED);
    }
    let mut inner = state.inner.lock().unwrap();
    verify_owner(&inner, label, id, &real)?;
    let slot = inner.slots.get_mut(label).ok_or(DENIED)?;
    if slot.refresh.revision != original {
        return Ok(RefreshResult::Retry);
    }
    if result == RefreshResult::Confirmed {
        state.assets.lock().unwrap().revoke_window(label);
    }
    slot.refresh = watch;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use RefreshAction::{Check, Confirm};
    use RefreshResult::{Confirmed, Content, Retry, Unchanged};

    #[test]
    fn version_recheck_coalesces_replacements_and_expires_old_images() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("临时 文件.md");
        let mut watch = Watch::default();
        fs::write(&path, "\u{feff}旧版").unwrap();
        let Content {
            revision: old,
            text,
        } = watch.inspect(&path, Check, None).unwrap()
        else {
            panic!()
        };
        assert_eq!(text, "旧版");
        assert_eq!(watch.inspect(&path, Check, Some(&old)), Ok(Unchanged));
        let next = dir.path().join("next");
        fs::write(&next, "second").unwrap();
        fs::rename(&next, &path).unwrap();
        let Content {
            revision: middle, ..
        } = watch.inspect(&path, Check, Some(&old)).unwrap()
        else {
            panic!()
        };
        fs::write(&path, "latest").unwrap();
        assert_eq!(watch.inspect(&path, Confirm, Some(&middle)), Ok(Retry));
        assert!(watch.accepts_image(Some(&old)));
        let Content { revision, text } = watch.inspect(&path, Check, Some(&old)).unwrap() else {
            panic!()
        };
        assert_eq!(text, "latest");
        assert_eq!(
            watch.inspect(&path, Confirm, Some(&revision)),
            Ok(Confirmed)
        );
        assert!(!watch.accepts_image(Some(&old)));
        assert!(watch.accepts_image(Some(&revision)));
    }

    #[test]
    fn missing_moved_or_invalid_preserves_the_confirmed_generation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.markdown");
        let moved = dir.path().join("moved.markdown");
        let mut watch = Watch::default();
        fs::write(&path, "first").unwrap();
        let Content { revision, .. } = watch.inspect(&path, Check, None).unwrap() else {
            panic!()
        };
        fs::rename(&path, &moved).unwrap();
        assert_eq!(
            watch.inspect(&path, Check, Some(&revision)),
            Err(UNAVAILABLE)
        );
        fs::write(&path, [0xff]).unwrap();
        assert_eq!(
            watch.inspect(&path, Check, Some(&revision)),
            Err("encoding")
        );
        assert!(watch.accepts_image(Some(&revision)));
        fs::rename(&moved, &path).unwrap();
        assert_eq!(watch.inspect(&path, Check, Some(&revision)), Ok(Unchanged));
        assert!(watch.inspect(&path, Confirm, None).is_err());
        let pdf = dir.path().join("c.pdf");
        fs::write(&pdf, "test").unwrap();
        assert!(watch.inspect(&pdf, Check, None).is_err());
    }
}
