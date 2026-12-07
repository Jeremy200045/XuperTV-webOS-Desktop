import 'dart:async';

import 'package:flutter/material.dart';
import 'package:media_kit/media_kit.dart';

import 'models/media_models.dart';
import 'screens/add_server_dialog.dart';
import 'screens/player_screen.dart';
import 'screens/series_detail_screen.dart';
import 'screens/settings_dialog.dart';
import 'services/catalog_service.dart';
import 'services/history_storage.dart';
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
      title: 'Super TV para Windows',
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
  final HistoryStorage _historyStorage = HistoryStorage();

  // 0 Inicio, 1 TV en vivo, 2 Películas, 3 Series, 4 Anime, 5 Kids, 6 Novelas, 7 Historial, 8 Videoteca/Radio
  int _tabIndex = 0;
  bool _fullCatalogGrid = false;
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
  List<MediaItem> _novelas = [];
  List<MediaItem> _history = [];
  List<MediaItem> _videoteca = [];
  List<MediaItem> _radio = [];
  List<MediaItem> _remoteSearchResults = [];

  int _videotecaSubTab = 0; // 0 Videoteca, 1 Radio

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
    final hist = await _historyStorage.loadHistory();
    setState(() {
      _sources = saved;
      _history = hist;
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
    final novelasOut = <MediaItem>[];
    final liveOut = <MediaItem>[];
    var homeItems = <MediaItem>[];

    if (_backendConnected) {
      final results = await Future.wait([
        _backend.loadHome(root: 'movies'),
        _backend.loadHome(root: 'series'),
        _backend.loadHome(root: 'anime'),
        _backend.loadHome(root: 'kids'),
        _backend.loadHome(root: 'novelas'),
        _backend.loadCatalogPage(postType: 'movies', page: 1),
        _backend.loadCatalogPage(postType: 'tvshows', page: 1),
        _backend.loadCatalogPage(postType: 'animes', page: 1),
        _backend.loadCatalogPage(postType: 'kids', page: 1),
        _backend.loadLiveCategories(),
      ]);

      homeItems = results[0] as List<MediaItem>;
      final homeSeries = results[1] as List<MediaItem>;
      final homeAnime = results[2] as List<MediaItem>;
      final homeKids = results[3] as List<MediaItem>;
      final homeNovelas = results[4] as List<MediaItem>;
      final moviesPage = results[5] as BackendCatalogPage;
      final seriesPage = results[6] as BackendCatalogPage;
      final animePage = results[7] as BackendCatalogPage;
      final kidsPage = results[8] as BackendCatalogPage;
      final liveCats = results[9] as List<BackendCategory>;

      _moviesPage = 1;
      _moviesTotal = moviesPage.total;
      _seriesPage = 1;
      _seriesTotal = seriesPage.total;
      _animePage = 1;
      _animeTotal = animePage.total;
      _kidsPage = 1;
      _kidsTotal = kidsPage.total;
      _liveCategories = liveCats;

      _appendUnique(moviesOut, homeItems.where((i) => i.kind == MediaKind.movie).toList());
      _appendUnique(moviesOut, moviesPage.items);

      _appendUnique(seriesOut, homeSeries);
      _appendUnique(seriesOut, seriesPage.items);

      _appendUnique(animeOut, homeAnime);
      _appendUnique(animeOut, animePage.items);

      _appendUnique(kidsOut, homeKids);
      _appendUnique(kidsOut, kidsPage.items);

      _appendUnique(novelasOut, homeNovelas);
      if (novelasOut.isEmpty) {
        final novSearch = await _backend.loadCatalogPage(
          postType: 'tvshows',
          query: 'novela',
        );
        _appendUnique(novelasOut, novSearch.items);
      }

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

    if (_sources.where((s) => s.enabled).isNotEmpty) {
      final custom = await _catalog.loadAll(_sources);
      _appendUnique(liveOut, custom.live);
      _appendUnique(moviesOut, custom.movies);
      _appendUnique(seriesOut, custom.series);
      _appendUnique(
        animeOut,
        [...custom.movies, ...custom.series].where((i) => i.isAnime).toList(),
      );
      _appendUnique(
        kidsOut,
        [...custom.movies, ...custom.series].where((i) => i.isKids).toList(),
      );
    }

    if (moviesOut.isEmpty) moviesOut.addAll(demoMovies);
    if (liveOut.isEmpty) liveOut.addAll(demoLive);

    if (!mounted) return;
    setState(() {
      _homeFeatured = homeItems.isNotEmpty ? homeItems : moviesOut;
      _movies = moviesOut;
      _series = seriesOut;
      _anime = animeOut;
      _kids = kidsOut;
      _novelas = novelasOut;
      _live = liveOut;
      _loading = false;
    });
  }

  Future<void> _ensureVideotecaLoaded() async {
    if (!_backendConnected) return;
    if (_videoteca.isEmpty) {
      final vt = await _backend.loadVideotecaHome();
      if (mounted) setState(() => _videoteca = vt);
    }
    if (_radio.isEmpty) {
      final rd = await _backend.loadRadioStations();
      if (mounted) setState(() => _radio = rd);
    }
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
    _searchDebounce = Timer(const Duration(milliseconds: 420), () async {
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
        _selectedSourceId = _backendConnected ? 'supertv_local' : null;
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

  Future<void> _openAddServerModal() async {
    final nextNum = (_backendConnected ? 2 : 1) + _sources.length;
    final created = await showDialog<SourceConfig>(
      context: context,
      builder: (_) => AddServerDialog(nextPageNumber: nextNum),
    );
    if (created != null) {
      final updated = [..._sources, created];
      await _saveSources(updated);
    }
  }

  Future<void> _removeSelectedServer() async {
    if (_selectedSourceId == null || _selectedSourceId == 'supertv_local') {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Página 1 (Servidor principal) no se puede quitar. Selecciona una página agregada para quitarla.',
          ),
        ),
      );
      return;
    }
    final updated = _sources.where((s) => s.id != _selectedSourceId).toList();
    await _saveSources(updated);
  }

  Future<void> _openSettingsModal() async {
    await showDialog<void>(
      context: context,
      builder: (_) => SettingsDialog(
        backend: _backend,
        onReloadCatalog: _reloadCatalog,
        onImportElectron: _importFromElectron,
      ),
    );
  }

  Future<void> _openItem(MediaItem item) async {
    final updatedHist = await _historyStorage.record(item);
    if (mounted) setState(() => _history = updatedHist);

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

    if (item.sourceId == 'supertv_videoteca' &&
        item.isBackendItem &&
        _backendConnected) {
      setState(() => _resolving = true);
      try {
        final resolved = await _backend.resolveVideoteca(item);
        if (!mounted) return;
        setState(() => _resolving = false);
        Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => PlayerScreen(
              title: item.title,
              subtitle: 'Videoteca • libmpv GPU',
              streamUrl: resolved.url,
              httpHeaders: resolved.headers,
            ),
          ),
        );
      } catch (e) {
        if (!mounted) return;
        setState(() => _resolving = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('No se pudo reproducir: $e')),
        );
      }
      return;
    }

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
      _fullCatalogGrid = false;
      _selectedCategory = null;
    });
    if (idx == 8) {
      _ensureVideotecaLoaded();
    }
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
      'Novelas',
      'Historial',
    ];

    final enabledSources = _sources.where((s) => s.enabled).toList();

    return Scaffold(
      backgroundColor: kBgOled,
      body: Stack(
        children: [
          Column(
            children: [
              // 1. EXACT SUPER TV TOP HEADER BAR (01-inicio.jpg)
              Container(
                height: 58,
                padding: const EdgeInsets.symmetric(horizontal: 18),
                color: kHeaderBg,
                child: Row(
                  children: [
                    const Text(
                      'SUPER TV',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w900,
                        color: kAccentRed,
                        letterSpacing: 1.0,
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            for (var i = 0; i < navTabs.length; i++)
                              Padding(
                                padding: const EdgeInsets.only(right: 6),
                                child: _NavPill(
                                  label: navTabs[i],
                                  active: _tabIndex == i,
                                  onTap: () => _selectTab(i),
                                ),
                              ),
                            const SizedBox(width: 4),
                            _SpecialOutlinePill(
                              label: 'Videoteca · IPTV · Radio',
                              active: _tabIndex == 8,
                              onTap: () => _selectTab(8),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    if (_showSearch)
                      SizedBox(
                        width: 220,
                        height: 34,
                        child: TextField(
                          autofocus: true,
                          onChanged: _onSearchChanged,
                          style: const TextStyle(fontSize: 13),
                          decoration: InputDecoration(
                            hintText: 'Buscar en 9.800+...',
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
                        tooltip: 'Buscar',
                        onTap: () => setState(() => _showSearch = true),
                      ),
                    const SizedBox(width: 7),
                    _CircleHeaderButton(
                      icon: Icons.tune_rounded,
                      tooltip: 'Configuración · Semilla · Proxy · Red',
                      onTap: _openSettingsModal,
                    ),
                    const SizedBox(width: 7),
                    _CircleHeaderButton(
                      icon: Icons.person_outline_rounded,
                      tooltip: 'Nueva Identidad / Sesión',
                      onTap: _openSettingsModal,
                    ),
                    const SizedBox(width: 10),
                    Container(width: 1, height: 18, color: Colors.white12),
                    const SizedBox(width: 10),
                    const Icon(
                      Icons.wifi_rounded,
                      size: 17,
                      color: Colors.white70,
                    ),
                    const SizedBox(width: 8),
                    Text(
                      _clockText,
                      style: const TextStyle(
                        fontSize: 15.5,
                        fontWeight: FontWeight.w500,
                        color: Colors.white,
                      ),
                    ),
                  ],
                ),
              ),

              // 2. EXACT SUPER TV SLIM SERVIDORES BAR (01-inicio.jpg)
              Container(
                height: 38,
                padding: const EdgeInsets.symmetric(horizontal: 18),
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
                        fontSize: 10.5,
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
                              label: 'Página 1 · Servidor 1',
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
                        padding: const EdgeInsets.symmetric(horizontal: 11),
                        minimumSize: const Size(0, 26),
                        textStyle: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      onPressed: _openAddServerModal,
                      child: const Text('+ Agregar servidor'),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white70,
                        side: const BorderSide(color: Colors.white24),
                        padding: const EdgeInsets.symmetric(horizontal: 11),
                        minimumSize: const Size(0, 26),
                        textStyle: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      onPressed: _removeSelectedServer,
                      child: const Text('Quitar servidor'),
                    ),
                  ],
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

          // Floating red "Catálogo Completo / Ver las X Películas →" pill (exact 01-inicio / 04-peliculas / 05-anime)
          if (!_fullCatalogGrid && _floatingBadgeLabel != null)
            Positioned(
              right: 24,
              bottom: 20,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: kAccentRed,
                  foregroundColor: Colors.white,
                  elevation: 10,
                  shadowColor: const Color(0x88F43F5E),
                  shape: const StadiumBorder(),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 18,
                    vertical: 13,
                  ),
                  textStyle: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                onPressed: () => setState(() => _fullCatalogGrid = true),
                icon: const Icon(Icons.menu_book_rounded, size: 17),
                label: Text(_floatingBadgeLabel!),
              ),
            ),

          if (_resolving || _loading)
            Positioned(
              right: 24,
              top: 108,
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                decoration: BoxDecoration(
                  color: const Color(0xEE141620),
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: Colors.white12),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: kAccentRed,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      _resolving
                          ? 'Conectando a libmpv GPU...'
                          : 'Cargando catálogo...',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  String? get _floatingBadgeLabel {
    switch (_tabIndex) {
      case 0:
        final total = _moviesTotal + _seriesTotal + _animeTotal;
        return total > 0
            ? 'Catálogo Completo ($total+)'
            : 'Catálogo Completo';
      case 2:
        return _moviesTotal > 0
            ? 'Ver las $_moviesTotal Películas →'
            : 'Ver todas las Películas →';
      case 3:
        return _seriesTotal > 0
            ? 'Ver las $_seriesTotal Series →'
            : 'Ver todas las Series →';
      case 4:
        return _animeTotal > 0
            ? 'Ver los $_animeTotal Animes →'
            : 'Ver todos los Animes →';
      case 5:
        return 'Ver todo Kids →';
      default:
        return null;
    }
  }

  Widget _buildSearchResults() {
    final localHits = _applyBaseFilters(
      [..._movies, ..._series, ..._anime, ..._kids, ..._novelas, ..._live],
    );
    final merged = List<MediaItem>.from(_remoteSearchResults);
    _appendUnique(merged, localHits);

    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 16, 28, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle('Resultados para "$_searchQuery" (${merged.length})'),
          const SizedBox(height: 14),
          Expanded(
            child: GridView.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                maxCrossAxisExtent: 175,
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
    if (_fullCatalogGrid) {
      if (_tabIndex == 0 || _tabIndex == 2) {
        return _buildFullGridWithCategories(
          title: 'Películas',
          items: _applyBaseFilters(_movies),
          totalAvailable: _moviesTotal,
          loadMorePostType: _backendConnected ? 'movies' : null,
        );
      }
      if (_tabIndex == 3) {
        return _buildFullGridWithCategories(
          title: 'Series',
          items: _applyBaseFilters(_series),
          totalAvailable: _seriesTotal,
          loadMorePostType: _backendConnected ? 'tvshows' : null,
        );
      }
      if (_tabIndex == 4) {
        return _buildFullGridWithCategories(
          title: 'Anime',
          items: _applyBaseFilters(_anime),
          totalAvailable: _animeTotal,
          loadMorePostType: _backendConnected ? 'animes' : null,
        );
      }
      if (_tabIndex == 5) {
        return _buildFullGridWithCategories(
          title: 'Kids & Infantiles',
          items: _applyBaseFilters(_kids),
          totalAvailable: _kidsTotal,
          loadMorePostType: _backendConnected ? 'kids' : null,
        );
      }
    }

    switch (_tabIndex) {
      case 0:
        return _buildHome();
      case 1:
        return _buildLiveTvScreen();
      case 2:
        return _buildCuratedGenreRows(
          items: _applyBaseFilters(_movies),
          fallbackTitle: 'Estrenos 2026 ⭐',
        );
      case 3:
        return _buildCuratedGenreRows(
          items: _applyBaseFilters(_series),
          fallbackTitle: 'Series Destacadas',
        );
      case 4:
        return _buildCuratedGenreRows(
          items: _applyBaseFilters(_anime),
          fallbackTitle: 'Anime',
        );
      case 5:
        return _buildCuratedGenreRows(
          items: _applyBaseFilters(_kids),
          fallbackTitle: 'Infantiles',
        );
      case 6:
        return _buildCuratedGenreRows(
          items: _applyBaseFilters(_novelas),
          fallbackTitle: 'Novelas',
        );
      case 7:
        return _buildHistoryScreen();
      case 8:
      default:
        return _buildVideotecaRadioScreen();
    }
  }

  Widget _buildHome() {
    final movies = _applyBaseFilters(_movies);
    final series = _applyBaseFilters(_series);
    final anime = _applyBaseFilters(_anime);
    final kids = _applyBaseFilters(_kids);
    final featuredPool =
        _homeFeatured.isNotEmpty ? _applyBaseFilters(_homeFeatured) : movies;

    final featured = featuredPool.firstWhere(
      (m) => m.posterUrl != null,
      orElse: () => featuredPool.isNotEmpty
          ? featuredPool.first
          : SourceStorage.builtInDemoItems().first,
    );

    final groupedMovies = _groupByCategory(movies);
    final movieRowKeys = groupedMovies.keys.take(4).toList();

    return ListView(
      padding: const EdgeInsets.fromLTRB(32, 16, 32, 80),
      children: [
        _buildHeroBanner(featured),
        const SizedBox(height: 26),
        if (movieRowKeys.isNotEmpty)
          for (final rowTitle in movieRowKeys) ...[
            _buildPosterRow(
              title: rowTitle,
              items: groupedMovies[rowTitle]!.take(20).toList(),
            ),
            const SizedBox(height: 24),
          ]
        else if (movies.isNotEmpty) ...[
          _buildPosterRow(title: 'Películas 2026', items: movies.take(20).toList()),
          const SizedBox(height: 24),
        ],
        if (series.isNotEmpty) ...[
          _buildPosterRow(title: 'Series Destacadas', items: series.take(20).toList()),
          const SizedBox(height: 24),
        ],
        if (anime.isNotEmpty) ...[
          _buildPosterRow(title: 'Anime', items: anime.take(20).toList()),
          const SizedBox(height: 24),
        ],
        if (kids.isNotEmpty)
          _buildPosterRow(title: 'Infantiles', items: kids.take(20).toList()),
      ],
    );
  }

  Widget _buildCuratedGenreRows({
    required List<MediaItem> items,
    required String fallbackTitle,
  }) {
    final grouped = _groupByCategory(items);
    final keys = grouped.keys.toList();

    if (items.isEmpty) {
      return const Center(
        child: Text(
          'Cargando contenido...',
          style: TextStyle(color: Colors.white60),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(32, 18, 32, 84),
      children: [
        for (final key in keys) ...[
          _buildPosterRow(
            title: key == 'General' ? fallbackTitle : key,
            items: grouped[key]!.take(24).toList(),
          ),
          const SizedBox(height: 26),
        ],
      ],
    );
  }

  Widget _buildFullGridWithCategories({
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
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.white,
                  side: const BorderSide(color: Colors.white24),
                  shape: const StadiumBorder(),
                ),
                onPressed: () => setState(() => _fullCatalogGrid = false),
                icon: const Icon(Icons.arrow_back_rounded, size: 16),
                label: const Text('Volver a filas'),
              ),
              const SizedBox(width: 14),
              _sectionTitle(
                '$title (${filtered.length}${totalAvailable > filtered.length ? ' de $totalAvailable+' : ''})',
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
          SizedBox(
            height: 36,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                _CategoryPill(
                  label: 'Todas (${items.length})',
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
          ),
          const SizedBox(height: 16),
          Expanded(
            child: GridView.builder(
              gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                maxCrossAxisExtent: 175,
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

  Widget _buildLiveTvScreen() {
    final channels = _applyBaseFilters(_live);
    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 16, 28, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _sectionTitle('TV en vivo (${channels.length} canales)'),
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

  Widget _buildHistoryScreen() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 18, 28, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _sectionTitle('Historial (${_history.length})'),
              const Spacer(),
              if (_history.isNotEmpty)
                OutlinedButton(
                  onPressed: () async {
                    await _historyStorage.clear();
                    if (mounted) setState(() => _history = []);
                  },
                  child: const Text('Limpiar historial'),
                ),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: _history.isEmpty
                ? const Center(
                    child: Text(
                      'Aún no has reproducido nada. Todo lo que veas aparecerá aquí.',
                      style: TextStyle(color: Colors.white60),
                    ),
                  )
                : GridView.builder(
                    gridDelegate:
                        const SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: 175,
                      childAspectRatio: 0.67,
                      crossAxisSpacing: 14,
                      mainAxisSpacing: 14,
                    ),
                    itemCount: _history.length,
                    itemBuilder: (ctx, i) => _SuperTvPosterCard(
                      item: _history[i],
                      onTap: () => _openItem(_history[i]),
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildVideotecaRadioScreen() {
    final items = _videotecaSubTab == 0 ? _videoteca : _radio;
    return Padding(
      padding: const EdgeInsets.fromLTRB(28, 16, 28, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _NavPill(
                label: 'Videoteca (${_videoteca.length})',
                active: _videotecaSubTab == 0,
                onTap: () => setState(() => _videotecaSubTab = 0),
              ),
              const SizedBox(width: 10),
              _NavPill(
                label: 'Radio en Vivo (${_radio.length})',
                active: _videotecaSubTab == 1,
                onTap: () => setState(() => _videotecaSubTab = 1),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Expanded(
            child: items.isEmpty
                ? const Center(
                    child: Text(
                      'Cargando contenido de Videoteca y Radio...',
                      style: TextStyle(color: Colors.white60),
                    ),
                  )
                : GridView.builder(
                    gridDelegate: SliverGridDelegateWithMaxCrossAxisExtent(
                      maxCrossAxisExtent: _videotecaSubTab == 1 ? 220 : 175,
                      childAspectRatio: _videotecaSubTab == 1 ? 1.4 : 0.67,
                      crossAxisSpacing: 14,
                      mainAxisSpacing: 14,
                    ),
                    itemCount: items.length,
                    itemBuilder: (ctx, i) => _videotecaSubTab == 1
                        ? _LiveChannelCard(
                            item: items[i],
                            onTap: () => _openItem(items[i]),
                          )
                        : _SuperTvPosterCard(
                            item: items[i],
                            onTap: () => _openItem(items[i]),
                          ),
                  ),
          ),
        ],
      ),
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
                stops: [0.0, 0.45, 0.82, 1.0],
                colors: [
                  Color(0xF508090D),
                  Color(0xD408090D),
                  Color(0x5508090D),
                  Color(0xAA08090D),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 34, vertical: 26),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Text(
                  'PELÍCULA DESTACADA',
                  style: TextStyle(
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

  Widget _sectionTitle(String title) {
    return Row(
      mainAxisSize: MainAxisSize.min,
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
      ],
    );
  }

  Widget _buildPosterRow({
    required String title,
    required List<MediaItem> items,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionTitle(title),
        const SizedBox(height: 14),
        SizedBox(
          height: 252,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: items.length,
            separatorBuilder: (_, __) => const SizedBox(width: 14),
            itemBuilder: (ctx, i) => SizedBox(
              width: 170,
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
        duration: const Duration(milliseconds: 150),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
        decoration: BoxDecoration(
          color: active ? kAccentRed : const Color(0xFF151722),
          borderRadius: BorderRadius.circular(22),
          border: Border.all(
            color: active ? kAccentRed : const Color(0xFF242838),
          ),
          boxShadow: active
              ? const [
                  BoxShadow(color: Color(0x66F43F5E), blurRadius: 12),
                ]
              : null,
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12.5,
            fontWeight: active ? FontWeight.w800 : FontWeight.w500,
            color: active ? Colors.white : const Color(0xFFD1D5DB),
          ),
        ),
      ),
    );
  }
}

class _SpecialOutlinePill extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _SpecialOutlinePill({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(22),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7),
        decoration: BoxDecoration(
          color: active ? kAccentRed : const Color(0xFF131520),
          borderRadius: BorderRadius.circular(22),
          border: Border.all(
            color: active ? kAccentRed : const Color(0x55F43F5E),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.movie_filter_rounded, size: 14, color: Colors.white),
            const SizedBox(width: 6),
            Text(
              label,
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: Colors.white,
              ),
            ),
          ],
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
            fontSize: 11,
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

  const _CircleHeaderButton({
    required this.icon,
    required this.tooltip,
    this.onTap,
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
            child: Icon(icon, size: 17, color: Colors.white70),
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
                color: _hovered ? kAccentRed : Colors.transparent,
                width: 1.8,
              ),
              boxShadow: _hovered
                  ? const [
                      BoxShadow(
                        color: Color(0x66F43F5E),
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
                if (!hasPoster || _hovered)
                  Container(
                    alignment: Alignment.bottomLeft,
                    padding: const EdgeInsets.all(10),
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.bottomCenter,
                        end: Alignment.topCenter,
                        stops: [0.0, 0.55, 1.0],
                        colors: [
                          Color(0xEE08090D),
                          Color(0x6608090D),
                          Colors.transparent,
                        ],
                      ),
                    ),
                    child: Text(
                      widget.item.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: Colors.white,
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
