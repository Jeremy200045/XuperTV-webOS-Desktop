import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';

class PlayerScreen extends StatefulWidget {
  final String title;
  final String? subtitle;
  final String streamUrl;
  final String? fallbackUrl;
  final Map<String, String> httpHeaders;
  final bool isLive;

  const PlayerScreen({
    super.key,
    required this.title,
    this.subtitle,
    required this.streamUrl,
    this.fallbackUrl,
    this.httpHeaders = const {},
    this.isLive = false,
  });

  @override
  State<PlayerScreen> createState() => _PlayerScreenState();
}

class _PlayerScreenState extends State<PlayerScreen> {
  late final Player _player;
  late final VideoController _controller;

  final FocusNode _focusNode = FocusNode();
  final Stopwatch _connectWatch = Stopwatch();

  bool _showControls = true;
  Timer? _hideTimer;
  int? _firstFrameMs;
  String? _errorMessage;
  bool _triedFallback = false;
  int _fitMode = 0; // 0 = Ajustar, 1 = Estirar 16:9, 2 = Zoom

  BoxFit get _currentBoxFit =>
      _fitMode == 1 ? BoxFit.fill : (_fitMode == 2 ? BoxFit.cover : BoxFit.contain);

  String get _currentFitLabel => _fitMode == 1
      ? 'Formato: Estirar 16:9'
      : (_fitMode == 2 ? 'Formato: Zoom' : 'Formato: Ajustar');

  bool _isPlaying = false;
  bool _isBuffering = true;
  Duration _position = Duration.zero;
  Duration _duration = Duration.zero;
  double _volume = 100.0;
  double _rate = 1.0;
  double _audioDelaySec = 0.0;
  double _subDelaySec = 0.0;

  Tracks _tracks = const Tracks();
  Track _currentTrack = const Track();

  final List<StreamSubscription<dynamic>> _subs = [];

  @override
  void initState() {
    super.initState();
    _player = Player(
      configuration: const PlayerConfiguration(
        bufferSize: 32 * 1024 * 1024,
      ),
    );
    _controller = VideoController(
      _player,
      configuration: const VideoControllerConfiguration(
        enableHardwareAcceleration: true,
      ),
    );
    _setupStreams();
    _openMedia();
    _resetHideTimer();
  }

  void _setupStreams() {
    _subs.add(
      _player.stream.playing.listen((v) {
        if (!mounted) return;
        setState(() => _isPlaying = v);
      }),
    );
    _subs.add(
      _player.stream.buffering.listen((v) {
        if (!mounted) return;
        setState(() {
          _isBuffering = v;
          if (!v && _firstFrameMs == null && _connectWatch.isRunning) {
            _connectWatch.stop();
            _firstFrameMs = _connectWatch.elapsedMilliseconds;
          }
        });
      }),
    );
    _subs.add(
      _player.stream.position.listen((d) {
        if (!mounted) return;
        if (d > Duration.zero && _firstFrameMs == null && _connectWatch.isRunning) {
          _connectWatch.stop();
          _firstFrameMs = _connectWatch.elapsedMilliseconds;
        }
        setState(() => _position = d);
      }),
    );
    _subs.add(
      _player.stream.duration.listen((d) {
        if (!mounted) return;
        setState(() => _duration = d);
      }),
    );
    _subs.add(
      _player.stream.volume.listen((v) {
        if (!mounted) return;
        setState(() => _volume = v);
      }),
    );
    _subs.add(
      _player.stream.rate.listen((r) {
        if (!mounted) return;
        setState(() => _rate = r);
      }),
    );
    _subs.add(
      _player.stream.tracks.listen((t) {
        if (!mounted) return;
        setState(() => _tracks = t);
      }),
    );
    _subs.add(
      _player.stream.track.listen((t) {
        if (!mounted) return;
        setState(() => _currentTrack = t);
      }),
    );
    _subs.add(
      _player.stream.error.listen((err) {
        if (!mounted || err.trim().isEmpty) return;
        if (!_triedFallback &&
            widget.fallbackUrl != null &&
            widget.fallbackUrl!.isNotEmpty) {
          _triedFallback = true;
          _openMedia(overrideUrl: widget.fallbackUrl);
          return;
        }
        setState(() => _errorMessage = err);
      }),
    );
  }

  Future<void> _openMedia({String? overrideUrl}) async {
    _connectWatch
      ..reset()
      ..start();
    try {
      final platform = _player.platform;
      final ua = widget.httpHeaders['User-Agent'] ??
          widget.httpHeaders['user-agent'] ??
          'VLC/3.0.20 LibVLC/3.0.20';
      if (platform is NativePlayer) {
        // Hardware decoding + smooth TV deinterlacing + Xtream-friendly User-Agent
        await platform.setProperty('hwdec', 'auto-safe');
        await platform.setProperty('deinterlace', 'auto');
        await platform.setProperty('user-agent', ua);
        await platform.setProperty('tls-verify', 'no');
        await platform.setProperty('cache', 'yes');
        await platform.setProperty('demuxer-max-bytes', '64MiB');
        await platform.setProperty(
          'demuxer-readahead-secs',
          widget.isLive ? '6' : '20',
        );
        await platform.setProperty('network-timeout', '15');
        await platform.setProperty('audio-delay', '0');
        await platform.setProperty('sub-delay', '0');
      }
      final targetUrl = overrideUrl ?? widget.streamUrl;
      final mergedHeaders = <String, String>{
        'User-Agent': ua,
        ...widget.httpHeaders,
      };
      await _player.open(
        Media(
          targetUrl,
          httpHeaders: mergedHeaders,
        ),
        play: true,
      );
    } catch (e) {
      if (mounted) {
        setState(() => _errorMessage = 'No se pudo abrir el stream: $e');
      }
    }
  }

  Future<void> _setAudioDelay(double seconds) async {
    final clamped = seconds.clamp(-5.0, 5.0);
    setState(() => _audioDelaySec = clamped);
    final platform = _player.platform;
    if (platform is NativePlayer) {
      await platform.setProperty('audio-delay', clamped.toStringAsFixed(2));
    }
  }

  Future<void> _setSubDelay(double seconds) async {
    final clamped = seconds.clamp(-15.0, 15.0);
    setState(() => _subDelaySec = clamped);
    final platform = _player.platform;
    if (platform is NativePlayer) {
      await platform.setProperty('sub-delay', clamped.toStringAsFixed(2));
    }
  }

  void _resetHideTimer() {
    _hideTimer?.cancel();
    if (!_showControls) {
      setState(() => _showControls = true);
    }
    _hideTimer = Timer(const Duration(seconds: 4), () {
      if (mounted && _isPlaying) {
        setState(() => _showControls = false);
      }
    });
  }

  void _handleKey(KeyEvent event) {
    if (event is! KeyDownEvent) return;
    final key = event.logicalKey;
    _resetHideTimer();
    if (key == LogicalKeyboardKey.space || key == LogicalKeyboardKey.keyK) {
      _player.playOrPause();
    } else if (key == LogicalKeyboardKey.arrowRight) {
      _seekRelative(const Duration(seconds: 10));
    } else if (key == LogicalKeyboardKey.arrowLeft) {
      _seekRelative(const Duration(seconds: -10));
    } else if (key == LogicalKeyboardKey.arrowUp) {
      _player.setVolume((_volume + 10).clamp(0, 200));
    } else if (key == LogicalKeyboardKey.arrowDown) {
      _player.setVolume((_volume - 10).clamp(0, 200));
    } else if (key == LogicalKeyboardKey.keyM) {
      _player.setVolume(_volume > 0 ? 0 : 100);
    } else if (key == LogicalKeyboardKey.escape) {
      Navigator.of(context).maybePop();
    }
  }

  void _seekRelative(Duration delta) {
    if (widget.isLive || _duration <= Duration.zero) return;
    final target = _position + delta;
    final clamped = target < Duration.zero
        ? Duration.zero
        : (target > _duration ? _duration : target);
    _player.seek(clamped);
  }

  String _fmt(Duration d) {
    final hours = d.inHours;
    final mins = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final secs = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return hours > 0 ? '$hours:$mins:$secs' : '$mins:$secs';
  }

  void _showAudioSheet() {
    final audioTracks = _tracks.audio
        .where((t) => t.id != 'auto' && t.id != 'no')
        .toList();
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF141824),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            return Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Audio y Sincronización A/V',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Text('Sincronizar audio: '),
                      const Spacer(),
                      IconButton(
                        onPressed: () async {
                          await _setAudioDelay(_audioDelaySec - 0.1);
                          setSheetState(() {});
                        },
                        icon: const Icon(Icons.remove_circle_outline),
                      ),
                      Text(
                        '${_audioDelaySec >= 0 ? '+' : ''}${_audioDelaySec.toStringAsFixed(1)}s',
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                      IconButton(
                        onPressed: () async {
                          await _setAudioDelay(_audioDelaySec + 0.1);
                          setSheetState(() {});
                        },
                        icon: const Icon(Icons.add_circle_outline),
                      ),
                      TextButton(
                        onPressed: () async {
                          await _setAudioDelay(0.0);
                          setSheetState(() {});
                        },
                        child: const Text('0.0s'),
                      ),
                    ],
                  ),
                  const Divider(color: Colors.white12),
                  if (audioTracks.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 12),
                      child: Text(
                        'Este stream tiene una sola pista de audio.',
                        style: TextStyle(color: Colors.white70),
                      ),
                    )
                  else
                    ...audioTracks.map((track) {
                      final selected = _currentTrack.audio.id == track.id;
                      final label = [
                        if (track.title != null && track.title!.isNotEmpty)
                          track.title!,
                        if (track.language != null && track.language!.isNotEmpty)
                          track.language!.toUpperCase(),
                      ].join(' • ');
                      return ListTile(
                        dense: true,
                        leading: Icon(
                          selected
                              ? Icons.radio_button_checked
                              : Icons.radio_button_unchecked,
                          color: selected ? const Color(0xFFE50914) : Colors.white54,
                        ),
                        title: Text(label.isEmpty ? 'Pista ${track.id}' : label),
                        onTap: () {
                          _player.setAudioTrack(track);
                          Navigator.pop(ctx);
                        },
                      );
                    }),
                ],
              ),
            );
          },
        );
      },
    );
  }

  void _showSubtitleSheet() {
    final subTracks = _tracks.subtitle
        .where((t) => t.id != 'auto' && t.id != 'no')
        .toList();
    final urlCtrl = TextEditingController();
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF141824),
      isScrollControlled: true,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            return Padding(
              padding: EdgeInsets.fromLTRB(
                20,
                20,
                20,
                20 + MediaQuery.of(ctx).viewInsets.bottom,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Subtítulos (CC)',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Text('Sincronizar subtítulos: '),
                      const Spacer(),
                      IconButton(
                        onPressed: () async {
                          await _setSubDelay(_subDelaySec - 0.5);
                          setSheetState(() {});
                        },
                        icon: const Icon(Icons.remove_circle_outline),
                      ),
                      Text(
                        '${_subDelaySec >= 0 ? '+' : ''}${_subDelaySec.toStringAsFixed(1)}s',
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                      IconButton(
                        onPressed: () async {
                          await _setSubDelay(_subDelaySec + 0.5);
                          setSheetState(() {});
                        },
                        icon: const Icon(Icons.add_circle_outline),
                      ),
                    ],
                  ),
                  const Divider(color: Colors.white12),
                  ListTile(
                    dense: true,
                    leading: Icon(
                      _currentTrack.subtitle.id == 'no'
                          ? Icons.radio_button_checked
                          : Icons.radio_button_unchecked,
                      color: const Color(0xFFE50914),
                    ),
                    title: const Text('Desactivados'),
                    onTap: () {
                      _player.setSubtitleTrack(SubtitleTrack.no());
                      Navigator.pop(ctx);
                    },
                  ),
                  ...subTracks.map((track) {
                    final selected = _currentTrack.subtitle.id == track.id;
                    final label = [
                      if (track.title != null && track.title!.isNotEmpty)
                        track.title!,
                      if (track.language != null && track.language!.isNotEmpty)
                        track.language!.toUpperCase(),
                    ].join(' • ');
                    return ListTile(
                      dense: true,
                      leading: Icon(
                        selected
                            ? Icons.radio_button_checked
                            : Icons.radio_button_unchecked,
                        color: selected ? const Color(0xFFE50914) : Colors.white54,
                      ),
                      title: Text(label.isEmpty ? 'Subtítulo ${track.id}' : label),
                      onTap: () {
                        _player.setSubtitleTrack(track);
                        Navigator.pop(ctx);
                      },
                    );
                  }),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: urlCtrl,
                          decoration: const InputDecoration(
                            hintText: 'Cargar URL .SRT o .VTT externa...',
                            isDense: true,
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      ElevatedButton(
                        onPressed: () {
                          final u = urlCtrl.text.trim();
                          if (u.isNotEmpty) {
                            _player.setSubtitleTrack(SubtitleTrack.uri(u));
                            Navigator.pop(ctx);
                          }
                        },
                        child: const Text('Cargar'),
                      ),
                    ],
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  void _showSpeedSheet() {
    const speeds = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF141824),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Wrap(
          spacing: 10,
          runSpacing: 10,
          children: speeds.map((s) {
            final active = (_rate - s).abs() < 0.01;
            return ChoiceChip(
              label: Text('${s}x'),
              selected: active,
              selectedColor: const Color(0xFFE50914),
              onSelected: (_) {
                _player.setRate(s);
                Navigator.pop(ctx);
              },
            );
          }).toList(),
        ),
      ),
    );
  }

  @override
  void dispose() {
    _hideTimer?.cancel();
    for (final s in _subs) {
      s.cancel();
    }
    _focusNode.dispose();
    _player.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final maxMs = _duration.inMilliseconds > 0
        ? _duration.inMilliseconds.toDouble()
        : 1.0;
    final posMs = _position.inMilliseconds.toDouble().clamp(0.0, maxMs);

    return Scaffold(
      backgroundColor: Colors.black,
      body: KeyboardListener(
        focusNode: _focusNode,
        autofocus: true,
        onKeyEvent: _handleKey,
        child: MouseRegion(
          onHover: (_) => _resetHideTimer(),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: _resetHideTimer,
            onDoubleTap: () => _player.playOrPause(),
            child: Stack(
              children: [
                Positioned.fill(
                  child: Video(
                    controller: _controller,
                    controls: NoVideoControls,
                    fit: _currentBoxFit,
                  ),
                ),

                if (_isBuffering && _errorMessage == null)
                  const Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        CircularProgressIndicator(color: Color(0xFFE50914)),
                        SizedBox(height: 12),
                        Text(
                          'Conectando con libmpv GPU...',
                          style: TextStyle(color: Colors.white70),
                        ),
                      ],
                    ),
                  ),

                if (_errorMessage != null)
                  Center(
                    child: Container(
                      constraints: const BoxConstraints(maxWidth: 520),
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: const Color(0xEE181C28),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: Colors.redAccent),
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.error_outline, color: Colors.redAccent, size: 36),
                          const SizedBox(height: 10),
                          Text(
                            _errorMessage!,
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.white),
                          ),
                          const SizedBox(height: 14),
                          ElevatedButton(
                            onPressed: () {
                              setState(() => _errorMessage = null);
                              _openMedia();
                            },
                            child: const Text('Reintentar'),
                          ),
                        ],
                      ),
                    ),
                  ),

                // Top + Bottom Controls Overlay
                AnimatedOpacity(
                  opacity: _showControls ? 1.0 : 0.0,
                  duration: const Duration(milliseconds: 200),
                  child: IgnorePointer(
                    ignoring: !_showControls,
                    child: Column(
                      children: [
                        // Top bar (exact 02-reproductor.jpg Super TV style)
                        Container(
                          padding: const EdgeInsets.fromLTRB(16, 14, 16, 22),
                          decoration: const BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.topCenter,
                              end: Alignment.bottomCenter,
                              colors: [Color(0xDD000000), Colors.transparent],
                            ),
                          ),
                          child: Row(
                            children: [
                              _PlayerTopPill(
                                icon: Icons.arrow_back_rounded,
                                label: 'Salir',
                                onTap: () => Navigator.of(context).pop(),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  widget.title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 6,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xBB101624),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(
                                    color: const Color(0xFF22C55E),
                                  ),
                                ),
                                child: Text(
                                  _firstFrameMs != null
                                      ? '⚡ libmpv GPU • ${_firstFrameMs}ms'
                                      : '⚡ libmpv GPU',
                                  style: const TextStyle(
                                    fontSize: 11.5,
                                    color: Color(0xFF4ADE80),
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              _PlayerTopPill(
                                icon: Icons.build_rounded,
                                label: 'Reparar video',
                                onTap: () {
                                  setState(() => _errorMessage = null);
                                  if (!_triedFallback &&
                                      widget.fallbackUrl != null &&
                                      widget.fallbackUrl!.isNotEmpty) {
                                    _triedFallback = true;
                                    _openMedia(overrideUrl: widget.fallbackUrl);
                                  } else {
                                    _openMedia();
                                  }
                                },
                              ),
                              const SizedBox(width: 8),
                              _PlayerTopPill(
                                icon: Icons.aspect_ratio_rounded,
                                label: _currentFitLabel,
                                onTap: () => setState(
                                  () => _fitMode = (_fitMode + 1) % 3,
                                ),
                              ),
                            ],
                          ),
                        ),

                        const Spacer(),

                        // Bottom bar (exact 02-reproductor.jpg Super TV style)
                        Container(
                          padding: const EdgeInsets.fromLTRB(18, 16, 18, 14),
                          decoration: const BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.bottomCenter,
                              end: Alignment.topCenter,
                              colors: [Color(0xE8000000), Colors.transparent],
                            ),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (!widget.isLive && _duration > Duration.zero)
                                SliderTheme(
                                  data: SliderTheme.of(context).copyWith(
                                    trackHeight: 3.5,
                                    thumbShape: const RoundSliderThumbShape(
                                      enabledThumbRadius: 6,
                                    ),
                                  ),
                                  child: Slider(
                                    value: posMs,
                                    min: 0,
                                    max: maxMs,
                                    activeColor: const Color(0xFFF43F5E),
                                    inactiveColor: Colors.white24,
                                    onChanged: (v) {
                                      _resetHideTimer();
                                      _player.seek(
                                        Duration(milliseconds: v.round()),
                                      );
                                    },
                                  ),
                                ),
                              Row(
                                children: [
                                  InkWell(
                                    onTap: () => _player.playOrPause(),
                                    borderRadius: BorderRadius.circular(8),
                                    child: Container(
                                      width: 38,
                                      height: 34,
                                      decoration: BoxDecoration(
                                        color: const Color(0xFFF43F5E),
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      child: Icon(
                                        _isPlaying
                                            ? Icons.pause_rounded
                                            : Icons.play_arrow_rounded,
                                        color: Colors.white,
                                        size: 22,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  if (!widget.isLive) ...[
                                    _PlayerBottomPill(
                                      label: '↺ 10s',
                                      onTap: () => _seekRelative(
                                        const Duration(seconds: -10),
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    _PlayerBottomPill(
                                      label: '10s ↻',
                                      onTap: () => _seekRelative(
                                        const Duration(seconds: 10),
                                      ),
                                    ),
                                    const SizedBox(width: 12),
                                    Text(
                                      '${_fmt(_position)} / ${_fmt(_duration)}',
                                      style: const TextStyle(
                                        fontSize: 12,
                                        color: Colors.white70,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ] else
                                    Container(
                                      margin: const EdgeInsets.only(left: 4),
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 4,
                                      ),
                                      decoration: BoxDecoration(
                                        color: const Color(0xFFF43F5E),
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: const Text(
                                        'EN VIVO',
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ),
                                  const Spacer(),
                                  IconButton(
                                    iconSize: 20,
                                    icon: Icon(
                                      _volume == 0
                                          ? Icons.volume_off_rounded
                                          : Icons.volume_up_rounded,
                                    ),
                                    onPressed: () => _player.setVolume(
                                      _volume > 0 ? 0 : 100,
                                    ),
                                  ),
                                  SizedBox(
                                    width: 100,
                                    child: Slider(
                                      value: _volume.clamp(0.0, 200.0),
                                      min: 0,
                                      max: 200,
                                      activeColor: const Color(0xFFF43F5E),
                                      inactiveColor: Colors.white24,
                                      onChanged: (v) {
                                        _resetHideTimer();
                                        _player.setVolume(v);
                                      },
                                    ),
                                  ),
                                  Text(
                                    '${_volume.round()}%',
                                    style: const TextStyle(
                                      fontSize: 11.5,
                                      color: Color(0xFFF43F5E),
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  _PlayerBottomPill(
                                    icon: Icons.headphones_rounded,
                                    label: 'Sonido',
                                    onTap: _showAudioSheet,
                                  ),
                                  const SizedBox(width: 6),
                                  if (!widget.isLive) ...[
                                    _PlayerBottomPill(
                                      label: '${_rate}x',
                                      onTap: _showSpeedSheet,
                                    ),
                                    const SizedBox(width: 6),
                                  ],
                                  _PlayerBottomPill(
                                    icon: Icons.closed_caption_rounded,
                                    label: 'CC / Subs',
                                    onTap: _showSubtitleSheet,
                                  ),
                                ],
                              ),
                            ],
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
}

class _PlayerTopPill extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  const _PlayerTopPill({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        decoration: BoxDecoration(
          color: const Color(0xBB1A1E2B),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: Colors.white12),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: Colors.white),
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

class _PlayerBottomPill extends StatelessWidget {
  final IconData? icon;
  final String label;
  final VoidCallback onTap;

  const _PlayerBottomPill({
    this.icon,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
        decoration: BoxDecoration(
          color: const Color(0xCC1B1F2C),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: Colors.white12),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 14, color: Colors.white),
              const SizedBox(width: 5),
            ],
            Text(
              label,
              style: const TextStyle(
                fontSize: 11.5,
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
