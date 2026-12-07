import 'package:flutter/material.dart';

import '../models/media_models.dart';
import '../services/source_storage.dart';

/// Exact visual clone of Super TV's "Agregar fuente (Página N)" modal (`03-servidores.jpg`).
class AddServerDialog extends StatefulWidget {
  final int nextPageNumber;

  const AddServerDialog({
    super.key,
    required this.nextPageNumber,
  });

  @override
  State<AddServerDialog> createState() => _AddServerDialogState();
}

class _AddServerDialogState extends State<AddServerDialog> {
  SourceType _type = SourceType.xtream;
  final _nameCtrl = TextEditingController();
  final _urlCtrl = TextEditingController();
  final _userCtrl = TextEditingController();
  final _passCtrl = TextEditingController();

  @override
  void dispose() {
    _nameCtrl.dispose();
    _urlCtrl.dispose();
    _userCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  void _submit() {
    final rawUrl = _urlCtrl.text.trim();
    if (rawUrl.isEmpty) return;
    final src = SourceStorage.parseSmartSource(
      id: 'src_${DateTime.now().millisecondsSinceEpoch}',
      name: _nameCtrl.text.trim().isEmpty
          ? 'Servidor ${widget.nextPageNumber}'
          : _nameCtrl.text.trim(),
      rawUrl: rawUrl,
      forcedType: _type,
      username: _userCtrl.text.trim(),
      password: _passCtrl.text.trim(),
    );
    Navigator.of(context).pop(src);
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
        constraints: const BoxConstraints(maxWidth: 460),
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Agregar fuente (Página ${widget.nextPageNumber})',
                      style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  InkWell(
                    onTap: () => Navigator.pop(context),
                    borderRadius: BorderRadius.circular(8),
                    child: Container(
                      padding: const EdgeInsets.all(6),
                      decoration: BoxDecoration(
                        color: const Color(0xFF1E2232),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: const Icon(Icons.close, size: 18),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              const Text(
                'Agrega un servidor Xtream, una lista M3U o un catálogo JSON / Stremio como página nueva.',
                style: TextStyle(fontSize: 12.5, color: Colors.white60),
              ),
              const SizedBox(height: 16),

              // 3 exact tab buttons matching 03-servidores.jpg
              Row(
                children: [
                  Expanded(
                    child: _ModeTab(
                      label: 'Xtream',
                      active: _type == SourceType.xtream,
                      onTap: () => setState(() => _type = SourceType.xtream),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _ModeTab(
                      label: 'Lista M3U',
                      active: _type == SourceType.m3u,
                      onTap: () => setState(() => _type = SourceType.m3u),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _ModeTab(
                      label: 'API / JSON',
                      active: _type == SourceType.stremio,
                      onTap: () => setState(() => _type = SourceType.stremio),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),

              _fieldLabel('Nombre de la página (opcional)'),
              _darkInput(
                controller: _nameCtrl,
                hint: 'Servidor ${widget.nextPageNumber}',
              ),
              const SizedBox(height: 12),

              _fieldLabel(
                _type == SourceType.xtream
                    ? 'URL del servidor Xtream'
                    : _type == SourceType.stremio
                        ? 'URL de manifest.json (Stremio / Nuvio)'
                        : 'URL de la lista M3U / M3U8',
              ),
              _darkInput(
                controller: _urlCtrl,
                hint: _type == SourceType.xtream
                    ? 'http://servidor:puerto'
                    : _type == SourceType.stremio
                        ? 'https://addon.../manifest.json'
                        : 'https://.../lista.m3u',
              ),

              if (_type == SourceType.xtream) ...[
                const SizedBox(height: 12),
                _fieldLabel('Usuario'),
                _darkInput(controller: _userCtrl, hint: 'Tu usuario'),
                const SizedBox(height: 12),
                _fieldLabel('Contraseña'),
                _darkInput(
                  controller: _passCtrl,
                  hint: 'Tu contraseña',
                  obscure: true,
                ),
              ],

              const SizedBox(height: 22),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: Colors.white70,
                      side: const BorderSide(color: Colors.white12),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 18,
                        vertical: 12,
                      ),
                    ),
                    onPressed: () => Navigator.pop(context),
                    child: const Text('Cancelar'),
                  ),
                  const SizedBox(width: 10),
                  ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFFF43F5E),
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 20,
                        vertical: 12,
                      ),
                      textStyle: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    onPressed: _submit,
                    child: Text(
                      'Validar y agregar Página ${widget.nextPageNumber}',
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _fieldLabel(String text) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Text(
        text,
        style: const TextStyle(
          fontSize: 12.5,
          fontWeight: FontWeight.w600,
          color: Colors.white70,
        ),
      ),
    );
  }

  Widget _darkInput({
    required TextEditingController controller,
    required String hint,
    bool obscure = false,
  }) {
    return TextField(
      controller: controller,
      obscureText: obscure,
      style: const TextStyle(fontSize: 13.5),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(color: Colors.white30),
        filled: true,
        fillColor: const Color(0xFF0C0E15),
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: const BorderSide(color: Colors.white12),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: const BorderSide(color: Color(0xFFF43F5E)),
        ),
      ),
    );
  }
}

class _ModeTab extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _ModeTab({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(vertical: 10),
        decoration: BoxDecoration(
          color: active ? const Color(0xFFF43F5E) : const Color(0xFF0E1018),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: active ? const Color(0xFFF43F5E) : Colors.white12,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w700,
            color: active ? Colors.white : Colors.white70,
          ),
        ),
      ),
    );
  }
}
