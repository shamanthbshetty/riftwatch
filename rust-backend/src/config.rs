// Env loading + upstream domain-rotation helpers (port of src/lib/upstream.ts).
// Every provider scrapes an unofficial mirror whose domain dies regularly, so
// base URLs are env-overridable lists with fallback instead of hardcoding.

/// Load `.env.local` then `.env` into the process env (Next.js reads
/// `.env.local`; dotenvy only knows `.env`).
pub fn load_env() {
    for f in [".env.local", ".env"] {
        dotenvy::from_path(f).ok();
    }
}

/// Read a single string env var with a default.
pub fn env_str(name: &str, def: &str) -> String {
    env_str_value(std::env::var(name).ok(), def)
}

fn env_str_value(raw: Option<String>, def: &str) -> String {
    raw.map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| def.to_string())
}

/// Read a comma-separated URL/host list env var, falling back to defaults.
pub fn env_list(name: &str, defaults: &[&str]) -> Vec<String> {
    env_list_value(std::env::var(name).ok(), defaults)
}

fn env_list_value(raw: Option<String>, defaults: &[&str]) -> Vec<String> {
    let raw = raw.unwrap_or_default();
    let raw = raw.trim();
    if raw.is_empty() {
        return defaults.iter().map(|s| s.to_string()).collect();
    }
    let out: Vec<String> = raw
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| normalize_base(&s))
        .collect();
    if out.is_empty() {
        defaults.iter().map(|s| s.to_string()).collect()
    } else {
        out
    }
}

/// Strip trailing slashes so `{base}/path` never becomes `//path`.
pub fn normalize_base(url: &str) -> String {
    url.trim().trim_end_matches('/').to_string()
}

/// Parse `https://host|Label, https://other` entries into (host, label) pairs.
pub fn parse_mirror_list(
    entries: &[String],
    default_labels: &[(&str, &str)],
) -> Vec<(String, String)> {
    entries
        .iter()
        .map(|entry| {
            let mut parts = entry.splitn(2, '|');
            let host = normalize_base(parts.next().unwrap_or("").trim());
            let label = parts.next().map(str::trim).unwrap_or("");
            if !label.is_empty() {
                return (host, label.to_string());
            }
            if let Some((_, known)) = default_labels.iter().find(|(h, _)| *h == host) {
                return (host, known.to_string());
            }
            let label = url::Url::parse(&host)
                .ok()
                .map(|u| format!("Anikoto {}", u.host_str().unwrap_or("")))
                .unwrap_or_else(|| host.clone());
            (host, label)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn env_string_uses_the_default_when_missing() {
        assert_eq!(env_str_value(None, "fallback"), "fallback");
    }

    #[test]
    fn env_string_trims_values() {
        assert_eq!(env_str_value(Some("  value  ".into()), "fallback"), "value");
    }

    #[test]
    fn env_string_uses_the_default_when_blank() {
        assert_eq!(env_str_value(Some("   ".into()), "fallback"), "fallback");
    }

    #[test]
    fn env_list_uses_defaults_when_missing() {
        assert_eq!(
            env_list_value(None, &["https://one.test", "https://two.test"]),
            vec!["https://one.test", "https://two.test"]
        );
    }

    #[test]
    fn env_list_splits_comma_separated_values() {
        assert_eq!(
            env_list_value(Some("https://one.test,https://two.test".into()), &[]),
            vec!["https://one.test", "https://two.test"]
        );
    }

    #[test]
    fn env_list_removes_blank_entries() {
        assert_eq!(
            env_list_value(Some("one,,  ,two".into()), &[]),
            vec!["one", "two"]
        );
    }

    #[test]
    fn env_list_normalizes_trailing_slashes() {
        assert_eq!(
            env_list_value(Some("https://one.test///".into()), &[]),
            vec!["https://one.test"]
        );
    }

    #[test]
    fn env_list_falls_back_for_a_blank_value() {
        assert_eq!(
            env_list_value(Some("   ".into()), &["default.test"]),
            vec!["default.test"]
        );
    }

    #[test]
    fn normalize_base_trims_and_removes_slashes() {
        assert_eq!(
            normalize_base("  https://one.test///  "),
            "https://one.test"
        );
    }

    #[test]
    fn mirror_list_keeps_explicit_labels() {
        let entries = vec!["https://one.test|Custom".to_string()];
        assert_eq!(
            parse_mirror_list(&entries, &[]),
            vec![("https://one.test".into(), "Custom".into())]
        );
    }

    #[test]
    fn mirror_list_reuses_known_default_labels() {
        let entries = vec!["https://one.test".to_string()];
        let defaults = [("https://one.test", "Known")];
        assert_eq!(
            parse_mirror_list(&entries, &defaults),
            vec![("https://one.test".into(), "Known".into())]
        );
    }

    #[test]
    fn mirror_list_generates_a_label_for_an_unknown_host() {
        let entries = vec!["https://new.test".to_string()];
        assert_eq!(
            parse_mirror_list(&entries, &[]),
            vec![("https://new.test".into(), "Anikoto new.test".into())]
        );
    }

    #[test]
    fn mirror_list_normalizes_the_host() {
        let entries = vec!["https://one.test/|Custom".to_string()];
        assert_eq!(
            parse_mirror_list(&entries, &[]),
            vec![("https://one.test".into(), "Custom".into())]
        );
    }
}
