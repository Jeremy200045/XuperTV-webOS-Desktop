use crate::providers::{clean_channel_logo_key, norm_search};
use chrono::{DateTime, Local, TimeZone, Utc};
use flate2::read::GzDecoder;
use quick_xml::events::Event;
use quick_xml::Reader;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::RwLock;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpgProgram {
    pub title: String,
    pub start_ts: i64,
    pub end_ts: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpgNowNext {
    pub now_title: String,
    pub now_start: String,
    pub now_end: String,
    pub progress_pct: u8,
    pub next_title: Option<String>,
    pub next_start: Option<String>,
}

pub struct EpgStore {
    // key (normalized channel name/id) -> sorted programmes
    by_key: RwLock<HashMap<String, Vec<EpgProgram>>>,
    loaded: RwLock<bool>,
}

impl EpgStore {
    pub fn new() -> Self {
        Self {
            by_key: RwLock::new(HashMap::new()),
            loaded: RwLock::new(false),
        }
    }

    pub fn is_loaded(&self) -> bool {
        *self.loaded.read().unwrap_or_else(|e| e.into_inner())
    }

    pub async fn load_default_guides(&self, client: &Client) {
        if self.is_loaded() {
            return;
        }
        let feeds = [
            ("epg_ar.xml.gz", "https://supertv-v3-worker.supertv-jeremy.workers.dev/api/epg?country=AR"),
            ("epg_co.xml.gz", "https://supertv-v3-worker.supertv-jeremy.workers.dev/api/epg?country=CO"),
            ("epg_mx.xml.gz", "https://supertv-v3-worker.supertv-jeremy.workers.dev/api/epg?country=MX"),
        ];

        let (ar_bytes, co_bytes, mx_bytes) = tokio::join!(
            fetch_or_cached_feed(client, feeds[0].0, feeds[0].1),
            fetch_or_cached_feed(client, feeds[1].0, feeds[1].1),
            fetch_or_cached_feed(client, feeds[2].0, feeds[2].1),
        );

        let mut merged: HashMap<String, Vec<EpgProgram>> = HashMap::new();
        for xml_bytes in [ar_bytes, co_bytes, mx_bytes].into_iter().flatten() {
            let parsed = tokio::task::spawn_blocking(move || parse_xmltv(&xml_bytes))
                .await
                .unwrap_or_default();
            for (k, progs) in parsed {
                merged.entry(k).or_default().extend(progs);
            }
        }

        for list in merged.values_mut() {
            list.sort_by_key(|p| p.start_ts);
        }

        // Persist EPG programmes into SQLite FTS5 for <1ms live programme search!
        let mut sql_rows: Vec<(String, String, i64, i64)> = Vec::new();
        for (ch_key, list) in &merged {
            for p in list {
                sql_rows.push((ch_key.clone(), p.title.clone(), p.start_ts, p.end_ts));
            }
        }
        if !sql_rows.is_empty() {
            tokio::task::spawn_blocking(move || {
                let _ = crate::db::save_epg_programs_sqlite(&sql_rows);
            });
        }

        if let Ok(mut guard) = self.by_key.write() {
            *guard = merged;
        }
        if let Ok(mut f) = self.loaded.write() {
            *f = true;
        }
    }

    pub fn query_batch(&self, titles: &[String]) -> HashMap<String, EpgNowNext> {
        let mut out = HashMap::new();
        let Ok(guard) = self.by_key.read() else {
            return out;
        };
        if guard.is_empty() {
            return out;
        }
        let now_ts = Utc::now().timestamp();

        for title in titles {
            if out.contains_key(title) {
                continue;
            }
            if let Some(progs) = find_channel_progs(&guard, title) {
                if let Some(nn) = compute_now_next(progs, now_ts) {
                    out.insert(title.clone(), nn);
                }
            }
        }
        out
    }
}

fn find_channel_progs<'a>(
    map: &'a HashMap<String, Vec<EpgProgram>>,
    title: &str,
) -> Option<&'a Vec<EpgProgram>> {
    let full = norm_search(title);
    if let Some(v) = map.get(&full) {
        return Some(v);
    }
    let full_c = full.replace(' ', "");
    if let Some(v) = map.get(&full_c) {
        return Some(v);
    }
    let clean = clean_channel_logo_key(title);
    if let Some(v) = map.get(&clean) {
        return Some(v);
    }
    let clean_c = clean.replace(' ', "");
    if let Some(v) = map.get(&clean_c) {
        return Some(v);
    }
    let words: Vec<&str> = clean.split_whitespace().collect();
    if words.len() >= 2 {
        let two = format!("{} {}", words[0], words[1]);
        if let Some(v) = map.get(&two) {
            return Some(v);
        }
        let two_c = format!("{}{}", words[0], words[1]);
        if let Some(v) = map.get(&two_c) {
            return Some(v);
        }
    }
    None
}

fn format_local_hhmm(ts: i64) -> String {
    if let Some(dt) = DateTime::from_timestamp(ts, 0) {
        let local: DateTime<Local> = dt.with_timezone(&Local);
        return local.format("%H:%M").to_string();
    }
    String::new()
}

fn compute_now_next(progs: &[EpgProgram], now_ts: i64) -> Option<EpgNowNext> {
    let idx = progs
        .iter()
        .position(|p| p.start_ts <= now_ts && p.end_ts > now_ts)?;
    let cur = &progs[idx];
    let dur = (cur.end_ts - cur.start_ts).max(1);
    let elapsed = (now_ts - cur.start_ts).clamp(0, dur);
    let pct = ((elapsed * 100) / dur).clamp(0, 100) as u8;
    let next = progs.get(idx + 1).filter(|p| p.start_ts >= cur.end_ts - 60);
    Some(EpgNowNext {
        now_title: cur.title.clone(),
        now_start: format_local_hhmm(cur.start_ts),
        now_end: format_local_hhmm(cur.end_ts),
        progress_pct: pct,
        next_title: next.map(|p| p.title.clone()),
        next_start: next.map(|p| format_local_hhmm(p.start_ts)),
    })
}

fn epg_cache_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
    let dir = base.join("SuperTV-Tauri").join("epg_cache");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

async fn fetch_or_cached_feed(client: &Client, fname: &str, url: &str) -> Option<Vec<u8>> {
    let path = epg_cache_dir().join(fname);
    if let Ok(meta) = std::fs::metadata(&path) {
        if let Ok(modified) = meta.modified() {
            if modified.elapsed().unwrap_or(Duration::from_secs(999999)) < Duration::from_secs(6 * 3600) {
                if let Ok(bytes) = tokio::fs::read(&path).await {
                    if !bytes.is_empty() {
                        return Some(bytes);
                    }
                }
            }
        }
    }
    let resp = client.get(url).timeout(Duration::from_secs(18)).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?.to_vec();
    if bytes.is_empty() {
        return None;
    }
    let to_save = bytes.clone();
    tokio::spawn(async move {
        let _ = tokio::fs::write(&path, to_save).await;
    });
    Some(bytes)
}

/// Parses XMLTV timestamp like `20261214210000 -0300` or `20261214210000 +0000` into UNIX seconds.
fn parse_xmltv_ts(raw: &str) -> Option<i64> {
    let s = raw.trim();
    if s.len() < 14 {
        return None;
    }
    let y: i32 = s[0..4].parse().ok()?;
    let mo: u32 = s[4..6].parse().ok()?;
    let d: u32 = s[6..8].parse().ok()?;
    let h: u32 = s[8..10].parse().ok()?;
    let mi: u32 = s[10..12].parse().ok()?;
    let se: u32 = s[12..14].parse().ok()?;
    let naive = chrono::NaiveDate::from_ymd_opt(y, mo, d)?.and_hms_opt(h, mi, se)?;
    let mut offset_secs: i64 = 0;
    let rest = s[14..].trim();
    if rest.len() >= 5 && (rest.starts_with('+') || rest.starts_with('-')) {
        let sign: i64 = if rest.starts_with('-') { -1 } else { 1 };
        if let (Ok(oh), Ok(om)) = (rest[1..3].parse::<i64>(), rest[3..5].parse::<i64>()) {
            offset_secs = sign * (oh * 3600 + om * 60);
        }
    }
    let utc_dt = Utc.from_utc_datetime(&naive);
    Some(utc_dt.timestamp() - offset_secs)
}

fn parse_xmltv(raw_bytes: &[u8]) -> HashMap<String, Vec<EpgProgram>> {
    // Transparently gunzip if gzipped
    let xml_data: Vec<u8> = if raw_bytes.starts_with(&[0x1F, 0x8B]) {
        let mut dec = GzDecoder::new(raw_bytes);
        let mut out = Vec::new();
        if dec.read_to_end(&mut out).is_err() {
            return HashMap::new();
        }
        out
    } else {
        raw_bytes.to_vec()
    };

    let now_ts = Utc::now().timestamp();
    let window_min = now_ts - 6 * 3600;
    let window_max = now_ts + 18 * 3600;

    let mut ch_aliases: HashMap<String, Vec<String>> = HashMap::new();
    let mut progs_by_id: HashMap<String, Vec<EpgProgram>> = HashMap::new();

    let mut reader = Reader::from_reader(xml_data.as_slice());
    reader.config_mut().trim_text(true);
    let mut buf = Vec::with_capacity(4096);

    let mut cur_ch_id: Option<String> = None;
    let mut in_display_name = false;

    let mut cur_prog_ch: Option<String> = None;
    let mut cur_prog_start: i64 = 0;
    let mut cur_prog_end: i64 = 0;
    let mut in_prog_title = false;
    let mut cur_prog_title = String::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => match e.name().as_ref() {
                b"channel" => {
                    cur_ch_id = e
                        .attributes()
                        .flatten()
                        .find(|a| a.key.as_ref() == b"id")
                        .and_then(|a| a.unescape_value().ok())
                        .map(|s| s.to_string());
                }
                b"display-name" if cur_ch_id.is_some() => {
                    in_display_name = true;
                }
                b"programme" => {
                    let mut ch = None;
                    let mut st = None;
                    let mut en = None;
                    for a in e.attributes().flatten() {
                        match a.key.as_ref() {
                            b"channel" => ch = a.unescape_value().ok().map(|s| s.to_string()),
                            b"start" => st = a.unescape_value().ok().and_then(|s| parse_xmltv_ts(&s)),
                            b"stop" => en = a.unescape_value().ok().and_then(|s| parse_xmltv_ts(&s)),
                            _ => {}
                        }
                    }
                    if let (Some(c), Some(s), Some(end)) = (ch, st, en) {
                        if end >= window_min && s <= window_max {
                            cur_prog_ch = Some(c);
                            cur_prog_start = s;
                            cur_prog_end = end;
                            cur_prog_title.clear();
                        }
                    }
                }
                b"title" if cur_prog_ch.is_some() => {
                    in_prog_title = true;
                }
                _ => {}
            },
            Ok(Event::Text(e)) => {
                if in_display_name {
                    if let (Some(ref id), Ok(txt)) = (&cur_ch_id, e.unescape()) {
                        let t = txt.trim().to_string();
                        if !t.is_empty() {
                            ch_aliases.entry(id.clone()).or_default().push(t);
                        }
                    }
                } else if in_prog_title {
                    if let Ok(txt) = e.unescape() {
                        cur_prog_title.push_str(txt.trim());
                    }
                }
            }
            Ok(Event::End(ref e)) => match e.name().as_ref() {
                b"channel" => {
                    cur_ch_id = None;
                    in_display_name = false;
                }
                b"display-name" => in_display_name = false,
                b"title" => in_prog_title = false,
                b"programme" => {
                    if let Some(ch_id) = cur_prog_ch.take() {
                        if !cur_prog_title.is_empty() {
                            progs_by_id.entry(ch_id).or_default().push(EpgProgram {
                                title: cur_prog_title.clone(),
                                start_ts: cur_prog_start,
                                end_ts: cur_prog_end,
                            });
                        }
                    }
                    in_prog_title = false;
                }
                _ => {}
            },
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    let mut out: HashMap<String, Vec<EpgProgram>> = HashMap::new();
    for (id, progs) in progs_by_id {
        if progs.is_empty() {
            continue;
        }
        let mut keys = Vec::new();
        let base_id = id.split('.').next().unwrap_or(&id);
        keys.push(norm_search(base_id));
        keys.push(norm_search(base_id).replace(' ', ""));
        if let Some(aliases) = ch_aliases.get(&id) {
            for a in aliases {
                let n = norm_search(a);
                let c = clean_channel_logo_key(a);
                keys.push(n.clone());
                keys.push(n.replace(' ', ""));
                keys.push(c.clone());
                keys.push(c.replace(' ', ""));
            }
        }
        for k in keys {
            if k.len() >= 2 && !out.contains_key(&k) {
                out.insert(k, progs.clone());
            }
        }
    }
    out
}
