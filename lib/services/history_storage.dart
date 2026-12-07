import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../models/media_models.dart';

class HistoryStorage {
  static const _prefsKey = 'supertv_flutter_history_v1';
  static const _maxItems = 60;

  Future<List<MediaItem>> loadHistory() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_prefsKey);
    if (raw == null || raw.isEmpty) return const [];
    try {
      final list = jsonDecode(raw) as List<dynamic>;
      return list.whereType<Map<String, dynamic>>().map((m) {
        final kindStr = (m['kind'] ?? 'movie').toString();
        final kind = MediaKind.values.firstWhere(
          (k) => k.name == kindStr,
          orElse: () => MediaKind.movie,
        );
        return MediaItem(
          id: (m['id'] ?? '').toString(),
          title: (m['title'] ?? 'Sin título').toString(),
          kind: kind,
          sourceId: (m['sourceId'] ?? 'supertv_local').toString(),
          sourceName: (m['sourceName'] ?? 'Super TV').toString(),
          posterUrl: m['posterUrl']?.toString(),
          backdropUrl: m['backdropUrl']?.toString(),
          group: m['group']?.toString(),
          streamUrl: m['streamUrl']?.toString(),
          description: m['description']?.toString(),
          rating: m['rating']?.toString(),
          year: m['year']?.toString(),
          backendContentId: m['backendContentId']?.toString(),
          isBackendItem: m['isBackendItem'] == true,
          xtreamSeriesId: m['xtreamSeriesId']?.toString(),
          isAnime: m['isAnime'] == true,
          isKids: m['isKids'] == true,
        );
      }).toList();
    } catch (_) {
      return const [];
    }
  }

  Future<List<MediaItem>> record(MediaItem item) async {
    final current = List<MediaItem>.from(await loadHistory());
    current.removeWhere((e) => e.id == item.id);
    current.insert(0, item);
    if (current.length > _maxItems) {
      current.removeRange(_maxItems, current.length);
    }
    final prefs = await SharedPreferences.getInstance();
    final encoded = jsonEncode(
      current
          .map(
            (i) => {
              'id': i.id,
              'title': i.title,
              'kind': i.kind.name,
              'sourceId': i.sourceId,
              'sourceName': i.sourceName,
              'posterUrl': i.posterUrl,
              'backdropUrl': i.backdropUrl,
              'group': i.group,
              'streamUrl': i.streamUrl,
              'description': i.description,
              'rating': i.rating,
              'year': i.year,
              'backendContentId': i.backendContentId,
              'isBackendItem': i.isBackendItem,
              'xtreamSeriesId': i.xtreamSeriesId,
              'isAnime': i.isAnime,
              'isKids': i.isKids,
            },
          )
          .toList(),
    );
    await prefs.setString(_prefsKey, encoded);
    return current;
  }

  Future<void> clear() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_prefsKey);
  }
}
