import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models/media_models.dart';

class CatalogLoadResult {
  final List<MediaItem> live;
  final List<MediaItem> movies;
  final List<MediaItem> series;
  final List<String> warnings;

  const CatalogLoadResult({
    required this.live,
    required this.movies,
    required this.series,
    required this.warnings,
  });
}

class CatalogService {
  final http.Client _client = http.Client();
  static const _userAgent = 'SuperTV-Flutter/0.2 (libmpv)';

  static final RegExp _animePattern = RegExp(
    r'\b(anime|anim[eé]|crunchyroll|shonen|seinen|isekai|dragon ball|naruto|one piece|pok[eé]mon|digimon|demon slayer|kimetsu|jujutsu|attack on titan|shingeki|evangelion|chainsaw man|bleach|sakura|saint seiya|caballeros del zodiaco|studio ghibli|miyazaki|one punch|my hero academia|hunter x hunter|death note|fullmetal|sailor moon)\b',
    caseSensitive: false,
  );

  static final RegExp _kidsPattern = RegExp(
    r'\b(kids?|infantil(es)?|ni[ñn]os?|dibujos?|caricaturas?|animaci[oó]n|animation|cartoon|disney|pixar|dreamworks|nickelodeon|nick jr|paw patrol|peppa|bluey|bob esponja|spongebob|looney tunes|tom y jerry|barbie|minions|frozen|toy story|familia|family)\b',
    caseSensitive: false,
  );

  static bool detectAnime(String title, String? category) {
    final hay = '${category ?? ''} $title';
    return _animePattern.hasMatch(hay);
  }

  static bool detectKids(String title, String? category) {
    final hay = '${category ?? ''} $title';
    return _kidsPattern.hasMatch(hay);
  }

  Future<CatalogLoadResult> loadAll(List<SourceConfig> sources) async {
    final live = <MediaItem>[];
    final movies = <MediaItem>[];
    final series = <MediaItem>[];
    final warnings = <String>[];

    final active = sources.where((s) => s.enabled).toList();
    final futures = active.map((source) async {
      try {
        switch (source.type) {
          case SourceType.xtream:
            return await _loadXtream(source);
          case SourceType.m3u:
            return await _loadM3u(source);
          case SourceType.stremio:
            return await _loadStremio(source);
        }
      } catch (e) {
        return CatalogLoadResult(
          live: const [],
          movies: const [],
          series: const [],
          warnings: ['${source.name}: $e'],
        );
      }
    });

    final results = await Future.wait(futures);
    for (final r in results) {
      live.addAll(r.live);
      movies.addAll(r.movies);
      series.addAll(r.series);
      warnings.addAll(r.warnings);
    }

    return CatalogLoadResult(
      live: live,
      movies: movies,
      series: series,
      warnings: warnings,
    );
  }

  Future<CatalogLoadResult> _loadXtream(SourceConfig source) async {
    final base = source.url.replaceAll(RegExp(r'/+$'), '');
    final user = Uri.encodeQueryComponent(source.username ?? '');
    final pass = Uri.encodeQueryComponent(source.password ?? '');
    final apiBase = '$base/player_api.php?username=$user&password=$pass';

    final warnings = <String>[];
    final live = <MediaItem>[];
    final movies = <MediaItem>[];
    final series = <MediaItem>[];

    // Fetch categories + streams in parallel so every item has its real category name!
    final responses = await Future.wait([
      _fetchJsonList('$apiBase&action=get_live_categories'),
      _fetchJsonList('$apiBase&action=get_vod_categories'),
      _fetchJsonList('$apiBase&action=get_series_categories'),
      _fetchJsonList('$apiBase&action=get_live_streams'),
      _fetchJsonList('$apiBase&action=get_vod_streams'),
      _fetchJsonList('$apiBase&action=get_series'),
    ]);

    final liveCatMap = _buildCategoryMap(responses[0]);
    final vodCatMap = _buildCategoryMap(responses[1]);
    final seriesCatMap = _buildCategoryMap(responses[2]);

    final liveList = responses[3];
    final vodList = responses[4];
    final seriesList = responses[5];

    const maxPerSection = 1500;

    for (final raw in liveList.take(maxPerSection)) {
      if (raw is! Map<String, dynamic>) continue;
      final sid = raw['stream_id']?.toString() ?? '';
      if (sid.isEmpty) continue;
      final name = (raw['name'] ?? 'Canal $sid').toString().trim();
      final icon = raw['stream_icon']?.toString();
      final catId = raw['category_id']?.toString() ?? '';
      final catName = liveCatMap[catId] ?? source.name;
      live.add(
        MediaItem(
          id: '${source.id}_live_$sid',
          title: name,
          kind: MediaKind.live,
          sourceId: source.id,
          sourceName: source.name,
          posterUrl: (icon != null && icon.startsWith('http')) ? icon : null,
          group: catName,
          streamUrl: '$base/live/${source.username}/${source.password}/$sid.ts',
          isAnime: detectAnime(name, catName),
          isKids: detectKids(name, catName),
        ),
      );
    }

    for (final raw in vodList.take(maxPerSection)) {
      if (raw is! Map<String, dynamic>) continue;
      final sid = raw['stream_id']?.toString() ?? '';
      if (sid.isEmpty) continue;
      final name = (raw['name'] ?? 'Película $sid').toString().trim();
      final ext = (raw['container_extension'] ?? 'mp4').toString().trim();
      final icon = raw['stream_icon']?.toString();
      final catId = raw['category_id']?.toString() ?? '';
      final catName = vodCatMap[catId] ?? 'Películas';
      movies.add(
        MediaItem(
          id: '${source.id}_vod_$sid',
          title: name,
          kind: MediaKind.movie,
          sourceId: source.id,
          sourceName: source.name,
          posterUrl: (icon != null && icon.startsWith('http')) ? icon : null,
          group: catName,
          rating: raw['rating']?.toString(),
          streamUrl:
              '$base/movie/${source.username}/${source.password}/$sid.$ext',
          isAnime: detectAnime(name, catName),
          isKids: detectKids(name, catName),
        ),
      );
    }

    for (final raw in seriesList.take(maxPerSection)) {
      if (raw is! Map<String, dynamic>) continue;
      final sid = raw['series_id']?.toString() ?? '';
      if (sid.isEmpty) continue;
      final name = (raw['name'] ?? 'Serie $sid').toString().trim();
      final cover = raw['cover']?.toString();
      final catId = raw['category_id']?.toString() ?? '';
      final catName = seriesCatMap[catId] ?? 'Series';
      String? backdrop;
      final bp = raw['backdrop_path'];
      if (bp is List && bp.isNotEmpty && bp.first is String) {
        final first = bp.first as String;
        if (first.startsWith('http')) backdrop = first;
      }
      series.add(
        MediaItem(
          id: '${source.id}_series_$sid',
          title: name,
          kind: MediaKind.series,
          sourceId: source.id,
          sourceName: source.name,
          posterUrl: (cover != null && cover.startsWith('http')) ? cover : null,
          backdropUrl: backdrop,
          group: catName,
          description: raw['plot']?.toString(),
          rating: raw['rating']?.toString(),
          year: raw['releaseDate']?.toString(),
          xtreamSeriesId: sid,
          isAnime: detectAnime(name, catName),
          isKids: detectKids(name, catName),
        ),
      );
    }

    if (live.isEmpty && movies.isEmpty && series.isEmpty) {
      warnings.add(
        '${source.name}: Xtream no devolvió elementos (revisa credenciales o servidor).',
      );
    }

    return CatalogLoadResult(
      live: live,
      movies: movies,
      series: series,
      warnings: warnings,
    );
  }

  Map<String, String> _buildCategoryMap(List<dynamic> list) {
    final map = <String, String>{};
    for (final item in list) {
      if (item is! Map<String, dynamic>) continue;
      final id = item['category_id']?.toString() ?? '';
      final name = item['category_name']?.toString().trim() ?? '';
      if (id.isNotEmpty && name.isNotEmpty) {
        map[id] = name;
      }
    }
    return map;
  }

  Future<List<SeriesEpisode>> loadXtreamSeriesEpisodes(
    SourceConfig source,
    String seriesId,
  ) async {
    final base = source.url.replaceAll(RegExp(r'/+$'), '');
    final user = Uri.encodeQueryComponent(source.username ?? '');
    final pass = Uri.encodeQueryComponent(source.password ?? '');
    final url =
        '$base/player_api.php?username=$user&password=$pass&action=get_series_info&series_id=$seriesId';

    final resp = await _client
        .get(Uri.parse(url), headers: {'User-Agent': _userAgent})
        .timeout(const Duration(seconds: 15));
    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      throw Exception('HTTP ${resp.statusCode}');
    }
    final data = jsonDecode(resp.body);
    if (data is! Map<String, dynamic>) return [];
    final episodesMap = data['episodes'];
    if (episodesMap is! Map<String, dynamic>) return [];

    final out = <SeriesEpisode>[];
    for (final entry in episodesMap.entries) {
      final seasonNum = int.tryParse(entry.key) ?? 1;
      final list = entry.value;
      if (list is! List<dynamic>) continue;
      for (final ep in list) {
        if (ep is! Map<String, dynamic>) continue;
        final id = ep['id']?.toString() ?? '';
        if (id.isEmpty) continue;
        final ext = (ep['container_extension'] ?? 'mp4').toString().trim();
        final epNum = int.tryParse(ep['episode_num']?.toString() ?? '') ?? 0;
        final title = (ep['title'] ?? 'Episodio $epNum').toString().trim();
        final info = ep['info'] is Map<String, dynamic>
            ? ep['info'] as Map<String, dynamic>
            : null;
        out.add(
          SeriesEpisode(
            id: id,
            season: seasonNum,
            episode: epNum,
            title: title,
            streamUrl:
                '$base/series/${source.username}/${source.password}/$id.$ext',
            thumbnailUrl: info?['movie_image']?.toString(),
            overview: info?['plot']?.toString(),
          ),
        );
      }
    }
    out.sort((a, b) {
      final s = a.season.compareTo(b.season);
      return s != 0 ? s : a.episode.compareTo(b.episode);
    });
    return out;
  }

  Future<CatalogLoadResult> _loadM3u(SourceConfig source) async {
    final resp = await _client
        .get(Uri.parse(source.url), headers: {'User-Agent': _userAgent})
        .timeout(const Duration(seconds: 15));
    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      throw Exception('HTTP ${resp.statusCode}');
    }

    final live = <MediaItem>[];
    final lines = const LineSplitter().convert(resp.body);
    String? pendingTitle;
    String? pendingLogo;
    String? pendingGroup;
    String? pendingUserAgent;

    const maxItems = 1800;

    for (final rawLine in lines) {
      if (live.length >= maxItems) break;
      final line = rawLine.trim();
      if (line.isEmpty) continue;

      if (line.startsWith('#EXTINF:')) {
        pendingLogo = _extractAttr(line, 'tvg-logo');
        pendingGroup = _extractAttr(line, 'group-title') ?? source.name;
        pendingUserAgent = _extractAttr(line, 'http-user-agent');
        pendingTitle = _extractExtinfTitle(line);
      } else if (line.startsWith('#EXTVLCOPT:http-user-agent=')) {
        pendingUserAgent =
            line.substring('#EXTVLCOPT:http-user-agent='.length).trim();
      } else if (!line.startsWith('#')) {
        final title = (pendingTitle != null && pendingTitle.isNotEmpty)
            ? pendingTitle
            : 'Canal ${live.length + 1}';
        final group = pendingGroup ?? source.name;
        live.add(
          MediaItem(
            id: '${source.id}_m3u_${live.length}',
            title: title,
            kind: MediaKind.live,
            sourceId: source.id,
            sourceName: source.name,
            posterUrl: (pendingLogo != null && pendingLogo.startsWith('http'))
                ? pendingLogo
                : null,
            group: group,
            streamUrl: line,
            httpHeaders: {
              if (pendingUserAgent != null && pendingUserAgent.isNotEmpty)
                'User-Agent': pendingUserAgent,
            },
            isAnime: detectAnime(title, group),
            isKids: detectKids(title, group),
          ),
        );
        pendingTitle = null;
        pendingLogo = null;
        pendingGroup = null;
        pendingUserAgent = null;
      }
    }

    return CatalogLoadResult(
      live: live,
      movies: const [],
      series: const [],
      warnings: live.isEmpty
          ? ['${source.name}: M3U vacío o sin canales válidos.']
          : const [],
    );
  }

  Future<CatalogLoadResult> _loadStremio(SourceConfig source) async {
    final resp = await _client
        .get(Uri.parse(source.url), headers: {'User-Agent': _userAgent})
        .timeout(const Duration(seconds: 12));
    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      throw Exception('HTTP ${resp.statusCode}');
    }
    final manifest = jsonDecode(resp.body) as Map<String, dynamic>;
    final baseUrl = source.url.replaceAll(RegExp(r'/manifest\.json$'), '');
    final catalogs = (manifest['catalogs'] is List<dynamic>)
        ? (manifest['catalogs'] as List<dynamic>)
        : <dynamic>[];

    final live = <MediaItem>[];
    final movies = <MediaItem>[];
    final series = <MediaItem>[];

    for (final cat in catalogs.take(6)) {
      if (cat is! Map<String, dynamic>) continue;
      final type = (cat['type'] ?? '').toString();
      final catId = (cat['id'] ?? '').toString();
      if (type.isEmpty || catId.isEmpty) continue;

      try {
        final catUrl = '$baseUrl/catalog/$type/$catId.json';
        final cResp = await _client
            .get(Uri.parse(catUrl), headers: {'User-Agent': _userAgent})
            .timeout(const Duration(seconds: 12));
        if (cResp.statusCode < 200 || cResp.statusCode >= 300) continue;
        final cJson = jsonDecode(cResp.body) as Map<String, dynamic>;
        final metas = (cJson['metas'] is List<dynamic>)
            ? (cJson['metas'] as List<dynamic>)
            : <dynamic>[];
        final catName = (cat['name'] ?? source.name).toString();

        for (final m in metas.take(100)) {
          if (m is! Map<String, dynamic>) continue;
          final id = (m['id'] ?? '').toString();
          final title = (m['name'] ?? id).toString();
          if (id.isEmpty) continue;
          final kind = type == 'tv'
              ? MediaKind.live
              : (type == 'series' ? MediaKind.series : MediaKind.movie);
          final genres = (m['genres'] is List)
              ? (m['genres'] as List).join(' ')
              : '';
          final item = MediaItem(
            id: id,
            title: title,
            kind: kind,
            sourceId: source.id,
            sourceName: source.name,
            posterUrl: m['poster']?.toString(),
            backdropUrl: m['background']?.toString(),
            group: catName,
            description: m['description']?.toString(),
            year: m['releaseInfo']?.toString(),
            stremioType: type,
            stremioBaseUrl: baseUrl,
            isAnime: detectAnime(title, '$catName $genres'),
            isKids: detectKids(title, '$catName $genres'),
          );
          if (kind == MediaKind.live) {
            live.add(item);
          } else if (kind == MediaKind.series) {
            series.add(item);
          } else {
            movies.add(item);
          }
        }
      } catch (_) {
        // Ignore individual catalog failure
      }
    }

    return CatalogLoadResult(
      live: live,
      movies: movies,
      series: series,
      warnings: const [],
    );
  }

  Future<List<StreamCandidate>> resolveStremioStreams(
    MediaItem item,
    List<SourceConfig> allSources,
  ) async {
    final type = item.stremioType ??
        (item.kind == MediaKind.live
            ? 'tv'
            : (item.kind == MediaKind.series ? 'series' : 'movie'));
    final stremioSources =
        allSources.where((s) => s.enabled && s.type == SourceType.stremio);

    final out = <StreamCandidate>[];
    for (final src in stremioSources) {
      final base = src.url.replaceAll(RegExp(r'/manifest\.json$'), '');
      final url = '$base/stream/$type/${Uri.encodeComponent(item.id)}.json';
      try {
        final resp = await _client
            .get(Uri.parse(url), headers: {'User-Agent': _userAgent})
            .timeout(const Duration(seconds: 10));
        if (resp.statusCode < 200 || resp.statusCode >= 300) continue;
        final data = jsonDecode(resp.body) as Map<String, dynamic>;
        final streams = data['streams'];
        if (streams is! List<dynamic>) continue;
        for (final s in streams) {
          if (s is! Map<String, dynamic>) continue;
          final streamUrl = s['url']?.toString();
          if (streamUrl == null || !streamUrl.startsWith('http')) continue;
          final label = (s['title'] ?? s['name'] ?? src.name).toString().trim();
          final headers = <String, String>{};
          final hints = s['behaviorHints'];
          if (hints is Map<String, dynamic> &&
              hints['proxyHeaders'] is Map<String, dynamic>) {
            final req = hints['proxyHeaders']['request'];
            if (req is Map<String, dynamic>) {
              req.forEach((k, v) {
                headers[k.toString()] = v.toString();
              });
            }
          }
          out.add(
            StreamCandidate(label: label, url: streamUrl, headers: headers),
          );
        }
      } catch (_) {
        // Continue trying other addons
      }
    }
    return out;
  }

  Future<List<dynamic>> _fetchJsonList(String url) async {
    try {
      final resp = await _client
          .get(Uri.parse(url), headers: {'User-Agent': _userAgent})
          .timeout(const Duration(seconds: 15));
      if (resp.statusCode < 200 || resp.statusCode >= 300) return const [];
      final decoded = jsonDecode(resp.body);
      return decoded is List<dynamic> ? decoded : const [];
    } catch (_) {
      return const [];
    }
  }

  static String? _extractAttr(String line, String attr) {
    final regex = RegExp('$attr="([^"]*)"', caseSensitive: false);
    return regex.firstMatch(line)?.group(1)?.trim();
  }

  static String _extractExtinfTitle(String line) {
    var inQuotes = false;
    var lastComma = -1;
    for (var i = 0; i < line.length; i++) {
      final ch = line[i];
      if (ch == '"') {
        inQuotes = !inQuotes;
      } else if (ch == ',' && !inQuotes) {
        lastComma = i;
      }
    }
    if (lastComma == -1 || lastComma + 1 >= line.length) return '';
    return line.substring(lastComma + 1).trim();
  }
}
