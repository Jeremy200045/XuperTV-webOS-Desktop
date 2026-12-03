"use strict";
const tvplus = require("./tvplus");
const argentina = require("./tigre-argentina");

function makeBadgeDataUri(name) {
  const clean = String(name || "TV").trim();
  const u = clean.toUpperCase();
  let bg1 = "#1e293b", bg2 = "#0f172a", line1 = "", line2 = "";

  if (/ESPN\s*PREMIUM/i.test(clean)) {
    bg1 = "#c8102e"; bg2 = "#6b0617"; line1 = "ESPN"; line2 = "PREMIUM";
  } else if (/ESPN\s*([2-7])\s*M[EÉ]XICO/i.test(clean)) {
    const m = clean.match(/ESPN\s*([2-7])/i);
    bg1 = "#b91c1c"; bg2 = "#450a0a"; line1 = "ESPN " + m[1]; line2 = "MX";
  } else if (/ESPN\s*M[EÉ]XICO/i.test(clean)) {
    bg1 = "#b91c1c"; bg2 = "#450a0a"; line1 = "ESPN"; line2 = "MX";
  } else if (/ESPN\s*([2-7])/i.test(clean)) {
    const m = clean.match(/ESPN\s*([2-7])/i);
    bg1 = "#dc2626"; bg2 = "#7f1d1d"; line1 = "ESPN"; line2 = m[1];
  } else if (/ESPN/i.test(clean)) {
    bg1 = "#dc2626"; bg2 = "#7f1d1d"; line1 = "ESPN"; line2 = "HD";
  } else if (/DSPORTS\s*\+|DIRECTV.*PLUS/i.test(clean)) {
    bg1 = "#0284c7"; bg2 = "#0c4a6e"; line1 = "DSPORTS"; line2 = "+";
  } else if (/DSPORTS\s*2|DIRECTV.*2/i.test(clean)) {
    bg1 = "#0369a1"; bg2 = "#082f49"; line1 = "DSPORTS"; line2 = "2";
  } else if (/DSPORTS|DIRECTV/i.test(clean)) {
    bg1 = "#0284c7"; bg2 = "#0c4a6e"; line1 = "DSPORTS"; line2 = "HD";
  } else if (/TYC/i.test(clean)) {
    bg1 = "#1d4ed8"; bg2 = "#1e3a8a"; line1 = "TyC"; line2 = "SPORTS";
  } else if (/FOX\s*SPORTS/i.test(clean)) {
    bg1 = "#1e40af"; bg2 = "#0f172a"; line1 = "FOX"; line2 = "SPORTS";
  } else if (/TUDN/i.test(clean)) {
    bg1 = "#16a34a"; bg2 = "#14532d"; line1 = "TUDN"; line2 = "HD";
  } else if (/SKY\s*SPORTS/i.test(clean)) {
    bg1 = "#1d4ed8"; bg2 = "#7f1d1d"; line1 = "SKY"; line2 = "LALIGA";
  } else if (/MOVISTAR/i.test(clean)) {
    bg1 = "#0284c7"; bg2 = "#075985"; line1 = "M+"; line2 = "UCL";
  } else if (/LIGA\s*1\s*MAX/i.test(clean)) {
    bg1 = "#ea580c"; bg2 = "#7c2d12"; line1 = "LIGA 1"; line2 = "MAX";
  } else if (/LIGA\s*1/i.test(clean)) {
    bg1 = "#dc2626"; bg2 = "#7f1d1d"; line1 = "LIGA 1"; line2 = "TV";
  } else if (/AZTECA/i.test(clean)) {
    bg1 = "#7c3aed"; bg2 = "#4c1d95"; line1 = "AZTECA"; line2 = "DEP";
  } else if (/BEIN/i.test(clean)) {
    bg1 = "#6d28d9"; bg2 = "#3b0764"; line1 = "beIN"; line2 = "XTRA";
  } else if (/TELEFE/i.test(clean)) {
    bg1 = "#2563eb"; bg2 = "#1e40af"; line1 = "TELEFE"; line2 = "AR";
  } else if (/EL\s*TRECE|ELTRECE/i.test(clean)) {
    bg1 = "#f59e0b"; bg2 = "#b45309"; line1 = "EL 13"; line2 = "HD";
  } else if (/\bTN\b|TODO NOTICIAS/i.test(clean)) {
    bg1 = "#dc2626"; bg2 = "#1e3a8a"; line1 = "TN"; line2 = "VIVO";
  } else if (/C5N/i.test(clean)) {
    bg1 = "#b91c1c"; bg2 = "#1f2937"; line1 = "C5N"; line2 = "VIVO";
  } else if (/A24/i.test(clean)) {
    bg1 = "#0284c7"; bg2 = "#0f172a"; line1 = "A24"; line2 = "HD";
  } else if (/LN\+|LA NACI/i.test(clean)) {
    bg1 = "#1e40af"; bg2 = "#0f172a"; line1 = "LN+"; line2 = "HD";
  } else if (/CR[OÓ]NICA/i.test(clean)) {
    bg1 = "#dc2626"; bg2 = "#991b1b"; line1 = "CRÓNICA"; line2 = "TV";
  } else {
    const words = u.replace(/[^A-Z0-9ÁÉÍÓÚÑ\s]/g, " ").trim().split(/\s+/).filter(Boolean);
    line1 = (words[0] || "TV").slice(0, 6);
    line2 = words[1] ? words[1].slice(0, 6) : "LIVE";
    let hash = 0;
    for (let i = 0; i < u.length; i++) hash = ((hash << 5) - hash) + u.charCodeAt(i);
    const palettes = [
      ["#2563eb", "#1e3a8a"], ["#0891b2", "#164e63"], ["#059669", "#064e3b"],
      ["#d97706", "#78350f"], ["#9333ea", "#4c1d95"], ["#e11d48", "#881337"]
    ];
    const pal = palettes[Math.abs(hash) % palettes.length];
    bg1 = pal[0]; bg2 = pal[1];
  }

  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0%" stop-color="' + bg1 + '"/><stop offset="100%" stop-color="' + bg2 + '"/>' +
    '</linearGradient></defs>' +
    '<rect width="96" height="64" rx="10" fill="url(#g)"/>' +
    '<text x="48" y="' + (line2 ? "30" : "39") + '" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-weight="900" font-size="' + (line1.length > 5 ? "16" : "20") + '" fill="#ffffff">' + esc(line1) + '</text>' +
    (line2 ? '<text x="48" y="49" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-weight="800" font-size="13" fill="rgba(255,255,255,0.9)">' + esc(line2) + '</text>' : "") +
    '</svg>';
  return "data:image/svg+xml;base64," + Buffer.from(svg, "utf8").toString("base64");
}

const CAT_ALL = "fb_all";
const CAT_FUTBOL_AR = "fb_futbol_ar";
const CAT_AR_TIGRE_ALL = "fb_ar_tigre_all";
const CAT_TVPLUS = "fb_tvplus";

const AR_CAT_MAP = [
  { id: "fb_ar_deportes", match: "DEPORTES", name: "Argentina · Deportes" },
  { id: "fb_ar_aire", match: "CANALES DE AIRE", name: "Argentina · Aire" },
  { id: "fb_ar_noticias", match: "NOTICIAS", name: "Argentina · Noticias" },
  { id: "fb_ar_cine", match: "CINE Y SERIES", name: "Argentina · Cine y Series" },
  { id: "fb_ar_infantil", match: "INFANTILES", name: "Argentina · Infantiles" },
  { id: "fb_ar_musica", match: "MÚSICA", name: "Argentina · Música" },
  { id: "fb_ar_regional", match: "CANALES REGIONALES Y LOCALES", name: "Argentina · Regionales" },
  { id: "fb_ar_otros", match: "OTROS CANALES", name: "Argentina · Variedades" }
];

function tvplusChannels() {
  const list = Array.isArray(tvplus.channels) ? tvplus.channels : [];
  return list.map((ch, idx) => ({
    channelCode: "tvplus:" + ch.code,
    name: ch.name,
    channelNumber: idx + 1,
    logo: makeBadgeDataUri(ch.name),
    streamUrl: "tvplus:" + ch.code,
    category: "Deportes (TvPlus)",
    source: "tvplus"
  }));
}

function mapArgentinaChannel(ch, idx) {
  const safeExternal = ch.logo && /^https?:\/\/[^()'"\s]+$/i.test(ch.logo) ? ch.logo : "";
  let streamUrl = ch.url || "";
  // Known dead 403 mirror for Argentina ESPN Premium -> route to working TvPlus ESPN Premium while keeping its logo
  if (/espn\s*premium/i.test(ch.name || "") && /45\.134\.141\.161/i.test(streamUrl)) {
    streamUrl = "tvplus:espnpremiumlat";
  }
  return {
    channelCode: "ar_" + (ch.id || idx),
    name: ch.name || "Canal Argentina",
    channelNumber: 100 + idx,
    logo: safeExternal || makeBadgeDataUri(ch.name || "TV"),
    streamUrl: streamUrl,
    backupUrls: Array.isArray(ch.sources) ? ch.sources.slice(1).map(s => ({ url: s.url, headers: s.headers || {} })) : [],
    headers: ch.headers || {},
    category: ch.category || "Argentina",
    source: "argentina"
  };
}

function isFallbackColumn(colId) {
  const s = String(colId || "");
  return s.startsWith("fb_") || s === "76182";
}

function getCategories(cb) {
  const cats = [
    { id: CAT_ALL, name: "Todos (TvPlus + Argentina)", code: CAT_ALL },
    { id: CAT_FUTBOL_AR, name: "Fútbol Argentina (HD + TvPlus)", code: CAT_FUTBOL_AR },
    { id: CAT_AR_TIGRE_ALL, name: "Argentina · Xuper Tigre (Todos)", code: CAT_AR_TIGRE_ALL },
    { id: CAT_TVPLUS, name: "Deportes en Vivo (TvPlus)", code: CAT_TVPLUS }
  ];
  argentina.getArgentinaChannels(false, false)
    .then(data => {
      const present = new Set((data && data.categories || []).map(c => c.name));
      for (const spec of AR_CAT_MAP) {
        if (present.has(spec.match)) {
          cats.push({ id: spec.id, name: spec.name, code: spec.id });
        }
      }
      cb(null, cats);
    })
    .catch(() => cb(null, cats));
}

function getChannels(columnId, pageNum, pageSize, cb) {
  const col = String(columnId || CAT_ALL);
  const page = Math.max(1, parseInt(pageNum, 10) || 1);
  const size = Math.max(10, Math.min(100, parseInt(pageSize, 10) || 40));

  const sports = tvplusChannels();
  if (col === CAT_TVPLUS) {
    const start = (page - 1) * size;
    const slice = sports.slice(start, start + size);
    return cb(null, slice, start + slice.length < sports.length);
  }

  argentina.getArgentinaChannels(false, false)
    .then(data => {
      const arRaw = (data && Array.isArray(data.channels)) ? data.channels : [];
      const aliveOnly = arRaw.filter(ch => ch && ch.url && ch.alive !== false);
      let combined;
      if (col === CAT_FUTBOL_AR) {
        const arSports = aliveOnly.filter(ch => ch.category === "DEPORTES").map(mapArgentinaChannel);
        const arFootballTvPlus = sports.filter(ch => /espn|tyc|dsports|directv|fox/i.test(ch.name || ""));
        combined = arSports.concat(arFootballTvPlus);
      } else if (col === CAT_AR_TIGRE_ALL) {
        combined = aliveOnly.map(mapArgentinaChannel);
      } else if (col === CAT_ALL || col === "76182" || col === "") {
        combined = sports.concat(aliveOnly.map(mapArgentinaChannel));
      } else {
        const spec = AR_CAT_MAP.find(s => s.id === col);
        const filtered = spec ? aliveOnly.filter(ch => ch.category === spec.match) : aliveOnly;
        combined = filtered.map(mapArgentinaChannel);
      }
      const start = (page - 1) * size;
      const slice = combined.slice(start, start + size);
      cb(null, slice, start + slice.length < combined.length);
    })
    .catch(() => {
      const start = (page - 1) * size;
      const slice = sports.slice(start, start + size);
      cb(null, slice, start + slice.length < sports.length);
    });
}

function getAllArgentinaChannels(cb) {
  argentina.getArgentinaChannels(false, false)
    .then(data => {
      const arRaw = (data && Array.isArray(data.channels)) ? data.channels : [];
      const aliveOnly = arRaw.filter(ch => ch && ch.url && ch.alive !== false);
      cb(null, aliveOnly.map(mapArgentinaChannel));
    })
    .catch(err => cb(err, []));
}

module.exports = {
  isFallbackColumn,
  getCategories,
  getChannels,
  getAllArgentinaChannels,
  getRawArgentina: argentina.getArgentinaChannels
};
