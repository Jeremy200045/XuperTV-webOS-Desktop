use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::path::PathBuf;

static DOTENV_MAP: Lazy<HashMap<String, String>> = Lazy::new(load_dotenv_files);

fn load_dotenv_files() -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(".env"));
            if let Some(p1) = dir.parent() {
                candidates.push(p1.join(".env"));
                if let Some(p2) = p1.parent() {
                    candidates.push(p2.join(".env"));
                }
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(".env"));
        if let Some(p) = cwd.parent() {
            candidates.push(p.join(".env"));
        }
    }
    if let Some(local) = dirs::data_local_dir() {
        candidates.push(local.join("SuperTV-Tauri").join(".env"));
    }

    for path in candidates {
        if let Ok(raw) = std::fs::read_to_string(&path) {
            for line in raw.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') {
                    continue;
                }
                if let Some((k, v)) = trimmed.split_once('=') {
                    let key = k.trim().to_string();
                    let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                    if !key.is_empty() && !val.is_empty() {
                        map.entry(key).or_insert(val);
                    }
                }
            }
        }
    }
    map
}

fn compile_time_secret(key: &str) -> Option<&'static str> {
    match key {
        "STARLATINO_HOST" => option_env!("STARLATINO_HOST"),
        "STARLATINO_USER" => option_env!("STARLATINO_USER"),
        "STARLATINO_PASS" => option_env!("STARLATINO_PASS"),
        "TMDB_API_KEY" => option_env!("TMDB_API_KEY"),
        "LAMOVIE_BASE" => option_env!("LAMOVIE_BASE"),
        "ANDROIDLATINO_URL" => option_env!("ANDROIDLATINO_URL"),
        _ => None,
    }
    .map(str::trim)
    .filter(|s| !s.is_empty())
}

/// Reads a config variable from process environment first, then local `.env`,
/// then compile-time GitHub Actions Secrets, then fallback.
pub fn get(key: &str, default_val: &str) -> String {
    if let Ok(v) = std::env::var(key) {
        let t = v.trim();
        if !t.is_empty() {
            return t.to_string();
        }
    }
    if let Some(v) = DOTENV_MAP.get(key) {
        if !v.is_empty() {
            return v.clone();
        }
    }
    if let Some(v) = compile_time_secret(key) {
        return v.to_string();
    }
    default_val.to_string()
}
