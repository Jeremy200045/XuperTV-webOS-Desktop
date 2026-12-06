"use strict";

function register(service, handlers, xtream) {
  var baseCategories = handlers.liveCategories;
  var baseChannels = handlers.liveChannels;
  var baseResolve = handlers.resolveLive;
  var baseCustomChannels = handlers.iptvCustomChannels;
  var baseXtreamCatalog = handlers.xtreamCatalog;
  var m3uChannels = [];

  function wrappedEvent(event, respond) {
    return {
      payload: event.payload || {},
      respond: respond
    };
  }

  function m3uGroups(item) {
    var groups = String(item && item.group || "General").split(";")
      .map(function (name) { return name.trim(); }).filter(Boolean);
    return groups.length ? groups : ["General"];
  }

  function m3uCategories() {
    var names = Object.create(null);
    var categories = [];
    m3uChannels.forEach(function (item) {
      m3uGroups(item).forEach(function (name) {
        var id = "m3u:" + encodeURIComponent(name);
        if (names[id]) return;
        names[id] = true;
        categories.push({ id: id, name: name, code: "", source: "M3U" });
      });
    });
    return categories;
  }

  function storeM3uPage(payload, response) {
    if (!response || !response.returnValue || !Array.isArray(response.channels)) return;
    if ((parseInt(payload.offset, 10) || 0) === 0) m3uChannels = [];
    var indices = Object.create(null);
    m3uChannels.forEach(function (item, index) {
      if (item && item.id !== undefined) indices[String(item.id)] = index;
    });
    response.channels.forEach(function (item) {
      if (!item || item.id === undefined || !item.name || !(item.url || item.streamUrl)) return;
      var copy = {
        id: String(item.id),
        name: String(item.name),
        group: String(item.group || "General"),
        logo: String(item.logo || ""),
        url: String(item.url || item.streamUrl),
        userAgent: String(item.userAgent || ""),
        referrer: String(item.referrer || "")
      };
      var index = indices[copy.id];
      if (index === undefined) {
        indices[copy.id] = m3uChannels.length;
        m3uChannels.push(copy);
      } else {
        m3uChannels[index] = copy;
      }
    });
  }

  service.register("iptvCustomChannels", function (event) {
    var payload = event.payload || {};
    baseCustomChannels(wrappedEvent(event, function (response) {
      storeM3uPage(payload, response);
      event.respond(response);
    }));
  });

  service.register("xtreamCatalog", function (event) {
    var payload = event.payload || {};
    if ((parseInt(payload.offset, 10) || 0) === 0) m3uChannels = [];
    baseXtreamCatalog(event);
  });

  function logXtreamError(action) {
    console.warn("[xtream] Falló la operación de TV en vivo: " + action);
  }

  service.register("liveCategories", function (event) {
    baseCategories(wrappedEvent(event, function (response) {
      var xtDone = false;
      var xtTimer = setTimeout(function () {
        if (xtDone) return;
        xtDone = true;
        /* No bloquear los canales originales si el panel Xtream tarda más de 1.5s */
        var fastCats = m3uCategories();
        if (!fastCats.length) return event.respond(response);
        var merged = response && Array.isArray(response.categories) ? response.categories.slice() : [];
        var known = Object.create(null);
        merged.forEach(function (c) { if (c && c.id !== undefined) known[String(c.id)] = true; });
        fastCats.forEach(function (c) { if (c && c.id !== undefined && !known[String(c.id)]) { known[String(c.id)] = true; merged.push(c); } });
        var resFast = Object.assign({}, response || {}, { returnValue: true, categories: merged });
        event.respond(resFast);
      }, 2500);
      xtream.liveCategories(function (err, categories) {
        if (xtDone) return;
        xtDone = true;
        clearTimeout(xtTimer);
        if (err) {
          logXtreamError("categorías");
          categories = [];
        }
        categories = (categories || []).concat(m3uCategories());
        if (!categories.length) return event.respond(response);

        var merged = response && Array.isArray(response.categories) ? response.categories.slice() : [];
        var known = Object.create(null);
        merged.forEach(function (category) {
          if (category && category.id !== undefined) known[String(category.id)] = true;
        });
        categories.forEach(function (category) {
          if (!category || category.id === undefined || known[String(category.id)]) return;
          known[String(category.id)] = true;
          merged.push(category);
        });

        var result = {};
        if (response && typeof response === "object") {
          for (var key in response) {
            if (Object.prototype.hasOwnProperty.call(response, key)) result[key] = response[key];
          }
        }
        result.returnValue = true;
        result.categories = merged;
        event.respond(result);
      });
    }));
  });

  service.register("liveChannels", function (event) {
    var payload = event.payload || {};
    var categoryId = String(payload.columnId || "");
    if (categoryId.indexOf("m3u:") === 0) {
      var group;
      try {
        group = decodeURIComponent(categoryId.slice("m3u:".length));
      } catch (_) {
        return event.respond({ returnValue: false, errorText: "La categoría M3U no es válida." });
      }
      var matching = m3uChannels.filter(function (item) {
        return m3uGroups(item).indexOf(group) >= 0;
      });
      var page = Math.max(1, parseInt(payload.pageNum, 10) || 1);
      var pageSize = Math.max(1, Math.min(120, parseInt(payload.pageSize, 10) || 20));
      var offset = (page - 1) * pageSize;
      var channels = matching.slice(offset, offset + pageSize).map(function (item, index) {
        return {
          channelCode: "m3u:" + item.id,
          channelNumber: offset + index + 1,
          index: offset + index + 1,
          name: item.name,
          logo: item.logo,
          streamUrl: item.url,
          userAgent: item.userAgent,
          referrer: item.referrer,
          source: "M3U",
          now: "En vivo",
          next: "",
          time: "",
          group: group
        };
      });
      return event.respond({
        returnValue: true,
        channels: channels,
        pageNum: page,
        hasMore: offset + channels.length < matching.length,
        fallback: false
      });
    }
    if (categoryId.indexOf("xtream:") !== 0) return baseChannels(event);
    xtream.liveChannels(payload.columnId, payload.pageNum, payload.pageSize, function (err, result) {
      if (err) {
        logXtreamError("canales");
        return event.respond({ returnValue: false, errorText: err.message || String(err) });
      }
      event.respond({
        returnValue: true,
        channels: result.channels || [],
        pageNum: result.pageNum,
        hasMore: !!result.hasMore,
        fallback: false
      });
    });
  });

  service.register("resolveLive", function (event) {
    var payload = event.payload || {};
    if (String(payload.channelCode || "").indexOf("xtream:") !== 0) return baseResolve(event);
    xtream.resolveLive(payload.channelCode, payload.name, function (err, result) {
      if (err) {
        logXtreamError("reproducción");
        return event.respond({ returnValue: false, errorText: err.message || String(err) });
      }
      event.respond({
        returnValue: true,
        url: result.url,
        proxyPath: result.proxyPath,
        isHls: /\.m3u8(?:$|[?#])/i.test(String(result.proxyPath || result.url || "")),
        name: result.name || payload.name || ""
      });
    });
  });

  service.register("xtreamLiveProfile", function (event) {
    var payload = event.payload || {};
    if (payload.enabled === false) {
      xtream.clearLiveProfile();
      m3uChannels = [];
    }
    event.respond({ returnValue: true });
  });
}

module.exports = { register: register };
