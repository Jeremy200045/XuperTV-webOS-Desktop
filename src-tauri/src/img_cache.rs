use once_cell::sync::Lazy;
use reqwest::Client;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;

const MAX_CACHE_BYTES: u64 = 120 * 1024 * 1024; // 120 MB cap (~6,000-8,000 compressed WebP posters)
const MAX_RAM_ENTRIES: usize = 400;
const FAILED_TTL_SECS: u64 = 600; // 10 min negative cache for dead poster URLs
const EDGE_IMG_PROXY: &str = "https://supertv-v3-worker.supertv-jeremy.workers.dev/api/img";

static RAM_CACHE: Lazy<Mutex<HashMap<String, (Vec<u8>, &'static str)>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));
static FAILED_CACHE: Lazy<Mutex<HashMap<String, Instant>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));
static COMPRESS_SEMAPHORE: Lazy<Semaphore> = Lazy::new(|| Semaphore::new(4));

pub fn img_cache_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
    let dir = base.join("SuperTV-Tauri").join("img_cache");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn cache_key(url: &str, max_width: u32) -> String {
    let mut h = DefaultHasher::new();
    url.hash(&mut h);
    format!("{:016x}_w{}.webp", h.finish(), max_width)
}

fn guess_mime(url: &str, bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        return "image/png";
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return "image/jpeg";
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return "image/webp";
    }
    if bytes.starts_with(b"GIF8") {
        return "image/gif";
    }
    if bytes.starts_with(b"<svg") || bytes.starts_with(b"<?xml") || url.to_lowercase().ends_with(".svg") {
        return "image/svg+xml";
    }
    "image/jpeg"
}

fn compress_to_webp(bytes: &[u8], orig_mime: &'static str, max_width: u32) -> Option<Vec<u8>> {
    if orig_mime == "image/svg+xml" || orig_mime == "image/gif" {
        return None;
    }
    if orig_mime == "image/webp" && bytes.len() <= 35 * 1024 {
        return None;
    }
    let mut img = image::load_from_memory(bytes).ok()?;
    let mut resized = false;
    if max_width >= 120 && img.width() > max_width {
        let target_h = ((img.height() as u64 * max_width as u64) / img.width().max(1) as u64).max(1) as u32;
        img = img.resize(max_width, target_h, image::imageops::FilterType::Triangle);
        resized = true;
    }
    let quality = if max_width <= 400 { 76.0 } else { 78.0 };
    let encoder = webp::Encoder::from_image(&img).ok()?;
    let webp_bytes = encoder.encode(quality).to_vec();
    if !webp_bytes.is_empty() && (resized || webp_bytes.len() < bytes.len()) {
        Some(webp_bytes)
    } else {
        None
    }
}

fn ram_insert(key: String, bytes: Vec<u8>, mime: &'static str) {
    if bytes.len() > 512 * 1024 {
        return; // only keep lightweight posters/logos in RAM
    }
    if let Ok(mut map) = RAM_CACHE.lock() {
        if map.len() >= MAX_RAM_ENTRIES {
            map.clear();
        }
        map.insert(key, (bytes, mime));
    }
}

async fn fetch_bytes(client: &Client, url: &str) -> Result<Vec<u8>, String> {
    let resp = client
        .get(url)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?.to_vec();
    if bytes.is_empty() || bytes.len() > 8 * 1024 * 1024 {
        return Err("Imagen vacía o demasiado grande".to_string());
    }
    Ok(bytes)
}

pub async fn get_or_fetch_image(
    client: &Client,
    url: &str,
    max_width: u32,
) -> Result<(Vec<u8>, &'static str), String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("URL inválida".to_string());
    }
    let max_width = if max_width == 0 { 260 } else { max_width.clamp(120, 1280) };
    let key = cache_key(url, max_width);

    // 1. Instant RAM hit (<0.1ms)
    if let Ok(map) = RAM_CACHE.lock() {
        if let Some((bytes, mime)) = map.get(&key) {
            return Ok((bytes.clone(), *mime));
        }
    }

    // 2. Negative cache hit (avoid stalling scroll on dead poster URLs)
    if let Ok(failed) = FAILED_CACHE.lock() {
        if let Some(ts) = failed.get(&key) {
            if ts.elapsed() < Duration::from_secs(FAILED_TTL_SECS) {
                return Err("Cached failure".to_string());
            }
        }
    }

    // 3. Disk cache hit
    let path = img_cache_dir().join(&key);
    if let Ok(bytes) = tokio::fs::read(&path).await {
        if !bytes.is_empty() {
            let mime = guess_mime(url, &bytes);
            ram_insert(key, bytes.clone(), mime);
            return Ok((bytes, mime));
        }
    }

    // 4. Direct network fetch (5s timeout) -> fallback to Cloudflare Edge image proxy for flaky http:// hosts
    let raw_bytes = match fetch_bytes(client, url).await {
        Ok(b) => b,
        Err(first_err) => {
            if url.starts_with("http://") {
                let proxied = format!("{}?url={}", EDGE_IMG_PROXY, urlencoding::encode(url));
                match fetch_bytes(client, &proxied).await {
                    Ok(b) => b,
                    Err(_) => {
                        if let Ok(mut f) = FAILED_CACHE.lock() {
                            if f.len() > 1500 {
                                f.clear();
                            }
                            f.insert(key, Instant::now());
                        }
                        return Err(first_err);
                    }
                }
            } else {
                if let Ok(mut f) = FAILED_CACHE.lock() {
                    if f.len() > 1500 {
                        f.clear();
                    }
                    f.insert(key, Instant::now());
                }
                return Err(first_err);
            }
        }
    };

    let orig_mime = guess_mime(url, &raw_bytes);
    let url_for_compress = raw_bytes.clone();
    let _permit = COMPRESS_SEMAPHORE.acquire().await.ok();
    let compressed = tokio::task::spawn_blocking(move || {
        compress_to_webp(&url_for_compress, orig_mime, max_width)
    })
    .await
    .ok()
    .flatten();
    drop(_permit);

    let (bytes, mime): (Vec<u8>, &'static str) = match compressed {
        Some(w) => (w, "image/webp"),
        None => (raw_bytes, orig_mime),
    };

    ram_insert(key, bytes.clone(), mime);

    let to_write = bytes.clone();
    let url_owned = url.to_string();
    let len = bytes.len() as u64;
    tokio::spawn(async move {
        if tokio::fs::write(&path, to_write).await.is_ok() {
            let p_str = path.to_string_lossy().into_owned();
            tokio::task::spawn_blocking(move || {
                crate::db::upsert_image_cache(&url_owned, &p_str, mime, len);
            });
        }
    });
    Ok((bytes, mime))
}

/// Prunes oldest cached images in background if disk cache exceeds MAX_CACHE_BYTES.
pub fn prune_cache_if_needed() {
    tokio::task::spawn_blocking(|| {
        let dir = img_cache_dir();
        let Ok(rd) = std::fs::read_dir(&dir) else { return };
        let mut entries: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
        let mut total: u64 = 0;
        for entry in rd.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    let len = meta.len();
                    total += len;
                    let mtime = meta.modified().unwrap_or(std::time::SystemTime::UNIX_EPOCH);
                    entries.push((entry.path(), len, mtime));
                }
            }
        }
        if total <= MAX_CACHE_BYTES {
            return;
        }
        entries.sort_by_key(|e| e.2);
        let target = MAX_CACHE_BYTES * 3 / 4;
        for (p, len, _) in entries {
            if total <= target {
                break;
            }
            if std::fs::remove_file(p).is_ok() {
                total = total.saturating_sub(len);
            }
        }
    });
}
