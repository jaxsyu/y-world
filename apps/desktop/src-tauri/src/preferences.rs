//! System-open preferences. Rust reads this file before any frontend starts.

use std::fs;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use crate::file_service::DocumentFormat;
use crate::open_route::{OpenMode, TypePreference};

pub const PREFERENCES_VERSION: u32 = 2;
const FILE_NAME: &str = "open-preferences.json";

#[derive(Serialize)]
struct FileBody<'a> {
    version: u32,
    #[serde(flatten)]
    prefs: &'a OpenPreferences,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
pub struct OpenPreferences {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub markdown: Option<TypePreference>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pdf: Option<TypePreference>,
}

impl OpenPreferences {
    pub fn for_format(&self, format: DocumentFormat) -> Option<TypePreference> {
        match format {
            DocumentFormat::Markdown => self.markdown.clone(),
            DocumentFormat::Pdf => self.pdf.clone(),
            DocumentFormat::Docx | DocumentFormat::Unknown => None,
        }
    }

    pub fn set(&mut self, format: DocumentFormat, preference: TypePreference) -> bool {
        match format {
            DocumentFormat::Markdown => self.markdown = Some(preference),
            DocumentFormat::Pdf => self.pdf = Some(preference),
            DocumentFormat::Docx | DocumentFormat::Unknown => return false,
        }
        true
    }
}

pub fn preferences_path(config_dir: &Path) -> std::path::PathBuf {
    config_dir.join(FILE_NAME)
}

pub fn load(path: &Path) -> OpenPreferences {
    let Ok(bytes) = fs::read(path) else {
        return OpenPreferences::default();
    };
    let Ok(body) = serde_json::from_slice::<Value>(&bytes) else {
        return OpenPreferences::default();
    };
    let Some(version @ (1 | 2)) = body["version"].as_u64() else {
        return OpenPreferences::default();
    };
    // Decode each format separately. A bad app record must not reset the
    // other format or cause a previously answered question to reappear.
    let read = |key: &str| {
        let record = body.get(key).filter(|v| v.is_object())?;
        let fallback = || TypePreference {
            mode: OpenMode::Preview,
            prompted: record["prompted"].as_bool().unwrap_or(false),
        };
        let pref: TypePreference =
            serde_json::from_value(record.clone()).unwrap_or_else(|_| fallback());
        if matches!(pref.mode, OpenMode::External(_)) && (version == 1 || !pref.prompted) {
            return Some(fallback());
        }
        Some(pref)
    };
    OpenPreferences {
        markdown: read("markdown"),
        pdf: read("pdf"),
    }
}

pub fn save(path: &Path, prefs: &OpenPreferences) -> Result<(), String> {
    let body = FileBody {
        version: PREFERENCES_VERSION,
        prefs,
    };
    let bytes = serde_json::to_vec_pretty(&body).map_err(|err| err.to_string())?;
    write_preferences(path, &bytes).map_err(|err| err.to_string())
}

// Only replace the preferences file once the entire new value is on disk.
fn write_preferences(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temporary = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)?;
    let written = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = written.and_then(|_| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn round_trip_keeps_version_and_types() {
        let dir = TempDir::new().unwrap();
        let path = preferences_path(dir.path());
        let mut prefs = OpenPreferences::default();
        prefs.set(
            DocumentFormat::Markdown,
            TypePreference {
                mode: OpenMode::Edit,
                prompted: true,
            },
        );
        prefs.set(
            DocumentFormat::Pdf,
            TypePreference {
                mode: OpenMode::Preview,
                prompted: false,
            },
        );
        save(&path, &prefs).unwrap();
        let loaded = load(&path);
        assert_eq!(loaded, prefs);
        let raw: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(raw["version"], PREFERENCES_VERSION);
    }

    #[test]
    fn migration_keeps_answers_and_external_choice_survives_restart() {
        let dir = TempDir::new().unwrap();
        let path = preferences_path(dir.path());
        let legacy = r#"{"version":1,"markdown":{"mode":"preview","prompted":true},"pdf":{"mode":"edit","prompted":true}}"#;
        fs::write(&path, legacy).unwrap();
        let mut prefs = load(&path);
        assert_eq!(fs::read_to_string(&path).unwrap(), legacy);
        assert!(prefs.markdown.as_ref().unwrap().prompted);
        assert_eq!(prefs.pdf.as_ref().unwrap().mode, OpenMode::Edit);
        prefs.set(
            DocumentFormat::Markdown,
            TypePreference {
                prompted: true,
                mode: OpenMode::External(crate::open_route::SavedApp {
                    bundle: "org.example.reader".into(),
                    installation: "a".repeat(64),
                    name: "阅读器".into(),
                }),
            },
        );
        save(&path, &prefs).unwrap();
        assert_eq!(load(&path), prefs);
        let mut body: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(body["markdown"]["mode"], "external");
        body["markdown"]["app"] = Value::Null;
        fs::write(&path, body.to_string()).unwrap();
        let restored = load(&path);
        assert_eq!(restored.pdf, prefs.pdf);
        assert_eq!(
            restored.markdown,
            Some(TypePreference {
                mode: OpenMode::Preview,
                prompted: true
            })
        );
    }

    #[test]
    fn missing_or_unknown_version_reads_as_empty() {
        let dir = TempDir::new().unwrap();
        let path = preferences_path(dir.path());
        assert_eq!(load(&path), OpenPreferences::default());
        fs::write(
            &path,
            r#"{"version":99,"markdown":{"mode":"edit","prompted":true}}"#,
        )
        .unwrap();
        assert_eq!(load(&path), OpenPreferences::default());
    }
}
