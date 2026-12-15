/**
 * Super TV v3 — Cloudflare Worker HTTPS API & Stream Proxy
 *
 * All credentials live exclusively in Cloudflare Worker Secrets
 * (never committed to Git):
 *   STARLATINO_BASE, STARLATINO_USER, STARLATINO_PASS,
 *   TMDB_API_KEY, LAMOVIE_BASE, ANDROIDLATINO_URL
 */

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_POSTER = 'https://image.tmdb.org/t/p/w342';
const TMDB_BACKDROP = 'https://image.tmdb.org/t/p/w1280';
const TMDB_PROFILE = 'https://image.tmdb.org/t/p/w185';
const VLC_UA = 'VLC/3.0.20 LibVLC/3.0.20';

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type',
    ...extra,
  };
}

function jsonResp(data, status = 200, cacheSec = 0) {
  const headers = corsHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    ...(cacheSec > 0 ? { 'Cache-Control': `public, max-age=${cacheSec}` } : {}),
  });
  return new Response(JSON.stringify(data), { status, headers });
}

async function fetchJson(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': VLC_UA, Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isAnimeText(text = '') {
  return /\b(anime|crunchyroll|shonen|seinen|dragon ball|naruto|one piece|bleach|jujutsu|demon slayer|kimetsu|attack on titan)\b/i.test(text);
}

function isKidsText(text = '') {
  return /\b(kids|infantil|niños|animacion|animación|cartoon|disney|pixar|nick|peppa|bluey)\b/i.test(text);
}

async function fetchStarLatinoCatalog(env) {
  const base = (env.STARLATINO_BASE || '').trim().replace(/\/+$/, '');
  const user = (env.STARLATINO_USER || '').trim();
  const pass = (env.STARLATINO_PASS || '').trim();
  if (!base || !user || !pass) {
    return { movies: [], series: [], live: [], liveCats: [] };
  }

  const api = (action, extra = '') =>
    `${base}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}&action=${action}${extra}`;

  const [vodCatsRaw, vodRaw, serCatsRaw, serRaw, liveCatsRaw, liveRaw] = await Promise.all([
    fetchJson(api('get_vod_categories'), 12000),
    fetchJson(api('get_vod_streams'), 18000),
    fetchJson(api('get_series_categories'), 12000),
    fetchJson(api('get_series'), 18000),
    fetchJson(api('get_live_categories'), 12000),
    fetchJson(api('get_live_streams'), 18000),
  ]);

  const vodCatMap = new Map();
  if (Array.isArray(vodCatsRaw)) {
    for (const c of vodCatsRaw) vodCatMap.set(String(c.category_id), String(c.category_name || 'Películas'));
  }

  const serCatMap = new Map();
  if (Array.isArray(serCatsRaw)) {
    for (const c of serCatsRaw) serCatMap.set(String(c.category_id), String(c.category_name || 'Series'));
  }

  const liveCatMap = new Map();
  const liveCats = [];
  if (Array.isArray(liveCatsRaw)) {
    for (const c of liveCatsRaw) {
      const id = `sl_live_${c.category_id}`;
      const name = String(c.category_name || 'TV en vivo').trim();
      liveCatMap.set(String(c.category_id), { id, name });
      liveCats.push({ id, name, count: 0 });
    }
  }

  const movies = [];
  if (Array.isArray(vodRaw)) {
    for (const m of vodRaw) {
      const id = String(m.stream_id || '');
      if (!id) continue;
      const ext = m.container_extension || 'mp4';
      const title = String(m.name || '').trim();
      const group = vodCatMap.get(String(m.category_id)) || 'Películas';
      const yearMatch = title.match(/\((\d{4})\)/);
      movies.push({
        id: `sl_vod_${id}`,
        title,
        kind: 'movie',
        source_id: 'starlatino_xtream',
        source_name: 'StarLatino',
        poster_url: m.stream_icon || null,
        backdrop_url: m.stream_icon || null,
        description: null,
        rating: m.rating ? String(m.rating) : null,
        year: yearMatch ? yearMatch[1] : null,
        group,
        stream_url: `${base}/movie/${user}/${pass}/${id}.${ext}`,
        http_headers: {},
        tmdb_id: m.tmdb ? Number(m.tmdb) || null : null,
        imdb_id: null,
        xtream_series_id: null,
        lamovie_slug: null,
        is_anime: isAnimeText(`${title} ${group}`),
        is_kids: isKidsText(`${title} ${group}`),
      });
    }
  }

  const series = [];
  if (Array.isArray(serRaw)) {
    for (const s of serRaw) {
      const id = String(s.series_id || '');
      if (!id) continue;
      const title = String(s.name || '').trim();
      const group = serCatMap.get(String(s.category_id)) || 'Series';
      const yearMatch = (s.releaseDate || title).match(/(\d{4})/);
      series.push({
        id: `sl_ser_${id}`,
        title,
        kind: 'series',
        source_id: 'starlatino_xtream',
        source_name: 'StarLatino',
        poster_url: s.cover || null,
        backdrop_url: (Array.isArray(s.backdrop_path) && s.backdrop_path[0]) || s.cover || null,
        description: s.plot || null,
        rating: s.rating ? String(s.rating) : null,
        year: yearMatch ? yearMatch[1] : null,
        group,
        stream_url: null,
        http_headers: {},
        tmdb_id: s.tmdb ? Number(s.tmdb) || null : null,
        imdb_id: null,
        xtream_series_id: id,
        lamovie_slug: null,
        is_anime: isAnimeText(`${title} ${group}`),
        is_kids: isKidsText(`${title} ${group}`),
      });
    }
  }

  const live = [];
  const catCounts = new Map();
  if (Array.isArray(liveRaw)) {
    for (const ch of liveRaw) {
      const id = String(ch.stream_id || '');
      if (!id) continue;
      const catInfo = liveCatMap.get(String(ch.category_id)) || { id: 'sl_live_other', name: 'TV en vivo' };
      catCounts.set(catInfo.id, (catCounts.get(catInfo.id) || 0) + 1);
      live.push({
        id: `sl_ch_${id}`,
        title: String(ch.name || '').trim(),
        kind: 'live',
        source_id: 'starlatino_xtream',
        source_name: 'StarLatino',
        poster_url: ch.stream_icon || null,
        backdrop_url: ch.stream_icon || null,
        description: null,
        rating: null,
        year: null,
        group: catInfo.name,
        category_id: catInfo.id,
        stream_url: `${base}/live/${user}/${pass}/${id}.m3u8`,
        http_headers: {},
        is_anime: false,
        is_kids: false,
      });
    }
  }

  for (const c of liveCats) c.count = catCounts.get(c.id) || 0;
  return {
    movies,
    series,
    live,
    liveCats: liveCats.filter((c) => c.count > 0),
  };
}

async function fetchTmdbCatalog(env) {
  const key = (env.TMDB_API_KEY || '').trim();
  if (!key) return [];
  const urls = [
    { url: `${TMDB_BASE}/trending/movie/week?api_key=${key}&language=es-MX`, kind: 'movie', group: 'Tendencias Películas' },
    { url: `${TMDB_BASE}/movie/popular?api_key=${key}&language=es-MX`, kind: 'movie', group: 'Películas Populares' },
    { url: `${TMDB_BASE}/trending/tv/week?api_key=${key}&language=es-MX`, kind: 'series', group: 'Tendencias Series' },
    { url: `${TMDB_BASE}/tv/popular?api_key=${key}&language=es-MX`, kind: 'series', group: 'Series Populares' },
    { url: `${TMDB_BASE}/discover/tv?api_key=${key}&language=es-MX&with_genres=16&sort_by=popularity.desc`, kind: 'series', group: 'Anime y Animación' },
  ];

  const results = await Promise.all(urls.map((u) => fetchJson(u.url, 10000)));
  const items = [];
  const seen = new Set();
  results.forEach((data, idx) => {
    const meta = urls[idx];
    const list = Array.isArray(data?.results) ? data.results : [];
    for (const r of list) {
      const keyId = `tmdb_${meta.kind}_${r.id}`;
      if (seen.has(keyId)) continue;
      seen.add(keyId);
      const title = String(r.title || r.name || '').trim();
      const dateStr = String(r.release_date || r.first_air_date || '');
      const genres = Array.isArray(r.genre_ids) ? r.genre_ids : [];
      items.push({
        id: keyId,
        title,
        kind: meta.kind,
        source_id: 'tmdb_tercero',
        source_name: 'TMDB',
        poster_url: r.poster_path ? `${TMDB_POSTER}${r.poster_path}` : null,
        backdrop_url: r.backdrop_path ? `${TMDB_BACKDROP}${r.backdrop_path}` : null,
        description: r.overview || null,
        rating: r.vote_average ? Number(r.vote_average).toFixed(1) : null,
        year: dateStr.slice(0, 4) || null,
        group: meta.group,
        stream_url: null,
        http_headers: {},
        tmdb_id: r.id,
        imdb_id: null,
        xtream_series_id: null,
        lamovie_slug: null,
        is_anime: genres.includes(16) && (r.original_language === 'ja' || isAnimeText(title)),
        is_kids: genres.includes(10751) || genres.includes(10762),
      });
    }
  });
  return items;
}

async function handleStreamProxy(request, targetUrl, workerOrigin) {
  if (!targetUrl || (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://'))) {
    return jsonResp({ error: 'Invalid stream url' }, 400);
  }
  const reqHeaders = new Headers();
  reqHeaders.set('User-Agent', VLC_UA);
  const range = request.headers.get('Range');
  if (range) reqHeaders.set('Range', range);

  const upstream = await fetch(targetUrl, {
    method: 'GET',
    headers: reqHeaders,
    redirect: 'follow',
  });

  const ct = (upstream.headers.get('Content-Type') || '').toLowerCase();
  const finalUrl = upstream.url || targetUrl;
  const isM3u8 =
    ct.includes('mpegurl') ||
    ct.includes('m3u') ||
    finalUrl.toLowerCase().includes('.m3u8');

  if (isM3u8 && upstream.ok) {
    const text = await upstream.text();
    const baseObj = new URL(finalUrl);
    const rewritten = text
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (trimmed.startsWith('#')) {
          // Rewrite URI="..." inside #EXT-X-KEY / #EXT-X-MEDIA
          return line.replace(/URI="([^"]+)"/g, (_, uri) => {
            try {
              const abs = new URL(uri, baseObj).toString();
              return `URI="${workerOrigin}/api/stream?url=${encodeURIComponent(abs)}"`;
            } catch {
              return `URI="${uri}"`;
            }
          });
        }
        try {
          const abs = new URL(trimmed, baseObj).toString();
          return `${workerOrigin}/api/stream?url=${encodeURIComponent(abs)}`;
        } catch {
          return line;
        }
      })
      .join('\n');

    return new Response(rewritten, {
      status: upstream.status,
      headers: corsHeaders({
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Cache-Control': 'no-cache',
      }),
    });
  }

  const respHeaders = corsHeaders({
    'Content-Type': upstream.headers.get('Content-Type') || 'application/octet-stream',
  });
  for (const h of ['Content-Length', 'Content-Range', 'Accept-Ranges']) {
    const val = upstream.headers.get(h);
    if (val) respHeaders[h] = val;
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });
}

async function handleImageProxy(targetUrl) {
  if (!targetUrl || (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://'))) {
    return new Response('', { status: 400, headers: corsHeaders() });
  }
  try {
    const res = await fetch(targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 SuperTV/3.0' },
      redirect: 'follow',
    });
    if (!res.ok) return new Response('', { status: res.status, headers: corsHeaders() });
    return new Response(res.body, {
      status: 200,
      headers: corsHeaders({
        'Content-Type': res.headers.get('Content-Type') || 'image/jpeg',
        'Cache-Control': 'public, max-age=86400',
      }),
    });
  } catch {
    return new Response('', { status: 502, headers: corsHeaders() });
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const origin = url.origin;

    if (path === '/' || path === '/api/health') {
      return jsonResp({
        ok: true,
        service: 'Super TV v3 Cloudflare Worker',
        starlatino: Boolean(env.STARLATINO_BASE && env.STARLATINO_USER && env.STARLATINO_PASS),
        tmdb: Boolean(env.TMDB_API_KEY),
        lamovie: Boolean(env.LAMOVIE_BASE),
      });
    }

    if (path === '/api/stream') {
      const target = url.searchParams.get('url') || '';
      return handleStreamProxy(request, target, origin);
    }

    if (path === '/api/img') {
      const target = url.searchParams.get('url') || '';
      return handleImageProxy(target);
    }

    if (path === '/api/bootstrap') {
      const cache = caches.default;
      const cacheKey = new Request(`${origin}/api/bootstrap?v=3`, request);
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      const [sl, tmdb] = await Promise.all([
        fetchStarLatinoCatalog(env),
        fetchTmdbCatalog(env),
      ]);

      const payload = {
        movies: sl.movies,
        series: sl.series,
        tmdb,
        live: sl.live,
        live_categories: sl.liveCats,
        counts: {
          starlatino_vod: sl.movies.length + sl.series.length,
          starlatino_live: sl.live.length,
          tmdb: tmdb.length,
        },
      };

      const resp = jsonResp(payload, 200, 300);
      ctx.waitUntil(cache.put(cacheKey, resp.clone()));
      return resp;
    }

    if (path === '/api/series') {
      const sid = url.searchParams.get('id') || '';
      const base = (env.STARLATINO_BASE || '').trim().replace(/\/+$/, '');
      const user = (env.STARLATINO_USER || '').trim();
      const pass = (env.STARLATINO_PASS || '').trim();
      if (!sid || !base || !user || !pass) return jsonResp([]);

      const data = await fetchJson(
        `${base}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}&action=get_series_info&series_id=${encodeURIComponent(sid)}`,
        15000
      );
      const episodes = [];
      const epMap = data?.episodes || {};
      for (const [seasonKey, epList] of Object.entries(epMap)) {
        if (!Array.isArray(epList)) continue;
        for (const ep of epList) {
          const epId = String(ep.id || '');
          const ext = ep.container_extension || 'mp4';
          episodes.push({
            id: epId,
            title: String(ep.title || `Episodio ${ep.episode_num || ''}`).trim(),
            season: Number(ep.season || seasonKey) || 1,
            episode: Number(ep.episode_num) || 1,
            stream_url: `${base}/series/${user}/${pass}/${epId}.${ext}`,
            still_url: ep.info?.movie_image || null,
            overview: ep.info?.plot || null,
          });
        }
      }
      episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
      return jsonResp(episodes, 200, 300);
    }

    if (path === '/api/tmdb/detail') {
      const id = url.searchParams.get('id') || '';
      const kind = url.searchParams.get('kind') === 'series' ? 'tv' : 'movie';
      const key = (env.TMDB_API_KEY || '').trim();
      if (!id || !key) return jsonResp({});

      const data = await fetchJson(
        `${TMDB_BASE}/${kind}/${encodeURIComponent(id)}?api_key=${key}&language=es-MX&append_to_response=credits,videos,recommendations,images&include_image_language=es,en,null`,
        12000
      );
      if (!data) return jsonResp({});

      const videos = Array.isArray(data.videos?.results) ? data.videos.results : [];
      const trailer = videos.find((v) => v.site === 'YouTube' && v.type === 'Trailer') || videos.find((v) => v.site === 'YouTube');
      const logos = Array.isArray(data.images?.logos) ? data.images.logos : [];
      const logo = logos[0]?.file_path ? `https://image.tmdb.org/t/p/w500${logos[0].file_path}` : null;

      return jsonResp(
        {
          overview: data.overview || null,
          rating: data.vote_average ? Number(data.vote_average).toFixed(1) : null,
          year: String(data.release_date || data.first_air_date || '').slice(0, 4) || null,
          genres: (data.genres || []).map((g) => g.name),
          backdrop_url: data.backdrop_path ? `${TMDB_BACKDROP}${data.backdrop_path}` : null,
          logo_url: logo,
          trailer_key: trailer?.key || null,
          cast: (data.credits?.cast || []).slice(0, 14).map((c) => ({
            id: c.id,
            name: c.name,
            character: c.character || '',
            profile_url: c.profile_path ? `${TMDB_PROFILE}${c.profile_path}` : null,
          })),
        },
        200,
        600
      );
    }

    if (path === '/api/tmdb/poster') {
      const title = (url.searchParams.get('title') || '').trim();
      const kind = url.searchParams.get('kind') === 'series' ? 'tv' : 'movie';
      const key = (env.TMDB_API_KEY || '').trim();
      if (!title || !key) return jsonResp({ poster_url: null });
      const clean = title.replace(/\(\d{4}\)/g, '').replace(/\[.*?\]/g, '').trim();
      const data = await fetchJson(
        `${TMDB_BASE}/search/${kind}?api_key=${key}&language=es-MX&query=${encodeURIComponent(clean)}`,
        8000
      );
      const first = data?.results?.[0];
      return jsonResp({
        poster_url: first?.poster_path ? `${TMDB_POSTER}${first.poster_path}` : null,
      }, 200, 86400);
    }

    return jsonResp({ error: 'Not found' }, 404);
  },
};
