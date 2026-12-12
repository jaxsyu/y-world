use std::path::{Component, Path, PathBuf};

/// Where a Markdown image reference should be loaded from.
/// The original Markdown text is never rewritten.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ResolvedMarkdownAsset {
    Remote(String),
    Data(String),
    Local(PathBuf),
    Missing,
    Invalid,
}

/// Path chosen for a local reference, before checking that the file exists.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MarkdownAssetPlan {
    Remote(String),
    Data(String),
    Local(PathBuf),
    Invalid,
}

pub fn resolve_markdown_asset(document: &Path, raw: &str) -> ResolvedMarkdownAsset {
    match markdown_asset_plan(document, raw) {
        MarkdownAssetPlan::Remote(url) => ResolvedMarkdownAsset::Remote(url),
        MarkdownAssetPlan::Data(url) => ResolvedMarkdownAsset::Data(url),
        MarkdownAssetPlan::Invalid => ResolvedMarkdownAsset::Invalid,
        MarkdownAssetPlan::Local(path) => {
            if path.is_file() {
                let canonical = path.canonicalize().unwrap_or(path);
                ResolvedMarkdownAsset::Local(canonical)
            } else {
                ResolvedMarkdownAsset::Missing
            }
        }
    }
}

pub fn markdown_asset_plan(document: &Path, raw: &str) -> MarkdownAssetPlan {
    let Some(src) = normalize_ref(raw) else {
        return MarkdownAssetPlan::Invalid;
    };
    let lower = src.to_ascii_lowercase();
    if lower.starts_with("javascript:") || lower.starts_with("vbscript:") {
        return MarkdownAssetPlan::Invalid;
    }
    if lower.starts_with("https://") || lower.starts_with("http://") {
        return MarkdownAssetPlan::Remote(src);
    }
    if let Some(rest) = src.strip_prefix("//") {
        return MarkdownAssetPlan::Remote(format!("https://{rest}"));
    }
    if lower.starts_with("data:image/") {
        return MarkdownAssetPlan::Data(src);
    }
    if lower.starts_with("data:") {
        return MarkdownAssetPlan::Invalid;
    }
    if lower.starts_with("file:") {
        let Some(path) = file_url_to_path(&src) else {
            return MarkdownAssetPlan::Invalid;
        };
        return MarkdownAssetPlan::Local(lexical_normalize(&path));
    }

    let decoded = percent_decode(&src);
    if decoded.is_empty() {
        return MarkdownAssetPlan::Invalid;
    }
    let relative = PathBuf::from(&decoded);
    let path = if relative.is_absolute() || is_windows_abs(&decoded) {
        relative
    } else {
        document_dir(document).join(relative)
    };
    MarkdownAssetPlan::Local(lexical_normalize(&path))
}

fn normalize_ref(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed
            .chars()
            .any(|ch| ch == '\0' || ch == '\n' || ch == '\r')
    {
        return None;
    }
    let unwrapped = if trimmed.starts_with('<') && trimmed.ends_with('>') && trimmed.len() >= 2 {
        trimmed[1..trimmed.len() - 1].trim()
    } else {
        trimmed
    };
    if unwrapped.is_empty() {
        None
    } else {
        Some(unwrapped.to_string())
    }
}

fn document_dir(document: &Path) -> &Path {
    document
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
}

fn is_windows_abs(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'/' || bytes[2] == b'\\')
}

fn file_url_to_path(raw: &str) -> Option<PathBuf> {
    let rest = raw.strip_prefix("file://")?;
    let path = if let Some(local) = rest.strip_prefix("localhost") {
        local
    } else if rest.starts_with('/') {
        rest
    } else {
        return None;
    };
    let decoded = percent_decode(path);
    if decoded.is_empty() {
        return None;
    }
    Some(PathBuf::from(decoded))
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[index + 1..index + 3]) {
                if let Ok(value) = u8::from_str_radix(hex, 16) {
                    out.push(value);
                    index += 3;
                    continue;
                }
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn lexical_normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push("..");
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn remote_data_and_rejected_schemes_do_not_touch_disk() {
        let doc = Path::new("note.md");
        assert_eq!(
            resolve_markdown_asset(&doc, "https://example.com/a.png"),
            ResolvedMarkdownAsset::Remote("https://example.com/a.png".into())
        );
        assert_eq!(
            resolve_markdown_asset(&doc, "  http://example.com/b.png  "),
            ResolvedMarkdownAsset::Remote("http://example.com/b.png".into())
        );
        assert_eq!(
            markdown_asset_plan(&doc, "//cdn.example/a.png"),
            MarkdownAssetPlan::Remote("https://cdn.example/a.png".into())
        );
        assert!(matches!(
            resolve_markdown_asset(&doc, "data:image/png;base64,aaaa"),
            ResolvedMarkdownAsset::Data(_)
        ));
        assert_eq!(
            resolve_markdown_asset(&doc, "javascript:alert(1)"),
            ResolvedMarkdownAsset::Invalid
        );
        assert_eq!(
            resolve_markdown_asset(&doc, "data:text/html,<script>"),
            ResolvedMarkdownAsset::Invalid
        );
        assert_eq!(
            resolve_markdown_asset(&doc, ""),
            ResolvedMarkdownAsset::Invalid
        );
    }

    #[test]
    fn relative_parent_and_encoded_names_resolve_beside_the_document() {
        let root = tempfile::tempdir().unwrap();
        let images = root.path().join("images");
        let named_dir = root.path().join("图片");
        let nested = root.path().join("nested");
        fs::create_dir_all(&images).unwrap();
        fs::create_dir_all(&named_dir).unwrap();
        fs::create_dir_all(&nested).unwrap();
        let red = images.join("red.png");
        let spaced = images.join("photo (1).png");
        let named = named_dir.join("我的 图片.png");
        fs::write(&red, b"png").unwrap();
        fs::write(&spaced, b"png").unwrap();
        fs::write(&named, b"png").unwrap();
        let doc = images.join("images.md");
        fs::write(&doc, "![x](./red.png)\n").unwrap();
        let before = fs::read(&doc).unwrap();
        let red = red.canonicalize().unwrap();
        let spaced = spaced.canonicalize().unwrap();
        let named = named.canonicalize().unwrap();
        assert_eq!(
            resolve_markdown_asset(&doc, "./red.png"),
            ResolvedMarkdownAsset::Local(red.clone())
        );
        assert_eq!(
            resolve_markdown_asset(&doc, "red.png"),
            ResolvedMarkdownAsset::Local(red.clone())
        );
        assert_eq!(
            resolve_markdown_asset(&doc, "./photo%20(1).png"),
            ResolvedMarkdownAsset::Local(spaced)
        );

        let nested_doc = nested.join("parent.md");
        fs::write(&nested_doc, "![x](../images/red.png)\n").unwrap();
        assert_eq!(
            resolve_markdown_asset(&nested_doc, "../images/red.png"),
            ResolvedMarkdownAsset::Local(red)
        );
        assert_eq!(
            resolve_markdown_asset(&nested_doc, "../图片/我的 图片.png"),
            ResolvedMarkdownAsset::Local(named.clone())
        );
        assert_eq!(
            resolve_markdown_asset(&nested_doc, "../图片/我的%20图片.png"),
            ResolvedMarkdownAsset::Local(named)
        );
        assert_eq!(fs::read(&doc).unwrap(), before);
    }

    #[test]
    fn absolute_and_file_urls_use_the_file_itself() {
        let dir = tempfile::tempdir().unwrap();
        let image = dir.path().join("图 片.png");
        fs::write(&image, b"png").unwrap();
        let doc = dir.path().join("note.md");
        fs::write(&doc, b"![x](placeholder)\n").unwrap();
        let absolute = image.canonicalize().unwrap();
        assert_eq!(
            resolve_markdown_asset(&doc, &absolute.to_string_lossy()),
            ResolvedMarkdownAsset::Local(absolute.clone())
        );
        let file_url = format!("file://{}", absolute.to_string_lossy());
        assert_eq!(
            resolve_markdown_asset(&doc, &file_url),
            ResolvedMarkdownAsset::Local(absolute)
        );
        assert_eq!(
            resolve_markdown_asset(&doc, "./missing.png"),
            ResolvedMarkdownAsset::Missing
        );
    }

    #[test]
    fn windows_absolute_is_not_joined_to_the_document_directory() {
        let doc = Path::new("note.md");
        match markdown_asset_plan(doc, r"C:\Photos\图.png") {
            MarkdownAssetPlan::Local(path) => {
                let text = path.to_string_lossy();
                assert!(text.starts_with("C:"), "{text}");
                assert!(!text.contains("fixtures"));
            }
            other => panic!("expected local plan, got {other:?}"),
        }
    }
}
