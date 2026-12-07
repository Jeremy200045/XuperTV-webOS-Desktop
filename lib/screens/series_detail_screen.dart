import 'package:flutter/material.dart';

import '../models/media_models.dart';
import '../services/catalog_service.dart';
import 'player_screen.dart';

class SeriesDetailScreen extends StatefulWidget {
  final MediaItem series;
  final SourceConfig source;
  final CatalogService catalogService;

  const SeriesDetailScreen({
    super.key,
    required this.series,
    required this.source,
    required this.catalogService,
  });

  @override
  State<SeriesDetailScreen> createState() => _SeriesDetailScreenState();
}

class _SeriesDetailScreenState extends State<SeriesDetailScreen> {
  bool _loading = true;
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
      final eps = await widget.catalogService.loadXtreamSeriesEpisodes(
        widget.source,
        widget.series.xtreamSeriesId ?? widget.series.id,
      );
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

  @override
  Widget build(BuildContext context) {
    final seasons = _episodes.map((e) => e.season).toSet().toList()..sort();
    final seasonEpisodes =
        _episodes.where((e) => e.season == _selectedSeason).toList();

    return Scaffold(
      appBar: AppBar(
        title: Text(widget.series.title),
        backgroundColor: const Color(0xFF10131E),
      ),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(color: Color(0xFFE50914)),
            )
          : _error != null
              ? Center(child: Text(_error!))
              : Padding(
                  padding: const EdgeInsets.all(20),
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
                          children: seasons.map((s) {
                            return ChoiceChip(
                              label: Text('Temporada $s'),
                              selected: s == _selectedSeason,
                              selectedColor: const Color(0xFFE50914),
                              onSelected: (_) =>
                                  setState(() => _selectedSeason = s),
                            );
                          }).toList(),
                        ),
                      const SizedBox(height: 16),
                      Expanded(
                        child: ListView.separated(
                          itemCount: seasonEpisodes.length,
                          separatorBuilder: (_, __) =>
                              const Divider(color: Colors.white10),
                          itemBuilder: (ctx, idx) {
                            final ep = seasonEpisodes[idx];
                            return ListTile(
                              leading: CircleAvatar(
                                backgroundColor: const Color(0xFF1C2233),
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
                                color: Color(0xFFE50914),
                                size: 30,
                              ),
                              onTap: () {
                                Navigator.of(context).push(
                                  MaterialPageRoute<void>(
                                    builder: (_) => PlayerScreen(
                                      title:
                                          '${widget.series.title} • T${ep.season}E${ep.episode}',
                                      subtitle: ep.title,
                                      streamUrl: ep.streamUrl,
                                    ),
                                  ),
                                );
                              },
                            );
                          },
                        ),
                      ),
                    ],
                  ),
                ),
    );
  }
}
