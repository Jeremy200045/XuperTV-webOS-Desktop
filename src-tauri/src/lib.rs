mod db;
mod env_config;
mod epg;
mod fast_stream;
mod gpu_detect;
mod hub;
mod img_cache;
mod magis_backend;
mod media_controls;
mod models;
mod mpv_player;
mod providers;
mod updater;

use magis_backend::{MagisBackend, MAGIS_SOURCE_ID};
use models::*;
use mpv_player::MpvController;
use providers::*;
use reqwest::Client;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, WindowEvent};
use tokio::io::AsyncWriteExt;
use tokio::sync::RwLock;

#[derive(Default)]
struct DownloadTracker {
    active: AtomicBool,
    cancel: AtomicBool,
    downloaded_bytes: AtomicU64,
    total_bytes: AtomicU64,
    status: std::sync::Mutex<String>,
    file_path: std::sync::Mutex<Option<String>>,
}

#[derive(serde::Serialize)]
struct DownloadProgress {
    active: bool,
    downloaded_mb: f64,
    total_mb: f64,
    percent: f64,
    status: String,
    file_path: Option<String>,
}

#[derive(serde::Serialize)]
struct ChannelProbeResult {
    id: String,
    alive: bool,
}

struct CatalogStore {
    vod: Vec<MediaItem>,
    live_by_cat: HashMap<String, Vec<MediaItem>>,
    live_categories: Vec<LiveCategory>,
    custom_m3u: Vec<CustomM3uSource>,
    iptv_logos: HashMap<String, String>,
}

pub struct AppState {
    client: Client,
    mpv: Arc<MpvController>,
    mpv2: Arc<MpvController>,
    magis: Arc<MagisBackend>,
    download: Arc<DownloadTracker>,
    epg: Arc<epg::EpgStore>,
    smtc: Arc<media_controls::SmtcController>,
    hub: Arc<hub::AppHub>,
    fast_stream: Arc<fast_stream::FastStreamEngine>,
    gpu: gpu_detect::DetectedGpuInfo,
    live_prefetch: Arc<RwLock<HashMap<String, (Instant, StreamServer)>>>,
    pip_active: AtomicBool,
    pip_saved_bounds: std::sync::Mutex<Option<(i32, i32, u32, u32, bool, bool)>>,
    store: Arc<RwLock<CatalogStore>>,
}

fn custom_m3u_path() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
    base.join("SuperTV-Tauri").join("custom_m3u.json")
}

fn load_saved_m3u() -> Vec<CustomM3uSource> {
    let p = custom_m3u_path();
    std::fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_custom_m3u(list: &[CustomM3uSource]) {
    let p = custom_m3u_path();
    if let Some(parent) = p.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(list) {
        let _ = std::fs::write(p, json);
    }
}

fn apply_missing_logos(channels: &mut [MediaItem], logos: &HashMap<String, String>) {
    if logos.is_empty() {
        return;
    }
    for ch in channels.iter_mut() {
        if ch.poster_url.as_deref().unwrap_or("").is_empty() {
            if let Some(url) = lookup_channel_logo(&ch.title, logos) {
                ch.poster_url = Some(url);
            }
        }
    }
}

#[derive(serde::Serialize, serde::Deserialize)]
struct DiskCatalogCache {
    vod: Vec<MediaItem>,
    live_by_cat: HashMap<String, Vec<MediaItem>>,
    live_categories: Vec<LiveCategory>,
}

fn catalog_cache_path() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
    base.join("SuperTV-Tauri").join("catalog_cache_v1.json")
}

#[tauri::command]
async fn check_app_update(state: State<'_, AppState>) -> Result<updater::UpdateCheckResult, String> {
    updater::check_for_updates(&state.client).await
}

#[tauri::command]
async fn install_app_update(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    download_url: String,
) -> Result<String, String> {
    let msg = updater::download_and_launch_update(&state.client, &download_url).await?;
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(900)).await;
        app.exit(0);
    });
    Ok(msg)
}

#[tauri::command]
async fn load_cached_catalog(state: State<'_, AppState>) -> Result<Option<CatalogSnapshot>, String> {
    let custom_lists = load_saved_m3u();
    // 1) Try ultra-fast SQLite cache first, fallback to legacy JSON if migrating
    let loaded = tokio::task::spawn_blocking(move || {
        if let Some(sql_data) = db::load_catalog_sqlite() {
            return Some(sql_data);
        }
        let path = catalog_cache_path();
        let raw = std::fs::read_to_string(&path).ok()?;
        let c = serde_json::from_str::<DiskCatalogCache>(&raw).ok()?;
        Some((c.vod, c.live_categories, c.live_by_cat))
    })
    .await
    .ok()
    .flatten();

    let Some((vod, live_categories, live_by_cat)) = loaded else {
        return Ok(None);
    };
    if vod.is_empty() && live_categories.is_empty() {
        return Ok(None);
    }

    {
        let mut guard = state.store.write().await;
        guard.vod = vod;
        guard.live_by_cat = live_by_cat;
        guard.live_categories = live_categories;
        guard.custom_m3u = custom_lists;
    }

    // Kick off EPG background loading immediately
    let epg_arc = Arc::clone(&state.epg);
    let client_epg = state.client.clone();
    tokio::spawn(async move {
        epg_arc.load_default_guides(&client_epg).await;
    });
    img_cache::prune_cache_if_needed();

    let snap = build_snapshot(&state, "home", "primary", "all", 13).await?;
    Ok(Some(snap))
}

#[tauri::command]
async fn load_all_catalogs(state: State<'_, AppState>) -> Result<CatalogSnapshot, String> {
    let custom_lists = load_saved_m3u();

    let (sl_res, tmdb_items, lm_items, mut al_live, logos_map, magis_ok) = tokio::join!(
        load_starlatino(&state.client),
        load_tmdb_catalog(&state.client),
        load_lamovie_catalog(&state.client),
        load_androidlatino(&state.client),
        fetch_iptv_org_logos(&state.client),
        state.magis.start(&state.client),
    );
    let (sl_movies, sl_series, mut sl_live) = sl_res;

    // Load FULL Magis Live categories FIRST (lets Magis finish its single cold-start auth cleanly!),
    // then load all 6 home roots + deep catalogPage batches in parallel!
    let mut magis_vod = Vec::new();
    let mut magis_live_cats = Vec::new();
    if magis_ok {
        let cats = state.magis.load_live_categories(&state.client).await;
        // Real Magis categories have numeric/native IDs; fallback categories use fb_*, tvplus*, custom_*.
        let has_native_magis = cats.iter().any(|c| {
            let raw = c.id.strip_prefix("magis_").unwrap_or(&c.id);
            !raw.starts_with("fb_") && !raw.starts_with("tvplus") && !raw.starts_with("custom_")
        });
        if !has_native_magis {
            let _ = state.magis.reset_identity(&state.client).await;
            let refreshed = state.magis.load_live_categories(&state.client).await;
            magis_live_cats = if refreshed.is_empty() { cats } else { refreshed };
        } else {
            magis_live_cats = cats;
        }

        let (m_feat, m_mov1, m_mov2, m_ser1, m_ser2, m_ani, m_kids, m_free) = tokio::join!(
            state.magis.load_home(&state.client, "featured", 1),
            state.magis.load_home(&state.client, "movies", 1),
            state.magis.load_home(&state.client, "movies", 2),
            state.magis.load_home(&state.client, "series", 1),
            state.magis.load_home(&state.client, "series", 2),
            state.magis.load_home(&state.client, "anime", 1),
            state.magis.load_home(&state.client, "kids", 1),
            state.magis.load_home(&state.client, "free", 1),
        );

        // Also fetch deep MovieZone catalogPage batches (movies 1..6, tvshows 1..4, animes 1..4, kids 1..3) in parallel!
        let (
            cp_m1, cp_m2, cp_m3, cp_m4, cp_m5, cp_m6,
            cp_s1, cp_s2, cp_s3, cp_s4,
            cp_a1, cp_a2, cp_a3, cp_a4,
            cp_k1, cp_k2, cp_k3,
        ) = tokio::join!(
            state.magis.load_catalog_page(&state.client, "movies", 1),
            state.magis.load_catalog_page(&state.client, "movies", 2),
            state.magis.load_catalog_page(&state.client, "movies", 3),
            state.magis.load_catalog_page(&state.client, "movies", 4),
            state.magis.load_catalog_page(&state.client, "movies", 5),
            state.magis.load_catalog_page(&state.client, "movies", 6),
            state.magis.load_catalog_page(&state.client, "tvshows", 1),
            state.magis.load_catalog_page(&state.client, "tvshows", 2),
            state.magis.load_catalog_page(&state.client, "tvshows", 3),
            state.magis.load_catalog_page(&state.client, "tvshows", 4),
            state.magis.load_catalog_page(&state.client, "animes", 1),
            state.magis.load_catalog_page(&state.client, "animes", 2),
            state.magis.load_catalog_page(&state.client, "animes", 3),
            state.magis.load_catalog_page(&state.client, "animes", 4),
            state.magis.load_catalog_page(&state.client, "kids", 1),
            state.magis.load_catalog_page(&state.client, "kids", 2),
            state.magis.load_catalog_page(&state.client, "kids", 3),
        );

        for batch in [
            m_feat, m_mov1, m_mov2, m_ser1, m_ser2, m_ani, m_kids, m_free,
            cp_m1, cp_m2, cp_m3, cp_m4, cp_m5, cp_m6,
            cp_s1, cp_s2, cp_s3, cp_s4,
            cp_a1, cp_a2, cp_a3, cp_a4,
            cp_k1, cp_k2, cp_k3,
        ] {
            magis_vod.extend(batch);
        }
    }

    apply_missing_logos(&mut al_live, &logos_map);
    apply_missing_logos(&mut sl_live, &logos_map);

    let mut vod = Vec::with_capacity(
        magis_vod.len() + tmdb_items.len() + sl_movies.len() + sl_series.len() + lm_items.len(),
    );
    let mut seen = HashSet::new();
    for item in magis_vod
        .into_iter()
        .chain(tmdb_items.into_iter())
        .chain(sl_movies.into_iter())
        .chain(sl_series.into_iter())
        .chain(lm_items.into_iter())
    {
        if seen.insert(item.id.clone()) {
            vod.push(item);
        }
    }

    let mut live_by_cat: HashMap<String, Vec<MediaItem>> = HashMap::new();
    let mut live_categories = Vec::new();

    // Exact Flutter order (_withBuiltInLiveCategories): AndroidLatino, StarLatino TV, Custom M3U, then all 44 Magis/XuperTV categories!
    if !al_live.is_empty() {
        live_categories.push(LiveCategory {
            id: ANDROIDLATINO_CAT_ID.to_string(),
            name: "AndroidLatino".to_string(),
            count: al_live.len(),
            is_magis: false,
        });
        live_by_cat.insert(ANDROIDLATINO_CAT_ID.to_string(), al_live);
    }
    if !sl_live.is_empty() {
        live_categories.push(LiveCategory {
            id: STARLATINO_SOURCE_ID.to_string(),
            name: "StarLatino TV".to_string(),
            count: sl_live.len(),
            is_magis: false,
        });
        live_by_cat.insert(STARLATINO_SOURCE_ID.to_string(), sl_live);
    }

    for src in &custom_lists {
        let mut chs = load_m3u_channels(&state.client, &src.id, &src.name, &src.url).await;
        apply_missing_logos(&mut chs, &logos_map);
        if !chs.is_empty() {
            live_categories.push(LiveCategory {
                id: src.id.clone(),
                name: src.name.clone(),
                count: chs.len(),
                is_magis: false,
            });
            live_by_cat.insert(src.id.clone(), chs);
        }
    }

    for cat in magis_live_cats {
        live_categories.push(cat);
    }

    let vod_save = vod.clone();
    let cats_save = live_categories.clone();
    let live_save = live_by_cat.clone();
    tokio::task::spawn_blocking(move || {
        let _ = db::save_catalog_sqlite(&vod_save, &cats_save, &live_save);
    });

    state.hub.emit(hub::HubEvent::CatalogReady {
        vod_count: vod.len(),
        live_cats: live_categories.len(),
    });

    {
        let mut guard = state.store.write().await;
        guard.vod = vod;
        guard.live_by_cat = live_by_cat;
        guard.live_categories = live_categories;
        guard.custom_m3u = custom_lists;
        guard.iptv_logos = logos_map;
    }

    build_snapshot(&state, "home", "primary", "all", 13).await
}

#[tauri::command]
async fn get_catalog_view(
    state: State<'_, AppState>,
    section: String,
    source_filter: String,
    service_filter: String,
    max_rows: usize,
) -> Result<CatalogSnapshot, String> {
    build_snapshot(&state, &section, &source_filter, &service_filter, max_rows).await
}

async fn build_snapshot(
    state: &State<'_, AppState>,
    section: &str,
    source_filter: &str,
    service_filter: &str,
    max_rows: usize,
) -> Result<CatalogSnapshot, String> {
    let guard = state.store.read().await;

    let starlatino_count = guard
        .vod
        .iter()
        .filter(|i| i.source_id == STARLATINO_SOURCE_ID)
        .count();
    let tmdb_count = guard
        .vod
        .iter()
        .filter(|i| i.source_id == TMDB_SOURCE_ID)
        .count();
    let lamovie_count = guard
        .vod
        .iter()
        .filter(|i| i.source_id == LAMOVIE_SOURCE_ID)
        .count();
    let magis_count = guard
        .vod
        .iter()
        .filter(|i| i.source_id == MAGIS_SOURCE_ID)
        .count();

    let filtered: Vec<&MediaItem> = guard
        .vod
        .iter()
        .filter(|item| match source_filter {
            "starlatino" => item.source_id == STARLATINO_SOURCE_ID,
            "lamovie" => item.source_id == LAMOVIE_SOURCE_ID,
            "tmdb" => item.source_id == TMDB_SOURCE_ID,
            "magis" => item.source_id == MAGIS_SOURCE_ID,
            _ => item.source_id != LAMOVIE_SOURCE_ID, // Primary: Magis + StarLatino + TMDB
        })
        .filter(|item| matches_service(item, service_filter))
        .filter(|item| match section {
            "movies" => item.kind == "movie" && !item.is_anime && !item.is_kids,
            "series" => item.kind == "series" && !item.is_anime && !item.is_kids,
            "anime" => item.is_anime,
            "kids" => item.is_kids,
            "novelas" => {
                let g = item.group.as_deref().unwrap_or("").to_lowercase();
                g.contains("novela") || g.contains("telenovela") || g.contains("drama")
            }
            _ => true,
        })
        .collect();

    let total_movies = guard.vod.iter().filter(|i| i.kind == "movie").count();
    let total_series = guard.vod.iter().filter(|i| i.kind == "series").count();
    let total_anime = guard.vod.iter().filter(|i| i.is_anime).count();
    let total_kids = guard.vod.iter().filter(|i| i.is_kids).count();
    let total_live: usize = guard.live_by_cat.values().map(|v| v.len()).sum();

    let hero: Vec<MediaItem> = filtered
        .iter()
        .filter(|i| i.backdrop_url.is_some() && i.poster_url.is_some())
        .take(8)
        .map(|i| (*i).clone())
        .collect();

    let mut groups_order: Vec<String> = Vec::new();
    let mut grouped: HashMap<String, Vec<MediaItem>> = HashMap::new();
    for item in &filtered {
        let g = item
            .group
            .as_deref()
            .unwrap_or("Destacados")
            .trim()
            .to_string();
        if !grouped.contains_key(&g) {
            groups_order.push(g.clone());
        }
        let bucket = grouped.entry(g).or_default();
        if bucket.len() < 28 {
            bucket.push((*item).clone());
        }
    }

    let limit = if max_rows == 0 { 80 } else { max_rows };
    let rows: Vec<CatalogRow> = groups_order
        .into_iter()
        .filter_map(|title| {
            let items = grouped.remove(&title)?;
            if items.len() < 2 {
                return None;
            }
            Some(CatalogRow { title, items })
        })
        .take(limit)
        .collect();

    Ok(CatalogSnapshot {
        total_movies,
        total_series,
        total_anime,
        total_kids,
        total_live,
        starlatino_count,
        tmdb_count,
        lamovie_count,
        magis_count,
        magis_ready: state.magis.is_ready(),
        live_categories: guard.live_categories.clone(),
        hero,
        rows,
    })
}

#[tauri::command]
async fn get_service_sections(
    state: State<'_, AppState>,
    provider_id: i64,
    service_label: String,
) -> Result<Vec<CatalogRow>, String> {
    Ok(fetch_tmdb_service_sections(&state.client, provider_id, &service_label).await)
}

#[tauri::command]
async fn get_popular_items(state: State<'_, AppState>) -> Result<Vec<MediaItem>, String> {
    let guard = state.store.read().await;
    let out: Vec<MediaItem> = guard
        .vod
        .iter()
        .filter(|i| i.poster_url.is_some() && i.source_id != LAMOVIE_SOURCE_ID)
        .take(100)
        .cloned()
        .collect();
    Ok(out)
}

#[tauri::command]
async fn search_catalog(state: State<'_, AppState>, query: String) -> Result<Vec<MediaItem>, String> {
    let norm_q = norm_search(&query);
    if norm_q.len() < 2 {
        return Ok(vec![]);
    }
    let tokens: Vec<&str> = norm_q.split(' ').filter(|t| t.len() >= 2).collect();

    let magis_fut = state.magis.search_vod(&state.client, &query);
    // Ultra-fast (<1ms) SQLite FTS5 prefix search first, fallback to in-memory scan if DB not populated yet
    let q_for_fts = query.clone();
    let fts_items = tokio::task::spawn_blocking(move || db::search_vod_fts5(&q_for_fts, 100))
        .await
        .unwrap_or_default();
    let local_items = if !fts_items.is_empty() {
        fts_items
    } else {
        let guard = state.store.read().await;
        let mut exact = Vec::new();
        let mut partial = Vec::new();
        for item in &guard.vod {
            let hay = norm_search(&format!(
                "{} {}",
                item.title,
                item.group.as_deref().unwrap_or("")
            ));
            if hay.contains(&norm_q) {
                exact.push(item.clone());
                if exact.len() >= 80 {
                    break;
                }
            } else if !tokens.is_empty() && tokens.iter().all(|t| hay.contains(t)) {
                if partial.len() < 80 {
                    partial.push(item.clone());
                }
            }
        }
        exact.extend(partial);
        exact
    };

    let magis_items = magis_fut.await;
    let mut seen = HashSet::new();
    let mut merged = Vec::new();
    for it in local_items.into_iter().chain(magis_items.into_iter()) {
        if seen.insert(it.id.clone()) {
            merged.push(it);
        }
        if merged.len() >= 150 {
            break;
        }
    }
    Ok(merged)
}

#[tauri::command]
async fn get_live_channels(
    state: State<'_, AppState>,
    category_id: String,
    group_filter: Option<String>,
    query: Option<String>,
) -> Result<(Vec<MediaItem>, Vec<String>), String> {
    // Lazy-load Magis live category on first click!
    if category_id.starts_with("magis_") {
        let needs_load = {
            let guard = state.store.read().await;
            !guard.live_by_cat.contains_key(&category_id)
        };
        if needs_load {
            if !state.magis.is_ready() {
                let _ = state.magis.start(&state.client).await;
            }
            if state.magis.is_ready() {
                let cat_name = {
                    let guard = state.store.read().await;
                    guard
                        .live_categories
                        .iter()
                        .find(|c| c.id == category_id)
                        .map(|c| c.name.clone())
                        .unwrap_or_else(|| "TV en vivo".to_string())
                };
                let mut chs = state
                    .magis
                    .load_live_channels(&state.client, &category_id, &cat_name)
                    .await;
                let mut guard = state.store.write().await;
                let logos = guard.iptv_logos.clone();
                apply_missing_logos(&mut chs, &logos);
                if let Some(c) = guard.live_categories.iter_mut().find(|c| c.id == category_id) {
                    c.count = chs.len();
                }
                guard.live_by_cat.insert(category_id.clone(), chs);
            }
        }
    }

    let guard = state.store.read().await;
    let list = guard
        .live_by_cat
        .get(&category_id)
        .cloned()
        .unwrap_or_default();

    let mut groups_set: HashSet<String> = HashSet::new();
    for ch in &list {
        if let Some(g) = &ch.group {
            let clean = primary_group_name(Some(g));
            if !clean.is_empty() && clean != "-" && clean != "General" {
                groups_set.insert(clean);
            }
        }
    }
    let mut groups: Vec<String> = groups_set.into_iter().collect();
    groups.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));

    let q_norm = query.as_deref().map(norm_search).unwrap_or_default();
    let filtered: Vec<MediaItem> = list
        .into_iter()
        .filter(|ch| {
            if let Some(ref gf) = group_filter {
                if !gf.is_empty() && primary_group_name(ch.group.as_deref()) != *gf {
                    return false;
                }
            }
            if !q_norm.is_empty() && !norm_search(&ch.title).contains(&q_norm) {
                return false;
            }
            true
        })
        .collect();

    Ok((filtered, groups))
}

const LIVE_PREFETCH_TTL_SECS: u64 = 90;

async fn cache_live_result(
    live_prefetch: &Arc<RwLock<HashMap<String, (Instant, StreamServer)>>>,
    channel_id: &str,
    srv: &StreamServer,
) {
    let mut guard = live_prefetch.write().await;
    if guard.len() > 40 {
        guard.retain(|_, (ts, _)| ts.elapsed() < Duration::from_secs(LIVE_PREFETCH_TTL_SECS));
    }
    guard.insert(channel_id.to_string(), (Instant::now(), srv.clone()));
}

async fn resolve_live_inner(
    client: &Client,
    magis: &Arc<MagisBackend>,
    store: &Arc<RwLock<CatalogStore>>,
    live_prefetch: &Arc<RwLock<HashMap<String, (Instant, StreamServer)>>>,
    fast_stream: &Arc<fast_stream::FastStreamEngine>,
    channel: &MediaItem,
    retry: bool,
    record_telemetry: bool,
) -> Result<StreamServer, String> {
    let started = Instant::now();
    // 0ms Instant Zapping hit from the background pre-resolver cache.
    if !retry {
        let cached = {
            let guard = live_prefetch.read().await;
            guard.get(&channel.id).and_then(|(ts, srv)| {
                if ts.elapsed() < Duration::from_secs(LIVE_PREFETCH_TTL_SECS) {
                    Some(srv.clone())
                } else {
                    None
                }
            })
        };
        if let Some(srv) = cached {
            if record_telemetry {
                fast_stream.record_live_resolve(0, true);
            }
            return Ok(srv);
        }
    }

    let resolved = if channel.is_backend_item && magis.is_ready() {
        if retry {
            magis.abort_media(client).await;
        }
        match magis.resolve_live(client, channel).await {
            Ok(srv) => Ok(srv),
            Err(err) => {
                // If Magis/TvPlus failed (e.g. [sin playlist]), try exact title match in StarLatino/AndroidLatino
                let target = norm_search(&channel.title);
                let mut alt_srv = None;
                if !target.is_empty() {
                    let guard = store.read().await;
                    for (cat_id, list) in &guard.live_by_cat {
                        if cat_id.starts_with("magis_") {
                            continue;
                        }
                        if let Some(alt) = list.iter().find(|c| {
                            c.stream_url.as_deref().is_some_and(|u| u.starts_with("http"))
                                && norm_search(&c.title) == target
                        }) {
                            if let Some(ref alt_url) = alt.stream_url {
                                alt_srv = Some(StreamServer {
                                    id: format!("live_alt_{}", alt.id),
                                    label: format!("{} (respaldo)", alt.source_name),
                                    language: "Latino".to_string(),
                                    stream_url: alt_url.clone(),
                                    http_headers: alt.http_headers.clone(),
                                    verified: true,
                                });
                                break;
                            }
                        }
                    }
                }
                alt_srv.ok_or(err)
            }
        }
    } else {
        let url = channel.stream_url.clone().unwrap_or_default();
        if url.starts_with("http") {
            Ok(StreamServer {
                id: format!("live_{}", channel.id),
                label: channel.source_name.clone(),
                language: "Latino".to_string(),
                stream_url: url,
                http_headers: channel.http_headers.clone(),
                verified: true,
            })
        } else {
            Err("Sin señal disponible para este canal.".to_string())
        }
    };

    let elapsed = started.elapsed().as_millis() as u64;
    match resolved {
        Ok(srv) => {
            if record_telemetry {
                fast_stream.record_live_resolve(elapsed, false);
            }
            cache_live_result(live_prefetch, &channel.id, &srv).await;
            Ok(srv)
        }
        Err(err) => {
            if record_telemetry {
                fast_stream.record_live_resolve(elapsed, false);
            }
            Err(err)
        }
    }
}

#[tauri::command]
async fn resolve_live_channel(
    state: State<'_, AppState>,
    channel: MediaItem,
    is_retry: Option<bool>,
) -> Result<StreamServer, String> {
    resolve_live_inner(
        &state.client,
        &state.magis,
        &state.store,
        &state.live_prefetch,
        &state.fast_stream,
        &channel,
        is_retry.unwrap_or(false),
        true,
    )
    .await
}

/// Zero-Latency Zapping: resolve the first channel inline (so the initial channel
/// is warm) and pre-resolve the next two neighbors in the background.
#[tauri::command]
async fn prefetch_live_channels(
    state: State<'_, AppState>,
    channels: Vec<MediaItem>,
) -> Result<Option<StreamServer>, String> {
    let mut iter = channels.into_iter();
    let first = iter.next();
    let mut first_srv = None;

    if let Some(ch) = first {
        first_srv = resolve_live_inner(
            &state.client,
            &state.magis,
            &state.store,
            &state.live_prefetch,
            &state.fast_stream,
            &ch,
            false,
            true,
        )
        .await
        .ok();
    }

    for ch in iter.take(2) {
        let client = state.client.clone();
        let magis = Arc::clone(&state.magis);
        let store = Arc::clone(&state.store);
        let cache = Arc::clone(&state.live_prefetch);
        let fast = Arc::clone(&state.fast_stream);
        tokio::spawn(async move {
            let _ = resolve_live_inner(&client, &magis, &store, &cache, &fast, &ch, false, false)
                .await;
        });
    }

    Ok(first_srv)
}

#[tauri::command]
async fn get_epg_now_next(
    state: State<'_, AppState>,
    titles: Vec<String>,
) -> Result<HashMap<String, epg::EpgNowNext>, String> {
    if !state.epg.is_loaded() {
        let epg_arc = Arc::clone(&state.epg);
        let client_epg = state.client.clone();
        tokio::spawn(async move {
            epg_arc.load_default_guides(&client_epg).await;
        });
    }
    Ok(state.epg.query_batch(&titles))
}

#[tauri::command]
fn get_detected_gpu(state: State<'_, AppState>) -> gpu_detect::DetectedGpuInfo {
    state.gpu.clone()
}

#[tauri::command]
fn set_now_playing_os(
    state: State<'_, AppState>,
    title: String,
    subtitle: String,
    cover_url: Option<String>,
    playing: bool,
) {
    if title.trim().is_empty() || !playing {
        state.hub.emit(hub::HubEvent::PlaybackStopped);
    } else {
        state.hub.emit(hub::HubEvent::PlaybackStarted {
            title,
            subtitle,
            cover_url,
            source_key: None,
            latency_ms: 400.0,
        });
    }
}

#[tauri::command]
fn toggle_pip_mode(state: State<'_, AppState>, window: WebviewWindow) -> Result<bool, String> {
    #[cfg(not(desktop))]
    {
        let _ = (state, window);
        return Ok(false);
    }
    #[cfg(desktop)]
    {
        let currently_pip = state.pip_active.load(Ordering::SeqCst);
        if !currently_pip {
            let was_max = window.is_maximized().unwrap_or(false);
            let was_full = window.is_fullscreen().unwrap_or(false);
            if let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size()) {
                if let Ok(mut saved) = state.pip_saved_bounds.lock() {
                    *saved = Some((pos.x, pos.y, size.width, size.height, was_max, was_full));
                }
            }
            let _ = window.set_fullscreen(false);
            let _ = window.unmaximize();
            let _ = window.set_decorations(false);
            let _ = window.set_resizable(true);
            let _ = window.set_min_size(Some(PhysicalSize::new(240u32, 135u32)));
            let _ = window.set_always_on_top(true);
            let pip_w: u32 = 480;
            let pip_h: u32 = 270;
            let _ = window.set_size(PhysicalSize::new(pip_w, pip_h));
            if let Ok(Some(mon)) = window.current_monitor() {
                let ms = mon.size();
                let mp = mon.position();
                let x = mp.x + (ms.width as i32) - (pip_w as i32) - 24;
                let y = mp.y + (ms.height as i32) - (pip_h as i32) - 64;
                let _ = window.set_position(PhysicalPosition::new(x, y));
            }
            state.pip_active.store(true, Ordering::SeqCst);
            state.mpv.sync_bounds();
            Ok(true)
        } else {
            let _ = window.set_always_on_top(false);
            let _ = window.set_decorations(true);
            let _ = window.set_min_size(Some(PhysicalSize::new(960u32, 600u32)));
            if let Ok(mut saved) = state.pip_saved_bounds.lock() {
                if let Some((x, y, w, h, was_max, was_full)) = saved.take() {
                    if was_full {
                        let _ = window.set_fullscreen(true);
                    } else if was_max {
                        let _ = window.maximize();
                    } else {
                        let _ = window.set_size(PhysicalSize::new(w.max(960), h.max(600)));
                        let _ = window.set_position(PhysicalPosition::new(x, y));
                    }
                }
            }
            state.pip_active.store(false, Ordering::SeqCst);
            state.mpv.sync_bounds();
            Ok(false)
        }
    }
}

#[tauri::command]
fn pip_start_drag(window: WebviewWindow) -> Result<(), String> {
    #[cfg(desktop)]
    {
        window.start_dragging().map_err(|e| e.to_string())
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Ok(())
    }
}

#[tauri::command]
fn pip_start_resize(window: WebviewWindow, dir: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_SYSCOMMAND};
        let edge: usize = match dir.as_str() {
            "w" => 1,
            "e" => 2,
            "n" => 3,
            "nw" => 4,
            "ne" => 5,
            "s" => 6,
            "sw" => 7,
            _ => 8, // "se"
        };
        if let Ok(hwnd) = window.hwnd() {
            unsafe {
                // SC_SIZE (0xF000) + edge starts native Windows borderless resize cleanly
                PostMessageW(hwnd.0 as _, WM_SYSCOMMAND, 0xF000 + edge, 0);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = (window, dir);
    Ok(())
}

#[tauri::command]
async fn magis_reset_identity(state: State<'_, AppState>) -> Result<Vec<LiveCategory>, String> {
    if !state.magis.is_ready() {
        let ok = state.magis.start(&state.client).await;
        if !ok {
            return Err("Motor Magis local no está activo.".to_string());
        }
    }
    state.magis.reset_identity(&state.client).await?;
    let magis_cats = state.magis.load_live_categories(&state.client).await;
    let mut guard = state.store.write().await;
    // Clear stale Magis channel caches so fresh identity channels load cleanly
    guard.live_by_cat.retain(|k, _| !k.starts_with("magis_"));
    // Keep exact Flutter order: AndroidLatino, StarLatino TV, custom M3U, then all fresh Magis categories!
    let mut merged: Vec<LiveCategory> = guard
        .live_categories
        .iter()
        .filter(|c| !c.is_magis)
        .cloned()
        .collect();
    merged.extend(magis_cats);
    guard.live_categories = merged.clone();
    Ok(merged)
}

#[tauri::command]
async fn add_custom_m3u(
    state: State<'_, AppState>,
    name: String,
    url: String,
) -> Result<LiveCategory, String> {
    let clean_name = name.trim().to_string();
    let clean_url = url.trim().to_string();
    if clean_name.is_empty() || !clean_url.starts_with("http") {
        return Err("Ingresá un nombre y un enlace HTTP/HTTPS válido.".to_string());
    }
    let id = format!(
        "custom_m3u_{}",
        clean_name
            .to_lowercase()
            .replace(|c: char| !c.is_ascii_alphanumeric(), "_")
    );
    let mut channels = load_m3u_channels(&state.client, &id, &clean_name, &clean_url).await;
    if channels.is_empty() {
        return Err("No se encontraron canales válidos en esa lista M3U.".to_string());
    }
    let mut guard = state.store.write().await;
    let logos = guard.iptv_logos.clone();
    apply_missing_logos(&mut channels, &logos);
    let cat = LiveCategory {
        id: id.clone(),
        name: clean_name.clone(),
        count: channels.len(),
        is_magis: false,
    };
    guard.custom_m3u.retain(|s| s.id != id);
    guard.custom_m3u.push(CustomM3uSource {
        id: id.clone(),
        name: clean_name,
        url: clean_url,
    });
    save_custom_m3u(&guard.custom_m3u);
    guard.live_categories.retain(|c| c.id != id);
    guard.live_categories.push(cat.clone());
    guard.live_by_cat.insert(id, channels);
    Ok(cat)
}

#[tauri::command]
async fn get_detail_meta(
    state: State<'_, AppState>,
    title: String,
    kind: String,
    year: Option<String>,
    tmdb_id: Option<i64>,
) -> Result<DetailMeta, String> {
    Ok(fetch_tmdb_detail_meta(&state.client, &title, &kind, year.as_deref(), tmdb_id).await)
}

async fn ensure_starlatino_vod(state: &AppState) {
    let has_sl = {
        let guard = state.store.read().await;
        guard.vod.iter().any(|i| i.source_id == STARLATINO_SOURCE_ID)
    };
    if has_sl {
        return;
    }
    let (sl_movies, sl_series, _) =
        if let Some(edge) = providers::try_load_starlatino_from_edge(&state.client).await {
            edge
        } else {
            providers::load_starlatino(&state.client).await
        };
    if !sl_movies.is_empty() || !sl_series.is_empty() {
        let mut guard = state.store.write().await;
        let mut existing: HashSet<String> = guard.vod.iter().map(|i| i.id.clone()).collect();
        for it in sl_movies.into_iter().chain(sl_series.into_iter()) {
            if existing.insert(it.id.clone()) {
                guard.vod.push(it);
            }
        }
    }
}

#[tauri::command]
async fn get_series_episodes(
    state: State<'_, AppState>,
    xtream_series_id: Option<String>,
    backend_content_id: Option<String>,
    title: String,
) -> Result<Vec<SeriesEpisode>, String> {
    if let Some(sid) = xtream_series_id.filter(|s| !s.is_empty()) {
        return Ok(load_xtream_series_episodes(&state.client, &sid).await);
    }
    if let Some(cid) = backend_content_id.filter(|s| !s.is_empty()) {
        if state.magis.is_ready() {
            let eps = state.magis.load_series_episodes(&state.client, &cid).await;
            if !eps.is_empty() {
                return Ok(eps);
            }
        }
    }
    ensure_starlatino_vod(&state).await;
    // Cross-match TMDB series title against StarLatino series in memory (<2ms!)
    let target = norm_search(&title);
    let matched_sid = {
        let guard = state.store.read().await;
        guard
            .vod
            .iter()
            .find(|i| {
                if i.kind != "series" || i.xtream_series_id.is_none() {
                    return false;
                }
                let cand = norm_search(&i.title);
                cand == target
                    || (!target.is_empty() && cand.contains(&target))
                    || (cand.len() >= 4 && target.contains(&cand))
            })
            .and_then(|i| i.xtream_series_id.clone())
    };
    if let Some(sid) = matched_sid {
        return Ok(load_xtream_series_episodes(&state.client, &sid).await);
    }
    Ok(vec![])
}

#[tauri::command]
async fn resolve_episode(
    state: State<'_, AppState>,
    episode: SeriesEpisode,
    series_title: String,
) -> Result<Vec<StreamServer>, String> {
    let ep_key = format!("ep_{}", episode.id);
    if let Some(cached) = state.fast_stream.get_cached(&ep_key) {
        state.fast_stream.record_resolve(0, true, cached.len());
        return Ok(cached);
    }
    if episode.stream_url.starts_with("http") {
        return Ok(vec![StreamServer {
            id: format!("ep_{}", episode.id),
            label: "StarLatino · Directo Latino".to_string(),
            language: "Latino".to_string(),
            stream_url: episode.stream_url,
            http_headers: HashMap::new(),
            verified: true,
        }]);
    }
    if let Some(ref cid) = episode.backend_content_id {
        if state.magis.is_ready() {
            if let Ok(srv) = state
                .magis
                .resolve_vod(
                    &state.client,
                    cid,
                    episode.backend_series_id.as_deref(),
                    &series_title,
                    Some(episode.episode),
                )
                .await
            {
                return Ok(vec![srv]);
            }
        }
    }
    if let Some(srv) = state
        .magis
        .resolve_by_title(&state.client, &series_title, true, episode.season, episode.episode)
        .await
    {
        return Ok(vec![srv]);
    }
    Err("No se encontró un stream activo para este episodio.".to_string())
}

fn detect_stream_lang(title: &str, group: Option<&str>) -> (&'static str, u8) {
    let hay = format!("{} {}", title, group.unwrap_or("")).to_lowercase();
    if hay.contains("castellano")
        || hay.contains("españa")
        || hay.contains("espana")
        || hay.contains("[esp]")
        || hay.contains("(esp)")
        || hay.contains(" spain")
    {
        ("Castellano", 2)
    } else if hay.contains("subtitul")
        || hay.contains("vose")
        || hay.contains("[sub]")
        || hay.contains("(sub)")
        || hay.contains("ingles")
        || hay.contains("english")
    {
        ("Subtitulado", 1)
    } else {
        ("Latino", 0)
    }
}

#[tauri::command]
async fn resolve_playable(
    state: State<'_, AppState>,
    item: MediaItem,
) -> Result<Vec<StreamServer>, String> {
    let t0 = Instant::now();
    if let Some(cached) = state.fast_stream.get_cached(&item.id) {
        state.fast_stream.record_resolve(0, true, cached.len());
        return Ok(cached);
    }
    let mut ranked: Vec<(u8, StreamServer)> = Vec::new();
    if let Some(ref u) = item.stream_url {
        if u.starts_with("http") {
            let (lang, prio) = detect_stream_lang(&item.title, item.group.as_deref());
            ranked.push((
                prio,
                StreamServer {
                    id: format!("direct_{}", item.id),
                    label: format!("{} · {} HD", item.source_name, lang),
                    language: lang.to_string(),
                    stream_url: u.clone(),
                    http_headers: item.http_headers.clone(),
                    verified: true,
                },
            ));
        }
    }

    if item.is_backend_item && state.magis.is_ready() {
        if let Some(ref cid) = item.backend_content_id {
            if let Ok(srv) = state
                .magis
                .resolve_vod(&state.client, cid, None, &item.title, None)
                .await
            {
                ranked.push((0, srv));
            }
        }
    }

    ensure_starlatino_vod(&state).await;

    // Cross-match against StarLatino's 10,566 active movies in <2ms (collect ALL languages, Latino first!)
    let target = norm_search(&item.title);
    let tokens: Vec<&str> = target.split(' ').filter(|t| t.len() >= 3).collect();
    if !target.is_empty() {
        let guard = state.store.read().await;
        for cand in &guard.vod {
            if cand.source_id != STARLATINO_SOURCE_ID || cand.kind != item.kind {
                continue;
            }
            let Some(ref u) = cand.stream_url else { continue };
            if ranked.iter().any(|(_, s)| s.stream_url == *u) {
                continue;
            }
            let c_norm = norm_search(&cand.title);
            let year_ok = match (&item.year, &cand.year) {
                (Some(a), Some(b)) => {
                    let ai = a.parse::<i32>().unwrap_or(0);
                    let bi = b.parse::<i32>().unwrap_or(0);
                    ai == 0 || bi == 0 || (ai - bi).abs() <= 1
                }
                _ => true,
            };
            if year_ok
                && (c_norm == target
                    || (!tokens.is_empty() && tokens.iter().all(|t| c_norm.contains(t))))
            {
                let (lang, prio) = detect_stream_lang(&cand.title, cand.group.as_deref());
                ranked.push((
                    prio,
                    StreamServer {
                        id: format!("sl_match_{}", cand.id),
                        label: format!("StarLatino · {}", lang),
                        language: lang.to_string(),
                        stream_url: u.clone(),
                        http_headers: cand.http_headers.clone(),
                        verified: true,
                    },
                ));
                if ranked.len() >= 10 {
                    break;
                }
            }
        }
    }

    // Cross-catalog rescue via Magis (always Latino!) if no Latino server found yet
    if !ranked.iter().any(|(p, _)| *p == 0) && state.magis.is_ready() {
        if let Some(srv) = state
            .magis
            .resolve_by_title(&state.client, &item.title, item.kind == "series", 1, 1)
            .await
        {
            ranked.push((0, srv));
        }
    }

    // Sort: Latino (0) FIRST, Subtitulado (1) second, Castellano (2) last —
    // and within each language tier, rank by learned SQLite server reliability & speed!
    let scores = tokio::task::spawn_blocking(db::get_server_scores)
        .await
        .unwrap_or_default();
    ranked.sort_by(|(pa, sa), (pb, sb)| {
        pa.cmp(pb).then_with(|| {
            let ka = sa.label.split('·').next().unwrap_or(&sa.label).trim();
            let kb = sb.label.split('·').next().unwrap_or(&sb.label).trim();
            let score_a = scores.get(ka).copied().unwrap_or(50.0);
            let score_b = scores.get(kb).copied().unwrap_or(50.0);
            score_b.partial_cmp(&score_a).unwrap_or(std::cmp::Ordering::Equal)
        })
    });
    let servers: Vec<StreamServer> = ranked.into_iter().map(|(_, s)| s).collect();

    if servers.is_empty() {
        Err("No se encontró un servidor directo activo para este título.".to_string())
    } else {
        let elapsed = t0.elapsed().as_millis() as u64;
        state.fast_stream.put_cached(item.id.clone(), servers.clone());
        state.fast_stream.record_resolve(elapsed, false, servers.len());
        Ok(servers)
    }
}

#[tauri::command]
async fn prefetch_vod_servers(state: State<'_, AppState>, item: MediaItem) -> Result<(), String> {
    if state.fast_stream.get_cached(&item.id).is_some() {
        return Ok(());
    }
    let _ = resolve_playable(state, item).await;
    Ok(())
}

#[tauri::command]
async fn prefetch_episode_servers(
    state: State<'_, AppState>,
    episode: SeriesEpisode,
    series_title: String,
) -> Result<(), String> {
    let key = format!("ep_{}", episode.id);
    if state.fast_stream.get_cached(&key).is_some() {
        return Ok(());
    }
    if let Ok(srvs) = resolve_episode(state.clone(), episode, series_title).await {
        state.fast_stream.put_cached(key, srvs);
    }
    Ok(())
}

#[tauri::command]
async fn mpv_set_buffer_profile(state: State<'_, AppState>, profile: String) -> Result<(), String> {
    let mpv = state.mpv.clone();
    let mpv2 = state.mpv2.clone();
    let fs = state.fast_stream.clone();
    tokio::task::spawn_blocking(move || {
        mpv.set_buffer_profile(&profile);
        mpv2.set_buffer_profile(&profile);
        fs.set_buffer_profile(&profile);
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_open(
    window: WebviewWindow,
    state: State<'_, AppState>,
    url: String,
    user_agent: Option<String>,
    referer: Option<String>,
    is_live: bool,
    muted: bool,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    start_sec: Option<f64>,
) -> Result<u64, String> {
    #[cfg(windows)]
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    #[cfg(not(windows))]
    let hwnd: isize = 0;
    let res_dir = window.app_handle().path().resource_dir().ok();
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || {
        mpv.ensure_init(hwnd, res_dir)?;
        mpv.set_rect(x, y, w, h, true);
        mpv.open(
            &url,
            user_agent.as_deref(),
            referer.as_deref(),
            is_live,
            muted,
            start_sec,
        )?;
        Ok(mpv.playback_serial())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mpv_set_rect(state: State<'_, AppState>, x: i32, y: i32, w: i32, h: i32, visible: bool) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_rect(x, y, w, h, visible))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_stop(state: State<'_, AppState>) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.stop())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_toggle_pause(state: State<'_, AppState>) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.toggle_pause())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_mute(state: State<'_, AppState>, muted: bool) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_mute(muted))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_seek(state: State<'_, AppState>, seconds: f64, relative: bool) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.seek(seconds, relative))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_volume(state: State<'_, AppState>, volume: f64) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_volume(volume))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_speed(state: State<'_, AppState>, rate: f64) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_speed(rate))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_fit_mode(state: State<'_, AppState>, mode: i32) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_fit_mode(mode))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_audio_delay(state: State<'_, AppState>, sec: f64) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_audio_delay(sec))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_sub_delay(state: State<'_, AppState>, sec: f64) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_sub_delay(sec))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_add_sub_url(state: State<'_, AppState>, url: String) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.add_sub_url(&url))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_audio(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_audio_track(id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_sub(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_sub_track(id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_set_gpu(state: State<'_, AppState>, mode: String) -> Result<(), String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.set_gpu_mode(&mode))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv_apply_scaling(state: State<'_, AppState>, opts: ScalingOptions) -> Result<String, String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.apply_scaling(&opts))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mpv_apply_custom_shaders(
    state: State<'_, AppState>,
    items: Vec<(String, f32)>,
) -> Result<String, String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.apply_custom_shaders(&items))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mpv_status(state: State<'_, AppState>) -> Result<PlayerStatus, String> {
    let mpv = state.mpv.clone();
    tokio::task::spawn_blocking(move || mpv.get_status())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn toggle_fullscreen(window: WebviewWindow, state: State<'_, AppState>) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let cur = window.is_fullscreen().unwrap_or(false);
        let next = !cur;
        window.set_fullscreen(next).map_err(|e| e.to_string())?;
        state.mpv.sync_bounds();
        Ok(next)
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, state);
        Ok(true)
    }
}

#[tauri::command]
async fn get_person_detail(
    state: State<'_, AppState>,
    person_id: i64,
) -> Result<Option<PersonDetail>, String> {
    Ok(fetch_tmdb_person_detail(&state.client, person_id).await)
}

#[tauri::command]
async fn get_hero_logo(
    state: State<'_, AppState>,
    tmdb_id: i64,
    kind: String,
) -> Result<Option<String>, String> {
    Ok(fetch_tmdb_title_logo(&state.client, tmdb_id, &kind).await)
}

#[tauri::command]
async fn recover_missing_poster(
    state: State<'_, AppState>,
    title: String,
    year: Option<String>,
    kind: String,
) -> Result<Option<String>, String> {
    let cache_key = format!("poster_{}", norm_search(&title));
    let cached = {
        let k = cache_key.clone();
        tokio::task::spawn_blocking(move || db::kv_get_all().get(&k).cloned())
            .await
            .ok()
            .flatten()
    };
    if let Some(val) = cached {
        return Ok(if val.starts_with("http") { Some(val) } else { None });
    }
    let found = recover_poster_from_tmdb(&state.client, &title, year.as_deref(), &kind).await;
    let to_store = found.clone().unwrap_or_else(|| "NONE".to_string());
    tokio::task::spawn_blocking(move || {
        let _ = db::kv_set(&cache_key, &to_store);
    });
    Ok(found)
}

#[tauri::command]
async fn load_stremio_addon(
    state: State<'_, AppState>,
    manifest_url: String,
) -> Result<Vec<CatalogRow>, String> {
    Ok(fetch_stremio_addon_rows(&state.client, &manifest_url).await)
}

#[tauri::command]
async fn probe_live_channels(
    state: State<'_, AppState>,
    channels: Vec<(String, String)>,
) -> Result<Vec<ChannelProbeResult>, String> {
    let client = state.client.clone();
    let sem = Arc::new(tokio::sync::Semaphore::new(10));
    let mut handles = Vec::with_capacity(channels.len());
    for (id, url) in channels {
        let c = client.clone();
        let s = Arc::clone(&sem);
        handles.push(tokio::spawn(async move {
            let _permit = s.acquire().await;
            // Probe without Range header (many IPTV panels reject Range with 403/405!)
            // reqwest::send() resolves immediately when HTTP status headers arrive,
            // without downloading the live stream body.
            let ok = match c
                .get(&url)
                .timeout(std::time::Duration::from_secs(5))
                .send()
                .await
            {
                Ok(r) => {
                    let st = r.status().as_u16();
                    st >= 200 && st < 400
                }
                Err(_) => false,
            };
            ChannelProbeResult { id, alive: ok }
        }));
    }
    let mut out = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(r) = h.await {
            out.push(r);
        }
    }
    Ok(out)
}

#[tauri::command]
fn get_download_progress(state: State<'_, AppState>) -> DownloadProgress {
    let dl = state.download.downloaded_bytes.load(Ordering::Relaxed);
    let tot = state.download.total_bytes.load(Ordering::Relaxed);
    let active = state.download.active.load(Ordering::Relaxed);
    let pct = if tot > 0 {
        (dl as f64 / tot as f64 * 100.0).min(100.0)
    } else {
        0.0
    };
    DownloadProgress {
        active,
        downloaded_mb: dl as f64 / (1024.0 * 1024.0),
        total_mb: tot as f64 / (1024.0 * 1024.0),
        percent: pct,
        status: state
            .download
            .status
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default(),
        file_path: state
            .download
            .file_path
            .lock()
            .ok()
            .and_then(|g| g.clone()),
    }
}

#[tauri::command]
fn cancel_download(state: State<'_, AppState>) {
    state.download.cancel.store(true, Ordering::Relaxed);
}

#[tauri::command]
async fn download_stream(
    state: State<'_, AppState>,
    url: String,
    title: String,
) -> Result<String, String> {
    if state.download.active.swap(true, Ordering::SeqCst) {
        return Err("Ya hay una descarga en curso.".to_string());
    }
    state.download.cancel.store(false, Ordering::Relaxed);
    state.download.downloaded_bytes.store(0, Ordering::Relaxed);
    state.download.total_bytes.store(0, Ordering::Relaxed);
    if let Ok(mut s) = state.download.status.lock() {
        *s = "Conectando...".to_string();
    }
    if let Ok(mut p) = state.download.file_path.lock() {
        *p = None;
    }

    let dl_dir = dirs::download_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("SuperTV");
    if let Err(e) = std::fs::create_dir_all(&dl_dir) {
        state.download.active.store(false, Ordering::SeqCst);
        return Err(e.to_string());
    }
    let safe: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect();
    let ext = if url.to_lowercase().contains(".mkv") {
        "mkv"
    } else if url.to_lowercase().contains(".ts") {
        "ts"
    } else {
        "mp4"
    };
    let out_path = dl_dir.join(format!("{}.{}", safe.trim(), ext));
    let out_str = out_path.to_string_lossy().into_owned();

    let client = state.client.clone();
    let tracker = Arc::clone(&state.download);
    let url_clone = url.clone();
    let out_path_clone = out_path.clone();

    tokio::spawn(async move {
        let res = async {
            let mut resp = client
                .get(&url_clone)
                .timeout(std::time::Duration::from_secs(7200))
                .send()
                .await
                .map_err(|e| format!("Error de conexión: {}", e))?;
            if !resp.status().is_success() {
                return Err(format!("HTTP {}", resp.status()));
            }
            if let Some(len) = resp.content_length() {
                tracker.total_bytes.store(len, Ordering::Relaxed);
            }
            let mut file = tokio::fs::File::create(&out_path_clone)
                .await
                .map_err(|e| format!("No se pudo crear archivo: {}", e))?;

            while let Some(chunk) = resp
                .chunk()
                .await
                .map_err(|e| format!("Error leyendo stream: {}", e))?
            {
                if tracker.cancel.load(Ordering::Relaxed) {
                    drop(file);
                    let _ = tokio::fs::remove_file(&out_path_clone).await;
                    return Err("Descarga cancelada".to_string());
                }
                file.write_all(&chunk)
                    .await
                    .map_err(|e| format!("Error escribiendo disco: {}", e))?;
                let cur = tracker
                    .downloaded_bytes
                    .fetch_add(chunk.len() as u64, Ordering::Relaxed)
                    + chunk.len() as u64;
                let tot = tracker.total_bytes.load(Ordering::Relaxed);
                let mb = cur as f64 / (1024.0 * 1024.0);
                if let Ok(mut st) = tracker.status.lock() {
                    if tot > 0 {
                        let pct = (cur as f64 / tot as f64 * 100.0).min(100.0);
                        *st = format!("{:.0}% ({:.1} MB)", pct, mb);
                    } else {
                        *st = format!("{:.1} MB", mb);
                    }
                }
            }
            file.flush().await.ok();
            Ok(out_path_clone.to_string_lossy().into_owned())
        }
        .await;

        match res {
            Ok(p) => {
                if let Ok(mut fp) = tracker.file_path.lock() {
                    *fp = Some(p);
                }
                if let Ok(mut st) = tracker.status.lock() {
                    *st = "Descargado".to_string();
                }
            }
            Err(err) => {
                if let Ok(mut st) = tracker.status.lock() {
                    *st = err;
                }
            }
        }
        tracker.active.store(false, Ordering::SeqCst);
    });

    Ok(out_str)
}

#[tauri::command]
async fn mpv_get_stats(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let mpv = state.mpv.clone();
    let gpu_name = state.gpu.name.clone();
    let tele = state.fast_stream.get_telemetry();
    let live = state.fast_stream.get_live_telemetry();
    tokio::task::spawn_blocking(move || {
        let mut v = mpv.get_stats();
        if let Some(obj) = v.as_object_mut() {
            obj.insert("gpu_name".to_string(), serde_json::json!(gpu_name));
            obj.insert("resolve_ms".to_string(), serde_json::json!(tele.resolve_ms));
            obj.insert("cache_hit".to_string(), serde_json::json!(tele.cache_hit));
            obj.insert(
                "live_resolve_ms".to_string(),
                serde_json::json!(live.resolve_ms),
            );
            obj.insert(
                "live_cache_hit".to_string(),
                serde_json::json!(live.cache_hit),
            );
        }
        v
    })
    .await
    .map_err(|e| e.to_string())
}

/* ───────── SECOND NATIVE LIBMPV FOR DUAL-SCREEN LIVE TV ("VISTA DOBLE") ───────── */
#[tauri::command]
async fn mpv2_open(
    state: State<'_, AppState>,
    window: WebviewWindow,
    url: String,
    user_agent: Option<String>,
    referer: Option<String>,
    muted: Option<bool>,
    x: Option<i32>,
    y: Option<i32>,
    w: Option<i32>,
    h: Option<i32>,
) -> Result<(), String> {
    #[cfg(windows)]
    let hwnd = window.hwnd().map_err(|e| format!("HWND error: {}", e))?.0 as isize;
    #[cfg(not(windows))]
    let hwnd: isize = 0;
    let res_dir = window.app_handle().path().resource_dir().ok();
    let mpv2 = state.mpv2.clone();
    tokio::task::spawn_blocking(move || {
        #[cfg(windows)]
        mpv2.ensure_init(hwnd, res_dir)?;
        #[cfg(not(windows))]
        let _ = (hwnd, res_dir);
        if let (Some(x), Some(y), Some(w), Some(h)) = (x, y, w, h) {
            mpv2.set_rect(x, y, w, h, true);
        }
        mpv2.open(
            &url,
            user_agent.as_deref(),
            referer.as_deref(),
            true,
            muted.unwrap_or(true),
            None,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn mpv2_set_rect(state: State<'_, AppState>, x: i32, y: i32, w: i32, h: i32, visible: bool) -> Result<(), String> {
    let mpv2 = state.mpv2.clone();
    tokio::task::spawn_blocking(move || mpv2.set_rect(x, y, w, h, visible))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv2_set_mute(state: State<'_, AppState>, muted: bool) -> Result<(), String> {
    let mpv2 = state.mpv2.clone();
    tokio::task::spawn_blocking(move || mpv2.set_mute(muted))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn mpv2_stop(state: State<'_, AppState>) -> Result<(), String> {
    let mpv2 = state.mpv2.clone();
    tokio::task::spawn_blocking(move || mpv2.stop())
        .await
        .map_err(|e| e.to_string())
}

/* ───────── SQLITE: WATCH PROGRESS, SERVER RANKING, EPG SEARCH, KV, OFFLINE DOWNLOADS ───────── */
#[tauri::command]
async fn save_watch_progress(row: db::WatchProgressRow) -> Result<(), String> {
    tokio::task::spawn_blocking(move || db::save_watch_progress(&row))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_watch_progress_list(profile_id: String) -> Result<Vec<db::WatchProgressRow>, String> {
    tokio::task::spawn_blocking(move || db::list_watch_progress(&profile_id, 24))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_item_watch_progress(
    profile_id: String,
    item_id: String,
) -> Result<Option<db::WatchProgressRow>, String> {
    tokio::task::spawn_blocking(move || db::get_watch_progress(&profile_id, &item_id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn record_server_outcome(source_key: String, success: bool, latency_ms: f64) -> Result<(), String> {
    tokio::task::spawn_blocking(move || db::record_server_outcome(&source_key, success, latency_ms))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_epg_live(query: String) -> Result<Vec<db::EpgSearchHit>, String> {
    let now_ts = chrono::Utc::now().timestamp();
    tokio::task::spawn_blocking(move || db::search_epg_programs_fts5(&query, now_ts, 40))
        .await
        .map_err(|e| e.to_string())
}

/// Finds the best matching Live TV channel across ALL loaded categories for an EPG channel key!
#[tauri::command]
async fn find_channel_by_epg_key(
    state: State<'_, AppState>,
    channel_key: String,
) -> Result<Option<(String, MediaItem)>, String> {
    let clean_key = clean_channel_logo_key(&channel_key);
    let compact_key = clean_key.replace(' ', "");
    let words: Vec<&str> = clean_key.split_whitespace().filter(|w| w.len() >= 3).collect();
    if compact_key.len() < 2 {
        return Ok(None);
    }

    let guard = state.store.read().await;
    let mut best: Option<(i32, String, MediaItem)> = None;
    for (cat_id, list) in &guard.live_by_cat {
        for ch in list {
            let c_clean = clean_channel_logo_key(&ch.title);
            let c_compact = c_clean.replace(' ', "");
            let mut score = 0;
            if c_clean == clean_key || c_compact == compact_key {
                score = 100;
            } else if c_compact.contains(&compact_key) || compact_key.contains(&c_compact) {
                if c_compact.len() >= 4 {
                    score = 75;
                }
            } else if !words.is_empty() && words.iter().all(|w| c_clean.contains(w)) {
                score = 65;
            } else if let Some(first) = words.first() {
                if first.len() >= 4 && c_clean.contains(first) {
                    score = 40;
                }
            }
            if score > 0 {
                // Prefer direct working HTTP streams slightly over unverified
                if ch.stream_url.as_deref().is_some_and(|u| u.starts_with("http")) {
                    score += 5;
                }
                if best.as_ref().is_none_or(|(bs, _, _)| score > *bs) {
                    best = Some((score, cat_id.clone(), ch.clone()));
                }
            }
        }
    }
    Ok(best.map(|(_, cat, ch)| (cat, ch)))
}

#[tauri::command]
async fn kv_save(key: String, value: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || db::kv_set(&key, &value))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn kv_load_all() -> Result<HashMap<String, String>, String> {
    tokio::task::spawn_blocking(db::kv_get_all)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn export_sqlite_backup() -> Result<String, String> {
    tokio::task::spawn_blocking(|| {
        let src = db::db_path();
        let dst_dir = dirs::download_dir().unwrap_or_else(std::env::temp_dir).join("SuperTV");
        std::fs::create_dir_all(&dst_dir).map_err(|e| e.to_string())?;
        let dst = dst_dir.join("supertv_backup.db");
        std::fs::copy(&src, &dst).map_err(|e| e.to_string())?;
        Ok(dst.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_offline_downloads() -> Result<Vec<db::OfflineDownloadRow>, String> {
    tokio::task::spawn_blocking(db::list_downloads)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pause_offline_download(state: State<'_, AppState>) -> Result<(), String> {
    state.download.cancel.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
async fn delete_offline_download(id: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        if let Some(fp) = db::delete_download_row(&id) {
            let _ = std::fs::remove_file(fp);
        }
    })
    .await
    .map_err(|e| e.to_string())
}

/// Resumable offline download (supports HTTP Range: bytes=<offset>- and persists progress to SQLite!)
#[tauri::command]
async fn start_resumable_download(
    state: State<'_, AppState>,
    id: String,
    title: String,
    poster_url: Option<String>,
    url: String,
) -> Result<String, String> {
    if state.download.active.swap(true, Ordering::SeqCst) {
        return Err("Ya hay una descarga en curso. Páusala primero para iniciar otra.".to_string());
    }
    state.download.cancel.store(false, Ordering::SeqCst);

    let dl_dir = dirs::download_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("SuperTV");
    let _ = std::fs::create_dir_all(&dl_dir);

    let safe_name: String = title
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == ' ' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let ext = if url.contains(".mkv") { "mkv" } else if url.contains(".ts") { "ts" } else { "mp4" };
    let out_path = dl_dir.join(format!("{}.{}", safe_name.trim(), ext));
    let out_str = out_path.to_string_lossy().into_owned();

    // Check existing partial bytes on disk for true HTTP Range resume!
    let existing_bytes = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
    state.download.downloaded_bytes.store(existing_bytes, Ordering::SeqCst);
    state.download.total_bytes.store(0, Ordering::SeqCst);
    if let Ok(mut st) = state.download.status.lock() {
        *st = if existing_bytes > 0 {
            format!("Reanudando ({:.1} MB)...", existing_bytes as f64 / (1024.0 * 1024.0))
        } else {
            "Iniciando descarga...".to_string()
        };
    }

    let client = state.client.clone();
    let tracker = Arc::clone(&state.download);
    let out_path_clone = out_path.clone();
    let dl_id = id.clone();
    let dl_title = title.clone();
    let dl_poster = poster_url.clone();
    let dl_url = url.clone();

    tokio::spawn(async move {
        let now = chrono::Utc::now().timestamp();
        let _ = db::upsert_download(&db::OfflineDownloadRow {
            id: dl_id.clone(),
            title: dl_title.clone(),
            poster_url: dl_poster.clone(),
            stream_url: dl_url.clone(),
            file_path: out_path_clone.to_string_lossy().into_owned(),
            downloaded_bytes: existing_bytes,
            total_bytes: 0,
            status: "downloading".to_string(),
            updated_at: now,
        });

        let res: Result<String, String> = async {
            let mut req = client.get(&dl_url).timeout(Duration::from_secs(7200));
            if existing_bytes > 0 {
                req = req.header("Range", format!("bytes={}-", existing_bytes));
            }
            let mut resp = req.send().await.map_err(|e| format!("Error red: {}", e))?;
            let status_code = resp.status();
            let resumed = status_code == reqwest::StatusCode::PARTIAL_CONTENT;
            if !status_code.is_success() {
                return Err(format!("HTTP {}", status_code));
            }
            let content_len = resp.content_length().unwrap_or(0);
            let total_len = if resumed { existing_bytes + content_len } else { content_len };
            tracker.total_bytes.store(total_len, Ordering::Relaxed);

            let mut file = if resumed && existing_bytes > 0 {
                tokio::fs::OpenOptions::new()
                    .append(true)
                    .open(&out_path_clone)
                    .await
                    .map_err(|e| format!("Error abriendo archivo: {}", e))?
            } else {
                tracker.downloaded_bytes.store(0, Ordering::SeqCst);
                tokio::fs::File::create(&out_path_clone)
                    .await
                    .map_err(|e| format!("Error creando archivo: {}", e))?
            };

            let mut last_db_save = Instant::now();
            while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Error stream: {}", e))? {
                if tracker.cancel.load(Ordering::Relaxed) {
                    file.flush().await.ok();
                    let cur = tracker.downloaded_bytes.load(Ordering::Relaxed);
                    let _ = db::upsert_download(&db::OfflineDownloadRow {
                        id: dl_id.clone(),
                        title: dl_title.clone(),
                        poster_url: dl_poster.clone(),
                        stream_url: dl_url.clone(),
                        file_path: out_path_clone.to_string_lossy().into_owned(),
                        downloaded_bytes: cur,
                        total_bytes: total_len,
                        status: "paused".to_string(),
                        updated_at: chrono::Utc::now().timestamp(),
                    });
                    return Err("Descarga pausada".to_string());
                }
                file.write_all(&chunk).await.map_err(|e| format!("Error disco: {}", e))?;
                let cur = tracker.downloaded_bytes.fetch_add(chunk.len() as u64, Ordering::Relaxed)
                    + chunk.len() as u64;
                let mb = cur as f64 / (1024.0 * 1024.0);
                if let Ok(mut st) = tracker.status.lock() {
                    if total_len > 0 {
                        let pct = (cur as f64 / total_len as f64 * 100.0).min(100.0);
                        *st = format!("{:.0}% ({:.1} MB)", pct, mb);
                    } else {
                        *st = format!("{:.1} MB", mb);
                    }
                }
                if last_db_save.elapsed() >= Duration::from_secs(3) {
                    last_db_save = Instant::now();
                    let _ = db::upsert_download(&db::OfflineDownloadRow {
                        id: dl_id.clone(),
                        title: dl_title.clone(),
                        poster_url: dl_poster.clone(),
                        stream_url: dl_url.clone(),
                        file_path: out_path_clone.to_string_lossy().into_owned(),
                        downloaded_bytes: cur,
                        total_bytes: total_len,
                        status: "downloading".to_string(),
                        updated_at: chrono::Utc::now().timestamp(),
                    });
                }
            }
            file.flush().await.ok();
            let final_bytes = tracker.downloaded_bytes.load(Ordering::Relaxed);
            let _ = db::upsert_download(&db::OfflineDownloadRow {
                id: dl_id.clone(),
                title: dl_title.clone(),
                poster_url: dl_poster.clone(),
                stream_url: dl_url.clone(),
                file_path: out_path_clone.to_string_lossy().into_owned(),
                downloaded_bytes: final_bytes,
                total_bytes: total_len.max(final_bytes),
                status: "completed".to_string(),
                updated_at: chrono::Utc::now().timestamp(),
            });
            Ok(out_path_clone.to_string_lossy().into_owned())
        }
        .await;

        match res {
            Ok(p) => {
                if let Ok(mut fp) = tracker.file_path.lock() {
                    *fp = Some(p);
                }
                if let Ok(mut st) = tracker.status.lock() {
                    *st = "Descargado".to_string();
                }
            }
            Err(err) => {
                if let Ok(mut st) = tracker.status.lock() {
                    *st = err;
                }
            }
        }
        tracker.active.store(false, Ordering::SeqCst);
    });

    Ok(out_str)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mpv = Arc::new(MpvController::new());
    let mpv2 = Arc::new(MpvController::new());
    let magis = Arc::new(MagisBackend::new());
    let smtc = Arc::new(media_controls::SmtcController::new());
    let epg_store = Arc::new(epg::EpgStore::new());
    let app_hub = Arc::new(hub::AppHub::new());
    let client = build_http_client();
    let img_client = client.clone();
    let hub_client = client.clone();
    let detected_gpu = gpu_detect::detect_primary_gpu();
    let gpu_for_hub = detected_gpu.clone();
    let mpv_ev = Arc::clone(&mpv);
    let mpv2_ev = Arc::clone(&mpv2);
    let magis_ev = Arc::clone(&magis);
    let smtc_setup = Arc::clone(&smtc);
    let epg_setup = Arc::clone(&epg_store);
    let hub_setup = Arc::clone(&app_hub);

    let state = AppState {
        client,
        mpv,
        mpv2,
        magis,
        download: Arc::new(DownloadTracker::default()),
        epg: epg_store,
        smtc,
        hub: app_hub,
        fast_stream: Arc::new(fast_stream::FastStreamEngine::new()),
        gpu: detected_gpu,
        live_prefetch: Arc::new(RwLock::new(HashMap::new())),
        pip_active: AtomicBool::new(false),
        pip_saved_bounds: std::sync::Mutex::new(None),
        store: Arc::new(RwLock::new(CatalogStore {
            vod: vec![],
            live_by_cat: HashMap::new(),
            live_categories: vec![],
            custom_m3u: vec![],
            iptv_logos: HashMap::new(),
        })),
    };

    tauri::Builder::default()
        .manage(state)
        .register_asynchronous_uri_scheme_protocol("supertvimg", move |_ctx, request, responder| {
            let uri_str = request.uri().to_string();
            let query = uri_str.split_once('?').map(|(_, q)| q).unwrap_or("");
            let mut raw_u = String::new();
            let mut max_w: u32 = 260;
            for pair in query.split('&') {
                if let Some((k, v)) = pair.split_once('=') {
                    if k == "u" {
                        if let Ok(decoded) = urlencoding::decode(v) {
                            raw_u = decoded.into_owned();
                        }
                    } else if k == "w" {
                        max_w = v.parse::<u32>().unwrap_or(260).clamp(120, 1280);
                    }
                }
            }
            let c = img_client.clone();
            tauri::async_runtime::spawn(async move {
                match img_cache::get_or_fetch_image(&c, &raw_u, max_w).await {
                    Ok((bytes, mime)) => {
                        let resp = tauri::http::Response::builder()
                            .status(200)
                            .header("Content-Type", mime)
                            .header("Cache-Control", "public, max-age=604800")
                            .header("Access-Control-Allow-Origin", "*")
                            .body(bytes)
                            .unwrap();
                        responder.respond(resp);
                    }
                    Err(_) => {
                        let resp = tauri::http::Response::builder()
                            .status(404)
                            .header("Access-Control-Allow-Origin", "*")
                            .body(Vec::new())
                            .unwrap();
                        responder.respond(resp);
                    }
                }
            });
        })
        .setup(move |app| {
            #[cfg(windows)]
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(hwnd) = win.hwnd() {
                    smtc_setup.attach(app.handle().clone(), hwnd.0 as isize);
                }
            }
            hub_setup.spawn_coordinator(
                app.handle().clone(),
                hub_client,
                Arc::clone(&smtc_setup),
                Arc::clone(&epg_setup),
            );
            hub_setup.emit(hub::HubEvent::GpuProfileDetected { info: gpu_for_hub });
            Ok(())
        })
        .on_window_event(move |_window, event| match event {
            WindowEvent::Moved(_)
            | WindowEvent::Resized(_)
            | WindowEvent::Focused(_)
            | WindowEvent::ScaleFactorChanged { .. } => {
                mpv_ev.sync_bounds();
                mpv2_ev.sync_bounds();
            }
            WindowEvent::Destroyed => {
                mpv_ev.shutdown();
                mpv2_ev.shutdown();
                magis_ev.shutdown();
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            check_app_update,
            install_app_update,
            load_cached_catalog,
            load_all_catalogs,
            get_catalog_view,
            get_service_sections,
            get_popular_items,
            search_catalog,
            get_live_channels,
            resolve_live_channel,
            prefetch_live_channels,
            get_epg_now_next,
            search_epg_live,
            find_channel_by_epg_key,
            get_detected_gpu,
            set_now_playing_os,
            toggle_pip_mode,
            pip_start_drag,
            pip_start_resize,
            mpv_get_stats,
            mpv2_open,
            mpv2_set_rect,
            mpv2_set_mute,
            mpv2_stop,
            save_watch_progress,
            get_watch_progress_list,
            get_item_watch_progress,
            record_server_outcome,
            kv_save,
            kv_load_all,
            export_sqlite_backup,
            list_offline_downloads,
            pause_offline_download,
            delete_offline_download,
            start_resumable_download,
            probe_live_channels,
            get_person_detail,
            get_hero_logo,
            recover_missing_poster,
            load_stremio_addon,
            magis_reset_identity,
            add_custom_m3u,
            get_detail_meta,
            get_series_episodes,
            resolve_episode,
            resolve_playable,
            prefetch_vod_servers,
            prefetch_episode_servers,
            mpv_set_buffer_profile,
            mpv_open,
            mpv_set_rect,
            mpv_stop,
            mpv_toggle_pause,
            mpv_set_mute,
            mpv_seek,
            mpv_set_volume,
            mpv_set_speed,
            mpv_set_fit_mode,
            mpv_set_audio_delay,
            mpv_set_sub_delay,
            mpv_add_sub_url,
            mpv_set_audio,
            mpv_set_sub,
            mpv_set_gpu,
            mpv_apply_scaling,
            mpv_apply_custom_shaders,
            mpv_status,
            toggle_fullscreen,
            download_stream,
            get_download_progress,
            cancel_download,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Super TV Tauri");
}
