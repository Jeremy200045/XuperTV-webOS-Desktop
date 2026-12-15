use crate::models::*;
use reqwest::Client;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::time::Duration;

pub const STARLATINO_SOURCE_ID: &str = "starlatino_xtream";
pub const TMDB_SOURCE_ID: &str = "tmdb_tercero";
pub const LAMOVIE_SOURCE_ID: &str = "lamovie_api";
pub const ANDROIDLATINO_CAT_ID: &str = "androidlatino_live";

struct EnvStr(&'static str);
impl std::fmt::Display for EnvStr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&crate::env_config::get(self.0, ""))
    }
}

const STARLATINO_BASE: EnvStr = EnvStr("STARLATINO_BASE");
const STARLATINO_USER: EnvStr = EnvStr("STARLATINO_USER");
const STARLATINO_PASS: EnvStr = EnvStr("STARLATINO_PASS");

const TMDB_API_KEY: EnvStr = EnvStr("TMDB_API_KEY");
const TMDB_BASE: &str = "https://api.themoviedb.org/3";
const TMDB_IMG_POSTER: &str = "https://image.tmdb.org/t/p/w342";
const TMDB_IMG_BACKDROP: &str = "https://image.tmdb.org/t/p/w1280";
const TMDB_IMG_PROFILE: &str = "https://image.tmdb.org/t/p/w185";
const LAMOVIE_BASE: EnvStr = EnvStr("LAMOVIE_BASE");
const VLC_UA: &str = "VLC/3.0.20 LibVLC/3.0.20";

pub fn build_http_client() -> Client {
    Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(28))
        .connect_timeout(Duration::from_secs(10))
        .tcp_nodelay(true)
        .pool_max_idle_per_host(12)
        .pool_idle_timeout(Duration::from_secs(90))
        .user_agent(VLC_UA)
        .build()
        .expect("reqwest client")
}

pub fn norm_search(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.to_lowercase().chars() {
        let mapped = match ch {
            'á' | 'à' | 'ä' | 'â' | 'ã' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            c if c.is_ascii_alphanumeric() => c,
            _ => ' ',
        };
        out.push(mapped);
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn detect_anime(title: &str, group: &str) -> bool {
    let h = format!("{} {}", title, group).to_lowercase();
    const KEYS: &[&str] = &[
        "anime", "dragon ball", "dragonball", "naruto", "one piece", "bleach",
        "demon slayer", "kimetsu", "jujutsu", "attack on titan", "shingeki",
        "evangelion", "chainsaw man", "saint seiya", "ghibli", "one punch",
        "my hero academia", "hunter x hunter", "death note", "fullmetal",
        "sailor moon", "pokemon", "pokémon", "digimon", "crunchyroll",
    ];
    KEYS.iter().any(|k| h.contains(k))
}

pub fn detect_kids(title: &str, group: &str) -> bool {
    if detect_anime(title, group) {
        return false;
    }
    let h = format!("{} {}", title, group).to_lowercase();
    const KEYS: &[&str] = &[
        "infantil", "kids", "niños", "dibujos", "caricaturas", "disney",
        "pixar", "dreamworks", "nickelodeon", "paw patrol", "peppa", "bluey",
        "bob esponja", "spongebob", "looney tunes", "tom y jerry", "barbie",
        "minions", "frozen", "toy story", "animadas",
    ];
    KEYS.iter().any(|k| h.contains(k))
}

fn is_adult_category(group: &str) -> bool {
    let g = group.to_lowercase();
    g.contains("adulto") || g.contains("hentai") || g.contains("xxx")
}

pub fn matches_service(item: &MediaItem, service_id: &str) -> bool {
    if service_id == "all" || service_id.is_empty() {
        return true;
    }
    let hay = format!(
        "{} {} {}",
        item.group.as_deref().unwrap_or(""),
        item.source_name,
        item.title
    )
    .to_lowercase();
    let aliases: &[&str] = match service_id {
        "netflix" => &["netflix"],
        "appletv" => &["apple tv", "appletv"],
        "disney" => &["disney", "marvel", "star wars", "star plus", "pixar"],
        "max" => &["hbo", "max", "dc universe"],
        "hulu" => &["hulu"],
        "prime" => &["prime video", "amazon"],
        "paramount" => &["paramount"],
        "crunchyroll" => &["crunchyroll", "anime", "dragonball"],
        _ => return true,
    };
    aliases.iter().any(|a| hay.contains(a))
}

fn vlc_headers() -> HashMap<String, String> {
    let mut h = HashMap::new();
    h.insert("User-Agent".to_string(), VLC_UA.to_string());
    h
}

pub fn primary_group_name(raw: Option<&str>) -> String {
    let trimmed = raw.unwrap_or("").trim();
    if trimmed.is_empty() {
        return "General".to_string();
    }
    let first = trimmed.split(';').next().unwrap_or(trimmed).trim();
    if first.is_empty() {
        trimmed.to_string()
    } else {
        first.to_string()
    }
}

/// Loads ALL StarLatino Xtream movies (10,566+), series (2,384+), and live TV channels.
static EDGE_BOOTSTRAP_CACHE: once_cell::sync::Lazy<tokio::sync::Mutex<Option<(std::time::Instant, Value)>>> =
    once_cell::sync::Lazy::new(|| tokio::sync::Mutex::new(None));

async fn fetch_edge_bootstrap(client: &Client) -> Option<Value> {
    {
        let guard = EDGE_BOOTSTRAP_CACHE.lock().await;
        if let Some((ts, val)) = guard.as_ref() {
            if ts.elapsed() < Duration::from_secs(60) {
                return Some(val.clone());
            }
        }
    }
    let edge_url = crate::env_config::get(
        "SUPERTV_EDGE_CATALOG_URL",
        "https://supertv-v3-worker.supertv-jeremy.workers.dev/api/bootstrap",
    );
    if !edge_url.starts_with("https://") {
        return None;
    }
    let resp = client
        .get(&edge_url)
        .timeout(Duration::from_secs(7))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let v: Value = resp.json().await.ok()?;
    let mut guard = EDGE_BOOTSTRAP_CACHE.lock().await;
    *guard = Some((std::time::Instant::now(), v.clone()));
    Some(v)
}

async fn try_load_starlatino_from_edge(
    client: &Client,
) -> Option<(Vec<MediaItem>, Vec<MediaItem>, Vec<MediaItem>)> {
    let v = fetch_edge_bootstrap(client).await?;
    let parse_vec = |key: &str| -> Vec<MediaItem> {
        v.get(key)
            .and_then(|arr| serde_json::from_value::<Vec<MediaItem>>(arr.clone()).ok())
            .unwrap_or_default()
    };
    let movies = parse_vec("movies");
    let series = parse_vec("series");
    let live = parse_vec("live");
    if movies.is_empty() && series.is_empty() && live.is_empty() {
        return None;
    }
    Some((movies, series, live))
}

pub async fn load_starlatino(
    client: &Client,
) -> (Vec<MediaItem>, Vec<MediaItem>, Vec<MediaItem>) {
    // Fast-path: 1 single Edge-cached HTTPS call via Cloudflare (~150-400ms instead of 6 slow Xtream calls).
    // Video playback URLs still point directly to StarLatino from the user's PC (zero 403!).
    if let Some(edge) = try_load_starlatino_from_edge(client).await {
        return edge;
    }

    let api = format!(
        "{}/player_api.php?username={}&password={}",
        STARLATINO_BASE, STARLATINO_USER, STARLATINO_PASS
    );

    let u_vc = format!("{}&action=get_vod_categories", api);
    let u_sc = format!("{}&action=get_series_categories", api);
    let u_lc = format!("{}&action=get_live_categories", api);
    let u_vod = format!("{}&action=get_vod_streams", api);
    let u_ser = format!("{}&action=get_series", api);
    let u_live = format!("{}&action=get_live_streams", api);

    let (vc_res, sc_res, lc_res, vod_res, ser_res, live_res) = tokio::join!(
        fetch_json_array(client, &u_vc),
        fetch_json_array(client, &u_sc),
        fetch_json_array(client, &u_lc),
        fetch_json_array(client, &u_vod),
        fetch_json_array(client, &u_ser),
        fetch_json_array(client, &u_live),
    );

    let vod_cats = build_cat_map(&vc_res);
    let ser_cats = build_cat_map(&sc_res);
    let live_cats = build_cat_map(&lc_res);

    let mut vod_raw = vod_res;
    vod_raw.sort_by(|a, b| {
        let av = a.get("added").and_then(|v| v.as_str()).and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
        let bv = b.get("added").and_then(|v| v.as_str()).and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
        bv.cmp(&av)
    });

    let mut ser_raw = ser_res;
    ser_raw.sort_by(|a, b| {
        let av = a.get("last_modified").and_then(|v| v.as_str()).and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
        let bv = b.get("last_modified").and_then(|v| v.as_str()).and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
        bv.cmp(&av)
    });

    let hdrs = vlc_headers();
    let mut movies = Vec::with_capacity(vod_raw.len());
    for raw in vod_raw {
        let sid = val_str(&raw, "stream_id");
        if sid.is_empty() {
            continue;
        }
        let title = val_str(&raw, "name");
        if title.is_empty() {
            continue;
        }
        let cat_id = val_str(&raw, "category_id");
        let group = vod_cats.get(&cat_id).cloned().unwrap_or_else(|| "Películas".to_string());
        if is_adult_category(&group) {
            continue;
        }
        let ext = {
            let e = val_str(&raw, "container_extension");
            if e.is_empty() { "mp4".to_string() } else { e }
        };
        let poster = val_str(&raw, "stream_icon");
        let rating = val_str(&raw, "rating");
        let is_anime = detect_anime(&title, &group);
        let is_kids = !is_anime && detect_kids(&title, &group);
        let year = extract_year(&title);
        movies.push(MediaItem {
            id: format!("{}_vod_{}", STARLATINO_SOURCE_ID, sid),
            title,
            kind: "movie".to_string(),
            source_id: STARLATINO_SOURCE_ID.to_string(),
            source_name: "StarLatino".to_string(),
            poster_url: if poster.starts_with("http") { Some(poster) } else { None },
            backdrop_url: None,
            description: None,
            rating: if !rating.is_empty() && rating != "0" { Some(rating) } else { None },
            year,
            group: Some(group),
            stream_url: Some(format!(
                "{}/movie/{}/{}/{}.{}",
                STARLATINO_BASE, STARLATINO_USER, STARLATINO_PASS, sid, ext
            )),
            http_headers: hdrs.clone(),
            tmdb_id: None,
            imdb_id: None,
            xtream_series_id: None,
            lamovie_slug: None,
            backend_content_id: None,
            is_backend_item: false,
            is_anime,
            is_kids,
        });
    }

    let mut series = Vec::with_capacity(ser_raw.len());
    for raw in ser_raw {
        let sid = val_str(&raw, "series_id");
        if sid.is_empty() {
            continue;
        }
        let title = val_str(&raw, "name");
        if title.is_empty() {
            continue;
        }
        let cat_id = val_str(&raw, "category_id");
        let group = ser_cats.get(&cat_id).cloned().unwrap_or_else(|| "Series".to_string());
        if is_adult_category(&group) {
            continue;
        }
        let cover = val_str(&raw, "cover");
        let backdrop = raw
            .get("backdrop_path")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .and_then(|v| v.as_str())
            .filter(|s| s.starts_with("http"))
            .map(|s| s.to_string());
        let plot = val_str(&raw, "plot");
        let rating = val_str(&raw, "rating");
        let rel = val_str(&raw, "releaseDate");
        let year = if rel.len() >= 4 {
            Some(rel[..4].to_string())
        } else {
            extract_year(&title)
        };
        let is_anime = detect_anime(&title, &group);
        let is_kids = !is_anime && detect_kids(&title, &group);
        series.push(MediaItem {
            id: format!("{}_series_{}", STARLATINO_SOURCE_ID, sid),
            title,
            kind: "series".to_string(),
            source_id: STARLATINO_SOURCE_ID.to_string(),
            source_name: "StarLatino".to_string(),
            poster_url: if cover.starts_with("http") { Some(cover) } else { None },
            backdrop_url: backdrop,
            description: if plot.is_empty() { None } else { Some(plot) },
            rating: if !rating.is_empty() && rating != "0" { Some(rating) } else { None },
            year,
            group: Some(group),
            stream_url: None,
            http_headers: hdrs.clone(),
            tmdb_id: None,
            imdb_id: None,
            xtream_series_id: Some(sid),
            lamovie_slug: None,
            backend_content_id: None,
            is_backend_item: false,
            is_anime,
            is_kids,
        });
    }

    let mut live = Vec::with_capacity(live_res.len());
    for raw in live_res {
        let sid = val_str(&raw, "stream_id");
        if sid.is_empty() {
            continue;
        }
        let title = val_str(&raw, "name");
        if title.is_empty() {
            continue;
        }
        let cat_id = val_str(&raw, "category_id");
        let group = live_cats.get(&cat_id).cloned().unwrap_or_else(|| "StarLatino TV".to_string());
        if is_adult_category(&group) {
            continue;
        }
        let icon = val_str(&raw, "stream_icon");
        live.push(MediaItem {
            id: format!("{}_live_{}", STARLATINO_SOURCE_ID, sid),
            title,
            kind: "live".to_string(),
            source_id: STARLATINO_SOURCE_ID.to_string(),
            source_name: "StarLatino TV".to_string(),
            poster_url: if icon.starts_with("http") { Some(icon) } else { None },
            backdrop_url: None,
            description: None,
            rating: None,
            year: None,
            group: Some(primary_group_name(Some(&group))),
            stream_url: Some(format!(
                "{}/live/{}/{}/{}.ts",
                STARLATINO_BASE, STARLATINO_USER, STARLATINO_PASS, sid
            )),
            http_headers: hdrs.clone(),
            tmdb_id: None,
            imdb_id: None,
            xtream_series_id: None,
            lamovie_slug: None,
            backend_content_id: None,
            is_backend_item: false,
            is_anime: false,
            is_kids: false,
        });
    }

    (movies, series, live)
}

pub async fn load_xtream_series_episodes(
    client: &Client,
    series_id: &str,
) -> Vec<SeriesEpisode> {
    let url = format!(
        "{}/player_api.php?username={}&password={}&action=get_series_info&series_id={}",
        STARLATINO_BASE,
        STARLATINO_USER,
        STARLATINO_PASS,
        urlencoding::encode(series_id)
    );
    let resp = match client.get(&url).send().await {
        Ok(r) if r.status().is_success() => r,
        _ => return vec![],
    };
    let data: Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return vec![],
    };
    let mut eps = Vec::new();
    if let Some(obj) = data.get("episodes").and_then(|v| v.as_object()) {
        for (season_key, ep_list) in obj {
            let s_num = season_key.parse::<i32>().unwrap_or(1);
            if let Some(arr) = ep_list.as_array() {
                for ep in arr {
                    let eid = val_str(ep, "id");
                    if eid.is_empty() {
                        continue;
                    }
                    let e_num = ep
                        .get("episode_num")
                        .and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
                        .unwrap_or(1) as i32;
                    let ext = {
                        let e = val_str(ep, "container_extension");
                        if e.is_empty() { "mp4".to_string() } else { e }
                    };
                    let title = {
                        let t = val_str(ep, "title");
                        if t.is_empty() { format!("Episodio {}", e_num) } else { t }
                    };
                    let still = ep
                        .get("info")
                        .and_then(|i| i.get("movie_image"))
                        .and_then(|v| v.as_str())
                        .filter(|s| s.starts_with("http"))
                        .map(|s| s.to_string());
                    let overview = ep
                        .get("info")
                        .and_then(|i| i.get("plot"))
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .map(|s| s.to_string());
                    eps.push(SeriesEpisode {
                        id: format!("sl_ep_{}_{}_{}", series_id, s_num, e_num),
                        title,
                        season: s_num,
                        episode: e_num,
                        stream_url: format!(
                            "{}/series/{}/{}/{}.{}",
                            STARLATINO_BASE, STARLATINO_USER, STARLATINO_PASS, eid, ext
                        ),
                        still_url: still,
                        overview,
                        lamovie_ep_path: None,
                        backend_content_id: None,
                        backend_series_id: None,
                    });
                }
            }
        }
    }
    eps.sort_by_key(|e| (e.season, e.episode));
    eps
}

/// Loads full TMDB Tercero catalog (16 categories × 2 pages, filtering out unreleased future movies!).
pub async fn load_tmdb_catalog(client: &Client) -> Vec<MediaItem> {
    if let Some(v) = fetch_edge_bootstrap(client).await {
        if let Some(items) = v
            .get("tmdb")
            .and_then(|arr| serde_json::from_value::<Vec<MediaItem>>(arr.clone()).ok())
        {
            if !items.is_empty() {
                return items;
            }
        }
    }
    let specs: &[(&str, &str, &str)] = &[
        ("/trending/all/week", "Tendencias de la semana", ""),
        ("/movie/now_playing", "Estrenos en cartelera", "movie"),
        ("/movie/popular", "Películas populares", "movie"),
        ("/movie/top_rated", "Mejor valoradas", "movie"),
        ("/discover/movie?with_genres=28&sort_by=popularity.desc", "Acción y Aventura", "movie"),
        ("/discover/movie?with_genres=878&sort_by=popularity.desc", "Ciencia Ficción", "movie"),
        ("/discover/movie?with_genres=27&sort_by=popularity.desc", "Terror y Suspenso", "movie"),
        ("/discover/movie?with_genres=35&sort_by=popularity.desc", "Comedia", "movie"),
        ("/tv/popular", "Series populares", "series"),
        ("/tv/top_rated", "Series mejor valoradas", "series"),
        ("/discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc", "Anime destacado", "series"),
        ("/discover/movie?with_genres=16&with_original_language=ja&sort_by=popularity.desc", "Películas de Anime", "movie"),
        ("/discover/movie?with_genres=16,10751&sort_by=popularity.desc", "Kids y Familia", "movie"),
        ("/discover/tv?with_genres=10762&sort_by=popularity.desc", "Series Infantiles", "series"),
        ("/discover/tv?with_genres=10766&sort_by=popularity.desc", "Telenovelas Destacadas", "series"),
        ("/discover/tv?with_original_language=ko&sort_by=popularity.desc", "K-Dramas y Novelas", "series"),
    ];

    let mut futs = Vec::new();
    for (path, label, forced_kind) in specs {
        let sep = if path.contains('?') { "&" } else { "?" };
        for page in 1..=2 {
            let url = format!(
                "{}{}{}api_key={}&language=es-MX&page={}",
                TMDB_BASE, path, sep, TMDB_API_KEY, page
            );
            let c = client.clone();
            let lbl = label.to_string();
            let fk = forced_kind.to_string();
            futs.push(tokio::spawn(async move {
                let mut items = Vec::new();
                if let Ok(resp) = c.get(&url).send().await {
                    if let Ok(json) = resp.json::<Value>().await {
                        if let Some(results) = json.get("results").and_then(|v| v.as_array()) {
                            for raw in results {
                                if let Some(item) = normalize_tmdb_item(raw, &lbl, &fk) {
                                    items.push(item);
                                }
                            }
                        }
                    }
                }
                items
            }));
        }
    }

    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for f in futs {
        if let Ok(list) = f.await {
            for item in list {
                if seen.insert(item.id.clone()) {
                    out.push(item);
                }
            }
        }
    }
    out
}

fn normalize_tmdb_item(raw: &Value, group_label: &str, forced_kind: &str) -> Option<MediaItem> {
    let id = raw.get("id").and_then(|v| v.as_i64())?;
    let kind = if !forced_kind.is_empty() {
        forced_kind.to_string()
    } else if raw.get("media_type").and_then(|v| v.as_str()) == Some("tv")
        || (raw.get("first_air_date").is_some() && raw.get("release_date").is_none())
    {
        "series".to_string()
    } else {
        "movie".to_string()
    };

    let title = raw
        .get("title")
        .or_else(|| raw.get("name"))
        .or_else(|| raw.get("original_title"))
        .or_else(|| raw.get("original_name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }

    let date_str = raw
        .get("release_date")
        .or_else(|| raw.get("first_air_date"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    // Skip unreleased future titles (2027+)
    if date_str.len() >= 4 {
        if let Ok(yr) = date_str[..4].parse::<i32>() {
            if yr > 2026 {
                return None;
            }
        }
    }
    let year = if date_str.len() >= 4 {
        Some(date_str[..4].to_string())
    } else {
        None
    };

    let poster = raw
        .get("poster_path")
        .and_then(|v| v.as_str())
        .map(|p| format!("{}{}", TMDB_IMG_POSTER, p));
    let backdrop = raw
        .get("backdrop_path")
        .and_then(|v| v.as_str())
        .map(|p| format!("{}{}", TMDB_IMG_BACKDROP, p));
    let overview = raw
        .get("overview")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string());
    let vote = raw.get("vote_average").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let rating = if vote > 0.0 {
        Some(format!("{:.1}", vote))
    } else {
        None
    };

    let orig_lang = raw.get("original_language").and_then(|v| v.as_str()).unwrap_or("");
    let genre_ids: Vec<i64> = raw
        .get("genre_ids")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(|x| x.as_i64()).collect())
        .unwrap_or_default();
    let is_anim = genre_ids.contains(&16);
    let is_anime = (is_anim && orig_lang == "ja") || detect_anime(&title, group_label);
    let is_kids = !is_anime && (genre_ids.contains(&10762) || genre_ids.contains(&10751) || is_anim);

    Some(MediaItem {
        id: format!("tmdb_{}_{}", kind, id),
        title,
        kind,
        source_id: TMDB_SOURCE_ID.to_string(),
        source_name: "Catálogo Tercero (TMDB)".to_string(),
        poster_url: poster,
        backdrop_url: backdrop,
        description: overview,
        rating,
        year,
        group: Some(group_label.to_string()),
        stream_url: None,
        http_headers: HashMap::new(),
        tmdb_id: Some(id),
        imdb_id: None,
        xtream_series_id: None,
        lamovie_slug: None,
        backend_content_id: None,
        is_backend_item: false,
        is_anime,
        is_kids,
    })
}

/// Fetches official TMDB title logo, director/creator, cast, and similar titles for DetailScreen!
pub async fn fetch_tmdb_detail_meta(
    client: &Client,
    title: &str,
    kind: &str,
    year: Option<&str>,
    tmdb_id: Option<i64>,
) -> DetailMeta {
    let tid = match tmdb_id {
        Some(id) => Some(id),
        None => find_tmdb_id(client, title, kind, year).await,
    };
    let Some(id) = tid else {
        return DetailMeta {
            tmdb_id: None,
            imdb_id: None,
            author: None,
            logo_url: None,
            backdrop_url: None,
            overview: None,
            rating: None,
            year: year.map(|s| s.to_string()),
            people: vec![],
            similar: vec![],
        };
    };

    let tmdb_type = if kind == "series" { "tv" } else { "movie" };
    let url = format!(
        "{}/{}/{}?api_key={}&language=es-MX&append_to_response=credits,external_ids,similar,images&include_image_language=es,en,null",
        TMDB_BASE, tmdb_type, id, TMDB_API_KEY
    );
    let data: Value = match client.get(&url).send().await {
        Ok(r) => r.json().await.unwrap_or(Value::Null),
        Err(_) => Value::Null,
    };

    let imdb_id = data
        .get("imdb_id")
        .or_else(|| data.get("external_ids").and_then(|e| e.get("imdb_id")))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let mut author: Option<String> = None;
    let mut people = Vec::new();
    if let Some(crew) = data.get("credits").and_then(|c| c.get("crew")).and_then(|v| v.as_array()) {
        for m in crew {
            if m.get("job").and_then(|v| v.as_str()) == Some("Director") {
                if let Some(name) = m.get("name").and_then(|v| v.as_str()) {
                    author = Some(name.to_string());
                    people.push(PersonCredit {
                        id: m.get("id").and_then(|v| v.as_i64()).unwrap_or(0),
                        name: name.to_string(),
                        role: "Dirección".to_string(),
                        profile_url: m
                            .get("profile_path")
                            .and_then(|v| v.as_str())
                            .map(|p| format!("{}{}", TMDB_IMG_PROFILE, p)),
                    });
                    break;
                }
            }
        }
    }
    if author.is_none() {
        if let Some(creators) = data.get("created_by").and_then(|v| v.as_array()) {
            let names: Vec<&str> = creators
                .iter()
                .filter_map(|c| c.get("name").and_then(|v| v.as_str()))
                .take(2)
                .collect();
            if !names.is_empty() {
                author = Some(names.join(", "));
            }
        }
    }
    if let Some(cast) = data.get("credits").and_then(|c| c.get("cast")).and_then(|v| v.as_array()) {
        for m in cast.iter().take(12) {
            if let Some(name) = m.get("name").and_then(|v| v.as_str()) {
                people.push(PersonCredit {
                    id: m.get("id").and_then(|v| v.as_i64()).unwrap_or(0),
                    name: name.to_string(),
                    role: m
                        .get("character")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Elenco")
                        .to_string(),
                    profile_url: m
                        .get("profile_path")
                        .and_then(|v| v.as_str())
                        .map(|p| format!("{}{}", TMDB_IMG_PROFILE, p)),
                });
            }
        }
    }

    let logo_url = data
        .get("images")
        .and_then(|i| i.get("logos"))
        .and_then(|l| l.as_array())
        .and_then(|logos| {
            logos
                .iter()
                .find(|l| l.get("iso_639_1").and_then(|v| v.as_str()) == Some("es"))
                .or_else(|| {
                    logos
                        .iter()
                        .find(|l| l.get("iso_639_1").and_then(|v| v.as_str()) == Some("en"))
                })
                .or_else(|| logos.first())
        })
        .and_then(|l| l.get("file_path"))
        .and_then(|v| v.as_str())
        .map(|p| format!("https://image.tmdb.org/t/p/w500{}", p));

    let backdrop_url = data
        .get("backdrop_path")
        .and_then(|v| v.as_str())
        .map(|p| format!("{}{}", TMDB_IMG_BACKDROP, p));
    let overview = data
        .get("overview")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string());
    let vote = data.get("vote_average").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let rating = if vote > 0.0 { Some(format!("{:.1}", vote)) } else { None };
    let date = data
        .get("release_date")
        .or_else(|| data.get("first_air_date"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let resolved_year = if date.len() >= 4 {
        Some(date[..4].to_string())
    } else {
        year.map(|s| s.to_string())
    };

    let mut similar = Vec::new();
    if let Some(sim_arr) = data.get("similar").and_then(|s| s.get("results")).and_then(|v| v.as_array()) {
        for raw in sim_arr.iter().take(12) {
            if let Some(item) = normalize_tmdb_item(raw, "Más como esto", kind) {
                similar.push(item);
            }
        }
    }

    DetailMeta {
        tmdb_id: Some(id),
        imdb_id,
        author,
        logo_url,
        backdrop_url,
        overview,
        rating,
        year: resolved_year,
        people,
        similar,
    }
}

async fn find_tmdb_id(
    client: &Client,
    raw_title: &str,
    kind: &str,
    year: Option<&str>,
) -> Option<i64> {
    let clean = strip_year_from_title(raw_title);
    if clean.len() < 2 {
        return None;
    }
    let path = if kind == "series" { "/search/tv" } else { "/search/movie" };
    let yr_param = year
        .map(|y| {
            let k = if kind == "series" { "first_air_date_year" } else { "year" };
            format!("&{}={}", k, urlencoding::encode(y))
        })
        .unwrap_or_default();
    let url = format!(
        "{}{}?api_key={}&language=es-MX&query={}{}",
        TMDB_BASE,
        path,
        TMDB_API_KEY,
        urlencoding::encode(&clean),
        yr_param
    );
    let data: Value = client.get(&url).send().await.ok()?.json().await.ok()?;
    data.get("results")?
        .as_array()?
        .first()?
        .get("id")?
        .as_i64()
}

/// Loads LaMovie catalog (kept as its own separate server!).
pub async fn load_lamovie_catalog(client: &Client) -> Vec<MediaItem> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for (path, kind, grp) in [
        ("/peliculas?page=1", "movie", "LaMovie · Películas"),
        ("/series?page=1", "series", "LaMovie · Series"),
    ] {
        let url = format!("{}{}", LAMOVIE_BASE, path);
        if let Ok(resp) = client.get(&url).send().await {
            if let Ok(json) = resp.json::<Value>().await {
                if let Some(arr) = json
                    .get("results")
                    .or_else(|| json.get("items"))
                    .and_then(|v| v.as_array())
                {
                    for raw in arr {
                        let slug = val_str(raw, "slug");
                        let title = val_str(raw, "title");
                        if slug.is_empty() || title.is_empty() {
                            continue;
                        }
                        let id = format!("lamovie_{}_{}", kind, slug);
                        if !seen.insert(id.clone()) {
                            continue;
                        }
                        let poster = val_str(raw, "poster_tmdb")
                            .if_empty(|| val_str(raw, "image"));
                        let backdrop = val_str(raw, "backdrop");
                        let year = val_str(raw, "year");
                        let rating = val_str(raw, "rating");
                        let is_anime = detect_anime(&title, grp);
                        let is_kids = !is_anime && detect_kids(&title, grp);
                        out.push(MediaItem {
                            id,
                            title,
                            kind: kind.to_string(),
                            source_id: LAMOVIE_SOURCE_ID.to_string(),
                            source_name: "Servidor LaMovie".to_string(),
                            poster_url: if poster.starts_with("http") { Some(poster) } else { None },
                            backdrop_url: if backdrop.starts_with("http") { Some(backdrop) } else { None },
                            description: None,
                            rating: if !rating.is_empty() && rating != "0" { Some(rating) } else { None },
                            year: if year.is_empty() { None } else { Some(year) },
                            group: Some(grp.to_string()),
                            stream_url: None,
                            http_headers: vlc_headers(),
                            tmdb_id: None,
                            imdb_id: None,
                            xtream_series_id: None,
                            lamovie_slug: Some(slug),
                            backend_content_id: None,
                            is_backend_item: false,
                            is_anime,
                            is_kids,
                        });
                    }
                }
            }
        }
    }
    if out.len() < 40 {
        // Fallback: populate Servidor LaMovie with ~160 distributed TMDB titles across 6 categories
        // so LaMovie always has a rich, playable 150-200 title catalog!
        let specs: &[(&str, &str, &str)] = &[
            ("movie", "sort_by=popularity.desc&page=1", "LaMovie · Estrenos y Populares"),
            ("movie", "with_genres=28,12&sort_by=popularity.desc&page=1", "LaMovie · Acción y Aventura"),
            ("movie", "with_genres=878,14&sort_by=popularity.desc&page=1", "LaMovie · Ciencia Ficción"),
            ("movie", "with_genres=35&sort_by=popularity.desc&page=1", "LaMovie · Comedia"),
            ("movie", "with_genres=27,53&sort_by=popularity.desc&page=1", "LaMovie · Terror y Suspenso"),
            ("tv", "sort_by=popularity.desc&page=1", "LaMovie · Series Destacadas"),
            ("movie", "sort_by=vote_average.desc&vote_count.gte=500&page=1", "LaMovie · Aclamadas"),
            ("tv", "sort_by=vote_average.desc&vote_count.gte=300&page=1", "LaMovie · Mejores Series"),
        ];
        for (mt, params, grp) in specs {
            let url = format!(
                "{}/discover/{}?api_key={}&language=es-MX&{}",
                TMDB_BASE, mt, TMDB_API_KEY, params
            );
            if let Ok(resp) = client.get(&url).timeout(Duration::from_secs(10)).send().await {
                if let Ok(json) = resp.json::<Value>().await {
                    if let Some(arr) = json.get("results").and_then(|v| v.as_array()) {
                        for raw in arr.iter().take(20) {
                            if let Some(mut item) = normalize_tmdb_item(raw, grp, if *mt == "tv" { "series" } else { "movie" }) {
                                item.id = format!("lamovie_{}", item.id);
                                item.source_id = LAMOVIE_SOURCE_ID.to_string();
                                item.source_name = "Servidor LaMovie".to_string();
                                if seen.insert(item.id.clone()) {
                                    out.push(item);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    out
}

/// Recovers a missing/broken poster URL from TMDB `/search/multi` (with SQLite cache!).
pub async fn recover_poster_from_tmdb(
    client: &Client,
    title: &str,
    year: Option<&str>,
    kind: &str,
) -> Option<String> {
    // Strip trailing "(2021)" or "[HD]" from StarLatino titles
    let mut clean = title.trim().to_string();
    if let Some(idx) = clean.find(" (") {
        clean = clean[..idx].trim().to_string();
    }
    if let Some(idx) = clean.find(" [") {
        clean = clean[..idx].trim().to_string();
    }
    let clean_norm = norm_search(&clean);
    if clean_norm.len() < 2 {
        return None;
    }

    let endpoint = if kind == "series" { "tv" } else if kind == "movie" { "movie" } else { "multi" };
    let mut url = format!(
        "{}/search/{}?api_key={}&language=es-MX&query={}",
        TMDB_BASE,
        endpoint,
        TMDB_API_KEY,
        urlencoding::encode(&clean)
    );
    if let Some(y) = year.filter(|y| y.len() == 4) {
        if endpoint == "movie" {
            url.push_str(&format!("&year={}", y));
        } else if endpoint == "tv" {
            url.push_str(&format!("&first_air_date_year={}", y));
        }
    }

    let resp = client.get(&url).timeout(Duration::from_secs(7)).send().await.ok()?;
    let json = resp.json::<Value>().await.ok()?;
    let arr = json.get("results").and_then(|v| v.as_array())?;
    for r in arr.iter().take(5) {
        if let Some(pp) = r.get("poster_path").and_then(|v| v.as_str()).filter(|s| s.starts_with('/')) {
            return Some(format!("{}{}", TMDB_IMG_POSTER, pp));
        }
    }
    // Retry without year filter if year was too strict
    if year.is_some() {
        let url2 = format!(
            "{}/search/multi?api_key={}&language=es-MX&query={}",
            TMDB_BASE,
            TMDB_API_KEY,
            urlencoding::encode(&clean)
        );
        if let Ok(resp2) = client.get(&url2).timeout(Duration::from_secs(7)).send().await {
            if let Ok(json2) = resp2.json::<Value>().await {
                if let Some(arr2) = json2.get("results").and_then(|v| v.as_array()) {
                    for r in arr2.iter().take(5) {
                        if let Some(pp) = r.get("poster_path").and_then(|v| v.as_str()).filter(|s| s.starts_with('/')) {
                            return Some(format!("{}{}", TMDB_IMG_POSTER, pp));
                        }
                    }
                }
            }
        }
    }
    None
}

/// Parses an M3U playlist (AndroidLatino or user-added custom M3U lists).
pub async fn load_m3u_channels(
    client: &Client,
    source_id: &str,
    source_name: &str,
    url: &str,
) -> Vec<MediaItem> {
    let text = match client.get(url).send().await {
        Ok(r) if r.status().is_success() => r.text().await.unwrap_or_default(),
        _ => return vec![],
    };
    let mut channels = Vec::new();
    let mut cur_name = String::new();
    let mut cur_logo: Option<String> = None;
    let mut cur_group: Option<String> = None;
    let mut idx = 0usize;
    let hdrs = vlc_headers();

    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with("#EXTINF:") {
            cur_logo = extract_m3u_attr(line, "tvg-logo");
            cur_group = extract_m3u_attr(line, "group-title");
            cur_name = line
                .rsplit(',')
                .next()
                .unwrap_or("Canal")
                .trim()
                .to_string();
        } else if !line.starts_with('#') && (line.starts_with("http://") || line.starts_with("https://")) {
            idx += 1;
            let title = if cur_name.is_empty() {
                format!("{} #{}", source_name, idx)
            } else {
                cur_name.clone()
            };
            let grp = primary_group_name(cur_group.as_deref().or(Some(source_name)));
            channels.push(MediaItem {
                id: format!("{}_ch_{}", source_id, idx),
                title,
                kind: "live".to_string(),
                source_id: source_id.to_string(),
                source_name: source_name.to_string(),
                poster_url: cur_logo.clone(),
                backdrop_url: None,
                description: None,
                rating: None,
                year: None,
                group: Some(grp),
                stream_url: Some(line.to_string()),
                http_headers: hdrs.clone(),
                tmdb_id: None,
                imdb_id: None,
                xtream_series_id: None,
                lamovie_slug: None,
                backend_content_id: None,
                is_backend_item: false,
                is_anime: false,
                is_kids: false,
            });
            cur_name.clear();
            cur_logo = None;
            cur_group = None;
        }
    }
    channels
}

pub async fn load_androidlatino(client: &Client) -> Vec<MediaItem> {
    if let Some(v) = fetch_edge_bootstrap(client).await {
        if let Some(items) = v
            .get("androidlatino")
            .and_then(|arr| serde_json::from_value::<Vec<MediaItem>>(arr.clone()).ok())
        {
            if !items.is_empty() {
                return items;
            }
        }
    }
    let url = crate::env_config::get("ANDROIDLATINO_URL", "");
    if !url.starts_with("http") {
        return vec![];
    }
    load_m3u_channels(client, ANDROIDLATINO_CAT_ID, "AndroidLatino", &url).await
}

fn extract_m3u_attr(line: &str, attr: &str) -> Option<String> {
    let needle = format!("{}=\"", attr);
    let start = line.find(&needle)? + needle.len();
    let rest = &line[start..];
    let end = rest.find('"')?;
    let val = rest[..end].trim();
    if val.is_empty() { None } else { Some(val.to_string()) }
}

async fn fetch_json_array(client: &Client, url: &str) -> Vec<Value> {
    match client.get(url).send().await {
        Ok(r) if r.status().is_success() => r
            .json::<Value>()
            .await
            .ok()
            .and_then(|v| v.as_array().cloned())
            .unwrap_or_default(),
        _ => vec![],
    }
}

fn build_cat_map(arr: &[Value]) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for item in arr {
        let id = val_str(item, "category_id");
        let name = val_str(item, "category_name");
        if !id.is_empty() && !name.is_empty() {
            map.insert(id, name);
        }
    }
    map
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PersonDetail {
    pub id: i64,
    pub name: String,
    pub biography: String,
    pub birthday: Option<String>,
    pub place_of_birth: Option<String>,
    pub profile_url: Option<String>,
    pub credits: Vec<MediaItem>,
}

/// Vesper v1.5: Interactive Cast/Director biography + full filmography.
pub async fn fetch_tmdb_person_detail(client: &Client, person_id: i64) -> Option<PersonDetail> {
    let url = format!(
        "{}/person/{}?api_key={}&language=es-MX&append_to_response=combined_credits",
        TMDB_BASE, person_id, TMDB_API_KEY
    );
    let data: Value = client.get(&url).send().await.ok()?.json().await.ok()?;
    let name = data.get("name")?.as_str()?.to_string();
    let biography = data
        .get("biography")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let birthday = data
        .get("birthday")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let place_of_birth = data
        .get("place_of_birth")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let profile_url = data
        .get("profile_path")
        .and_then(|v| v.as_str())
        .map(|p| format!("{}{}", TMDB_IMG_PROFILE, p));

    let mut raw_credits: Vec<&Value> = Vec::new();
    if let Some(cast) = data.get("combined_credits").and_then(|c| c.get("cast")).and_then(|v| v.as_array()) {
        raw_credits.extend(cast.iter());
    }
    if let Some(crew) = data.get("combined_credits").and_then(|c| c.get("crew")).and_then(|v| v.as_array()) {
        raw_credits.extend(crew.iter().filter(|m| m.get("job").and_then(|v| v.as_str()) == Some("Director")));
    }
    raw_credits.sort_by(|a, b| {
        let ap = a.get("popularity").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let bp = b.get("popularity").and_then(|v| v.as_f64()).unwrap_or(0.0);
        bp.partial_cmp(&ap).unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut seen = HashSet::new();
    let mut credits = Vec::new();
    for raw in raw_credits {
        if let Some(item) = normalize_tmdb_item(raw, &name, "") {
            if item.poster_url.is_some() && seen.insert(item.id.clone()) {
                credits.push(item);
                if credits.len() >= 30 {
                    break;
                }
            }
        }
    }

    Some(PersonDetail {
        id: person_id,
        name,
        biography,
        birthday,
        place_of_birth,
        profile_url,
        credits,
    })
}

/// Vesper v1.5: Official transparent TMDB title logo for Hero.
pub async fn fetch_tmdb_title_logo(client: &Client, tmdb_id: i64, kind: &str) -> Option<String> {
    let t = if kind == "series" { "tv" } else { "movie" };
    let url = format!(
        "{}/{}/{}/images?api_key={}&include_image_language=es,en,null",
        TMDB_BASE, t, tmdb_id, TMDB_API_KEY
    );
    let data: Value = client.get(&url).send().await.ok()?.json().await.ok()?;
    let logos = data.get("logos")?.as_array()?;
    let pick = logos
        .iter()
        .find(|l| l.get("iso_639_1").and_then(|v| v.as_str()) == Some("es"))
        .or_else(|| logos.iter().find(|l| l.get("iso_639_1").and_then(|v| v.as_str()) == Some("en")))
        .or_else(|| logos.first())?;
    let path = pick.get("file_path")?.as_str()?;
    Some(format!("https://image.tmdb.org/t/p/w500{}", path))
}

/// Vesper v1.5: Fetches catalog rows from a Stremio Addon URL (MDBList, Trakt, AIOLists, Cinemeta, etc.).
pub async fn fetch_stremio_addon_rows(client: &Client, manifest_url: &str) -> Vec<CatalogRow> {
    let clean = manifest_url.trim().trim_end_matches('/');
    let m_url = if clean.ends_with("manifest.json") {
        clean.to_string()
    } else {
        format!("{}/manifest.json", clean)
    };
    let base = m_url.trim_end_matches("/manifest.json");
    let Ok(resp) = client.get(&m_url).timeout(Duration::from_secs(10)).send().await else {
        return vec![];
    };
    let Ok(manifest) = resp.json::<Value>().await else {
        return vec![];
    };
    let addon_name = manifest
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Stremio Addon")
        .to_string();
    let Some(catalogs) = manifest.get("catalogs").and_then(|v| v.as_array()) else {
        return vec![];
    };

    let mut rows = Vec::new();
    for cat in catalogs.iter().take(3) {
        let ctype = cat.get("type").and_then(|v| v.as_str()).unwrap_or("movie");
        if ctype != "movie" && ctype != "series" {
            continue;
        }
        let cid = cat.get("id").and_then(|v| v.as_str()).unwrap_or("");
        if cid.is_empty() {
            continue;
        }
        let cname = cat.get("name").and_then(|v| v.as_str()).unwrap_or(&addon_name);
        let cat_url = format!("{}/catalog/{}/{}.json", base, ctype, urlencoding::encode(cid));
        let Ok(cresp) = client.get(&cat_url).timeout(Duration::from_secs(10)).send().await else {
            continue;
        };
        let Ok(cdata) = cresp.json::<Value>().await else {
            continue;
        };
        let Some(metas) = cdata.get("metas").and_then(|v| v.as_array()) else {
            continue;
        };
        let items: Vec<MediaItem> = metas
            .iter()
            .take(24)
            .filter_map(|m| {
                let id = m.get("id").and_then(|v| v.as_str())?;
                let title = m.get("name").and_then(|v| v.as_str())?.trim().to_string();
                if title.is_empty() {
                    return None;
                }
                let poster = m.get("poster").and_then(|v| v.as_str()).filter(|s| s.starts_with("http")).map(|s| s.to_string());
                let backdrop = m.get("background").and_then(|v| v.as_str()).filter(|s| s.starts_with("http")).map(|s| s.to_string());
                let desc = m.get("description").and_then(|v| v.as_str()).map(|s| s.to_string());
                let rating = m.get("imdbRating").and_then(|v| v.as_str()).map(|s| s.to_string());
                let year = m.get("releaseInfo").and_then(|v| v.as_str()).map(|s| s.chars().take(4).collect());
                let imdb = if id.starts_with("tt") { Some(id.to_string()) } else { None };
                Some(MediaItem {
                    id: format!("stremio_{}_{}", ctype, id),
                    title: title.clone(),
                    kind: ctype.to_string(),
                    source_id: "stremio_addon".to_string(),
                    source_name: addon_name.clone(),
                    poster_url: poster,
                    backdrop_url: backdrop,
                    description: desc,
                    rating,
                    year,
                    group: Some(format!("{} · {}", addon_name, cname)),
                    stream_url: None,
                    http_headers: HashMap::new(),
                    tmdb_id: None,
                    imdb_id: imdb,
                    xtream_series_id: None,
                    lamovie_slug: None,
                    backend_content_id: None,
                    is_backend_item: false,
                    is_anime: detect_anime(&title, cname),
                    is_kids: detect_kids(&title, cname),
                })
            })
            .collect();
        if !items.is_empty() {
            rows.push(CatalogRow {
                title: format!("{} · {}", addon_name, cname),
                items,
            });
        }
    }
    rows
}

fn val_str(v: &Value, key: &str) -> String {
    match v.get(key) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn extract_year(title: &str) -> Option<String> {
    for part in title.split(|c: char| !c.is_ascii_digit()) {
        if part.len() == 4 {
            if let Ok(y) = part.parse::<i32>() {
                if (1920..=2026).contains(&y) {
                    return Some(part.to_string());
                }
            }
        }
    }
    None
}

fn strip_year_from_title(raw: &str) -> String {
    let mut s = raw.to_string();
    if let Some(idx) = s.find('(') {
        if s[idx..].contains(')') {
            s = s[..idx].to_string();
        }
    }
    s.trim().to_string()
}

trait StrExt {
    fn if_empty<F: FnOnce() -> String>(self, f: F) -> String;
}
impl StrExt for String {
    fn if_empty<F: FnOnce() -> String>(self, f: F) -> String {
        if self.is_empty() { f() } else { self }
    }
}

/// Fetches TMDB Discover movies & series for a given streaming service (Netflix, Disney+, HBO Max, etc.).
pub async fn fetch_tmdb_service_sections(
    client: &Client,
    provider_id: i64,
    service_label: &str,
) -> Vec<CatalogRow> {
    let u_mov = format!(
        "{}/discover/movie?api_key={}&language=es-MX&watch_region=MX&with_watch_providers={}&sort_by=popularity.desc&page=1",
        TMDB_BASE, TMDB_API_KEY, provider_id
    );
    let u_tv = format!(
        "{}/discover/tv?api_key={}&language=es-MX&watch_region=MX&with_watch_providers={}&sort_by=popularity.desc&page=1",
        TMDB_BASE, TMDB_API_KEY, provider_id
    );
    let (r_mov, r_tv) = tokio::join!(client.get(&u_mov).send(), client.get(&u_tv).send());

    let mut rows = Vec::new();
    if let Ok(resp) = r_mov {
        if let Ok(json) = resp.json::<Value>().await {
            if let Some(arr) = json.get("results").and_then(|v| v.as_array()) {
                let items: Vec<MediaItem> = arr
                    .iter()
                    .filter_map(|raw| normalize_tmdb_item(raw, service_label, "movie"))
                    .collect();
                if !items.is_empty() {
                    rows.push(CatalogRow {
                        title: format!("Películas en {}", service_label),
                        items,
                    });
                }
            }
        }
    }
    if let Ok(resp) = r_tv {
        if let Ok(json) = resp.json::<Value>().await {
            if let Some(arr) = json.get("results").and_then(|v| v.as_array()) {
                let items: Vec<MediaItem> = arr
                    .iter()
                    .filter_map(|raw| normalize_tmdb_item(raw, service_label, "series"))
                    .collect();
                if !items.is_empty() {
                    rows.push(CatalogRow {
                        title: format!("Series en {}", service_label),
                        items,
                    });
                }
            }
        }
    }
    rows
}

/// Fetches IPTV-Org public logo index so channels without logos get crisp logos automatically.
/// Cleans a live TV channel title for fuzzy logo matching (strips country prefixes, HD/4K/FHD, backup tags).
pub fn clean_channel_logo_key(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    // Strip leading country/provider tags like "AR:", "CO |", "[LAT]", "(AR)", "ARG -"
    for sep in [": ", " | ", "| ", " - "] {
        if let Some(idx) = s.find(sep) {
            if idx <= 6 {
                s = s[idx + sep.len()..].trim().to_string();
            }
        }
    }
    let norm = norm_search(&s);
    let stop: &[&str] = &[
        "hd", "fhd", "uhd", "sd", "4k", "8k", "1080p", "720p", "hevc", "h265", "h264",
        "backup", "bkp", "raw", "vip", "latino", "lat", "spa", "esp", "ar", "arg", "co",
        "col", "mx", "mex", "cl", "pe", "uy", "ec", "ve", "us", "usa", "es", "tvplus",
        "opcion", "op", "opt", "canal", "ch", "live", "en", "vivo", "plus2", "alt",
    ];
    let tokens: Vec<&str> = norm
        .split_whitespace()
        .filter(|t| !stop.contains(t))
        .collect();
    if tokens.is_empty() {
        norm
    } else {
        tokens.join(" ")
    }
}

pub fn lookup_channel_logo(title: &str, logos: &HashMap<String, String>) -> Option<String> {
    if logos.is_empty() {
        return None;
    }
    let full = norm_search(title);
    if let Some(u) = logos.get(&full) {
        return Some(u.clone());
    }
    let full_compact = full.replace(' ', "");
    if let Some(u) = logos.get(&full_compact) {
        return Some(u.clone());
    }
    let clean = clean_channel_logo_key(title);
    if let Some(u) = logos.get(&clean) {
        return Some(u.clone());
    }
    let compact = clean.replace(' ', "");
    if let Some(u) = logos.get(&compact) {
        return Some(u.clone());
    }
    // Try first 2 words (e.g. "espn 2 argentina" -> "espn 2")
    let words: Vec<&str> = clean.split_whitespace().collect();
    if words.len() >= 2 {
        let two = format!("{} {}", words[0], words[1]);
        if let Some(u) = logos.get(&two) {
            return Some(u.clone());
        }
        let two_c = format!("{}{}", words[0], words[1]);
        if let Some(u) = logos.get(&two_c) {
            return Some(u.clone());
        }
    }
    if let Some(first) = words.first() {
        if first.len() >= 3 {
            if let Some(u) = logos.get(*first) {
                return Some(u.clone());
            }
        }
    }
    None
}

pub async fn fetch_iptv_org_logos(client: &Client) -> HashMap<String, String> {
    let cache_path = dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("SuperTV-Tauri")
        .join("iptv_logos_v2.json");
    if let Ok(meta) = std::fs::metadata(&cache_path) {
        if let Ok(modified) = meta.modified() {
            if modified.elapsed().unwrap_or(Duration::from_secs(999999)) < Duration::from_secs(7 * 86400) {
                if let Ok(raw) = std::fs::read_to_string(&cache_path) {
                    if let Ok(cached) = serde_json::from_str::<HashMap<String, String>>(&raw) {
                        if !cached.is_empty() {
                            return cached;
                        }
                    }
                }
            }
        }
    }
    let mut map: HashMap<String, String> = HashMap::new();
    let mut by_channel_id: HashMap<String, String> = HashMap::new();

    // Fetch BOTH iptv-org logos.json AND channels.json in parallel for maximum LATAM/global coverage!
    let (logos_resp, channels_resp) = tokio::join!(
        client
            .get("https://iptv-org.github.io/api/logos.json")
            .timeout(Duration::from_secs(14))
            .send(),
        client
            .get("https://iptv-org.github.io/api/channels.json")
            .timeout(Duration::from_secs(14))
            .send(),
    );

    if let Ok(resp) = logos_resp {
        if let Ok(arr) = resp.json::<Vec<Value>>().await {
            for item in arr {
                let ch = item.get("channel").and_then(|v| v.as_str()).unwrap_or("");
                let logo = item.get("url").and_then(|v| v.as_str()).unwrap_or("");
                if !ch.is_empty() && logo.starts_with("http") {
                    by_channel_id
                        .entry(ch.to_string())
                        .or_insert_with(|| logo.to_string());
                    let base = ch.split('.').next().unwrap_or(ch);
                    let key = norm_search(base);
                    if key.len() >= 2 {
                        map.entry(key.clone()).or_insert_with(|| logo.to_string());
                        let compact = key.replace(' ', "");
                        if compact.len() >= 2 {
                            map.entry(compact).or_insert_with(|| logo.to_string());
                        }
                    }
                }
            }
        }
    }

    // Map human display names & alt_names from channels.json -> logo URL
    if let Ok(resp) = channels_resp {
        if let Ok(arr) = resp.json::<Vec<Value>>().await {
            for item in arr {
                let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let Some(logo) = by_channel_id.get(id) else { continue };
                if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                    let k = norm_search(name);
                    if k.len() >= 2 {
                        map.entry(k.clone()).or_insert_with(|| logo.clone());
                        let kc = k.replace(' ', "");
                        if kc.len() >= 2 {
                            map.entry(kc).or_insert_with(|| logo.clone());
                        }
                    }
                    let ck = clean_channel_logo_key(name);
                    if ck.len() >= 2 {
                        map.entry(ck.clone()).or_insert_with(|| logo.clone());
                        map.entry(ck.replace(' ', "")).or_insert_with(|| logo.clone());
                    }
                }
                if let Some(alts) = item.get("alt_names").and_then(|v| v.as_array()) {
                    for alt in alts.iter().filter_map(|v| v.as_str()) {
                        let ak = norm_search(alt);
                        if ak.len() >= 2 {
                            map.entry(ak.clone()).or_insert_with(|| logo.clone());
                            map.entry(ak.replace(' ', "")).or_insert_with(|| logo.clone());
                        }
                    }
                }
            }
        }
    }

    if !map.is_empty() {
        let to_save = map.clone();
        let p = cache_path;
        tokio::task::spawn_blocking(move || {
            if let Some(parent) = p.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string(&to_save) {
                let _ = std::fs::write(p, json);
            }
        });
    }
    map
}
