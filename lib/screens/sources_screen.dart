import 'package:flutter/material.dart';

import '../models/media_models.dart';
import '../services/source_storage.dart';

class SourcesScreen extends StatefulWidget {
  final List<SourceConfig> sources;
  final Future<void> Function(List<SourceConfig>) onSave;
  final Future<int> Function() onImportElectron;

  const SourcesScreen({
    super.key,
    required this.sources,
    required this.onSave,
    required this.onImportElectron,
  });

  @override
  State<SourcesScreen> createState() => _SourcesScreenState();
}

class _SourcesScreenState extends State<SourcesScreen> {
  late List<SourceConfig> _sources;
  bool _importing = false;

  @override
  void initState() {
    super.initState();
    _sources = List.of(widget.sources);
  }

  @override
  void didUpdateWidget(covariant SourcesScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.sources != widget.sources) {
      _sources = List.of(widget.sources);
    }
  }

  Future<void> _showAddDialog() async {
    SourceType selectedType = SourceType.xtream;
    final nameCtrl = TextEditingController();
    final urlCtrl = TextEditingController();
    final userCtrl = TextEditingController();
    final passCtrl = TextEditingController();

    final created = await showDialog<SourceConfig>(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setDlgState) {
            return AlertDialog(
              backgroundColor: const Color(0xFF141824),
              title: const Text('Agregar fuente o plugin'),
              content: SizedBox(
                width: 460,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    SegmentedButton<SourceType>(
                      segments: const [
                        ButtonSegment(
                          value: SourceType.xtream,
                          label: Text('Xtream'),
                        ),
                        ButtonSegment(
                          value: SourceType.m3u,
                          label: Text('M3U / M3U8'),
                        ),
                        ButtonSegment(
                          value: SourceType.stremio,
                          label: Text('Stremio'),
                        ),
                      ],
                      selected: {selectedType},
                      onSelectionChanged: (s) =>
                          setDlgState(() => selectedType = s.first),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: nameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Nombre (ej. Mi Servidor)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: urlCtrl,
                      decoration: InputDecoration(
                        labelText: selectedType == SourceType.xtream
                            ? 'URL del servidor (http://host:puerto o get.php)'
                            : selectedType == SourceType.stremio
                                ? 'URL de manifest.json'
                                : 'URL de lista .m3u / .m3u8',
                        border: const OutlineInputBorder(),
                      ),
                    ),
                    if (selectedType == SourceType.xtream) ...[
                      const SizedBox(height: 10),
                      TextField(
                        controller: userCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Usuario (opcional si usas get.php)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: passCtrl,
                        obscureText: true,
                        decoration: const InputDecoration(
                          labelText: 'Contraseña',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ],
                  ],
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
                  onPressed: () {
                    final rawUrl = urlCtrl.text.trim();
                    if (rawUrl.isEmpty) return;
                    final src = SourceStorage.parseSmartSource(
                      id: 'src_${DateTime.now().millisecondsSinceEpoch}',
                      name: nameCtrl.text.trim().isEmpty
                          ? 'Servidor'
                          : nameCtrl.text.trim(),
                      rawUrl: rawUrl,
                      forcedType: selectedType,
                      username: userCtrl.text.trim(),
                      password: passCtrl.text.trim(),
                    );
                    Navigator.pop(ctx, src);
                  },
                  child: const Text('Guardar'),
                ),
              ],
            );
          },
        );
      },
    );

    if (created != null) {
      setState(() => _sources.add(created));
      await widget.onSave(_sources);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Servidores y Plugins',
                      style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
                    ),
                    SizedBox(height: 4),
                    Text(
                      'Conecta Xtream Codes, listas M3U o plugins Stremio (manifest.json). Todo se guarda solo en tu PC.',
                      style: TextStyle(color: Colors.white70),
                    ),
                  ],
                ),
              ),
              OutlinedButton.icon(
                onPressed: _importing
                    ? null
                    : () async {
                        setState(() => _importing = true);
                        final count = await widget.onImportElectron();
                        if (!mounted) return;
                        setState(() => _importing = false);
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              count > 0
                                  ? 'Se importaron $count fuentes desde tu Super TV Electron local.'
                                  : 'No se encontró custom-sources.json local o ya estaban importadas.',
                            ),
                          ),
                        );
                      },
                icon: const Icon(Icons.download_rounded),
                label: Text(
                  _importing
                      ? 'Importando...'
                      : 'Importar de Super TV Electron',
                ),
              ),
              const SizedBox(width: 10),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFFE50914),
                ),
                onPressed: _showAddDialog,
                icon: const Icon(Icons.add),
                label: const Text('Agregar fuente'),
              ),
            ],
          ),
          const SizedBox(height: 20),
          Expanded(
            child: _sources.isEmpty
                ? Center(
                    child: Container(
                      padding: const EdgeInsets.all(24),
                      decoration: BoxDecoration(
                        color: const Color(0xFF141824),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: const Text(
                        'Todavía no agregaste fuentes.\nHaz clic en "Importar de Super TV Electron" o "Agregar fuente".',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Colors.white70),
                      ),
                    ),
                  )
                : ListView.separated(
                    itemCount: _sources.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (ctx, idx) {
                      final s = _sources[idx];
                      return Container(
                        decoration: BoxDecoration(
                          color: const Color(0xFF141824),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: Colors.white10),
                        ),
                        child: ListTile(
                          leading: Chip(
                            label: Text(s.type.name.toUpperCase()),
                            backgroundColor: const Color(0xFF1E263A),
                          ),
                          title: Text(s.name),
                          subtitle: Text(
                            s.type == SourceType.xtream
                                ? '${s.url} (usuario: ${s.username ?? '-'})'
                                : s.url,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Colors.white60),
                          ),
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Switch(
                                value: s.enabled,
                                activeTrackColor: const Color(0xFFE50914),
                                onChanged: (val) async {
                                  setState(() {
                                    _sources[idx] = s.copyWith(enabled: val);
                                  });
                                  await widget.onSave(_sources);
                                },
                              ),
                              IconButton(
                                icon: const Icon(
                                  Icons.delete_outline,
                                  color: Colors.redAccent,
                                ),
                                onPressed: () async {
                                  setState(() => _sources.removeAt(idx));
                                  await widget.onSave(_sources);
                                },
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
