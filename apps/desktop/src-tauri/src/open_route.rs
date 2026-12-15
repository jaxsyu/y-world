//! Pure open routing. Paths stay out of this module; callers pass flags.

use serde::{Deserialize, Serialize};

use crate::file_service::DocumentFormat;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedApp {
    pub bundle: String,
    pub installation: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", content = "app", rename_all = "lowercase")]
pub enum OpenMode {
    Preview,
    Edit,
    External(SavedApp),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TypePreference {
    #[serde(flatten)]
    pub mode: OpenMode,
    pub prompted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Route {
    /// `prompt` is true when this type has not been asked yet.
    OpenPreview {
        prompt: bool,
    },
    OpenEditor,
    OpenExternal(SavedApp),
    FocusPreview,
    FocusEditor,
}

/// System open (Finder, Dock file drop, `open -a App file`).
/// An existing editor or preview wins, so the two sessions are never created together.
pub fn route_system_open(
    format: DocumentFormat,
    preference: Option<TypePreference>,
    in_editor: bool,
    in_preview: bool,
) -> Route {
    if in_editor {
        return Route::FocusEditor;
    }
    if in_preview {
        return Route::FocusPreview;
    }
    match format {
        DocumentFormat::Markdown | DocumentFormat::Pdf => match preference {
            Some(TypePreference {
                mode: OpenMode::Edit,
                ..
            }) => Route::OpenEditor,
            Some(TypePreference {
                mode: OpenMode::External(app),
                ..
            }) => Route::OpenExternal(app),
            Some(pref) => Route::OpenPreview {
                prompt: !pref.prompted,
            },
            None => Route::OpenPreview { prompt: true },
        },
        DocumentFormat::Docx | DocumentFormat::Unknown => Route::OpenEditor,
    }
}

/// ⌘O, recents, sidebar, and drops on the main window ignore the system preference.
#[cfg_attr(not(test), allow(dead_code))]
pub fn route_in_app(in_editor: bool) -> Route {
    if in_editor {
        Route::FocusEditor
    } else {
        Route::OpenEditor
    }
}

/// A drop on a preview window stays in preview unless the editor already has the file.
pub fn route_preview_drop(in_editor: bool, in_preview: bool) -> Route {
    if in_editor {
        Route::FocusEditor
    } else if in_preview {
        Route::FocusPreview
    } else {
        Route::OpenPreview { prompt: false }
    }
}

pub fn markdown_heading_count(source: &str) -> u32 {
    let mut in_fence = false;
    let mut count = 0u32;
    for line in source.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            continue;
        }
        let hashes = trimmed.chars().take_while(|c| *c == '#').count();
        if (1..=6).contains(&hashes) {
            let rest = &trimmed[hashes..];
            if rest.is_empty() || rest.starts_with([' ', '\t']) {
                count += 1;
            }
        }
    }
    count
}

pub fn anchor_in_range(heading_count: u32, anchor: Option<u32>) -> bool {
    match anchor {
        None => true,
        Some(index) => index < heading_count,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn preview_pref(prompted: bool) -> TypePreference {
        TypePreference {
            mode: OpenMode::Preview,
            prompted,
        }
    }

    fn edit_pref(prompted: bool) -> TypePreference {
        TypePreference {
            mode: OpenMode::Edit,
            prompted,
        }
    }

    #[test]
    fn system_open_table() {
        let md = DocumentFormat::Markdown;
        assert_eq!(
            route_system_open(md, Some(preview_pref(true)), false, false),
            Route::OpenPreview { prompt: false }
        );
        assert_eq!(
            route_system_open(md, None, false, false),
            Route::OpenPreview { prompt: true }
        );
        assert_eq!(
            route_system_open(md, Some(preview_pref(false)), false, false),
            Route::OpenPreview { prompt: true }
        );
        assert_eq!(
            route_system_open(md, Some(edit_pref(true)), false, false),
            Route::OpenEditor
        );
        assert_eq!(
            route_system_open(DocumentFormat::Pdf, Some(edit_pref(false)), false, false),
            Route::OpenEditor
        );
        assert_eq!(
            route_system_open(md, Some(edit_pref(true)), true, false),
            Route::FocusEditor
        );
        assert_eq!(
            route_system_open(md, Some(edit_pref(true)), false, true),
            Route::FocusPreview
        );
        assert_eq!(
            route_system_open(DocumentFormat::Docx, None, false, false),
            Route::OpenEditor
        );
    }

    #[test]
    fn external_is_only_for_new_system_documents() {
        let app = SavedApp {
            bundle: "org.test".into(),
            installation: "a".repeat(64),
            name: "Test".into(),
        };
        let external = || {
            Some(TypePreference {
                mode: OpenMode::External(app.clone()),
                prompted: true,
            })
        };
        for format in [DocumentFormat::Markdown, DocumentFormat::Pdf] {
            assert_eq!(
                route_system_open(format, external(), false, false),
                Route::OpenExternal(app.clone())
            );
            assert_eq!(
                route_system_open(format, external(), true, false),
                Route::FocusEditor
            );
            assert_eq!(
                route_system_open(format, external(), false, true),
                Route::FocusPreview
            );
            assert_eq!(
                route_system_open(format, external(), true, true),
                Route::FocusEditor
            );
        }
        assert_eq!(
            route_system_open(DocumentFormat::Docx, external(), false, false),
            Route::OpenEditor
        );
    }

    #[test]
    fn in_app_open_ignores_preference_shape() {
        assert_eq!(route_in_app(false), Route::OpenEditor);
        assert_eq!(route_in_app(true), Route::FocusEditor);
    }

    #[test]
    fn preview_drop_stays_in_preview() {
        assert_eq!(
            route_preview_drop(false, false),
            Route::OpenPreview { prompt: false }
        );
        assert_eq!(route_preview_drop(false, true), Route::FocusPreview);
        assert_eq!(route_preview_drop(true, true), Route::FocusEditor);
    }

    #[test]
    fn heading_index_rejects_out_of_range_and_fenced_hashes() {
        let source = "# One\n\n```\n# not a heading\n```\n\n## Two\n";
        assert_eq!(markdown_heading_count(source), 2);
        assert!(anchor_in_range(2, None));
        assert!(anchor_in_range(2, Some(0)));
        assert!(anchor_in_range(2, Some(1)));
        assert!(!anchor_in_range(2, Some(2)));
        assert!(!anchor_in_range(0, Some(0)));
    }
}
