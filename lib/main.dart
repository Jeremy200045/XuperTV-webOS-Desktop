import 'package:flutter/material.dart';
import 'package:media_kit/media_kit.dart';

import 'models/media_models.dart';
import 'screens/player_screen.dart';
import 'screens/series_detail_screen.dart';
import 'screens/sources_screen.dart';
import 'services/catalog_service.dart';
import 'services/source_storage.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  MediaKit.ensureInitialized();
  runApp(const SuperTvFlutterApp());
}

class SuperTvFlutterApp extends StatelessWidget {
  const SuperTvFlutterApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Super TV Flutter (GPU libmpv)',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: const Color(0xFF0B0D14),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFFE50914),
          secondary: Color(0xFF38BDF8),
          surface: Color(0xFF141824),
        ),
        cardColor: const Color(0xFF141824),
      ),
      home: const HomeShell(),
    );
  }
}

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  final SourceStorage _storage = SourceStorage();
  final CatalogService _catalog = CatalogService();

  int _tabIndex = 0; // 0 Inicio, 1 TV en vivo, 2 Películas, 3 Series, 4 Servidores
  String _searchQuery = '';
  bool _loading = false;

  List<SourceConfig> _sources = [];
  List<MediaItem> _live = [];
  List<MediaItem> _movies = [];
  List<MediaItem> _series = [];
  List<String> _warnings = [];

  @override
  void initState() {
    super.initState();
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    final saved = await _storage.loadSources();
    setState(() => _sources = saved);
    await _reloadCatalog();
  }

  Future<void> _reloadCatalog() async {
    setState(() => _loading = true);
    final demo = SourceStorage.builtInDemoItems();
    final demoLive = demo.where((i) => i.kind == MediaKind.live).toList();
    final demoMovies = demo.where((i) => i.kind == MediaKind.movie).toList();

    if (_sources.where((s) => s.enabled).isEmpty) {
      if (!mounted) return;
      setState(() {
        _live = demoLive;
        _movies = demoMovies;
        _series = [];
        _warnings = [];
        _loading = false;
      });
      return;
    }

    final result = await _catalog.loadAll(_sources);
    if (!mounted) return;
    setState(() {
      _live = [...demoLive, ...result.live];
      _movies = [...demoMovies, ...result.movies];
      _series = result.series;
      _warnings = result.warnings;
      _loading = false;
    });
  }

  Future<void> _saveSources(List<SourceConfig> updated) async {
    setState(() => _sources = updated);
    await _storage.saveSources(updated);
    await _reloadCatalog();
  }

  Future<int> _importFromElectron() async {
    final found = await _storage.importFromLocalElectron();
    if (found.isEmpty) return 0;
    final existingUrls = _sources.map((s) => '${s.url}|${s.username ?? ''}').toSet();
    final merged = List<SourceConfig>.from(_sources);
    var added = 0;
    for (final s in found) {
      final key = '${s.url}|${s.username ?? ''}';
      if (!existingUrls.contains(key)) {
        merged.add(s);
        existingUrls.add(key);
        added++;
      }
    }
    if (added > 0) {
      await _saveSources(merged);
    }
    return added;
  }

  Future<void> _openItem(MediaItem item) async {
    if (item.kind == MediaKind.series && item.xtreamSeriesId != null) {
      final src = _sources.firstWhere(
        (s) => s.id == item.sourceId,
        orElse: () => _sources.first,
      );
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => SeriesDetailScreen(
            series: item,
            source: src,
            catalogService: _catalog,
          ),
        ),
      );
      return;
    }

    if (item.streamUrl != null && item.streamUrl!.isNotEmpty) {
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => PlayerScreen(
            title: item.title,
            subtitle: item.sourceName,
            streamUrl: item.streamUrl!,
            httpHeaders: item.httpHeaders,
            isLive: item.kind == MediaKind.live,
          ),
        ),
      );
      return;
    }

    // Stremio item: resolve stream candidates dynamically
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Buscando streams en plugins Stremio...')),
    );
    final streams = await _catalog.resolveStremioStreams(item, _sources);
    if (!mounted) return;
    if (streams.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('No se encontraron streams reproducibles para este título.'),
        ),
      );
      return;
    }
    final picked = streams.first;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => PlayerScreen(
          title: item.title,
          subtitle: picked.label,
          streamUrl: picked.url,
          httpHeaders: picked.headers,
          isLive: item.kind == MediaKind.live,
        ),
      ),
    );
  }

  Future<void> _showQuickUrlDialog() async {
    final ctrl = TextEditingController();
    final url = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF141824),
        title: const Text('Probar URL directa con libmpv GPU'),
        content: SizedBox(
          width: 460,
          child: TextField(
            controller: ctrl,
            decoration: const InputDecoration(
              hintText: 'https://... (.m3u8, .mp4, .mkv, .ts)',
              border: OutlineInputBorder(),
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancelar'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFFE50914),
            ),
            onPressed: () => Navigator.pop(ctx, ctrl.text.trim()),
            child: const Text('Reproducir'),
          ),
        ],
      ),
    );

    if (url != null && url.isNotEmpty && mounted) {
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => PlayerScreen(
            title: 'Stream Directo',
            subtitle: url,
            streamUrl: url,
          ),
        ),
      );
    }
  }

  List<MediaItem> _filter(List<MediaItem> items) {
    final q = _searchQuery.trim().toLowerCase();
    if (q.isEmpty) return items;
    return items
        .where(
          (i) =>
              i.title.toLowerCase().contains(q) ||
              (i.group ?? '').toLowerCase().contains(q) ||
              i.sourceName.toLowerCase().contains(q),
        )
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    const navItems = [
      ('Inicio', Icons.home_rounded),
      ('TV en vivo', Icons.live_tv_rounded),
      ('Películas', Icons.movie_rounded),
      ('Series', Icons.tv_rounded),
      ('Servidores', Icons.dns_rounded),
    ];

    return Scaffold(
      body: Column(
        children: [
          // Top Navigation Bar
          Container(
            height: 64,
            padding: const EdgeInsets.symmetric(horizontal: 20),
            decoration: const BoxDecoration(
              color: Color(0xFF10131E),
              border: Border(bottom: BorderSide(color: Colors.white10)),
            ),
            child: Row(
              children: [
                const Text(
                  'SUPER TV',
                  style: TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w900,
                    color: Color(0xFFE50914),
                    letterSpacing: 1.2,
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(
                    color: const Color(0xFF16273B),
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(color: const Color(0xFF38BDF8)),
                  ),
                  child: const Text(
                    'FLUTTER GPU',
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF38BDF8),
                    ),
                  ),
                ),
                const SizedBox(width: 24),
                for (var i = 0; i < navItems.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: TextButton.icon(
                      onPressed: () => setState(() => _tabIndex = i),
                      style: TextButton.styleFrom(
                        foregroundColor: _tabIndex == i
                            ? Colors.white
                            : Colors.white60,
                        backgroundColor: _tabIndex == i
                            ? const Color(0xFF1E2436)
                            : Colors.transparent,
                      ),
                      icon: Icon(navItems[i].$2, size: 18),
                      label: Text(navItems[i].$1),
                    ),
                  ),
                const Spacer(),
                SizedBox(
                  width: 230,
                  height: 36,
                  child: TextField(
                    onChanged: (v) => setState(() => _searchQuery = v),
                    decoration: InputDecoration(
                      hintText: 'Buscar...',
                      prefixIcon: const Icon(Icons.search, size: 18),
                      contentPadding: const EdgeInsets.symmetric(vertical: 0),
                      filled: true,
                      fillColor: const Color(0xFF171C2B),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(8),
                        borderSide: BorderSide.none,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                IconButton(
                  tooltip: 'Probar URL directa',
                  icon: const Icon(Icons.link_rounded),
                  onPressed: _showQuickUrlDialog,
                ),
                IconButton(
                  tooltip: 'Recargar catálogos',
                  icon: _loading
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.refresh_rounded),
                  onPressed: _loading ? null : _reloadCatalog,
                ),
              ],
            ),
          ),

          if (_warnings.isNotEmpty)
            Container(
              width: double.infinity,
              color: const Color(0xFF2B1C1C),
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 6),
              child: Text(
                'Aviso: ${_warnings.join(' | ')}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: Colors.amberAccent, fontSize: 12),
              ),
            ),

          Expanded(child: _buildBody()),
        ],
      ),
    );
  }

  Widget _buildBody() {
    switch (_tabIndex) {
      case 0:
        return _buildHome();
      case 1:
        return _buildGrid('TV en vivo', _filter(_live));
      case 2:
        return _buildGrid('Películas', _filter(_movies));
      case 3:
        return _buildGrid('Series', _filter(_series));
      case 4:
      default:
        return SourcesScreen(
          sources: _sources,
          onSave: _saveSources,
          onImportElectron: _importFromElectron,
        );
    }
  }

  Widget _buildHome() {
    final movies = _filter(_movies);
    final live = _filter(_live);
    final series = _filter(_series);
    final featured = movies.isNotEmpty
        ? movies.first
        : (live.isNotEmpty ? live.first : null);

    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        if (featured != null)
          Container(
            height: 220,
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              gradient: const LinearGradient(
                colors: [Color(0xFF1A1E2E), Color(0xFF0E1320)],
              ),
              border: Border.all(color: Colors.white12),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const Text(
                        '⚡ MOTOR NATIVO FLUTTER + LIBMPV GPU',
                        style: TextStyle(
                          color: Color(0xFF4ADE80),
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        featured.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 26,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        featured.description ??
                            'Reproducción directa en GPU sin FFmpeg intermedio, con cambio instantáneo de audio y subtítulos.',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.white70),
                      ),
                      const SizedBox(height: 16),
                      Row(
                        children: [
                          ElevatedButton.icon(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFFE50914),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 20,
                                vertical: 12,
                              ),
                            ),
                            onPressed: () => _openItem(featured),
                            icon: const Icon(Icons.play_arrow_rounded),
                            label: const Text('Reproducir ahora'),
                          ),
                          const SizedBox(width: 12),
                          OutlinedButton.icon(
                            onPressed: () => setState(() => _tabIndex = 4),
                            icon: const Icon(Icons.dns_rounded),
                            label: Text(
                              _sources.isEmpty
                                  ? 'Importar tus servidores'
                                  : 'Servidores (${_sources.length})',
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        const SizedBox(height: 24),
        _buildRowSection('TV en vivo (${live.length})', live.take(20).toList()),
        const SizedBox(height: 20),
        _buildRowSection('Películas (${movies.length})', movies.take(20).toList()),
        if (series.isNotEmpty) ...[
          const SizedBox(height: 20),
          _buildRowSection('Series (${series.length})', series.take(20).toList()),
        ],
      ],
    );
  }

  Widget _buildRowSection(String title, List<MediaItem> items) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 12),
        if (items.isEmpty)
          const Text(
            'Sin elementos todavía. Agrega o importa una fuente en Servidores.',
            style: TextStyle(color: Colors.white54),
          )
        else
          SizedBox(
            height: 210,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: items.length,
              separatorBuilder: (_, __) => const SizedBox(width: 14),
              itemBuilder: (ctx, i) => SizedBox(
                width: 145,
                child: _MediaCard(
                  item: items[i],
                  onTap: () => _openItem(items[i]),
                ),
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildGrid(String title, List<MediaItem> items) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '$title (${items.length})',
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 16),
          Expanded(
            child: items.isEmpty
                ? const Center(
                    child: Text(
                      'No hay elementos que coincidan. Ve a Servidores para importar tus fuentes.',
                      style: TextStyle(color: Colors.white60),
                    ),
                  )
                : GridView.builder(
                    gridDelegate:
                        const SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: 170,
                      childAspectRatio: 0.68,
                      crossAxisSpacing: 14,
                      mainAxisSpacing: 14,
                    ),
                    itemCount: items.length,
                    itemBuilder: (ctx, i) => _MediaCard(
                      item: items[i],
                      onTap: () => _openItem(items[i]),
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _MediaCard extends StatelessWidget {
  final MediaItem item;
  final VoidCallback onTap;

  const _MediaCard({required this.item, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        decoration: BoxDecoration(
          color: const Color(0xFF141824),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: Colors.white10),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: item.posterUrl != null
                  ? Image.network(
                      item.posterUrl!,
                      fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) => _placeholder(),
                    )
                  : _placeholder(),
            ),
            Padding(
              padding: const EdgeInsets.all(8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    item.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    item.sourceName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 10, color: Colors.white54),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _placeholder() {
    return Container(
      color: const Color(0xFF1B2133),
      child: Center(
        child: Icon(
          item.kind == MediaKind.live
              ? Icons.live_tv_rounded
              : (item.kind == MediaKind.series
                  ? Icons.tv_rounded
                  : Icons.movie_rounded),
          size: 38,
          color: Colors.white30,
        ),
      ),
    );
  }
}
