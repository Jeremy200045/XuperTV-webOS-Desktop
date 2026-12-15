use crate::models::{LiveCategory, MediaItem, SeriesEpisode, StreamServer};
use crate::providers::{detect_anime, detect_kids, norm_search};
use reqwest::Client;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

pub const MAGIS_SOURCE_ID: &str = "supertv_local";

struct MagisProcess {
    child: Child,
    port: u16,
    token: String,
    ready: bool,
}

pub struct MagisBackend {
    inner: Mutex<Option<MagisProcess>>,
}

impl Drop for MagisBackend {
    fn drop(&mut self) {
        self.shutdown();
    }
}

impl MagisBackend {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }

    pub fn is_ready(&self) -> bool {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|p| p.ready))
            .unwrap_or(false)
    }

    fn endpoint(&self) -> Option<(u16, String)> {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.as_ref().filter(|p| p.ready).map(|p| (p.port, p.token.clone())))
    }

    pub async fn start(&self, client: &Client) -> bool {
        if self.is_ready() {
            return true;
        }
        let Some(svc_dir) = find_service_dir() else {
            return false;
        };

        let port = pick_free_port().unwrap_or(8931);
        let relay_port = pick_free_port().unwrap_or(8932);
        let token = format!(
            "{:016x}{:016x}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos() as u64)
                .unwrap_or(0xdeadbeef),
            std::process::id() as u64 ^ 0x9e3779b97f4a7c15
        );

        let host_pid = std::process::id();
        // Zombie-proof bootstrap identical to supertv_backend.dart:
        // Captures real process.exit before index.js overrides it and watches host PID.
        let bootstrap_js = format!(
            "const _realExit=process.exit.bind(process);\
             const _die=()=>{{try{{_realExit(0)}}catch(_){{}}try{{process.kill(process.pid,'SIGKILL')}}catch(_){{}}}};\
             process.stdin.resume();\
             process.stdin.on('end',_die);\
             process.stdin.on('close',_die);\
             setInterval(()=>{{try{{process.kill({},0)}}catch(e){{_die()}}}},2000).unref();\
             require('./index.js');",
            host_pid
        );

        let mut cmd = Command::new("node");
        cmd.args(["-e", &bootstrap_js])
            .current_dir(&svc_dir)
            .env("XUPER_SERVICE_PORT", port.to_string())
            .env("XUPER_RELAY_PORT", relay_port.to_string())
            .env("XUPER_API_TOKEN", &token)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        if let Some(ud) = find_userdata_dir() {
            cmd.env("XUPER_USERDATA_DIR", ud);
        }

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let Ok(child) = cmd.spawn() else {
            return false;
        };

        {
            if let Ok(mut guard) = self.inner.lock() {
                *guard = Some(MagisProcess {
                    child,
                    port,
                    token: token.clone(),
                    ready: false,
                });
            }
        }

        for _ in 0..40 {
            if let Ok(resp) = call_raw(client, port, &token, "ping", json!({}), 2).await {
                if resp.get("returnValue").and_then(|v| v.as_bool()) == Some(true) {
                    if let Ok(mut guard) = self.inner.lock() {
                        if let Some(p) = guard.as_mut() {
                            p.ready = true;
                        }
                    }
                    return true;
                }
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        false
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(mut proc) = guard.take() {
                let pid = proc.child.id();
                let _ = proc.child.kill();
                #[cfg(windows)]
                {
                    const CREATE_NO_WINDOW: u32 = 0x08000000;
                    let _ = Command::new("taskkill")
                        .args(["/PID", &pid.to_string(), "/T", "/F"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .status();
                }
            }
        }
    }

    pub async fn call(&self, client: &Client, method: &str, payload: Value, timeout_sec: u64) -> Result<Value, String> {
        let Some((port, token)) = self.endpoint() else {
            return Err("Motor Magis/SuperTV local no iniciado".to_string());
        };
        call_raw(client, port, &token, method, payload, timeout_sec).await
    }

    pub async fn reset_identity(&self, client: &Client) -> Result<Value, String> {
        self.call(client, "setSession", json!({"action": "reset"}), 30).await
    }

    pub async fn abort_media(&self, client: &Client) {
        let _ = self.call(client, "abortMedia", json!({}), 4).await;
    }

    pub async fn load_live_categories(&self, client: &Client) -> Vec<LiveCategory> {
        let Ok(data) = self.call(client, "liveCategories", json!({}), 35).await else {
            return vec![];
        };
        let Some(arr) = data.get("categories").and_then(|v| v.as_array()) else {
            return vec![];
        };
        arr.iter()
            .filter_map(|c| {
                let id = c
                    .get("id")
                    .or_else(|| c.get("columnId"))
                    .or_else(|| c.get("code"))
                    .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string())))
                    .unwrap_or_default();
                if id.is_empty() {
                    return None;
                }
                let name = c
                    .get("name")
                    .or_else(|| c.get("title"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Categoría")
                    .to_string();
                Some(LiveCategory {
                    id: format!("magis_{}", id),
                    name,
                    count: 0,
                    is_magis: true,
                })
            })
            .collect()
    }

    pub async fn load_live_channels(
        &self,
        client: &Client,
        raw_col_id: &str,
        cat_name: &str,
    ) -> Vec<MediaItem> {
        let col = raw_col_id.strip_prefix("magis_").unwrap_or(raw_col_id);
        let Ok(data) = self
            .call(
                client,
                "liveChannels",
                json!({"columnId": col, "pageNum": 1, "pageSize": 250}),
                18,
            )
            .await
        else {
            return vec![];
        };
        let Some(arr) = data
            .get("channels")
            .or_else(|| data.get("items"))
            .and_then(|v| v.as_array())
        else {
            return vec![];
        };
        arr.iter()
            .filter_map(|ch| {
                let code = ch
                    .get("channelCode")
                    .or_else(|| ch.get("code"))
                    .or_else(|| ch.get("id"))
                    .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string())))
                    .unwrap_or_default();
                let title = ch
                    .get("name")
                    .or_else(|| ch.get("title"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Canal")
                    .trim()
                    .to_string();
                if title.is_empty() {
                    return None;
                }
                let poster = ch
                    .get("poster")
                    .or_else(|| ch.get("logo"))
                    .or_else(|| ch.get("icon"))
                    .and_then(|v| v.as_str())
                    .filter(|s| s.starts_with("http"))
                    .map(|s| s.to_string());
                let stream_url = ch
                    .get("streamUrl")
                    .or_else(|| ch.get("url"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let group = ch
                    .get("group")
                    .or_else(|| ch.get("category"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(cat_name)
                    .to_string();
                Some(MediaItem {
                    id: format!("supertv_live_{}", if !code.is_empty() { code.clone() } else { title.clone() }),
                    title: title.clone(),
                    kind: "live".to_string(),
                    source_id: MAGIS_SOURCE_ID.to_string(),
                    source_name: "Super TV".to_string(),
                    poster_url: poster,
                    backdrop_url: None,
                    description: None,
                    rating: None,
                    year: None,
                    group: Some(group.clone()),
                    stream_url,
                    http_headers: HashMap::new(),
                    tmdb_id: None,
                    imdb_id: None,
                    xtream_series_id: None,
                    lamovie_slug: None,
                    backend_content_id: if code.is_empty() { None } else { Some(code) },
                    is_backend_item: true,
                    is_anime: detect_anime(&title, &group),
                    is_kids: detect_kids(&title, &group),
                })
            })
            .collect()
    }

    pub async fn resolve_live(&self, client: &Client, item: &MediaItem) -> Result<StreamServer, String> {
        let code = item.backend_content_id.as_deref().unwrap_or("").trim();
        let raw_url = item.stream_url.as_deref().unwrap_or("").trim();
        let mut payload = json!({
            "name": item.title,
        });
        if !raw_url.is_empty() {
            payload["streamUrl"] = json!(raw_url);
        }
        if !code.is_empty() {
            payload["channelCode"] = json!(code);
        }
        if let Some(ua) = item.http_headers.get("User-Agent").or_else(|| item.http_headers.get("user-agent")) {
            payload["userAgent"] = json!(ua);
        }
        if let Some(rf) = item.http_headers.get("Referer").or_else(|| item.http_headers.get("referer")) {
            payload["referrer"] = json!(rf);
        }

        let data = self.call(client, "resolveLive", payload, 20).await?;
        if data.get("returnValue").and_then(|v| v.as_bool()) == Some(false) {
            if raw_url.starts_with("http") {
                return Ok(StreamServer {
                    id: format!("live_direct_{}", item.id),
                    label: item.source_name.clone(),
                    language: "Latino".to_string(),
                    stream_url: raw_url.to_string(),
                    http_headers: item.http_headers.clone(),
                    verified: true,
                });
            }
            return Err(data
                .get("errorText")
                .and_then(|v| v.as_str())
                .unwrap_or("No se pudo conectar al canal")
                .to_string());
        }

        let proxy_url = data
            .get("proxyPath")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let direct_url = data
            .get("url")
            .or_else(|| data.get("streamUrl"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();

        // Prefer local proxyPath (handles headers, redirects, and connection serialization)
        let chosen = if proxy_url.starts_with("http") {
            proxy_url
        } else if direct_url.starts_with("http") {
            direct_url
        } else if raw_url.starts_with("http") {
            raw_url.to_string()
        } else {
            return Err("Sin señal disponible para este canal.".to_string());
        };

        let mut headers = item.http_headers.clone();
        if let Some(obj) = data.get("headers").and_then(|v| v.as_object()) {
            for (k, v) in obj {
                if let Some(s) = v.as_str() {
                    headers.insert(k.clone(), s.to_string());
                }
            }
        }

        Ok(StreamServer {
            id: format!("magis_live_{}", if !code.is_empty() { code } else { &item.id }),
            label: "Super TV / Magis Live".to_string(),
            language: "Latino".to_string(),
            stream_url: chosen,
            http_headers: headers,
            verified: true,
        })
    }

    pub async fn load_home(&self, client: &Client, root: &str, page_num: i32) -> Vec<MediaItem> {
        let Ok(data) = self
            .call(client, "home", json!({"root": root, "pageNum": page_num}), 18)
            .await
        else {
            return vec![];
        };
        let Some(arr) = data.get("items").and_then(|v| v.as_array()) else {
            return vec![];
        };
        arr.iter()
            .filter_map(|m| map_magis_vod(m, root))
            .collect()
    }

    pub async fn load_catalog_page(&self, client: &Client, post_type: &str, page: i32) -> Vec<MediaItem> {
        let Ok(data) = self
            .call(
                client,
                "catalogPage",
                json!({"postType": post_type, "page": page, "orderBy": "latest"}),
                22,
            )
            .await
        else {
            return vec![];
        };
        let Some(arr) = data.get("items").and_then(|v| v.as_array()) else {
            return vec![];
        };
        arr.iter()
            .filter_map(|m| map_magis_vod(m, post_type))
            .collect()
    }

    pub async fn search_vod(&self, client: &Client, query: &str) -> Vec<MediaItem> {
        if !self.is_ready() || query.trim().is_empty() {
            return vec![];
        }
        let q = query.trim();
        let (r1, r2) = tokio::join!(
            self.call(client, "search", json!({"value": q, "pageNum": 1}), 14),
            self.call(client, "catalogPage", json!({"query": q, "page": 1}), 14),
        );
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for res in [r1, r2] {
            if let Ok(data) = res {
                if let Some(arr) = data.get("items").and_then(|v| v.as_array()) {
                    for m in arr {
                        if let Some(item) = map_magis_vod(m, "movies") {
                            if seen.insert(item.id.clone()) {
                                out.push(item);
                            }
                        }
                    }
                }
            }
        }
        out
    }

    pub async fn load_series_episodes(&self, client: &Client, cid: &str) -> Vec<SeriesEpisode> {
        let Ok(detail) = self.call(client, "detail", json!({"contentId": cid}), 20).await else {
            return vec![];
        };
        let mut out = Vec::new();
        let mut seen_keys = std::collections::HashSet::new();
        let mut seasons_to_fetch: Vec<i32> = Vec::new();

        let mut add_ep = |ep: &Value, default_season: i32| {
            let ep_id = ep
                .get("contentId")
                .or_else(|| ep.get("id"))
                .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string())))
                .unwrap_or_default();
            if ep_id.is_empty() {
                return;
            }
            let season = ep
                .get("season")
                .or_else(|| ep.get("seasonNum"))
                .and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
                .unwrap_or(default_season as i64) as i32;
            let num = ep
                .get("episode")
                .or_else(|| ep.get("episodeNumber"))
                .or_else(|| ep.get("episodeIndex"))
                .and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
                .unwrap_or((out.len() + 1) as i64) as i32;
            if !seen_keys.insert((season, num)) {
                return;
            }
            let title = ep
                .get("title")
                .or_else(|| ep.get("name"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("Episodio {}", num));
            out.push(SeriesEpisode {
                id: ep_id.clone(),
                title,
                season,
                episode: num,
                stream_url: String::new(),
                still_url: ep.get("poster").or_else(|| ep.get("still")).and_then(|v| v.as_str()).map(|s| s.to_string()),
                overview: ep.get("synopsis").or_else(|| ep.get("description")).and_then(|v| v.as_str()).map(|s| s.to_string()),
                lamovie_ep_path: None,
                backend_content_id: Some(ep_id),
                backend_series_id: Some(cid.to_string()),
            });
        };

        if let Some(arr) = detail.get("episodes").or_else(|| detail.get("episodeList")).and_then(|v| v.as_array()) {
            for ep in arr {
                add_ep(ep, 1);
            }
        }
        if let Some(seasons) = detail.get("seasons").and_then(|v| v.as_array()) {
            for s in seasons {
                let s_num = s
                    .get("season")
                    .or_else(|| s.get("number"))
                    .or_else(|| s.get("seasonNum"))
                    .and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|x| x.parse().ok())))
                    .unwrap_or(1) as i32;
                let eps_arr = s.get("episodes").and_then(|v| v.as_array());
                if let Some(eps) = eps_arr.filter(|a| !a.is_empty()) {
                    for ep in eps {
                        add_ep(ep, s_num);
                    }
                } else if cid.starts_with("mz_") && s_num >= 1 && !seasons_to_fetch.contains(&s_num) {
                    seasons_to_fetch.push(s_num);
                }
            }
        }

        // Load EVERY season for MovieZone (`mz_*`) series & anime!
        if cid.starts_with("mz_") {
            if seasons_to_fetch.is_empty() {
                seasons_to_fetch.push(1);
            }
            let mut extra_eps: Vec<(Value, i32)> = Vec::new();
            for s_num in seasons_to_fetch {
                if let Ok(s_data) = self
                    .call(client, "catalogEpisodes", json!({"contentId": cid, "season": s_num}), 18)
                    .await
                {
                    if let Some(arr) = s_data
                        .get("episodes")
                        .or_else(|| s_data.get("items"))
                        .and_then(|v| v.as_array())
                    {
                        for ep in arr {
                            extra_eps.push((ep.clone(), s_num));
                        }
                    }
                }
            }
            for (ep, s_num) in &extra_eps {
                add_ep(ep, *s_num);
            }
        }

        out.sort_by_key(|e| (e.season, e.episode));
        out
    }

    pub async fn resolve_vod(
        &self,
        client: &Client,
        content_id: &str,
        series_id: Option<&str>,
        title: &str,
        episode_num: Option<i32>,
    ) -> Result<StreamServer, String> {
        let mut payload = json!({
            "contentId": content_id,
            "title": title,
            "quality": "1080",
        });
        if let Some(sid) = series_id {
            payload["seriesContentId"] = json!(sid);
        }
        if let Some(en) = episode_num {
            payload["episodeNumber"] = json!(en);
        }
        let data = self.call(client, "resolve", payload, 25).await?;
        if data.get("returnValue").and_then(|v| v.as_bool()) == Some(false) {
            return Err(data
                .get("errorText")
                .and_then(|v| v.as_str())
                .unwrap_or("No se pudo resolver el video en Magis")
                .to_string());
        }
        let direct_url = data
            .get("url")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let proxy_url = data
            .get("proxyPath")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let chosen = if direct_url.starts_with("http") {
            direct_url
        } else if proxy_url.starts_with("http") {
            proxy_url
        } else {
            return Err("No se pudo resolver stream en Magis".to_string());
        };
        let mut headers = HashMap::new();
        if let Some(obj) = data.get("headers").and_then(|v| v.as_object()) {
            for (k, v) in obj {
                if let Some(s) = v.as_str() {
                    headers.insert(k.clone(), s.to_string());
                }
            }
        }
        Ok(StreamServer {
            id: format!("magis_vod_{}", content_id),
            label: "Super TV / Magis Directo (Latino)".to_string(),
            language: "Latino".to_string(),
            stream_url: chosen,
            http_headers: headers,
            verified: true,
        })
    }

    pub async fn resolve_by_title(
        &self,
        client: &Client,
        title: &str,
        is_series: bool,
        season: i32,
        episode: i32,
    ) -> Option<StreamServer> {
        if !self.is_ready() {
            return None;
        }
        let clean = title.split('(').next().unwrap_or(title).trim();
        let data = self
            .call(client, "search", json!({"value": clean, "pageNum": 1}), 15)
            .await
            .ok()?;
        let arr = data.get("items").and_then(|v| v.as_array())?;
        let target_norm = norm_search(clean);
        let matched = arr.iter().find(|m| {
            let ct = m
                .get("title")
                .or_else(|| m.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let cn = norm_search(ct);
            !cn.is_empty() && (cn == target_norm || cn.contains(&target_norm) || target_norm.contains(&cn))
        })?;
        let cid = matched
            .get("contentId")
            .or_else(|| matched.get("id"))
            .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string())))?;

        if !is_series {
            return self.resolve_vod(client, &cid, None, clean, None).await.ok();
        }
        let eps = self.load_series_episodes(client, &cid).await;
        let ep = eps
            .iter()
            .find(|e| e.season == season && e.episode == episode)
            .or_else(|| eps.first())?;
        self.resolve_vod(
            client,
            ep.backend_content_id.as_deref().unwrap_or(&ep.id),
            Some(&cid),
            clean,
            Some(ep.episode),
        )
        .await
        .ok()
    }
}

fn map_magis_vod(m: &Value, default_root: &str) -> Option<MediaItem> {
    let cid = m
        .get("contentId")
        .or_else(|| m.get("id"))
        .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string())))?;
    let title = m
        .get("title")
        .or_else(|| m.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }
    let kind_str = format!(
        "{} {} {} {}",
        m.get("kind").and_then(|v| v.as_str()).unwrap_or(""),
        m.get("type").and_then(|v| v.as_str()).unwrap_or(""),
        m.get("contentType").and_then(|v| v.as_str()).unwrap_or(""),
        default_root
    )
    .to_lowercase();
    let is_series = kind_str.contains("serie")
        || kind_str.contains("tvshow")
        || kind_str.contains("drama")
        || kind_str.contains("novela")
        || cid.starts_with("mz_tvshows_")
        || cid.starts_with("mz_animes_");
    let poster = m
        .get("poster")
        .or_else(|| m.get("cover"))
        .or_else(|| m.get("image"))
        .and_then(|v| v.as_str())
        .filter(|s| s.starts_with("http"))
        .map(|s| s.to_string());
    let backdrop = m
        .get("backdrop")
        .or_else(|| m.get("background"))
        .or_else(|| m.get("banner"))
        .and_then(|v| v.as_str())
        .filter(|s| s.starts_with("http"))
        .map(|s| s.to_string())
        .or_else(|| poster.clone());
    let group = m
        .get("row")
        .or_else(|| m.get("category"))
        .or_else(|| m.get("genre"))
        .or_else(|| m.get("group"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(if default_root == "animes" || default_root == "anime" {
            "Magis · Anime"
        } else if default_root == "kids" {
            "Magis · Kids"
        } else if is_series {
            "Magis · Series"
        } else {
            "Magis · Películas"
        })
        .to_string();

    let is_anime = default_root == "animes"
        || default_root == "anime"
        || cid.starts_with("mz_animes_")
        || detect_anime(&title, &group);
    let is_kids = !is_anime && (default_root == "kids" || detect_kids(&title, &group));

    Some(MediaItem {
        id: format!("magis_{}", cid),
        title,
        kind: if is_series { "series".to_string() } else { "movie".to_string() },
        source_id: MAGIS_SOURCE_ID.to_string(),
        source_name: "Super TV".to_string(),
        poster_url: poster,
        backdrop_url: backdrop,
        description: m.get("synopsis").or_else(|| m.get("description")).or_else(|| m.get("plot")).and_then(|v| v.as_str()).map(|s| s.to_string()),
        rating: m.get("score").or_else(|| m.get("rating")).and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_f64().map(|n| format!("{:.1}", n)))),
        year: m.get("year").and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_i64().map(|n| n.to_string()))),
        group: Some(group),
        stream_url: None,
        http_headers: HashMap::new(),
        tmdb_id: None,
        imdb_id: None,
        xtream_series_id: None,
        lamovie_slug: None,
        backend_content_id: Some(cid),
        is_backend_item: true,
        is_anime,
        is_kids,
    })
}

async fn call_raw(
    client: &Client,
    port: u16,
    token: &str,
    method: &str,
    payload: Value,
    timeout_sec: u64,
) -> Result<Value, String> {
    let q = urlencoding::encode(&payload.to_string()).into_owned();
    let url = format!("http://127.0.0.1:{}/{}/{}?q={}", port, token, method, q);
    let resp = client
        .get(&url)
        .timeout(Duration::from_secs(timeout_sec))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.json::<Value>().await.map_err(|e| e.to_string())
}

fn pick_free_port() -> Option<u16> {
    TcpListener::bind("127.0.0.1:0")
        .ok()
        .and_then(|l| l.local_addr().ok())
        .map(|a| a.port())
}

fn find_service_dir() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    let env_dir = crate::env_config::get("XUPER_SERVICE_DIR", "");
    if !env_dir.is_empty() {
        candidates.push(PathBuf::from(env_dir));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("service"));
            candidates.push(dir.join("resources").join("service"));
        }
    }
    let profile = std::env::var("USERPROFILE").unwrap_or_default();
    if !profile.is_empty() {
        candidates.push(PathBuf::from(&profile).join(r"Desktop\XuperTV-3.1.96-PC\data\resources\app\service"));
    }
    candidates.into_iter().find(|d| d.join("index.js").exists())
}

fn find_userdata_dir() -> Option<PathBuf> {
    let appdata = std::env::var("APPDATA").ok()?;
    for name in ["Super TV", "XuperTV 3.1.96", "XuperTV"] {
        let p = PathBuf::from(&appdata).join(name);
        if p.exists() {
            return Some(p);
        }
    }
    None
}
