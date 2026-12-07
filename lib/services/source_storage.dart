import 'dart:convert';
import 'dart:io';

import 'package:shared_preferences/shared_preferences.dart';

import '../models/media_models.dart';

class SourceStorage {
  static const _prefsKey = 'supertv_flutter_sources_v1';

  Future<List<SourceConfig>> loadSources() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_prefsKey);
    if (raw == null || raw.isEmpty) {
      return [];
    }
    try {
      final list = jsonDecode(raw) as List<dynamic>;
      return list
          .whereType<Map<String, dynamic>>()
          .map(SourceConfig.fromJson)
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> saveSources(List<SourceConfig> sources) async {
    final prefs = await SharedPreferences.getInstance();
    final encoded = jsonEncode(sources.map((s) => s.toJson()).toList());
    await prefs.setString(_prefsKey, encoded);
  }

  /// Detects a Xtream `get.php?username=...&password=...` URL and converts it
  /// into a structured Xtream source so we can query `player_api.php` directly
  /// (much faster than downloading a 130k-line M3U).
  static SourceConfig parseSmartSource({
    required String id,
    required String name,
    required String rawUrl,
    SourceType? forcedType,
    String? username,
    String? password,
  }) {
    final trimmed = rawUrl.trim();
    if (forcedType == SourceType.xtream &&
        username != null &&
        username.isNotEmpty) {
      return SourceConfig(
        id: id,
        name: name,
        type: SourceType.xtream,
        url: _cleanBaseUrl(trimmed),
        username: username.trim(),
        password: (password ?? '').trim(),
      );
    }

    final uri = Uri.tryParse(trimmed);
    if (uri != null) {
      final pathLower = uri.path.toLowerCase();
      if (pathLower.endsWith('/manifest.json') ||
          pathLower == 'manifest.json' ||
          forcedType == SourceType.stremio) {
        return SourceConfig(
          id: id,
          name: name,
          type: SourceType.stremio,
          url: trimmed,
        );
      }
      final qUser = uri.queryParameters['username'];
      final qPass = uri.queryParameters['password'];
      if ((pathLower.contains('get.php') ||
              pathLower.contains('player_api.php')) &&
          qUser != null &&
          qUser.isNotEmpty &&
          qPass != null &&
          qPass.isNotEmpty) {
        final portPart = uri.hasPort ? ':${uri.port}' : '';
        final base = '${uri.scheme}://${uri.host}$portPart';
        return SourceConfig(
          id: id,
          name: name,
          type: SourceType.xtream,
          url: base,
          username: qUser,
          password: qPass,
        );
      }
    }

    return SourceConfig(
      id: id,
      name: name,
      type: forcedType ?? SourceType.m3u,
      url: trimmed,
      username: username,
      password: password,
    );
  }

  static String _cleanBaseUrl(String url) {
    var out = url.trim();
    while (out.endsWith('/')) {
      out = out.substring(0, out.length - 1);
    }
    return out;
  }

  /// Looks for the user's existing local Super TV Electron `custom-sources.json`
  /// on Windows without ever copying credentials into the repository.
  Future<List<SourceConfig>> importFromLocalElectron() async {
    final userProfile = Platform.environment['USERPROFILE'] ?? '';
    final candidates = <String>[
      if (userProfile.isNotEmpty)
        '$userProfile\\Desktop\\XuperTV-3.1.96-PC\\data\\resources\\app\\service\\catalog-backup\\custom-sources.json',
      '${Directory.current.parent.path}\\XuperTV-3.1.96-PC\\data\\resources\\app\\service\\catalog-backup\\custom-sources.json',
    ];

    File? found;
    for (final p in candidates) {
      final f = File(p);
      if (await f.exists()) {
        found = f;
        break;
      }
    }
    if (found == null) return [];

    try {
      final content = await found.readAsString();
      final decoded = jsonDecode(content);
      final rawSources = (decoded is Map<String, dynamic> &&
              decoded['sources'] is List<dynamic>)
          ? (decoded['sources'] as List<dynamic>)
          : <dynamic>[];

      final imported = <SourceConfig>[];
      for (final item in rawSources) {
        if (item is! Map<String, dynamic>) continue;
        final url = (item['url'] ?? '').toString().trim();
        if (url.isEmpty) continue;
        final id = (item['id'] ?? 'imp_${imported.length}').toString();
        final name = (item['name'] ?? 'Importada').toString();
        imported.add(
          parseSmartSource(
            id: id,
            name: name,
            rawUrl: url,
          ),
        );
      }
      return imported;
    } catch (_) {
      return [];
    }
  }

  /// Free public demo streams (Blender Open Movies + public HLS test streams)
  /// so the user can test libmpv GPU playback immediately on first launch.
  static List<MediaItem> builtInDemoItems() {
    return const [
      MediaItem(
        id: 'demo_bbb_hls',
        title: 'Big Buck Bunny (Demo 1080p 60fps)',
        kind: MediaKind.movie,
        sourceId: 'demo',
        sourceName: 'Demo GPU',
        group: 'Infantiles',
        posterUrl:
            'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c5/Big_buck_bunny_poster_big.jpg/440px-Big_buck_bunny_poster_big.jpg',
        streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
        description:
            'Stream HLS de prueba para verificar arranque instantáneo y aceleración GPU con libmpv.',
        year: '2008',
        isKids: true,
      ),
      MediaItem(
        id: 'demo_sintel_mp4',
        title: 'Sintel (Demo HD)',
        kind: MediaKind.movie,
        sourceId: 'demo',
        sourceName: 'Demo GPU',
        group: 'Aventura / Anime',
        posterUrl:
            'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8f/Sintel_poster.jpg/440px-Sintel_poster.jpg',
        streamUrl:
            'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
        description:
            'Cortometraje Open Movie en MP4 directo para probar búsqueda instantánea y sincronización A/V.',
        year: '2010',
        isAnime: true,
      ),
      MediaItem(
        id: 'demo_tos_mp4',
        title: 'Tears of Steel (Demo HD)',
        kind: MediaKind.movie,
        sourceId: 'demo',
        sourceName: 'Demo GPU',
        group: 'Ciencia Ficción',
        posterUrl:
            'https://upload.wikimedia.org/wikipedia/commons/thumb/7/70/Tears_of_Steel_poster.jpg/440px-Tears_of_Steel_poster.jpg',
        streamUrl:
            'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
        description: 'Película libre de Blender Foundation en HD.',
        year: '2012',
      ),
      MediaItem(
        id: 'demo_live_bipbop',
        title: 'Apple Live Test (HLS Multi-Audio / CC)',
        kind: MediaKind.live,
        sourceId: 'demo',
        sourceName: 'Demo TV',
        group: 'Test En Vivo',
        streamUrl:
            'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
        description:
            'Stream HLS multi-pista con audio y subtítulos para probar el selector nativo de libmpv.',
      ),
    ];
  }
}
