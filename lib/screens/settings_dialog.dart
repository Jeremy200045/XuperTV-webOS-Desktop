import 'dart:convert';

import 'package:flutter/material.dart';

import '../services/supertv_backend.dart';

class SettingsDialog extends StatefulWidget {
  final SuperTvBackend backend;
  final VoidCallback onReloadCatalog;
  final Future<int> Function() onImportElectron;

  const SettingsDialog({
    super.key,
    required this.backend,
    required this.onReloadCatalog,
    required this.onImportElectron,
  });

  @override
  State<SettingsDialog> createState() => _SettingsDialogState();
}

class _SettingsDialogState extends State<SettingsDialog> {
  final _bearerCtrl = TextEditingController();
  final _proxyCtrl = TextEditingController();
  bool _busy = false;
  String? _statusMsg;
  bool _statusIsError = false;

  @override
  void dispose() {
    _bearerCtrl.dispose();
    _proxyCtrl.dispose();
    super.dispose();
  }

  Future<void> _runAction(
    String label,
    Future<Map<String, dynamic>> Function() fn, {
    bool reloadAfter = false,
  }) async {
    setState(() {
      _busy = true;
      _statusMsg = '$label...';
      _statusIsError = false;
    });
    try {
      final res = await fn();
      if (!mounted) return;
      final ok = res['returnValue'] != false;
      final msg = ok
          ? _summarize(label, res)
          : (res['errorText']?.toString() ?? 'Error al ejecutar $label');
      setState(() {
        _busy = false;
        _statusMsg = msg;
        _statusIsError = !ok;
      });
      if (ok && reloadAfter) {
        widget.onReloadCatalog();
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _statusMsg = 'Error: $e';
        _statusIsError = true;
      });
    }
  }

  String _summarize(String label, Map<String, dynamic> res) {
    if (res['identity'] != null) {
      return '$label completado: nueva identidad lista.';
    }
    if (res['results'] is List) {
      final list = res['results'] as List;
      final okCount = list.where((e) => e is Map && e['ok'] == true).length;
      return 'Diagnóstico completo: $okCount/${list.length} hosts accesibles.';
    }
    if (res['bearer'] != null) {
      return 'Semilla / Bearer aplicado (${res['bearer']}).';
    }
    final raw = jsonEncode(res);
    return '$label OK: ${raw.length > 140 ? '${raw.substring(0, 140)}...' : raw}';
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: const Color(0xFF141620),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: Colors.white12),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 560),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(Icons.tune_rounded, color: Color(0xFFF43F5E)),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Text(
                      'Configuración de Super TV (Flutter GPU)',
                      style: TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                widget.backend.isReady
                    ? '● Servicio local conectado (motor libmpv GPU activo)'
                    : '○ Servicio local no detectado (modo fuentes externas)',
                style: TextStyle(
                  fontSize: 12.5,
                  color: widget.backend.isReady
                      ? const Color(0xFF4ADE80)
                      : Colors.amberAccent,
                ),
              ),
              const Divider(height: 26, color: Colors.white12),

              // 1. IDENTIDAD Y SEMILLA
              const Text(
                'Identidad y Semilla',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 6),
              const Text(
                'Si un video o catálogo falla por sesión vencida o límite de dispositivo, genera una Nueva Identidad o aplica una Semilla.',
                style: TextStyle(fontSize: 12.5, color: Colors.white60),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFFF43F5E),
                      foregroundColor: Colors.white,
                    ),
                    onPressed: (_busy || !widget.backend.isReady)
                        ? null
                        : () => _runAction(
                              'Nueva Identidad',
                              () => widget.backend.resetIdentity(),
                              reloadAfter: true,
                            ),
                    icon: const Icon(Icons.badge_rounded, size: 18),
                    label: const Text('Generar Nueva Identidad'),
                  ),
                  OutlinedButton.icon(
                    onPressed: (_busy || !widget.backend.isReady)
                        ? null
                        : () => _runAction(
                              'Semilla compartida',
                              () => widget.backend.useSharedAccount(),
                              reloadAfter: true,
                            ),
                    icon: const Icon(Icons.key_rounded, size: 18),
                    label: const Text('Usar Semilla compartida'),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _bearerCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Semilla / Token Bearer manual',
                        hintText: 'Pega aquí tu token bearer...',
                        isDense: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: (_busy || !widget.backend.isReady)
                        ? null
                        : () {
                            if (_bearerCtrl.text.trim().isEmpty) return;
                            _runAction(
                              'Aplicar Semilla',
                              () => widget.backend.setBearer(_bearerCtrl.text),
                              reloadAfter: true,
                            );
                          },
                    child: const Text('Aplicar'),
                  ),
                ],
              ),

              const Divider(height: 28, color: Colors.white12),

              // 2. RED Y PROXY
              const Text(
                'Red, Proxy y Diagnóstico',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _proxyCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Proxy HTTP/HTTPS (opcional)',
                        hintText: 'http://usuario:clave@host:puerto',
                        isDense: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: (_busy || !widget.backend.isReady)
                        ? null
                        : () => _runAction(
                              'Configurar Proxy',
                              () => widget.backend.setProxy(_proxyCtrl.text),
                              reloadAfter: true,
                            ),
                    child: const Text('Guardar'),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  OutlinedButton.icon(
                    onPressed: (_busy || !widget.backend.isReady)
                        ? null
                        : () => _runAction(
                              'Diagnóstico de red',
                              () => widget.backend.runNetDiag(),
                            ),
                    icon: const Icon(Icons.network_check_rounded, size: 18),
                    label: const Text('Diagnóstico de red'),
                  ),
                  OutlinedButton.icon(
                    onPressed: _busy
                        ? null
                        : () async {
                            final added = await widget.onImportElectron();
                            if (!mounted) return;
                            setState(() {
                              _statusMsg = added > 0
                                  ? 'Se importaron $added fuentes locales.'
                                  : 'Las fuentes locales ya estaban importadas.';
                              _statusIsError = false;
                            });
                          },
                    icon: const Icon(Icons.download_rounded, size: 18),
                    label: const Text('Importar listas de Electron'),
                  ),
                ],
              ),

              if (_statusMsg != null) ...[
                const SizedBox(height: 16),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: _statusIsError
                        ? const Color(0x33F43F5E)
                        : const Color(0x2222C55E),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: _statusIsError
                          ? const Color(0xFFF43F5E)
                          : const Color(0xFF22C55E),
                    ),
                  ),
                  child: Text(
                    _statusMsg!,
                    style: const TextStyle(fontSize: 12.5),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
