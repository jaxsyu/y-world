//! System-open preferences. Rust reads this file before any frontend starts.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::file_service::DocumentFormat;
use crate::open_route::{OpenMode, TypePreference};

pub const PREFERENCES_VERSION: u32 = 1;
const FILE_NAME: &str = "open-preferences.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TypeRecord {
    mode: OpenMode,
    prompted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileBody {
    version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    markdown: Option<TypeRecord>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pdf: Option<TypeRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct OpenPreferences {
    pub markdown: Option<TypePreference>,
    pub pdf: Option<TypePreference>,
}

impl OpenPreferences {
    pub fn for_format(&self, format: DocumentFormat) -> Option<TypePreference> {
        match format {
            DocumentFormat::Markdown => self.markdown,
            DocumentFormat::Pdf => self.pdf,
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
    let Ok(body) = serde_json::from_slice::<FileBody>(&bytes) else {
        return OpenPreferences::default();
    };
    if body.version != PREFERENCES_VERSION {
        return OpenPreferences::default();
    }
    OpenPreferences {
        markdown: body.markdown.map(record_to_pref),
        pdf: body.pdf.map(record_to_pref),
    }
}

pub fn save(path: &Path, prefs: &OpenPreferences) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    let body = FileBody {
        version: PREFERENCES_VERSION,
        markdown: prefs.markdown.map(pref_to_record),
        pdf: prefs.pdf.map(pref_to_record),
    };
    let text = serde_json::to_string_pretty(&body).map_err(|err| err.to_string())?;
    fs::write(path, text).map_err(|err| err.to_string())
}

fn record_to_pref(record: TypeRecord) -> TypePreference {
    TypePreference {
        mode: record.mode,
        prompted: record.prompted,
    }
}

fn pref_to_record(pref: TypePreference) -> TypeRecord {
    TypeRecord {
        mode: pref.mode,
        prompted: pref.prompted,
    }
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
        assert_eq!(raw["version"], 1);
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
