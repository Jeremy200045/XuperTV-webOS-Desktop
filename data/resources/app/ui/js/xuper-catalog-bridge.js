(function () {
  "use strict";

  var api = window.XUPERTV_API || {};
  var desktop = window.xuperDesktopInfo || {};
  var profile = null;
  var activeSource = "";
  var customM3uUrl = "";
  var useSavedM3u = false;
  var customJsonUrl = "";
  var customJsonData = "";
  var customJsonToken = "";
  var appLoaded = false;

  function loadApp() {
    if (appLoaded) return;
    appLoaded = true;

    var appScript = document.createElement("script");
    appScript.src = "js/app.js?v=3.1.102";
    appScript.onload = function () {
      var desktopScript = document.createElement("script");
      desktopScript.src = "js/desktop-window.js";
      document.body.appendChild(desktopScript);
    };
    appScript.onerror = function () {
      console.error("No se pudo cargar la interfaz principal de XuperTV.");
    };
    document.body.appendChild(appScript);
  }

  try {
    profile = JSON.parse(localStorage.getItem("super_tv_xtream_profile") || "null");
    activeSource = localStorage.getItem("super_tv_active_source") || "";
    customM3uUrl = localStorage.getItem("super_tv_custom_m3u") || "";
    useSavedM3u = activeSource === "m3u" && localStorage.getItem("super_tv_custom_m3u_mode") === "saved";
    customJsonUrl = localStorage.getItem("super_tv_custom_json_url") || "";
    customJsonData = localStorage.getItem("super_tv_custom_json_data") || "";
    customJsonToken = localStorage.getItem("super_tv_custom_json_token") || "";
  } catch (_) {}

  var useJson = activeSource === "json" && (!!customJsonUrl || !!customJsonData);
  var useM3u = activeSource === "m3u" && (useSavedM3u || !!customM3uUrl);
  var useXtream = activeSource !== "m3u" && activeSource !== "json" && profile && profile.server && profile.username && profile.password;
  if ((!useM3u && !useXtream && !useJson) || !desktop.serviceUrl) {
    if (desktop.serviceUrl && !useXtream) clearXtreamLiveProfile().then(loadApp);
    else loadApp();
    return;
  }

  function requestM3u(offset) {
    return new Promise(function (resolve) {
      var payload = {
        saved: useSavedM3u,
        url: useSavedM3u ? "" : customM3uUrl,
        offset: offset,
        limit: 4000
      };
      var xhr = new XMLHttpRequest();
      try {
        xhr.open("GET", desktop.serviceUrl + "/iptvCustomChannels?q=" + encodeURIComponent(JSON.stringify(payload)), true);
        xhr.timeout = 95000;
        xhr.onload = function () {
          if (xhr.status < 200 || xhr.status >= 300) return resolve(null);
          try {
            var response = JSON.parse(xhr.responseText);
            resolve(response && response.returnValue ? response : null);
          } catch (_) {
            resolve(null);
          }
        };
        xhr.onerror = function () { resolve(null); };
        xhr.ontimeout = function () { resolve(null); };
        xhr.send();
      } catch (_) {
        resolve(null);
      }
    });
  }

  function clearXtreamLiveProfile() {
    return new Promise(function (resolve) {
      var xhr = new XMLHttpRequest();
      try {
        xhr.open("GET", desktop.serviceUrl + "/xtreamLiveProfile?q=" +
          encodeURIComponent(JSON.stringify({ enabled: false })), true);
        xhr.timeout = 10000;
        xhr.onload = function () {
          if (xhr.status < 200 || xhr.status >= 300) {
            console.warn("[catalog] No se pudo desactivar la fuente Xtream anterior.");
            return resolve();
          }
          try {
            var response = JSON.parse(xhr.responseText);
            if (!response || !response.returnValue) {
              console.warn("[catalog] No se pudo desactivar la fuente Xtream anterior.");
            }
          } catch (_) {
            console.warn("[catalog] El servicio local devolvió una respuesta inválida al cambiar la fuente.");
          }
          resolve();
        };
        xhr.onerror = function () {
          console.warn("[catalog] No se pudo desactivar la fuente Xtream anterior.");
          resolve();
        };
        xhr.ontimeout = function () {
          console.warn("[catalog] Tiempo agotado al cambiar la fuente Xtream.");
          resolve();
        };
        xhr.send();
      } catch (_) {
        console.warn("[catalog] No se pudo desactivar la fuente Xtream anterior.");
        resolve();
      }
    });
  }

  function request(kind, offset) {
    return new Promise(function (resolve) {
      var payload = {
        server: profile.server,
        username: profile.username,
        password: profile.password,
        kind: kind,
        categoryId: "ALL",
        offset: offset,
        limit: 4000,
        refresh: false
      };
      var xhr = new XMLHttpRequest();
      try {
        xhr.open("GET", desktop.serviceUrl + "/xtreamCatalog?q=" + encodeURIComponent(JSON.stringify(payload)), true);
        xhr.timeout = 95000;
        xhr.onload = function () {
          if (xhr.status < 200 || xhr.status >= 300) return resolve(null);
          try {
            var response = JSON.parse(xhr.responseText);
            resolve(response && response.returnValue ? response : null);
          } catch (_) {
            resolve(null);
          }
        };
        xhr.onerror = function () { resolve(null); };
        xhr.ontimeout = function () { resolve(null); };
        xhr.send();
      } catch (_) {
        resolve(null);
      }
    });
  }

  function loadKind(kind) {
    var items = [];
    var offset = 0;
    var pages = 0;

    function next() {
      if (pages >= 10 || items.length >= 40000) {
        return Promise.resolve(items);
      }
      pages++;
      return request(kind, offset).then(function (response) {
        if (!response) return Promise.resolve(pages === 1 ? null : items);
        var pageItems = Array.isArray(response.items) ? response.items : [];
        items = items.concat(pageItems);
        var nextOffset = Number(response.offset || 0) + pageItems.length;
        if (!response.hasMore || !pageItems.length || nextOffset <= offset) {
          return Promise.resolve(items);
        }
        offset = nextOffset;
        return next();
      });
    }

    return next();
  }

  function catalogCategory(value, fallback) {
    var name = catalogCategoryName(value, fallback);
    var slug = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return slug || fallback || "general";
  }

  function catalogCategoryName(value, fallback) {
    return String(value || fallback || "").replace(/^[\s★☆⭐️]+/, "").trim() || fallback || "General";
  }

  function homeMediaUrl(payload) {
    return "xuper-home://play/" + encodeURIComponent(JSON.stringify(payload)) + ".m3u8";
  }

  function itemForHome(item, kind, row) {
    if (!item || !item.id || !item.name) return null;
    var group = catalogCategoryName(item.categoryName, kind === "series" ? "Series" : "Películas");
    var category = catalogCategory(group, kind === "series" ? "serie" : "pelicula");
    var streamUrl = kind === "series" ? "" : homeMediaUrl({
      type: "xtream",
      kind: kind,
      streamId: item.id,
      ext: item.ext || "mp4",
      name: item.name,
      directSource: item.directSource || ""
    });

    return {
      id: "xtream-" + kind + "-" + item.id,
      title: item.name,
      category: category,
      kind: kind === "series" ? "serie" : "película",
      score: item.rating || "—",
      year: "—",
      duration: "—",
      genres: [group],
      director: "—",
      actors: "—",
      synopsis: "Contenido de tu servidor Xtream autorizado.",
      poster: item.logo || "",
      landscape: item.logo || "",
      backdrop: "",
      streamUrl: kind === "series" ? "" : streamUrl,
      xtream: {
        kind: kind,
        streamId: item.id,
        ext: item.ext || "",
        directSource: item.directSource || ""
      },
      row: row || "",
      portal: false
    };
  }

  function loadM3u() {
    var items = [];
    var offset = 0;
    var pages = 0;
    function next() {
      if (pages >= 3 || items.length >= 12000) {
        return Promise.resolve(items);
      }
      pages++;
      return requestM3u(offset).then(function (response) {
        if (!response) return Promise.resolve(pages === 1 ? null : items);
        var pageItems = Array.isArray(response.channels) ? response.channels : [];
        items = items.concat(pageItems);
        var nextOffset = Number(response.offset || 0) + pageItems.length;
        if (!response.hasMore || !pageItems.length || nextOffset <= offset) return Promise.resolve(items);
        offset = nextOffset;
        return next();
      });
    }
    return next();
  }

  function extractApiList(parsed) {
    if (Array.isArray(parsed)) return parsed;
    if (!parsed || typeof parsed !== "object") return [];
    var keys = ["items", "data", "results", "movies", "series", "channels", "catalog", "videos", "list"];
    for (var i = 0; i < keys.length; i++) {
      var val = parsed[keys[i]];
      if (Array.isArray(val) && val.length) return val;
      if (val && typeof val === "object" && Array.isArray(val.items) && val.items.length) return val.items;
    }
    return [];
  }

  function loadJsonCatalog() {
    var getParsed = customJsonData
      ? Promise.resolve(null).then(function () { try { return JSON.parse(customJsonData); } catch (_) { return null; } })
      : fetch(desktop.serviceUrl + "/customApiFetch?q=" + encodeURIComponent(JSON.stringify({ url: customJsonUrl, token: customJsonToken })))
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (res) { return res && res.returnValue ? res.data : null; })
          .catch(function () { return null; });
    return getParsed.then(function (parsed) {
      if (!parsed) return [];
      var rawItems = extractApiList(parsed);
      if (!Array.isArray(rawItems)) return [];
      return rawItems.map(function (it, idx) {
        if (!it || typeof it !== "object") return null;
        var title = String(it.title || it.name || "").trim();
        if (!title) return null;
        var streamUrl = String(it.streamUrl || it.url || it.stream_url || "").trim();
        var group = catalogCategoryName(it.category || it.group || it.row || "Catálogo JSON", "Catálogo JSON");
        var isSer = it.type === "series" || it.type === "teleplay" || it.kind === "serie" || (Array.isArray(it.episodes) && it.episodes.length > 0) || (Array.isArray(it.seasons) && it.seasons.length > 0);
        return {
          id: "json-" + String(it.id || (idx + 1)),
          title: title,
          category: catalogCategory(group, isSer ? "serie" : "pelicula"),
          kind: isSer ? "serie" : "película",
          type: isSer ? "teleplay" : "movie",
          score: String(it.score || it.rating || "—"),
          year: String(it.year || "—"),
          duration: String(it.duration || "—"),
          genres: Array.isArray(it.genres) ? it.genres : [group],
          director: String(it.director || "—"),
          actors: String(it.actors || "—"),
          synopsis: String(it.synopsis || it.description || it.plot || "Contenido de tu catálogo JSON."),
          poster: String(it.poster || it.logo || it.cover || it.image || ""),
          landscape: String(it.landscape || it.backdrop || it.poster || it.logo || ""),
          backdrop: String(it.backdrop || ""),
          streamUrl: streamUrl ? homeMediaUrl({ type: "iptv", url: streamUrl, name: title }) : "",
          episodes: Array.isArray(it.episodes) ? it.episodes : [],
          seasons: Array.isArray(it.seasons) ? it.seasons : [],
          row: group,
          portal: false
        };
      }).filter(Boolean);
    });
  }

  var remoteLoad = useJson
    ? clearXtreamLiveProfile().then(loadJsonCatalog).then(function (items) { return [{ kind: "json", items: items }]; })
    : (useM3u
      ? clearXtreamLiveProfile().then(loadM3u).then(function (items) { return [{ kind: "m3u", items: items }]; })
      : Promise.all(["vod", "series"].map(function (kind) {
        return loadKind(kind).then(function (items) {
          return { kind: kind, items: items };
        });
      })));

  function langPriorityScore(text) {
    var s = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (!s) return 0;
    if (/(?:^|[\s|:\-\[\(★☆])(latino|latina|lat|la|audio\s*latino|espanol\s*latino|doblado)(?:$|[\s|:\-\]\)★☆])/.test(s) || /latino/.test(s)) return 3;
    if (/(?:^|[\s|:\-\[\(★☆])(spanish|espanol|castellano|esp|es|spain|argentina|mexico|colombia|chile|peru|uruguay|ecuador|venezuela)(?:$|[\s|:\-\]\)★☆])/.test(s) || /spanish|espanol|castellano/.test(s)) return 2;
    return 0;
  }

  function prioritizeSpanishLatino(list) {
    if (!Array.isArray(list) || list.length < 2) return list;
    return list.map(function (it, idx) {
      var catText = (it && (it.row || it.category || (it.genres && it.genres[0]))) || "";
      var titleText = (it && (it.title || it.name)) || "";
      var catScore = langPriorityScore(catText);
      var titleScore = langPriorityScore(titleText);
      return { it: it, idx: idx, score: (catScore * 10) + titleScore };
    }).sort(function (a, b) {
      return (b.score - a.score) || (a.idx - b.idx);
    }).map(function (x) { return x.it; });
  }

  function homeRowGroups(results) {
    var groupsByKind = { vod: [], series: [] };
    var groupByKey = Object.create(null);
    var countedItems = Object.create(null);
    results.forEach(function (result) {
      if (!result || (result.kind !== "vod" && result.kind !== "series") || !Array.isArray(result.items)) return;
      result.items.forEach(function (item) {
        if (!item || !item.id) return;
        var kind = result.kind;
        var category = catalogCategoryName(item.categoryName, kind === "series" ? "Series" : "Películas");
        var key = kind + "|" + category.toLowerCase();
        var group = groupByKey[key];
        if (!group) {
          group = {
            key: key,
            label: category,
            count: 0
          };
          groupByKey[key] = group;
          groupsByKind[kind].push(group);
        }
        var itemKey = key + "|" + String(item.id);
        if (countedItems[itemKey]) return;
        countedItems[itemKey] = true;
        group.count++;
      });
    });

    var selected = Object.create(null);
    ["vod", "series"].forEach(function (kind) {
      var groups = groupsByKind[kind];
      groups.forEach(function (group) {
        selected[group.key] = group.label;
      });
    });
    return selected;
  }

  /* Salvavidas de arranque: nunca bloquear la pantalla del gato más de 7 segundos */
  var bootGuardTimer = setTimeout(function () {
    console.warn("[catalog] La fuente remota tardó demasiado al iniciar; abriendo con catálogo base.");
    loadApp();
  }, 7000);

  remoteLoad.then(function (results) {
    clearTimeout(bootGuardTimer);
    if (appLoaded) return;
    if (useM3u) {
      if (!results.some(function (result) { return result && Array.isArray(result.items); })) {
        console.warn("[catalog] No se pudo cargar la lista M3U; se conserva el catálogo local.");
      }
    } else if (!results.some(function (result) {
      return result && (result.kind === "vod" || result.kind === "series") && Array.isArray(result.items);
    })) {
      console.warn("[catalog] La fuente remota no respondió; se conserva el catálogo local.");
    } else if (results.some(function (result) {
      return result && (result.kind === "vod" || result.kind === "series") && !Array.isArray(result.items);
    })) {
      console.warn("[catalog] La fuente remota respondió parcialmente; se conserva el respaldo local.");
    }
    var original = window.XUPERTV_CATALOG && window.XUPERTV_CATALOG.items;
    var bundled = Array.isArray(original) ? original.slice() : [];
    var remoteItems = [];
    var selectedRows = homeRowGroups(results);
    var hasRemoteCatalog = false;
    var seen = Object.create(null);

    results.forEach(function (result) {
      if (!result || !Array.isArray(result.items)) return;
      if (result.kind === "json") {
        hasRemoteCatalog = true;
        result.items.forEach(function (item) {
          if (item && item.id) remoteItems.push(item);
        });
        return;
      }
      if (result.kind !== "vod" && result.kind !== "series") return;
      hasRemoteCatalog = true;
      result.items.forEach(function (item) {
        var key = result.kind + ":" + String(item && item.id || "");
        if (!item || !item.id || seen[key]) return;
        seen[key] = true;
        var category = catalogCategoryName(item.categoryName, result.kind === "series" ? "Series" : "Películas");
        var rowKey = result.kind + "|" + category.toLowerCase();
        var normalized = itemForHome(item, result.kind, selectedRows[rowKey]);
        if (normalized) remoteItems.push(normalized);
      });
    });

    if (hasRemoteCatalog) {
      var showAdult = false;
      try { showAdult = localStorage.getItem("super_tv_show_adult") === "1"; } catch (_) {}
      if (!showAdult) {
        var adultRe = /(?:^|[\s|:\-\[\(★☆×✕])(adultos?|adult|\+18|18\+|xxx|porn|porno|hentai|solo\s*adultos)(?:$|[\s|:\-\]\)★☆×✕])|xxx|\+18|18\+/i;
        remoteItems = remoteItems.filter(function (it) {
          var txt = [it && it.row, it && it.category, it && it.title, it && it.genres && it.genres.join(" ")].join(" ");
          return !adultRe.test(txt);
        });
      }
      remoteItems = prioritizeSpanishLatino(remoteItems);
      var merged = bundled.filter(function (item) { return item && item.id; }).concat(remoteItems);
      var portalSnapshot = window.XUPERTV_PORTAL;
      if (portalSnapshot && Array.isArray(portalSnapshot.items)) {
        var snapshotIds = Object.create(null);
        portalSnapshot.items.forEach(function (item) {
          if (item && item.id) snapshotIds[String(item.id)] = true;
        });
        remoteItems.forEach(function (item) {
          var id = String(item.id);
          if (snapshotIds[id]) return;
          item.portal = false;
          portalSnapshot.items.push(item);
          snapshotIds[id] = true;
        });
      }
      window.XUPERTV_CATALOG = {
        source: (useM3u ? "M3U" : "Xtream") + " con respaldo local",
        items: merged
      };
      window.XUPERTV_API = api;
    }
  }).catch(function () {
    clearTimeout(bootGuardTimer);
    console.warn("[catalog] No se pudo cargar la fuente remota; se conserva el catálogo local.");
  }).then(function () {
    clearTimeout(bootGuardTimer);
    loadApp();
  });
})();
