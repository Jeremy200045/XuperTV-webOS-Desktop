import 'package:flutter/material.dart';

import '../models/media_models.dart';
import '../services/catalog_service.dart';
import '../services/supertv_backend.dart';
import 'player_screen.dart';

class SeriesDetailScreen extends StatefulWidget {
  final MediaItem series;
  final SourceConfig? source;
  final CatalogService catalogService;
  final SuperTvBackend? backend;

  const SeriesDetailScreen({
    super.key,
    required this.series,
    this.source,
    required this.catalogService,
    this.backend,
  });

  @override
  State<SeriesDetailScreen> createState() => _SeriesDetailScreenState();
}

class _SeriesDetailScreenState extends State<SeriesDetailScreen> {
  bool _loading = true;
  bool _resolving = false;
  String? _error;
  List<SeriesEpisode> _episodes = [];
  int _selectedSeason = 1;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      List<SeriesEpisode> eps;
      if (widget.series.isBackendItem && widget.backend != null) {
        eps = await widget.backend!.loadSeriesEpisodes(widget.series);
      } else if (widget.source != null) {
        eps = await widget.catalogService.loadXtreamSeriesEpisodes(
          widget.source!,
          widget.series.xtreamSeriesId ?? widget.series.id,
        );
      } else {
        eps = const [];
      }
      if (!mounted) return;
      final seasons = eps.map((e) => e.season).toSet().toList()..sort();
      setState(() {
        _episodes = eps;
        _selectedSeason = seasons.isNotEmpty ? seasons.first : 1;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'No se pudieron cargar los episodios: $e';
        _loading = false;
      });
    }
  }

  Future<void> _playEpisode(SeriesEpisode ep) async {
    if (ep.streamUrl.isNotEmpty) {
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => PlayerScreen(
            title: '${widget.series.title} • T${ep.season}E${ep.episode}',
            subtitle: ep.title,
            streamUrl: ep.streamUrl,
          ),
        ),
      );
      return;
    }

    if (widget.backend == null) return;
    setState(() => _resolving = true);
    try {
      final resolved = await widget.backend!.resolveVod(
        contentId: ep.backendContentId ?? ep.id,
        seriesContentId:
            ep.backendSeriesId ?? widget.series.backendContentId ?? widget.series.id,
        title: '${widget.series.title} ${ep.title}',
        episodeNumber: ep.episode,
      );
      if (!mounted) return;
      setState(() => _resolving = false);
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => PlayerScreen(
            title: '${widget.series.title} • T${ep.season}E${ep.episode}',
            subtitle: ep.title,
            streamUrl: resolved.url,
            fallbackUrl: resolved.fallbackUrl,
            httpHeaders: resolved.headers,
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _resolving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('No se pudo abrir el episodio: $e')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final seasons = _episodes.map((e) => e.season).toSet().toList()..sort();
    final seasonEpisodes =
        _episodes.where((e) => e.season == _selectedSeason).toList();

    return Scaffold(
      backgroundColor: const Color(0xFF08090D),
      appBar: AppBar(
        title: Text(widget.series.title),
        backgroundColor: const Color(0xFF0B0C11),
      ),
      body: Stack(
        children: [
          _loading
              ? const Center(
                  child: CircularProgressIndicator(color: Color(0xFFF43F5E)),
                )
              : _error != null
                  ? Center(child: Text(_error!))
                  : Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (widget.series.description != null &&
                              widget.series.description!.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 16),
                              child: Text(
                                widget.series.description!,
                                maxLines: 3,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(color: Colors.white70),
                              ),
                            ),
                          if (seasons.isNotEmpty)
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: seasons.map((s) {
                                return ChoiceChip(
                                  label: Text('Temporada $s'),
                                  selected: s == _selectedSeason,
                                  selectedColor: const Color(0xFFF43F5E),
                                  onSelected: (_) =>
                                      setState(() => _selectedSeason = s),
                                );
                              }).toList(),
                            ),
                          const SizedBox(height: 16),
                          Expanded(
                            child: seasonEpisodes.isEmpty
                                ? const Center(
                                    child: Text(
                                      'No se encontraron episodios para esta serie.',
                                      style: TextStyle(color: Colors.white60),
                                    ),
                                  )
                                : ListView.separated(
                                    itemCount: seasonEpisodes.length,
                                    separatorBuilder: (_, __) =>
                                        const Divider(color: Colors.white10),
                                    itemBuilder: (ctx, idx) {
                                      final ep = seasonEpisodes[idx];
                                      return ListTile(
                                        leading: CircleAvatar(
                                          backgroundColor:
                                              const Color(0xFF1A1D2B),
                                          child: Text('${ep.episode}'),
                                        ),
                                        title: Text(ep.title),
                                        subtitle: ep.overview != null &&
                                                ep.overview!.isNotEmpty
                                            ? Text(
                                                ep.overview!,
                                                maxLines: 2,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  color: Colors.white60,
                                                ),
                                              )
                                            : null,
                                        trailing: const Icon(
                                          Icons.play_arrow_rounded,
                                          color: Color(0xFFF43F5E),
                                          size: 30,
                                        ),
                                        onTap: () => _playEpisode(ep),
                                      );
                                    },
                                  ),
                          ),
                        ],
                      ),
                    ),
          if (_resolving)
            Container(
              color: const Color(0xAA000000),
              child: const Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CircularProgressIndicator(color: Color(0xFFF43F5E)),
                    SizedBox(height: 12),
                    Text('Resolviendo video para libmpv GPU...'),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
