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
      _player.setVolume((_volume + 10).clamp(0, 150));
    } else if (key == LogicalKeyboardKey.arrowDown) {
      _player.setVolume((_volume - 10).clamp(0, 150));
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
                    fit: BoxFit.contain,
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
                        // Top bar
                        Container(
                          padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
                          decoration: const BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.topCenter,
                              end: Alignment.bottomCenter,
                              colors: [Color(0xCC000000), Colors.transparent],
                            ),
                          ),
                          child: Row(
                            children: [
                              IconButton(
                                icon: const Icon(Icons.arrow_back, color: Colors.white),
                                onPressed: () => Navigator.of(context).pop(),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      widget.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        fontSize: 18,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    if (widget.subtitle != null)
                                      Text(
                                        widget.subtitle!,
                                        style: const TextStyle(
                                          fontSize: 12,
                                          color: Colors.white70,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 5,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xAA0E1525),
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(
                                    color: const Color(0xFF22C55E),
                                  ),
                                ),
                                child: Text(
                                  _firstFrameMs != null
                                      ? '⚡ libmpv GPU • ${_firstFrameMs}ms'
                                      : '⚡ libmpv GPU',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: Color(0xFF4ADE80),
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),

                        const Spacer(),

                        // Bottom bar
                        Container(
                          padding: const EdgeInsets.fromLTRB(20, 20, 20, 16),
                          decoration: const BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.bottomCenter,
                              end: Alignment.topCenter,
                              colors: [Color(0xDD000000), Colors.transparent],
                            ),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (!widget.isLive && _duration > Duration.zero)
                                Row(
                                  children: [
                                    Text(
                                      _fmt(_position),
                                      style: const TextStyle(fontSize: 12),
                                    ),
                                    Expanded(
                                      child: Slider(
                                        value: posMs,
                                        min: 0,
                                        max: maxMs,
                                        activeColor: const Color(0xFFE50914),
                                        inactiveColor: Colors.white24,
                                        onChanged: (v) {
                                          _resetHideTimer();
                                          _player.seek(
                                            Duration(milliseconds: v.round()),
                                          );
                                        },
                                      ),
                                    ),
                                    Text(
                                      _fmt(_duration),
                                      style: const TextStyle(fontSize: 12),
                                    ),
                                  ],
                                ),
                              Row(
                                children: [
                                  IconButton(
                                    iconSize: 32,
                                    icon: Icon(
                                      _isPlaying
                                          ? Icons.pause_circle_filled
                                          : Icons.play_circle_filled,
                                      color: Colors.white,
                                    ),
                                    onPressed: () => _player.playOrPause(),
                                  ),
                                  if (!widget.isLive) ...[
                                    IconButton(
                                      tooltip: '-10s',
                                      icon: const Icon(Icons.replay_10),
                                      onPressed: () => _seekRelative(
                                        const Duration(seconds: -10),
                                      ),
                                    ),
                                    IconButton(
                                      tooltip: '+10s',
                                      icon: const Icon(Icons.forward_10),
                                      onPressed: () => _seekRelative(
                                        const Duration(seconds: 10),
                                      ),
                                    ),
                                  ] else
                                    Container(
                                      margin: const EdgeInsets.only(left: 8),
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 3,
                                      ),
                                      decoration: BoxDecoration(
                                        color: const Color(0xFFE50914),
                                        borderRadius: BorderRadius.circular(4),
                                      ),
                                      child: const Text(
                                        'EN VIVO',
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  const SizedBox(width: 12),
                                  IconButton(
                                    icon: Icon(
                                      _volume == 0
                                          ? Icons.volume_off
                                          : Icons.volume_up,
                                    ),
                                    onPressed: () => _player.setVolume(
                                      _volume > 0 ? 0 : 100,
                                    ),
                                  ),
                                  SizedBox(
                                    width: 110,
                                    child: Slider(
                                      value: _volume.clamp(0.0, 150.0),
                                      min: 0,
                                      max: 150,
                                      activeColor: Colors.white,
                                      inactiveColor: Colors.white24,
                                      onChanged: (v) {
                                        _resetHideTimer();
                                        _player.setVolume(v);
                                      },
                                    ),
                                  ),
                                  const Spacer(),
                                  TextButton.icon(
                                    onPressed: _showAudioSheet,
                                    icon: const Icon(Icons.audiotrack, size: 18),
                                    label: const Text('Audio / Sync'),
                                  ),
                                  TextButton.icon(
                                    onPressed: _showSubtitleSheet,
                                    icon: const Icon(Icons.closed_caption, size: 18),
                                    label: const Text('CC'),
                                  ),
                                  if (!widget.isLive)
                                    TextButton(
                                      onPressed: _showSpeedSheet,
                                      child: Text('${_rate}x'),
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
