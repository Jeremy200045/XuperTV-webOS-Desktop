enum SourceType {
  xtream,
  m3u,
  stremio,
}

enum MediaKind {
  live,
  movie,
  series,
}

class SourceConfig {
  final String id;
  final String name;
  final SourceType type;
  final String url;
  final String? username;
  final String? password;
  final bool enabled;

  const SourceConfig({
    required this.id,
    required this.name,
    required this.type,
    required this.url,
    this.username,
    this.password,
    this.enabled = true,
  });

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'type': type.name,
        'url': url,
        'username': username,
        'password': password,
        'enabled': enabled,
      };

  factory SourceConfig.fromJson(Map<String, dynamic> json) {
    final typeStr = (json['type'] ?? 'm3u').toString();
    final type = SourceType.values.firstWhere(
      (e) => e.name == typeStr,
      orElse: () => SourceType.m3u,
    );
    return SourceConfig(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? 'Fuente').toString(),
      type: type,
      url: (json['url'] ?? '').toString(),
      username: json['username']?.toString(),
      password: json['password']?.toString(),
      enabled: json['enabled'] != false,
    );
  }

  SourceConfig copyWith({
    String? name,
    SourceType? type,
    String? url,
    String? username,
    String? password,
    bool? enabled,
  }) {
    return SourceConfig(
      id: id,
      name: name ?? this.name,
      type: type ?? this.type,
      url: url ?? this.url,
      username: username ?? this.username,
      password: password ?? this.password,
      enabled: enabled ?? this.enabled,
    );
  }
}

class MediaItem {
  final String id;
  final String title;
  final MediaKind kind;
  final String sourceId;
  final String sourceName;
  final String? posterUrl;
  final String? backdropUrl;
  final String? group;
  final String? streamUrl;
  final Map<String, String> httpHeaders;
  final String? description;
  final String? rating;
  final String? year;
  final String? stremioType;
  final String? stremioBaseUrl;
  final String? xtreamSeriesId;
  final String? backendContentId;
  final bool isBackendItem;
  final bool isAnime;
  final bool isKids;

  const MediaItem({
    required this.id,
    required this.title,
    required this.kind,
    required this.sourceId,
    required this.sourceName,
    this.posterUrl,
    this.backdropUrl,
    this.group,
    this.streamUrl,
    this.httpHeaders = const {},
    this.description,
    this.rating,
    this.year,
    this.stremioType,
    this.stremioBaseUrl,
    this.xtreamSeriesId,
    this.backendContentId,
    this.isBackendItem = false,
    this.isAnime = false,
    this.isKids = false,
  });

  String get categoryLabel {
    final g = (group ?? '').trim();
    return g.isEmpty ? 'General' : g;
  }
}

class SeriesEpisode {
  final String id;
  final int season;
  final int episode;
  final String title;
  final String streamUrl;
  final String? thumbnailUrl;
  final String? overview;
  final String? backendContentId;
  final String? backendSeriesId;

  const SeriesEpisode({
    required this.id,
    required this.season,
    required this.episode,
    required this.title,
    required this.streamUrl,
    this.thumbnailUrl,
    this.overview,
    this.backendContentId,
    this.backendSeriesId,
  });
}

class StreamCandidate {
  final String label;
  final String url;
  final Map<String, String> headers;

  const StreamCandidate({
    required this.label,
    required this.url,
    this.headers = const {},
  });
}
