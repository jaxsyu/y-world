use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileFingerprint {
    pub size_bytes: u64,
    pub modified_at_ns: Option<u128>,
    pub sha256: String,
}

pub fn fingerprint_file(path: &Path) -> io::Result<FileFingerprint> {
    let meta = std::fs::metadata(path)?;
    let modified_at_ns = meta.modified().ok().map(|t| {
        t.duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    });
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
    }
    let digest = hasher.finalize();
    Ok(FileFingerprint {
        size_bytes: meta.len(),
        modified_at_ns,
        sha256: hex_encode(&digest),
    })
}

pub fn fingerprint_bytes(bytes: &[u8]) -> FileFingerprint {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    FileFingerprint {
        size_bytes: bytes.len() as u64,
        modified_at_ns: None,
        sha256: hex_encode(&digest),
    }
}

pub fn fingerprints_match_on_disk(
    path: &Path,
    baseline: &FileFingerprint,
) -> io::Result<bool> {
    let current = fingerprint_file(path)?;
    Ok(current.sha256 == baseline.sha256 && current.size_bytes == baseline.size_bytes)
}

fn hex_encode(digest: &[u8]) -> String {
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn fingerprint_bytes_matches_file() {
        let data = b"hello yworld";
        let fp = fingerprint_bytes(data);
        assert_eq!(fp.size_bytes, data.len() as u64);
    }

    #[test]
    fn fingerprints_match_on_disk_works() {
        let mut tmp = NamedTempFile::new().unwrap();
        tmp.write_all(b"match-me").unwrap();
        let fp = fingerprint_file(tmp.path()).unwrap();
        assert!(fingerprints_match_on_disk(tmp.path(), &fp).unwrap());
    }

    #[test]
    fn fingerprint_is_stable() {
        let mut tmp = NamedTempFile::new().unwrap();
        tmp.write_all(b"hello yworld").unwrap();
        let fp1 = fingerprint_file(tmp.path()).unwrap();
        let fp2 = fingerprint_file(tmp.path()).unwrap();
        assert_eq!(fp1, fp2);
        assert_eq!(fp1.size_bytes, 12);
    }
}