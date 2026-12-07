import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:http/http.dart' as http;

import '../models/media_models.dart';
import 'catalog_service.dart';

class BackendCategory {
  final String id;
  final String name;
  final bool isCustom;

  const BackendCategory({
    required this.id,
    required this.name,
    this.isCustom = false,
  });
}

class BackendCatalogPage {
  final List<MediaItem> items;
  final int page;
  final int lastPage;
  final int total;

  const BackendCatalogPage({
    required this.items,
    required this.page,
    required this.lastPage,
    required this.total,
  });
}

class ResolvedStream {
  final String url;
  final String? fallbackUrl;
  final Map<String, String> headers;
  final List<String> subtitleUrls;

  const ResolvedStream({
    required this.url,
    this.fallbackUrl,
    this.headers = const {},
    this.subtitleUrls = const [],
  });
}

/// Connects Flutter directly to the user's local Super TV Node backend
/// (`XuperTV-3.1.96-PC/data/resources/app/service/index.js`) on a dedicated
/// port (8925) so Flutter gets 100% of the full catalog (old + new movies,
/// series, anime, kids, 44+ live TV categories) while playing every stream
/// natively in `libmpv` GPU.
class SuperTvBackend {
  final http.Client _client = http.Client();
  Process? _process;
  String? _token;
  final int _port = 8925;
  bool _ready = false;
  String? _statusMessage;

  bool get isReady => _ready;
  String? get statusMessage => _statusMessage;

  String? _findServiceDir() {
    final userProfile = Platform.environment['USERPROFILE'] ?? '';
    final candidates = <String>[
      if (userProfile.isNotEmpty)
        '$userProfile\\Desktop\\XuperTV-3.1.96-PC\\data\\resources\\app\\service',
      '${Directory.current.parent.path}\\XuperTV-3.1.96-PC\\data\\resources\\app\\service',
    ];
    for (final dir in candidates) {
      if (File('$dir\\index.js').existsSync()) {
        return dir;
      }
    }
    return null;
  }

  Future<bool> start() async {
    if (_ready) return true;
    final svcDir = _findServiceDir();
    if (svcDir == null) {
      _statusMessage = 'No se encontró XuperTV-3.1.96-PC local.';
      return false;
    }

    final rng = Random.secure();
    _token = List.generate(32, (_) => rng.nextInt(16).toRadixString(16)).join();

    try {
      _process = await Process.start(
        'node',
        ['index.js'],
        workingDirectory: svcDir,
        environment: {
          ...Platform.environment,
          'XUPER_SERVICE_PORT': '$_port',
          'XUPER_RELAY_PORT': '8796',
          'XUPER_API_TOKEN': _token!,
        },
        mode: ProcessStartMode.normal,
      );

      // Drain stdout/stderr so child never blocks on pipe buffers
      _process!.stdout.listen((_) {});
      _process!.stderr.listen((_) {});

      for (var i = 0; i < 25; i++) {
        try {
          final resp = await _call('ping', const {}, timeoutSec: 2);
          if (resp['returnValue'] == true) {
            _ready = true;
            _statusMessage = 'Catálogo Super TV conectado (puerto $_port)';
            return true;
          }
        } catch (_) {}
        await Future<void>.delayed(const Duration(milliseconds: 250));
      }
      _statusMessage = 'El servicio local de Super TV tardó en responder.';
      return false;
    } catch (e) {
      _statusMessage = 'No se pudo iniciar Node.js para el catálogo local: $e';
      return false;
    }
  }

  Future<void> dispose() async {
    _ready = false;
    try {
      _process?.kill();
    } catch (_) {}
    _process = null;
    _client.close();
  }

  Future<Map<String, dynamic>> _call(
    String method,
    Map<String, dynamic> payload, {
    int timeoutSec = 20,
  }) async {
    if (_token == null) {
      throw Exception('Backend no iniciado');
    }
    final q = Uri.encodeQueryComponent(jsonEncode(payload));
    final uri = Uri.parse('http://127.0.0.1:$_port/$_token/$method?q=$q');
    final resp = await _client.get(uri).timeout(Duration(seconds: timeoutSec));
    if (resp.statusCode < 200 || resp.statusCode >= 300) {
      throw Exception('HTTP ${resp.statusCode}');
    }
    final decoded = jsonDecode(resp.body);
    if (decoded is Map<String, dynamic>) {
      return decoded;
    }
    return const {};
  }

  Future<Map<String, dynamic>> resetIdentity() async {
    return _call('setSession', {'action': 'reset'}, timeoutSec: 20);
  }

  Future<Map<String, dynamic>> useSharedAccount() async {
    return _call('setSession', {'action': 'shared'}, timeoutSec: 20);
  }

  Future<Map<String, dynamic>> setBearer(String bearer) async {
    return _call('setBearer', {'bearer': bearer.trim()}, timeoutSec: 15);
  }

  Future<Map<String, dynamic>> setProxy(String proxyUrl) async {
    return _call('setProxy', {'url': proxyUrl.trim()}, timeoutSec: 15);
  }

  Future<Map<String, dynamic>> runNetDiag() async {
    return _call('netdiag', const {}, timeoutSec: 25);
  }

  Future<List<MediaItem>> loadRadioStations() async {
    if (!_ready) return const [];
    try {
      final data = await _call('radioStations', const {}, timeoutSec: 15);
      final list = data['stations'] ?? data['items'];
      if (list is! List<dynamic>) return const [];
      return list.whereType<Map<String, dynamic>>().map((s) {
        final name = (s['name'] ?? s['title'] ?? 'Radio').toString().trim();
        final url = (s['url'] ?? s['streamUrl'] ?? '').toString().trim();
        final logo = (s['favicon'] ?? s['logo'] ?? s['poster'])?.toString();
        final country = (s['country'] ?? s['genre'] ?? 'Radio').toString();
        return MediaItem(
          id: 'radio_${url.hashCode}',
          title: name,
          kind: MediaKind.live,
          sourceId: 'supertv_radio',
          sourceName: 'Radio',
          posterUrl: (logo != null && logo.startsWith('http')) ? logo : null,
          group: country,
          streamUrl: url,
        );
      }).where((r) => (r.streamUrl ?? '').startsWith('http')).toList();
    } catch (_) {
      return const [];
    }
  }

  Future<List<MediaItem>> loadVideotecaHome() async {
    if (!_ready) return const [];
    try {
      final data = await _call('videotecaHome', const {}, timeoutSec: 20);
      final out = <MediaItem>[];
      final rawItems = data['items'];
      if (rawItems is List<dynamic>) {
        for (final m in rawItems.whereType<Map<String, dynamic>>()) {
          out.add(_mapVideotecaItem(m));
        }
      }
      final sections = data['sections'] ?? data['rows'];
      if (sections is List<dynamic>) {
        for (final sec in sections.whereType<Map<String, dynamic>>()) {
          final rowName = (sec['title'] ?? sec['name'] ?? 'Videoteca').toString();
          final items = sec['items'];
          if (items is List<dynamic>) {
            for (final m in items.whereType<Map<String, dynamic>>()) {
              out.add(_mapVideotecaItem(m, fallbackGroup: rowName));
            }
          }
        }
      }
      return out;
    } catch (_) {
      return const [];
    }
  }

  MediaItem _mapVideotecaItem(
    Map<String, dynamic> m, {
    String fallbackGroup = 'Videoteca',
  }) {
    final id = (m['id'] ?? m['identifier'] ?? '').toString();
    final title = (m['title'] ?? m['name'] ?? 'Sin título').toString().trim();
    final poster = (m['poster'] ?? m['thumb'] ?? m['image'])?.toString();
    final stream = (m['streamUrl'] ?? m['url'])?.toString();
    return MediaItem(
      id: 'vt_${id.isNotEmpty ? id : title.hashCode}',
      title: title,
      kind: MediaKind.movie,
      sourceId: 'supertv_videoteca',
      sourceName: 'Videoteca',
      posterUrl: (poster != null && poster.startsWith('http')) ? poster : null,
      group: (m['category'] ?? m['genre'] ?? fallbackGroup).toString(),
      streamUrl: (stream != null && stream.startsWith('http')) ? stream : null,
      description: m['description']?.toString(),
      year: m['year']?.toString(),
      backendContentId: id.isNotEmpty ? id : null,
      isBackendItem: stream == null || !stream.startsWith('http'),
    );
  }

  Future<ResolvedStream> resolveVideoteca(MediaItem item) async {
    final data = await _call(
      'videotecaPlay',
      {'id': item.backendContentId ?? item.id, 'title': item.title},
      timeoutSec: 20,
    );
    final url = (data['url'] ?? data['streamUrl'] ?? data['proxyPath'] ?? '')
        .toString()
        .trim();
    if (!url.startsWith('http')) {
      throw Exception(data['errorText'] ?? 'No se pudo abrir en Videoteca');
    }
    return ResolvedStream(url: url);
  }

  Future<List<MediaItem>> loadHome({String root = 'movies', int pageNum = 1}) async {
    if (!_ready) return const [];
    try {
      final data = await _call('home', {'root': root, 'pageNum': pageNum});
      final rawItems = data['items'];
      if (rawItems is! List<dynamic>) return const [];
      return rawItems
          .whereType<Map<String, dynamic>>()
          .map((m) => _mapBackendVodItem(m, defaultRoot: root))
          .toList();
    } catch (_) {
      return const [];
    }
  }

  Future<BackendCatalogPage> loadCatalogPage({
    required String postType,
    int page = 1,
    String? query,
    String orderBy = 'latest',
  }) async {
    if (!_ready) {
      return const BackendCatalogPage(items: [], page: 1, lastPage: 1, total: 0);
    }
    final payload = <String, dynamic>{
      'postType': postType,
      'page': page,
      'orderBy': orderBy,
      if (query != null && query.trim().isNotEmpty) 'query': query.trim(),
    };
    final data = await _call('catalogPage', payload, timeoutSec: 25);
    final rawItems = data['items'];
    final items = (rawItems is List<dynamic>)
        ? rawItems
            .whereType<Map<String, dynamic>>()
            .map((m) => _mapBackendVodItem(m, defaultRoot: postType))
            .toList()
        : <MediaItem>[];

    return BackendCatalogPage(
      items: items,
      page: int.tryParse('${data['page'] ?? page}') ?? page,
      lastPage: int.tryParse('${data['lastPage'] ?? 1}') ?? 1,
      total: int.tryParse('${data['total'] ?? items.length}') ?? items.length,
    );
  }

  Future<List<MediaItem>> search(String query) async {
    if (!_ready || query.trim().isEmpty) return const [];
    final results = await Future.wait([
      _call('search', {'value': query.trim(), 'pageNum': 1})
          .catchError((_) => <String, dynamic>{}),
      _call('catalogPage', {'query': query.trim(), 'page': 1})
          .catchError((_) => <String, dynamic>{}),
    ]);

    final out = <MediaItem>[];
    final seen = <String>{};
    for (final res in results) {
      final rawItems = res['items'];
      if (rawItems is! List<dynamic>) continue;
      for (final m in rawItems.whereType<Map<String, dynamic>>()) {
        final item = _mapBackendVodItem(m, defaultRoot: 'movies');
        if (seen.add(item.id)) {
          out.add(item);
        }
      }
    }
    return out;
  }

  Future<List<BackendCategory>> loadLiveCategories() async {
    if (!_ready) return const [];
    try {
      final data = await _call('liveCategories', const {}, timeoutSec: 15);
      final list = data['categories'];
      if (list is! List<dynamic>) return const [];
      return list.whereType<Map<String, dynamic>>().map((c) {
        return BackendCategory(
          id: (c['id'] ?? c['columnId'] ?? c['code'] ?? '').toString(),
          name: (c['name'] ?? c['title'] ?? 'Categoría').toString(),
          isCustom: c['isCustom'] == true,
        );
      }).where((c) => c.id.isNotEmpty).toList();
    } catch (_) {
      return const [];
    }
  }

  Future<List<MediaItem>> loadLiveChannels(
    String columnId, {
    int pageNum = 1,
    int pageSize = 200,
    String? categoryName,
  }) async {
    if (!_ready) return const [];
    try {
      final data = await _call(
        'liveChannels',
        {
          'columnId': columnId,
          'pageNum': pageNum,
          'pageSize': pageSize,
        },
        timeoutSec: 20,
      );
      final list = data['channels'] ?? data['items'];
      if (list is! List<dynamic>) return const [];
      return list.whereType<Map<String, dynamic>>().map((ch) {
        final code =
            (ch['channelCode'] ?? ch['code'] ?? ch['id'] ?? '').toString();
        final name = (ch['name'] ?? ch['title'] ?? 'Canal').toString().trim();
        final logo = (ch['poster'] ?? ch['logo'] ?? ch['icon'])?.toString();
        final streamUrl = (ch['streamUrl'] ?? ch['url'])?.toString();
        final group =
            (ch['group'] ?? ch['category'] ?? categoryName ?? 'TV en vivo')
                .toString();
        return MediaItem(
          id: 'supertv_live_${code.isNotEmpty ? code : name.hashCode}',
          title: name,
          kind: MediaKind.live,
          sourceId: 'supertv_local',
          sourceName: 'Super TV',
          posterUrl: (logo != null && logo.startsWith('http')) ? logo : null,
          group: group,
          streamUrl: streamUrl,
          backendContentId: code.isNotEmpty ? code : null,
          isBackendItem: true,
          isAnime: CatalogService.detectAnime(name, group),
          isKids: CatalogService.detectKids(name, group),
        );
      }).toList();
    } catch (_) {
      return const [];
    }
  }

  Future<List<SeriesEpisode>> loadSeriesEpisodes(MediaItem item) async {
    if (!_ready) return const [];
    final cid = item.backendContentId ?? item.id;
    final out = <SeriesEpisode>[];

    // 1. Try detail() first (works for Magis & MovieZone)
    try {
      final detail = await _call('detail', {'contentId': cid}, timeoutSec: 20);
      final episodes = detail['episodes'] ?? detail['episodeList'];
      if (episodes is List<dynamic> && episodes.isNotEmpty) {
        for (final ep in episodes.whereType<Map<String, dynamic>>()) {
          final epId = (ep['contentId'] ?? ep['id'] ?? '').toString();
          if (epId.isEmpty) continue;
          final season = int.tryParse('${ep['season'] ?? ep['seasonNum'] ?? 1}') ?? 1;
          final num = int.tryParse(
                '${ep['episode'] ?? ep['episodeNumber'] ?? ep['episodeIndex'] ?? out.length + 1}',
              ) ??
              (out.length + 1);
          out.add(
            SeriesEpisode(
              id: epId,
              season: season,
              episode: num,
              title: (ep['title'] ?? ep['name'] ?? 'Episodio $num').toString(),
              streamUrl: '', // Resolved lazily on click via resolveVod
              thumbnailUrl: (ep['poster'] ?? ep['still'])?.toString(),
              overview: (ep['synopsis'] ?? ep['description'])?.toString(),
              backendContentId: epId,
              backendSeriesId: cid,
            ),
          );
        }
      }
      final seasons = detail['seasons'];
      if (out.isEmpty && seasons is List<dynamic>) {
        for (final s in seasons.whereType<Map<String, dynamic>>()) {
          final sNum = int.tryParse('${s['season'] ?? s['number'] ?? 1}') ?? 1;
          final sEps = s['episodes'];
          if (sEps is List<dynamic>) {
            for (final ep in sEps.whereType<Map<String, dynamic>>()) {
              final epId = (ep['contentId'] ?? ep['id'] ?? '').toString();
              if (epId.isEmpty) continue;
              final num = int.tryParse(
                    '${ep['episode'] ?? ep['episodeNumber'] ?? out.length + 1}',
                  ) ??
                  (out.length + 1);
              out.add(
                SeriesEpisode(
                  id: epId,
                  season: sNum,
                  episode: num,
                  title:
                      (ep['title'] ?? ep['name'] ?? 'Episodio $num').toString(),
                  streamUrl: '',
                  thumbnailUrl: (ep['poster'] ?? ep['still'])?.toString(),
                  overview: (ep['synopsis'] ?? ep['description'])?.toString(),
                  backendContentId: epId,
                  backendSeriesId: cid,
                ),
              );
            }
          }
        }
      }
    } catch (_) {}

    // 2. If still empty and it's a MovieZone ID (`mz_*`), call catalogEpisodes
    if (out.isEmpty && cid.startsWith('mz_')) {
      try {
        final data = await _call(
          'catalogEpisodes',
          {'contentId': cid, 'season': 1},
          timeoutSec: 20,
        );
        final list = data['episodes'] ?? data['items'];
        if (list is List<dynamic>) {
          for (final ep in list.whereType<Map<String, dynamic>>()) {
            final epId = (ep['contentId'] ?? ep['id'] ?? '').toString();
            if (epId.isEmpty) continue;
            final num = int.tryParse(
                  '${ep['episode'] ?? ep['episodeNumber'] ?? out.length + 1}',
                ) ??
                (out.length + 1);
            out.add(
              SeriesEpisode(
                id: epId,
                season: int.tryParse('${ep['season'] ?? 1}') ?? 1,
                episode: num,
                title: (ep['title'] ?? ep['name'] ?? 'Episodio $num').toString(),
                streamUrl: '',
                thumbnailUrl: ep['poster']?.toString(),
                overview: ep['synopsis']?.toString(),
                backendContentId: epId,
                backendSeriesId: cid,
              ),
            );
          }
        }
      } catch (_) {}
    }

    out.sort((a, b) {
      final s = a.season.compareTo(b.season);
      return s != 0 ? s : a.episode.compareTo(b.episode);
    });
    return out;
  }

  Future<ResolvedStream> resolveVod({
    required String contentId,
    String? seriesContentId,
    String? title,
    int? episodeNumber,
  }) async {
    final data = await _call(
      'resolve',
      {
        'contentId': contentId,
        if (seriesContentId != null) 'seriesContentId': seriesContentId,
        if (title != null) 'title': title,
        if (episodeNumber != null) 'episodeNumber': episodeNumber,
        'quality': '1080',
      },
      timeoutSec: 25,
    );

    if (data['returnValue'] == false) {
      throw Exception(data['errorText'] ?? 'No se pudo resolver el video');
    }

    // libmpv plays direct upstream URLs natively (no FFmpeg transcoding needed!)
    // Fall back to proxyPath if upstream URL is absent.
    final directUrl = (data['url'] ?? '').toString().trim();
    final proxyUrl = (data['proxyPath'] ?? '').toString().trim();
    final headers = <String, String>{};
    if (data['headers'] is Map) {
      (data['headers'] as Map).forEach((k, v) {
        if (v != null) headers[k.toString()] = v.toString();
      });
    }

    final subs = <String>[];
    if (data['subtitles'] is List) {
      for (final s in data['subtitles'] as List) {
        if (s is Map && s['url'] is String && (s['url'] as String).isNotEmpty) {
          subs.add(s['url'] as String);
        }
      }
    }

    final chosen = directUrl.startsWith('http') ? directUrl : proxyUrl;
    if (chosen.isEmpty) {
      throw Exception('El servidor no devolvió una URL reproducible.');
    }

    return ResolvedStream(
      url: chosen,
      fallbackUrl:
          (chosen == directUrl && proxyUrl.startsWith('http')) ? proxyUrl : null,
      headers: headers,
      subtitleUrls: subs,
    );
  }

  Future<ResolvedStream> resolveLive(MediaItem item) async {
    // Direct HTTP M3U/Xtream URLs don't need backend resolution unless they are tvplus/magis codes
    final rawUrl = (item.streamUrl ?? '').trim();
    final code = (item.backendContentId ?? '').trim();
    if (rawUrl.startsWith('http') &&
        !rawUrl.startsWith('tvplus:') &&
        code.isEmpty) {
      return ResolvedStream(url: rawUrl, headers: item.httpHeaders);
    }

    final data = await _call(
      'resolveLive',
      {
        if (rawUrl.isNotEmpty) 'streamUrl': rawUrl,
        if (code.isNotEmpty) 'channelCode': code,
        'name': item.title,
      },
      timeoutSec: 20,
    );

    if (data['returnValue'] == false) {
      if (rawUrl.startsWith('http')) {
        return ResolvedStream(url: rawUrl, headers: item.httpHeaders);
      }
      throw Exception(data['errorText'] ?? 'No se pudo conectar al canal');
    }

    final directUrl = (data['url'] ?? '').toString().trim();
    final proxyUrl = (data['proxyPath'] ?? '').toString().trim();
    final headers = <String, String>{};
    if (data['headers'] is Map) {
      (data['headers'] as Map).forEach((k, v) {
        if (v != null) headers[k.toString()] = v.toString();
      });
    }
    final chosen = directUrl.startsWith('http') ? directUrl : proxyUrl;
    if (chosen.isEmpty) {
      throw Exception('Sin señal disponible para este canal.');
    }
    return ResolvedStream(
      url: chosen,
      fallbackUrl:
          (chosen == directUrl && proxyUrl.startsWith('http')) ? proxyUrl : null,
      headers: headers,
    );
  }

  MediaItem _mapBackendVodItem(
    Map<String, dynamic> m, {
    required String defaultRoot,
  }) {
    final id = (m['contentId'] ?? m['id'] ?? '').toString();
    final title = (m['title'] ?? m['name'] ?? 'Sin título').toString().trim();
    final poster = (m['poster'] ?? m['cover'] ?? m['image'])?.toString();
    final backdrop = (m['backdrop'] ?? m['background'])?.toString();
    final row = (m['row'] ?? m['category'] ?? '').toString().trim();
    final genresList = (m['genres'] is List)
        ? (m['genres'] as List).map((e) => e.toString()).toList()
        : <String>[];
    final kindStr =
        '${m['kind'] ?? ''} ${m['category'] ?? ''} ${m['type'] ?? ''} $defaultRoot'
            .toLowerCase();

    final isSeries = kindStr.contains('serie') ||
        kindStr.contains('tvshow') ||
        kindStr.contains('novela') ||
        id.startsWith('mz_tvshows_') ||
        id.startsWith('mz_animes_');

    final catLabel = row.isNotEmpty
        ? row
        : (genresList.isNotEmpty
            ? genresList.first
            : (isSeries ? 'Series' : 'Películas'));

    final hay = '$catLabel ${genresList.join(' ')} $defaultRoot';
    final isAnime = defaultRoot == 'animes' ||
        defaultRoot == 'anime' ||
        id.startsWith('mz_animes_') ||
        CatalogService.detectAnime(title, hay);
    final isKids = defaultRoot == 'kids' ||
        row.toLowerCase().contains('kids') ||
        row.toLowerCase().contains('infantil') ||
        CatalogService.detectKids(title, hay);

    return MediaItem(
      id: id.isNotEmpty ? id : 'st_${title.hashCode}',
      title: title,
      kind: isSeries ? MediaKind.series : MediaKind.movie,
      sourceId: 'supertv_local',
      sourceName: 'Super TV',
      posterUrl: (poster != null && poster.startsWith('http')) ? poster : null,
      backdropUrl:
          (backdrop != null && backdrop.startsWith('http')) ? backdrop : null,
      group: catLabel,
      description: (m['synopsis'] ?? m['description'] ?? m['plot'])?.toString(),
      rating: (m['score'] ?? m['rating'])?.toString(),
      year: m['year']?.toString(),
      backendContentId: id.isNotEmpty ? id : null,
      isBackendItem: true,
      isAnime: isAnime,
      isKids: isKids,
    );
  }
}
