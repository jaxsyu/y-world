//! Preview bytes are addressed by an unguessable token, never by a filesystem path.

use std::collections::HashMap;

#[derive(Debug, Clone)]
struct Grant {
    window_label: String,
    bytes: Vec<u8>,
    content_type: &'static str,
}

#[derive(Debug, Default)]
pub struct AssetGate {
    grants: HashMap<String, Grant>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetDecision {
    pub status: u16,
    pub token_ok: bool,
    pub body: Vec<u8>,
    pub content_type: &'static str,
}

impl AssetGate {
    pub fn mint(&mut self, window_label: &str, bytes: Vec<u8>) -> String {
        self.mint_image(window_label, bytes, "image/png")
    }

    pub fn mint_image(
        &mut self,
        window_label: &str,
        bytes: Vec<u8>,
        content_type: &'static str,
    ) -> String {
        let token = uuid::Uuid::new_v4().simple().to_string();
        self.grants.insert(
            token.clone(),
            Grant {
                window_label: window_label.to_string(),
                bytes,
                content_type,
            },
        );
        token
    }

    pub fn revoke_window(&mut self, window_label: &str) {
        self.grants
            .retain(|_, grant| grant.window_label != window_label);
    }

    pub fn decide(&self, window_label: &str, request_path: &str) -> AssetDecision {
        let Some(token) = token_segment(request_path) else {
            return denied();
        };
        match self.grants.get(token) {
            Some(grant) if grant.window_label == window_label => AssetDecision {
                status: 200,
                token_ok: true,
                body: grant.bytes.clone(),
                content_type: grant.content_type,
            },
            Some(_) => AssetDecision {
                status: 403,
                token_ok: false,
                body: Vec::new(),
                content_type: "text/plain",
            },
            None => denied(),
        }
    }
}

fn token_segment(request_path: &str) -> Option<&str> {
    let token = request_path.trim_start_matches('/');
    if token.is_empty()
        || token.contains('/')
        || token.contains('\\')
        || token.contains('.')
        || token.contains(':')
    {
        return None;
    }
    Some(token)
}

fn denied() -> AssetDecision {
    AssetDecision {
        status: 403,
        token_ok: false,
        body: Vec::new(),
        content_type: "text/plain",
    }
}

pub fn response(decision: &AssetDecision) -> tauri::http::Response<Vec<u8>> {
    let content_type = if decision.status == 200 {
        decision.content_type
    } else {
        "text/plain"
    };
    tauri::http::Response::builder()
        .status(decision.status)
        .header(tauri::http::header::CONTENT_TYPE, content_type)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .body(decision.body.clone())
        .unwrap_or_else(|_| {
            tauri::http::Response::builder()
                .status(403)
                .body(Vec::new())
                .expect("denied asset response")
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_window_accepts_and_other_windows_and_paths_do_not() {
        let mut gate = AssetGate::default();
        let token = gate.mint("pv1", b"png".to_vec());
        let ok = gate.decide("pv1", &format!("/{token}"));
        assert_eq!(ok.status, 200);
        assert!(ok.token_ok);
        let cross = gate.decide("pv2", &format!("/{token}"));
        assert_eq!(cross.status, 403);
        assert!(!cross.token_ok);
        assert_eq!(gate.decide("pv1", "/tmp/secret.md").status, 403);
        assert_eq!(gate.decide("pv1", "/../secret").status, 403);
        gate.revoke_window("pv1");
        assert_eq!(gate.decide("pv1", &format!("/{token}")).status, 403);
    }
}
