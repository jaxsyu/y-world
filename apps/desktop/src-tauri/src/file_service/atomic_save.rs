use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use super::fingerprint::FileFingerprint;
use super::session::SaveErrorKind;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AtomicSaveResult {
    pub fingerprint: FileFingerprint,
}

pub fn backup_original(path: &Path, backups_dir: &Path) -> io::Result<PathBuf> {
    fs::create_dir_all(backups_dir)?;
    let stem = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("document");
    let backup_name = format!("{stem}.backup");
    let dest = backups_dir.join(backup_name);
    fs::copy(path, &dest)?;
    Ok(dest)
}

pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<AtomicSaveResult> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "path has no parent"))?;
    fs::create_dir_all(parent)?;

    let tmp_name = format!(
        ".yworld-save-{}-{}.tmp",
        std::process::id(),
        uuid::Uuid::new_v4()
    );
    let tmp_path = parent.join(tmp_name);

    {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }

    fs::rename(&tmp_path, path).or_else(|_| {
        if path.exists() {
            fs::remove_file(path)?;
        }
        fs::rename(&tmp_path, path)
    })?;

    let fingerprint = super::fingerprint::fingerprint_bytes(bytes);
    let _on_disk = super::fingerprint::fingerprint_file(path)?;
    debug_assert_eq!(fingerprint.sha256, _on_disk.sha256);
    Ok(AtomicSaveResult { fingerprint })
}

pub fn check_conflict(path: &Path, baseline: &FileFingerprint) -> Result<(), SaveErrorKind> {
    if !path.exists() {
        return Ok(());
    }
    let matches = super::fingerprint::fingerprints_match_on_disk(path, baseline)
        .map_err(|_| SaveErrorKind::Io)?;
    if !matches {
        return Err(SaveErrorKind::Conflict);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn atomic_write_replaces_file() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("doc.md");
        fs::write(&path, b"before").unwrap();
        atomic_write(&path, b"after").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"after");
    }
}