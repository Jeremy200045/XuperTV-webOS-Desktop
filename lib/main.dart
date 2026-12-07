import 'dart:async';

import 'package:flutter/material.dart';
import 'package:media_kit/media_kit.dart';

import 'models/media_models.dart';
import 'screens/player_screen.dart';
import 'screens/series_detail_screen.dart';
import 'screens/sources_screen.dart';
import 'services/catalog_service.dart';
import 'services/source_storage.dart';
import 'services/supertv_backend.dart';

const kBgOled = Color(0xFF08090D);
const kHeaderBg = Color(0xFF0B0C11);
const kServerBarBg = Color(0xFF10121A);
const kCardBg = Color(0xFF141620);
const kAccentRed = Color(0xFFF43F5E);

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
      title: 'Super TV para Windows (Flutter GPU)',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: kBgOled,
        colorScheme: const ColorScheme.dark(
          primary: kAccentRed,
          secondary: Color(0xFF38BDF8),
          surface: kCardBg,
        ),
        cardColor: kCardBg,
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
  final SuperTvBackend _backend = SuperTvBackend();

  // 0 Inicio, 1 TV en vivo, 2 Películas, 3 Series, 4 Anime, 5 Kids, 6 Categorías, 7 Servidores
  int _tabIndex = 0;
  String? _selectedSourceId;
  String? _selectedCategory;
  String _searchQuery = '';
  bool _showSearch = false;
  bool _loading = false;
  bool _resolving = false;
  bool _backendConnected = false;
  String _clockText = '';
  Timer? _clockTimer;
  Timer? _searchDebounce;

  List<SourceConfig> _sources = [];
  List<MediaItem> _homeFeatured = [];
  List<MediaItem> _live = [];
  List<MediaItem> _movies = [];
  List<MediaItem> _series = [];
  List<MediaItem> _anime = [];
  List<MediaItem> _kids = [];
  List<MediaItem> _remoteSearchResults = [];
  List<String> _warnings = [];

  // Backend pagination state
  int _moviesPage = 1;
  int _moviesTotal = 0;
  int _seriesPage = 1;
  int _seriesTotal = 0;
  int _animePage = 1;
  int _animeTotal = 0;
  int _kidsPage = 1;
  int _kidsTotal = 0;
  bool _loadingMore = false;

  // Backend Live TV categories
  List<BackendCategory> _liveCategories = [];
  String? _selectedLiveCatId;
  bool _loadingLiveCat = false;

  @override
  void initState() {
    super.initState();
    _updateClock();
    _clockTimer = Timer.periodic(
      const Duration(seconds: 20),
      (_) => _updateClock(),
    );
    _bootstrap();
  }

  @override
  void dispose() {
    _clockTimer?.cancel();
    _searchDebounce?.cancel();
    _backend.dispose();
    super.dispose();
  }

  void _updateClock() {
    final now = DateTime.now();
    final hour12 = now.hour % 12 == 0 ? 12 : now.hour % 12;
    final mins = now.minute.toString().padLeft(2, '0');
    final period = now.hour >= 12 ? 'PM' : 'AM';
    final formatted = '$hour12:$mins $period';
    if (formatted != _clockText && mounted) {
      setState(() => _clockText = formatted);
    } else {
      _clockText = formatted;
    }
  }

  Future<void> _bootstrap() async {
    final saved = await _storage.loadSources();
    setState(() {
      _sources = saved;
      _loading = true;
    });

    final ok = await _backend.start();
    if (mounted) {
      setState(() {
        _backendConnected = ok;
        if (ok) _selectedSourceId = 'supertv_local';
      });
    }
    await _reloadCatalog();
  }

  Future<void> _reloadCatalog() async {
    setState(() => _loading = true);
    final demo = SourceStorage.builtInDemoItems();
    final demoLive = demo.where((i) => i.kind == MediaKind.live).toList();
    final demoMovies = demo.where((i) => i.kind == MediaKind.movie).toList();

    final moviesOut = <MediaItem>[];
    final seriesOut = <MediaItem>[];
    final animeOut = <MediaItem>[];
    final kidsOut = <MediaItem>[];
    final liveOut = <MediaItem>[];
    final warningsOut = <String>[];
    var homeItems = <MediaItem>[];

    // 1. Load FULL Super TV catalog from local backend (old + new movies, series, anime, kids, live TV!)
    if (_backendConnected) {
      final results = await Future.wait([
        _backend.loadHome(root: 'movies'),
        _backend.loadCatalogPage(postType: 'movies', page: 1),
        _backend.loadCatalogPage(postType: 'tvshows', page: 1),
        _backend.loadCatalogPage(postType: 'animes', page: 1),
        _backend.loadCatalogPage(postType: 'kids', page: 1),
        _backend.loadLiveCategories(),
      ]);

      homeItems = results[0] as List<MediaItem>;
      final moviesPage = results[1] as BackendCatalogPage;
      final seriesPage = results[2] as BackendCatalogPage;
      final animePage = results[3] as BackendCatalogPage;
      final kidsPage = results[4] as BackendCatalogPage;
      final liveCats = results[5] as List<BackendCategory>;

      _moviesPage = 1;
      _moviesTotal = moviesPage.total;
      _seriesPage = 1;
      _seriesTotal = seriesPage.total;
      _animePage = 1;
      _animeTotal = animePage.total;
      _kidsPage = 1;
      _kidsTotal = kidsPage.total;
      _liveCategories = liveCats;

      moviesOut.addAll(homeItems.where((i) => i.kind == MediaKind.movie));
      _appendUnique(moviesOut, moviesPage.items);
      seriesOut.addAll(homeItems.where((i) => i.kind == MediaKind.series));
      _appendUnique(seriesOut, seriesPage.items);
      _appendUnique(animeOut, animePage.items);
      _appendUnique(kidsOut, kidsPage.items);

      if (liveCats.isNotEmpty) {
        final firstCat = liveCats.first;
        _selectedLiveCatId = firstCat.id;
        final initialChannels = await _backend.loadLiveChannels(
          firstCat.id,
          categoryName: firstCat.name,
        );
        liveOut.addAll(initialChannels);
      }
    }

    // 2. Also load user's custom Xtream / M3U / Stremio sources
    if (_sources.where((s) => s.enabled).isNotEmpty) {
      final custom = await _catalog.loadAll(_sources);
      _appendUnique(liveOut, custom.live);
      _appendUnique(moviesOut, custom.movies);
      _appendUnique(seriesOut, custom.series);
      _appendUnique(
        animeOut,
        [...custom.movies, ...custom.series, ...custom.live]
            .where((i) => i.isAnime)
            .toList(),
      );
      _appendUnique(
        kidsOut,
        [...custom.movies, ...custom.series, ...custom.live]
            .where((i) => i.isKids)
            .toList(),
      );
      warningsOut.addAll(custom.warnings);
    }

    // Keep demo items at the end as fallback
    if (moviesOut.isEmpty) moviesOut.addAll(demoMovies);
    if (liveOut.isEmpty) liveOut.addAll(demoLive);
    if (animeOut.isEmpty) {
      animeOut.addAll(demoMovies.where((i) => i.isAnime));
    }
    if (kidsOut.isEmpty) {
      kidsOut.addAll(demoMovies.where((i) => i.isKids));
    }

    if (!mounted) return;
    setState(() {
      _homeFeatured = homeItems.isNotEmpty ? homeItems : moviesOut;
      _movies = moviesOut;
      _series = seriesOut;
      _anime = animeOut;
      _kids = kidsOut;
      _live = liveOut;
      _warnings = warningsOut;
      _loading = false;
    });
  }

  void _appendUnique(List<MediaItem> target, List<MediaItem> additions) {
    final ids = target.map((e) => e.id).toSet();
    for (final item in additions) {
      if (ids.add(item.id)) {
        target.add(item);
      }
    }
  }

  Future<void> _loadMoreForTab(String postType) async {
    if (!_backendConnected || _loadingMore) return;
    setState(() => _loadingMore = true);
    try {
      int nextPage;
      if (postType == 'movies') {
        nextPage = _moviesPage + 1;
      } else if (postType == 'tvshows') {
        nextPage = _seriesPage + 1;
      } else if (postType == 'animes') {
        nextPage = _animePage + 1;
      } else {
        nextPage = _kidsPage + 1;
      }

      final pageRes = await _backend.loadCatalogPage(
        postType: postType,
        page: nextPage,
      );
      if (!mounted) return;
      setState(() {
        if (postType == 'movies') {
          _moviesPage = nextPage;
          _appendUnique(_movies, pageRes.items);
        } else if (postType == 'tvshows') {
          _seriesPage = nextPage;
          _appendUnique(_series, pageRes.items);
        } else if (postType == 'animes') {
          _animePage = nextPage;
          _appendUnique(_anime, pageRes.items);
        } else {
          _kidsPage = nextPage;
          _appendUnique(_kids, pageRes.items);
        }
        _loadingMore = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  Future<void> _selectBackendLiveCategory(BackendCategory cat) async {
    setState(() {
      _selectedLiveCatId = cat.id;
      _loadingLiveCat = true;
    });
    final channels = await _backend.loadLiveChannels(
      cat.id,
      categoryName: cat.name,
    );
    if (!mounted) return;
    setState(() {
      _live = channels;
      _loadingLiveCat = false;
    });
  }

  void _onSearchChanged(String value) {
    setState(() => _searchQuery = value);
    _searchDebounce?.cancel();
    final trimmed = value.trim();
    if (trimmed.length < 2 || !_backendConnected) {
      if (_remoteSearchResults.isNotEmpty) {
        setState(() => _remoteSearchResults = []);
      }
      return;
    }
    _searchDebounce = Timer(const Duration(milliseconds: 450), () async {
      final hits = await _backend.search(trimmed);
      if (!mounted) return;
      setState(() => _remoteSearchResults = hits);
    });
  }

  Future<void> _saveSources(List<SourceConfig> updated) async {
    setState(() {
      _sources = updated;
      if (_selectedSourceId != null &&
          _selectedSourceId != 'supertv_local' &&
          !updated.any((s) => s.id == _selectedSourceId && s.enabled)) {
        _selectedSourceId = null;
      }
    });
    await _storage.saveSources(updated);
    await _reloadCatalog();
  }

  Future<int> _importFromElectron() async {
    final found = await _storage.importFromLocalElectron();
    if (found.isEmpty) return 0;
    final existingUrls =
        _sources.map((s) => '${s.url}|${s.username ?? ''}').toSet();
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
    if (item.kind == MediaKind.series) {
      if (item.isBackendItem && _backendConnected) {
        Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => SeriesDetailScreen(
              series: item,
              catalogService: _catalog,
              backend: _backend,
            ),
          ),
        );
        return;
      }
      if (item.xtreamSeriesId != null && _sources.isNotEmpty) {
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
    }

    // Resolve via Super TV local backend and play directly in libmpv GPU!
    if (item.isBackendItem && _backendConnected) {
      setState(() => _resolving = true);
      try {
        final resolved = item.kind == MediaKind.live
            ? await _backend.resolveLive(item)
            : await _backend.resolveVod(
                contentId: item.backendContentId ?? item.id,
                title: item.title,
              );
        if (!mounted) return;
        setState(() => _resolving = false);
        Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => PlayerScreen(
              title: item.title,
              subtitle: '${item.categoryLabel} • Super TV GPU',
              streamUrl: resolved.url,
              fallbackUrl: resolved.fallbackUrl,
              httpHeaders: resolved.headers,
              isLive: item.kind == MediaKind.live,
            ),
          ),
        );
      } catch (e) {
        if (!mounted) return;
        setState(() => _resolving = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('No se pudo conectar al video: $e')),
        );
      }
      return;
    }

    if (item.streamUrl != null && item.streamUrl!.isNotEmpty) {
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => PlayerScreen(
            title: item.title,
            subtitle: '${item.categoryLabel} • ${item.sourceName}',
            streamUrl: item.streamUrl!,
            httpHeaders: item.httpHeaders,
            isLive: item.kind == MediaKind.live,
          ),
        ),
      );
      return;
    }

    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Buscando streams en plugins Stremio...')),
    );
    final streams = await _catalog.resolveStremioStreams(item, _sources);
    if (!mounted) return;
    if (streams.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content:
              Text('No se encontraron streams reproducibles para este título.'),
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

  void _showItemInfo(MediaItem item) {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: kCardBg,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        title: Text(item.title),
        content: SizedBox(
          width: 460,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  Chip(
                    label: Text(item.categoryLabel),
                    backgroundColor: const Color(0xFF1E2232),
                  ),
                  if (item.year != null && item.year!.isNotEmpty)
                    Chip(
                      label: Text(item.year!),
                      backgroundColor: const Color(0xFF1E2232),
                    ),
                  if (item.rating != null && item.rating!.isNotEmpty)
                    Chip(
                      label: Text('★ ${item.rating}'),
                      backgroundColor: const Color(0xFF1E2232),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                item.description ??
                    'Reproducción directa en GPU con libmpv sin transcodificación FFmpeg.',
                style: const TextStyle(color: Colors.white70, height: 1.45),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cerrar'),
          ),
          ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.white,
              foregroundColor: Colors.black,
            ),
            onPressed: () {
              Navigator.pop(ctx);
              _openItem(item);
            },
            icon: const Icon(Icons.play_arrow_rounded),
            label: const Text('Reproducir'),
          ),
        ],
      ),
    );
  }

  Future<void> _showQuickUrlDialog() async {
    final ctrl = TextEditingController();
    final url = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: kCardBg,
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
            style: ElevatedButton.styleFrom(backgroundColor: kAccentRed),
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

  List<MediaItem> _applyBaseFilters(List<MediaItem> items) {
    final q = _searchQuery.trim().toLowerCase();
    return items.where((i) {
      if (_selectedSourceId != null && i.sourceId != _selectedSourceId) {
        return false;
      }
      if (q.isNotEmpty) {
        final matches = i.title.toLowerCase().contains(q) ||
            i.categoryLabel.toLowerCase().contains(q) ||
            i.sourceName.toLowerCase().contains(q);
        if (!matches) return false;
      }
      return true;
    }).toList();
  }

  Map<String, List<MediaItem>> _groupByCategory(List<MediaItem> items) {
    final map = <String, List<MediaItem>>{};
    for (final item in items) {
      map.putIfAbsent(item.categoryLabel, () => []).add(item);
    }
    return map;
  }

  void _selectTab(int idx) {
    setState(() {
      _tabIndex = idx;
      _selectedCategory = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    const navTabs = [
      'Inicio',
      'TV en vivo',
      'Películas',
      'Series',
      'Anime',
      'Kids',
      'Categorías',
      'Servidores',
    ];

    final enabledSources = _sources.where((s) => s.enabled).toList();

    return Scaffold(
      backgroundColor: kBgOled,
      body: Stack(
        children: [
          Column(
            children: [
              // 1. SUPER TV TOP HEADER BAR
              Container(
                height: 60,
                padding: const EdgeInsets.symmetric(horizontal: 20),
                color: kHeaderBg,
                child: Row(
                  children: [
                    const Text(
                      'SUPER TV',
                      style: TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.w900,
                        color: kAccentRed,
                        letterSpacing: 1.1,
                      ),
                    ),
                    const SizedBox(width: 18),
                    Expanded(
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            for (var i = 0; i < navTabs.length; i++)
                              Padding(
                                padding: const EdgeInsets.only(right: 8),
                                child: _NavPill(
                                  label: navTabs[i],
                                  active: _tabIndex == i,
                                  onTap: () => _selectTab(i),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    if (_showSearch)
                      SizedBox(
                        width: 230,
                        height: 36,
                        child: TextField(
                          autofocus: true,
                          onChanged: _onSearchChanged,
                          style: const TextStyle(fontSize: 13),
                          decoration: InputDecoration(
                            hintText: 'Buscar en 9,800+ títulos...',
                            prefixIcon: const Icon(Icons.search, size: 17),
                            suffixIcon: IconButton(
                              icon: const Icon(Icons.close, size: 16),
                              onPressed: () => setState(() {
                                _searchQuery = '';
                                _remoteSearchResults = [];
                                _showSearch = false;
                              }),
                            ),
                            contentPadding:
                                const EdgeInsets.symmetric(vertical: 0),
                            filled: true,
                            fillColor: const Color(0xFF181B26),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(20),
                              borderSide: BorderSide.none,
                            ),
                          ),
                        ),
                      )
                    else
                      _CircleHeaderButton(
                        icon: Icons.search_rounded,
                        tooltip: 'Buscar en todo el catálogo',
                        onTap: () => setState(() => _showSearch = true),
                      ),
                    const SizedBox(width: 8),
                    _CircleHeaderButton(
                      icon: Icons.link_rounded,
                      tooltip: 'Probar URL directa',
                      onTap: _showQuickUrlDialog,
                    ),
                    const SizedBox(width: 8),
                    _CircleHeaderButton(
                      icon: Icons.refresh_rounded,
                      tooltip: 'Recargar catálogos',
                      loading: _loading,
                      onTap: _loading ? null : _reloadCatalog,
                    ),
                    const SizedBox(width: 12),
                    Container(width: 1, height: 20, color: Colors.white12),
                    const SizedBox(width: 12),
                    const Icon(
                      Icons.wifi_rounded,
                      size: 18,
                      color: Colors.white70,
                    ),
                    const SizedBox(width: 10),
                    Text(
                      _clockText,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w500,
                        color: Colors.white,
                      ),
                    ),
                  ],
                ),
              ),

              // 2. SUPER TV SLIM SERVIDORES BAR
              Container(
                height: 42,
                padding: const EdgeInsets.symmetric(horizontal: 20),
                decoration: const BoxDecoration(
                  color: kServerBarBg,
                  border: Border(
                    top: BorderSide(color: Colors.white10),
                    bottom: BorderSide(color: Colors.white10),
                  ),
                ),
                child: Row(
                  children: [
                    const Text(
                      'SERVIDORES:',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: Colors.white54,
                        letterSpacing: 0.7,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            _ServerChip(
                              label: _backendConnected
                                  ? 'Página 1 · Super TV Completo'
                                  : 'Todos (${enabledSources.length})',
                              active: _backendConnected
                                  ? _selectedSourceId == 'supertv_local'
                                  : _selectedSourceId == null,
                              onTap: () => setState(
                                () => _selectedSourceId =
                                    _backendConnected ? 'supertv_local' : null,
                              ),
                            ),
                            for (var i = 0; i < enabledSources.length; i++)
                              Padding(
                                padding: const EdgeInsets.only(left: 8),
                                child: _ServerChip(
                                  label:
                                      'Página ${i + 2} · ${enabledSources[i].name}',
                                  active:
                                      _selectedSourceId == enabledSources[i].id,
                                  onTap: () => setState(
                                    () =>
                                        _selectedSourceId = enabledSources[i].id,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: const Color(0xFFFF8A9B),
                        side: const BorderSide(color: Color(0x66F43F5E)),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        minimumSize: const Size(0, 28),
                        textStyle: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      onPressed: () => _selectTab(7),
                      child: const Text('+ Agregar servidor'),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white70,
                        side: const BorderSide(color: Colors.white24),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        minimumSize: const Size(0, 28),
                        textStyle: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      onPressed: () async {
                        final added = await _importFromElectron();
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              added > 0
                                  ? 'Importadas $added fuentes desde tu Super TV Electron local.'
                                  : 'Tus fuentes locales ya estaban importadas o no se encontró custom-sources.json.',
                            ),
                          ),
                        );
                      },
                      child: const Text('Importar Electron'),
                    ),
                  ],
                ),
              ),

              if (_warnings.isNotEmpty && !_backendConnected)
                Container(
                  width: double.infinity,
                  color: const Color(0xFF28161B),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 20, vertical: 5),
                  child: Text(
                    'Aviso: ${_warnings.join(' | ')}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style:
                        const TextStyle(color: Colors.amberAccent, fontSize: 12),
                  ),
                ),

              Expanded(
                child: (_searchQuery.trim().length >= 2 &&
                        _remoteSearchResults.isNotEmpty)
                    ? _buildSearchResults()
                    : _buildBody(),
              ),
            ],
          ),
          if (_resolving)
            Container(
              color: const Color(0xAA000000),
              child: const Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CircularProgressIndicator(color: kAccentRed),
                    SizedBox(height: 12),
                    Text(
                      'Conectando stream para libmpv GPU...',
                      style: TextStyle(color: Colors.white),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildSearchResults() {
    final localHits = _applyBaseFilters(
      [..._movies, ..._series, ..._anime, ..._kids, ..._live],
    );
    final merged = List<MediaItem>.from(_remoteSearchResults);
    _appendUnique(merged, localHits);

    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 16, 28, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 3.5,
                height: 20,
                decoration: BoxDecoration(
                  color: kAccentRed,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(width: 10),
              Text(
                'Resultados para "$_searchQuery" (${merged.length})',
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: GridView.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                maxCrossAxisExtent: 172,
                childAspectRatio: 0.67,
                crossAxisSpacing: 14,
                mainAxisSpacing: 14,
              ),
              itemCount: merged.length,
              itemBuilder: (ctx, i) => _SuperTvPosterCard(
                item: merged[i],
                onTap: () => _openItem(merged[i]),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBody() {
    switch (_tabIndex) {
      case 0:
        return _buildHome();
      case 1:
        return _buildLiveTvScreen();
      case 2:
        return _buildSectionWithCategories(
          title: 'Películas',
          items: _applyBaseFilters(_movies),
          totalAvailable: _moviesTotal,
          loadMorePostType: _backendConnected ? 'movies' : null,
        );
      case 3:
        return _buildSectionWithCategories(
          title: 'Series',
          items: _applyBaseFilters(_series),
          totalAvailable: _seriesTotal,
          loadMorePostType: _backendConnected ? 'tvshows' : null,
        );
      case 4:
        return _buildCuratedShelfOrGrid(
          title: 'Anime',
          items: _applyBaseFilters(_anime),
          totalAvailable: _animeTotal,
          loadMorePostType: _backendConnected ? 'animes' : null,
          emptyHint: 'Cargando catálogo de Anime...',
        );
      case 5:
        return _buildCuratedShelfOrGrid(
          title: 'Kids & Infantiles',
          items: _applyBaseFilters(_kids),
          totalAvailable: _kidsTotal,
          loadMorePostType: _backendConnected ? 'kids' : null,
          emptyHint: 'Cargando catálogo infantil...',
        );
      case 6:
        return _buildCategoriesExplorer();
      case 7:
      default:
        return SourcesScreen(
          sources: _sources,
          onSave: _saveSources,
          onImportElectron: _importFromElectron,
        );
    }
  }

  Widget _buildLiveTvScreen() {
    final channels = _applyBaseFilters(_live);
    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 16, 28, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 3.5,
                height: 20,
                decoration: BoxDecoration(
                  color: kAccentRed,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(width: 10),
              Text(
                'TV en vivo (${channels.length} canales)',
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                ),
              ),
              if (_loadingLiveCat) ...[
                const SizedBox(width: 14),
                const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: kAccentRed,
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 12),
          if (_liveCategories.isNotEmpty)
            SizedBox(
              height: 36,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _liveCategories.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (ctx, i) {
                  final cat = _liveCategories[i];
                  return _CategoryPill(
                    label: cat.name,
                    active: _selectedLiveCatId == cat.id,
                    onTap: () => _selectBackendLiveCategory(cat),
                  );
                },
              ),
            ),
          const SizedBox(height: 16),
          Expanded(
            child: channels.isEmpty
                ? const Center(
                    child: Text(
                      'Sin canales en esta categoría.',
                      style: TextStyle(color: Colors.white60),
                    ),
                  )
                : GridView.builder(
                    gridDelegate:
                        const SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: 210,
                      childAspectRatio: 1.35,
                      crossAxisSpacing: 14,
                      mainAxisSpacing: 14,
                    ),
                    itemCount: channels.length,
                    itemBuilder: (ctx, i) => _LiveChannelCard(
                      item: channels[i],
                      onTap: () => _openItem(channels[i]),
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildHome() {
    final movies = _applyBaseFilters(_movies);
    final series = _applyBaseFilters(_series);
    final anime = _applyBaseFilters(_anime);
    final kids = _applyBaseFilters(_kids);
    final live = _applyBaseFilters(_live);

    final featuredPool =
        _homeFeatured.isNotEmpty ? _applyBaseFilters(_homeFeatured) : movies;
    final featured = featuredPool.firstWhere(
      (m) => m.posterUrl != null,
      orElse: () => featuredPool.isNotEmpty
          ? featuredPool.first
          : SourceStorage.builtInDemoItems().first,
    );

    return ListView(
      padding: const EdgeInsets.fromLTRB(28, 16, 28, 36),
      children: [
        _buildHeroBanner(featured),
        const SizedBox(height: 26),
        if (movies.isNotEmpty) ...[
          _buildPosterRow(
            title: _moviesTotal > movies.length
                ? 'Películas (${_moviesTotal.toString()}+ disponibles)'
                : 'Películas Destacadas',
            items: movies.take(24).toList(),
            onSeeAll: () => _selectTab(2),
          ),
          const SizedBox(height: 24),
        ],
        if (series.isNotEmpty) ...[
          _buildPosterRow(
            title: _seriesTotal > series.length
                ? 'Series ($_seriesTotal+ disponibles)'
                : 'Series Populares',
            items: series.take(24).toList(),
            onSeeAll: () => _selectTab(3),
          ),
          const SizedBox(height: 24),
        ],
        if (anime.isNotEmpty) ...[
          _buildPosterRow(
            title: _animeTotal > anime.length
                ? 'Anime ($_animeTotal+ animes)'
                : 'Anime',
            items: anime.take(24).toList(),
            onSeeAll: () => _selectTab(4),
          ),
          const SizedBox(height: 24),
        ],
        if (kids.isNotEmpty) ...[
          _buildPosterRow(
            title: 'Kids & Infantiles',
            items: kids.take(24).toList(),
            onSeeAll: () => _selectTab(5),
          ),
          const SizedBox(height: 24),
        ],
        if (live.isNotEmpty)
          _buildPosterRow(
            title: 'TV en vivo (${_liveCategories.length} categorías)',
            items: live.take(24).toList(),
            onSeeAll: () => _selectTab(1),
          ),
      ],
    );
  }

  Widget _buildHeroBanner(MediaItem featured) {
    final bgImage = featured.backdropUrl ?? featured.posterUrl;
    return Container(
      height: 270,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(16),
        color: const Color(0xFF12141E),
        border: Border.all(color: Colors.white10),
      ),
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (bgImage != null)
            Positioned.fill(
              child: Image.network(
                bgImage,
                fit: BoxFit.cover,
                alignment: const Alignment(0.5, -0.2),
                errorBuilder: (_, __, ___) => const SizedBox.shrink(),
              ),
            ),
          Container(
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.centerLeft,
                end: Alignment.centerRight,
                stops: [0.0, 0.48, 0.85, 1.0],
                colors: [
                  Color(0xF508090D),
                  Color(0xD808090D),
                  Color(0x6608090D),
                  Color(0xAA08090D),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 34, vertical: 28),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  featured.kind == MediaKind.live
                      ? 'CANAL DESTACADO • LIBMPV GPU'
                      : 'PELÍCULA DESTACADA • ${featured.categoryLabel.toUpperCase()}',
                  style: const TextStyle(
                    color: kAccentRed,
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.3,
                  ),
                ),
                const SizedBox(height: 8),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 620),
                  child: Text(
                    featured.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 34,
                      fontWeight: FontWeight.w900,
                      color: Colors.white,
                      height: 1.1,
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 520),
                  child: Text(
                    featured.description ??
                        'Reproducción directa en GPU con libmpv, arranque instantáneo, pistas de audio y subtítulos nativos.',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Colors.white70,
                      fontSize: 13.5,
                      height: 1.4,
                    ),
                  ),
                ),
                const SizedBox(height: 20),
                Row(
                  children: [
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.white,
                        foregroundColor: Colors.black,
                        shape: const StadiumBorder(),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 22,
                          vertical: 13,
                        ),
                        textStyle: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      onPressed: () => _openItem(featured),
                      icon: const Icon(Icons.play_arrow_rounded, size: 22),
                      label: const Text('Reproducir'),
                    ),
                    const SizedBox(width: 12),
                    OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        side: const BorderSide(color: Colors.white30),
                        backgroundColor: const Color(0x55141620),
                        shape: const StadiumBorder(),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 13,
                        ),
                      ),
                      onPressed: () => _showItemInfo(featured),
                      child: const Text('Más información'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPosterRow({
    required String title,
    required List<MediaItem> items,
    VoidCallback? onSeeAll,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Container(
              width: 3.5,
              height: 19,
              decoration: BoxDecoration(
                color: kAccentRed,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            const SizedBox(width: 10),
            Text(
              title,
              style: const TextStyle(
                fontSize: 19,
                fontWeight: FontWeight.w800,
                color: Colors.white,
              ),
            ),
            const Spacer(),
            if (onSeeAll != null)
              TextButton(
                onPressed: onSeeAll,
                style: TextButton.styleFrom(foregroundColor: Colors.white60),
                child: const Text('Ver todo →'),
              ),
          ],
        ),
        const SizedBox(height: 14),
        SizedBox(
          height: 232,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: items.length,
            separatorBuilder: (_, __) => const SizedBox(width: 14),
            itemBuilder: (ctx, i) => SizedBox(
              width: 156,
              child: _SuperTvPosterCard(
                item: items[i],
                onTap: () => _openItem(items[i]),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildCuratedShelfOrGrid({
    required String title,
    required List<MediaItem> items,
    required String emptyHint,
    int totalAvailable = 0,
    String? loadMorePostType,
  }) {
    final grouped = _groupByCategory(items);
    final categories = grouped.keys.toList()..sort();

    if (_selectedCategory != null) {
      return _buildSectionWithCategories(
        title: title,
        items: items,
        totalAvailable: totalAvailable,
        loadMorePostType: loadMorePostType,
      );
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 16, 28, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: _buildCategoryPills(categories, items.length)),
              if (loadMorePostType != null) ...[
                const SizedBox(width: 12),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: kAccentRed,
                    shape: const StadiumBorder(),
                  ),
                  onPressed: _loadingMore
                      ? null
                      : () => _loadMoreForTab(loadMorePostType),
                  icon: const Icon(Icons.add_rounded, size: 18),
                  label: Text(
                    _loadingMore
                        ? 'Cargando...'
                        : (totalAvailable > items.length
                            ? 'Cargar más ($totalAvailable+)'
                            : 'Cargar más'),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: items.isEmpty
                ? Center(
                    child: Text(
                      emptyHint,
                      style: const TextStyle(color: Colors.white60),
                    ),
                  )
                : ListView(
                    children: [
                      for (final cat in categories) ...[
                        _buildPosterRow(
                          title: '$cat (${grouped[cat]!.length})',
                          items: grouped[cat]!.take(24).toList(),
                          onSeeAll: () =>
                              setState(() => _selectedCategory = cat),
                        ),
                        const SizedBox(height: 24),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildSectionWithCategories({
    required String title,
    required List<MediaItem> items,
    int totalAvailable = 0,
    String? loadMorePostType,
  }) {
    final grouped = _groupByCategory(items);
    final categories = grouped.keys.toList()..sort();
    final filtered = _selectedCategory == null
        ? items
        : (grouped[_selectedCategory] ?? const <MediaItem>[]);

    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 16, 28, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 3.5,
                height: 20,
                decoration: BoxDecoration(
                  color: kAccentRed,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(width: 10),
              Text(
                _selectedCategory == null
                    ? '$title (${filtered.length}${totalAvailable > filtered.length ? ' de $totalAvailable+' : ''})'
                    : '$title · $_selectedCategory (${filtered.length})',
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const Spacer(),
              if (loadMorePostType != null)
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: kAccentRed,
                    shape: const StadiumBorder(),
                  ),
                  onPressed: _loadingMore
                      ? null
                      : () => _loadMoreForTab(loadMorePostType),
                  icon: const Icon(Icons.add_rounded, size: 18),
                  label: Text(_loadingMore ? 'Cargando...' : 'Cargar más'),
                ),
            ],
          ),
          const SizedBox(height: 12),
          _buildCategoryPills(categories, items.length),
          const SizedBox(height: 16),
          Expanded(
            child: filtered.isEmpty
                ? const Center(
                    child: Text(
                      'No hay elementos en esta categoría.',
                      style: TextStyle(color: Colors.white60),
                    ),
                  )
                : GridView.builder(
                    gridDelegate:
                        const SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: 172,
                      childAspectRatio: 0.67,
                      crossAxisSpacing: 14,
                      mainAxisSpacing: 14,
                    ),
                    itemCount: filtered.length,
                    itemBuilder: (ctx, i) => _SuperTvPosterCard(
                      item: filtered[i],
                      onTap: () => _openItem(filtered[i]),
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildCategoryPills(List<String> categories, int totalCount) {
    return SizedBox(
      height: 36,
      child: ListView(
        scrollDirection: Axis.horizontal,
        children: [
          _CategoryPill(
            label: 'Todas ($totalCount)',
            active: _selectedCategory == null,
            onTap: () => setState(() => _selectedCategory = null),
          ),
          for (final cat in categories)
            Padding(
              padding: const EdgeInsets.only(left: 8),
              child: _CategoryPill(
                label: cat,
                active: _selectedCategory == cat,
                onTap: () => setState(() => _selectedCategory = cat),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildCategoriesExplorer() {
    final all = _applyBaseFilters(
      [..._movies, ..._series, ..._anime, ..._kids, ..._live],
    );
    final grouped = _groupByCategory(all);
    final entries = grouped.entries.toList()
      ..sort((a, b) => b.value.length.compareTo(a.value.length));

    if (_selectedCategory != null) {
      return _buildSectionWithCategories(
        title: 'Categoría',
        items: all,
      );
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 18, 28, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 3.5,
                height: 20,
                decoration: BoxDecoration(
                  color: kAccentRed,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(width: 10),
              Text(
                'Todas las Categorías (${entries.length})',
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: entries.isEmpty
                ? const Center(
                    child: Text(
                      'Cargando categorías...',
                      style: TextStyle(color: Colors.white60),
                    ),
                  )
                : GridView.builder(
                    gridDelegate:
                        const SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: 260,
                      childAspectRatio: 2.1,
                      crossAxisSpacing: 14,
                      mainAxisSpacing: 14,
                    ),
                    itemCount: entries.length,
                    itemBuilder: (ctx, idx) {
                      final entry = entries[idx];
                      final preview = entry.value.firstWhere(
                        (i) => i.posterUrl != null,
                        orElse: () => entry.value.first,
                      );
                      return InkWell(
                        onTap: () =>
                            setState(() => _selectedCategory = entry.key),
                        borderRadius: BorderRadius.circular(14),
                        child: Container(
                          clipBehavior: Clip.antiAlias,
                          decoration: BoxDecoration(
                            color: kCardBg,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: Colors.white12),
                          ),
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              if (preview.posterUrl != null)
                                Opacity(
                                  opacity: 0.28,
                                  child: Image.network(
                                    preview.posterUrl!,
                                    fit: BoxFit.cover,
                                    errorBuilder: (_, __, ___) =>
                                        const SizedBox.shrink(),
                                  ),
                                ),
                              Container(
                                decoration: const BoxDecoration(
                                  gradient: LinearGradient(
                                    begin: Alignment.bottomLeft,
                                    end: Alignment.topRight,
                                    colors: [
                                      Color(0xDD08090D),
                                      Color(0x5508090D),
                                    ],
                                  ),
                                ),
                              ),
                              Padding(
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  mainAxisAlignment: MainAxisAlignment.end,
                                  children: [
                                    Text(
                                      entry.key,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      '${entry.value.length} títulos',
                                      style: const TextStyle(
                                        fontSize: 12,
                                        color: kAccentRed,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _NavPill extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _NavPill({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(22),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 7),
        decoration: BoxDecoration(
          color: active ? kAccentRed : const Color(0xFF151722),
          borderRadius: BorderRadius.circular(22),
          border: Border.all(
            color: active ? kAccentRed : const Color(0xFF262A3B),
          ),
          boxShadow: active
              ? const [
                  BoxShadow(
                    color: Color(0x66F43F5E),
                    blurRadius: 12,
                    spreadRadius: 0,
                  ),
                ]
              : null,
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 13,
            fontWeight: active ? FontWeight.w800 : FontWeight.w500,
            color: active ? Colors.white : const Color(0xFFD1D5DB),
          ),
        ),
      ),
    );
  }
}

class _ServerChip extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _ServerChip({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 4),
        decoration: BoxDecoration(
          color: active ? kAccentRed : const Color(0xFF191C28),
          borderRadius: BorderRadius.circular(14),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11.5,
            fontWeight: active ? FontWeight.w700 : FontWeight.w500,
            color: active ? Colors.white : Colors.white70,
          ),
        ),
      ),
    );
  }
}

class _CategoryPill extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _CategoryPill({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Container(
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(
          color: active ? kAccentRed : const Color(0xFF161925),
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: active ? kAccentRed : Colors.white12,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12.5,
            fontWeight: active ? FontWeight.w700 : FontWeight.w500,
            color: active ? Colors.white : Colors.white70,
          ),
        ),
      ),
    );
  }
}

class _CircleHeaderButton extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final bool loading;

  const _CircleHeaderButton({
    required this.icon,
    required this.tooltip,
    this.onTap,
    this.loading = false,
  });

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: Container(
          width: 34,
          height: 34,
          decoration: BoxDecoration(
            color: const Color(0xFF171A26),
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white10),
          ),
          child: Center(
            child: loading
                ? const SizedBox(
                    width: 15,
                    height: 15,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: kAccentRed,
                    ),
                  )
                : Icon(icon, size: 17, color: Colors.white70),
          ),
        ),
      ),
    );
  }
}

class _SuperTvPosterCard extends StatefulWidget {
  final MediaItem item;
  final VoidCallback onTap;

  const _SuperTvPosterCard({required this.item, required this.onTap});

  @override
  State<_SuperTvPosterCard> createState() => _SuperTvPosterCardState();
}

class _SuperTvPosterCardState extends State<_SuperTvPosterCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final hasPoster = widget.item.posterUrl != null;
    return MouseRegion(
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedScale(
          scale: _hovered ? 1.04 : 1.0,
          duration: const Duration(milliseconds: 140),
          child: Container(
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: kCardBg,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: _hovered ? kAccentRed : Colors.white10,
                width: _hovered ? 1.6 : 1.0,
              ),
              boxShadow: _hovered
                  ? const [
                      BoxShadow(
                        color: Color(0x55F43F5E),
                        blurRadius: 14,
                      ),
                    ]
                  : null,
            ),
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (hasPoster)
                  Image.network(
                    widget.item.posterUrl!,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => _placeholder(),
                  )
                else
                  _placeholder(),
                AnimatedOpacity(
                  opacity: (_hovered || !hasPoster) ? 1.0 : 0.0,
                  duration: const Duration(milliseconds: 140),
                  child: Container(
                    alignment: Alignment.bottomLeft,
                    padding: const EdgeInsets.all(10),
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.bottomCenter,
                        end: Alignment.topCenter,
                        stops: [0.0, 0.55, 1.0],
                        colors: [
                          Color(0xEE08090D),
                          Color(0x7708090D),
                          Colors.transparent,
                        ],
                      ),
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.item.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                            color: Colors.white,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          widget.item.categoryLabel,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 10.5,
                            color: Color(0xFFFF8A9B),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _placeholder() {
    return Container(
      color: const Color(0xFF151824),
      child: Center(
        child: Icon(
          widget.item.kind == MediaKind.live
              ? Icons.live_tv_rounded
              : (widget.item.kind == MediaKind.series
                  ? Icons.tv_rounded
                  : Icons.movie_rounded),
          size: 38,
          color: Colors.white24,
        ),
      ),
    );
  }
}

class _LiveChannelCard extends StatefulWidget {
  final MediaItem item;
  final VoidCallback onTap;

  const _LiveChannelCard({required this.item, required this.onTap});

  @override
  State<_LiveChannelCard> createState() => _LiveChannelCardState();
}

class _LiveChannelCardState extends State<_LiveChannelCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: InkWell(
        onTap: widget.onTap,
        borderRadius: BorderRadius.circular(12),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 140),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: kCardBg,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: _hovered ? kAccentRed : Colors.white10,
              width: _hovered ? 1.5 : 1.0,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    clipBehavior: Clip.antiAlias,
                    decoration: BoxDecoration(
                      color: const Color(0xFF1D2130),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: widget.item.posterUrl != null
                        ? Image.network(
                            widget.item.posterUrl!,
                            fit: BoxFit.contain,
                            errorBuilder: (_, __, ___) => const Icon(
                              Icons.live_tv_rounded,
                              color: Colors.white38,
                            ),
                          )
                        : const Icon(
                            Icons.live_tv_rounded,
                            color: Colors.white38,
                          ),
                  ),
                  const Spacer(),
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(
                      color: const Color(0x33F43F5E),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: const Text(
                      'EN VIVO',
                      style: TextStyle(
                        fontSize: 9.5,
                        fontWeight: FontWeight.w800,
                        color: kAccentRed,
                      ),
                    ),
                  ),
                ],
              ),
              const Spacer(),
              Text(
                widget.item.title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                widget.item.categoryLabel,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 11, color: Colors.white54),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
