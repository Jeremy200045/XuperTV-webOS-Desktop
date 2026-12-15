# 📺 Super TV v3.0.0 — Edición Nativa (Rust + Tauri v2 + libmpv GPU)

Nueva generación de **Super TV**, reescrita desde cero en **Rust + Tauri v2** con motor de video nativo **libmpv acelerado por GPU** para máxima fluidez, arranque instantáneo y bajo consumo de recursos.

---

## ⬇️ ¿Qué archivo descargar según tu dispositivo?

| Dispositivo / Sistema | Archivo recomendado | Notas |
| :--- | :--- | :--- |
| **Windows 10 / 11 (Instalador)** | **`Super.TV_3.0.0_x64-setup.exe`** | ⭐ Recomendado. Instala todo automáticamente (incluye `libmpv-2.dll` y shaders GPU). |
| **Windows 10 / 11 (Portable)** | **`SuperTV-Windows-x64-Portable.zip`** | Sin instalación: descomprimir y abrir `SuperTV.exe`. Ya incluye `libmpv-2.dll` y shaders. |
| **Windows (MSI empresarial)** | `Super.TV_3.0.0_x64_en-US.msi` | Instalador alternativo formato MSI. |
| **macOS (Apple Silicon)** | **`Super.TV_3.0.0_aarch64.dmg`** | Incluye `libmpv.2.dylib` y shaders integrados. |
| **Linux (Ubuntu / Debian)** | **`Super.TV_3.0.0_amd64.deb`** | Instala automáticamente la dependencia `libmpv2` / `libmpv1`. |
| **Linux (Universal)** | **`Super.TV_3.0.0_amd64.AppImage`** | Ejecutar directamente (`chmod +x`). Requiere `libmpv` en el sistema. |
| **Android / Android TV / Google TV** | **`SuperTV-v3.0.0-Android-TV-Universal.apk`** | ⭐ **App nativa en Kotlin + Jetpack Compose + Media3 ExoPlayer**, firmada (v1/v2/v3) y alineada, compatible desde **Android 6.0 a 15** (celulares + Google TV / Android TV Leanback). |
| **Samsung Smart TV (Tizen)** | **`SuperTV-v3-Samsung-Tizen.wgt`** | Paquete Tizen Web App. |
| **LG Smart TV (webOS)** | **`SuperTV-v3-LG-webOS.zip`** | Paquete webOS listo para empaquetar/instalar. |

> 💡 **Windows:** Si Windows SmartScreen muestra un aviso de *"Editor desconocido"* al abrir el instalador por primera vez, hacé clic en **Más información → Ejecutar de todas formas**.

---

## ✨ Novedades principales de v3.0.0

- **🚀 Motor nativo en Rust + libmpv GPU:** Decodificación por hardware automática (NVIDIA / AMD / Intel) y shaders de escalado en tiempo real.
- **⚡ Arranque y búsqueda instantáneos (SQLite + FTS5):** Catálogo y guía de programación (EPG) indexados localmente en `supertv.db` para abrir en milisegundos.
- **▶️ Seguir viendo por perfil:** Guarda el progreso exacto de películas y series, con cuenta regresiva automática para el siguiente episodio.
- **📺 TV en vivo avanzada:**
  - **Modo 2x (Pantalla dividida)** para ver 2 canales deportivos al mismo tiempo con cambio de audio rápido.
  - **Modo PiP (Ventana flotante)** redimensionable y movible libremente.
  - **Guía EPG integrada** con búsqueda de programas y salto directo al canal.
- **📥 Biblioteca Offline:** Descargas con soporte de pausa y reanudación, más respaldo de base de datos en un solo archivo.
- **🎮 Modo Living / Control remoto y Joystick:** Compatible con controles de Xbox y PlayStation.
- **🔄 Actualizador automático integrado:** Te avisa dentro de la app cuando salga una nueva versión en GitHub Releases.
- **🎨 Interfaz moderna:** Dock configurable (Liquid Glass / Logo + Duotono), filtros por plataforma de streaming y modo técnico opcional (tecla `I`).
