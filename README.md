<p align="center">
  <img src="assets/super-pancho.png" alt="Super Pancho" width="118" />
</p>

<h1 align="center">Super TV v3.1 &amp; Super Pancho (Android)</h1>

<p align="center">
  <strong>Centro oficial de descargas — Escritorio (Windows, macOS, Linux) · Android &amp; Google TV · Variantes Nativas v3</strong>
</p>

<p align="center">
  <a href="https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/latest">
    <img src="https://img.shields.io/github/v/release/Jeremy200045/XuperTV-webOS-Desktop?label=Versi%C3%B3n&color=14b8a6" alt="Versión" />
  </a>
  <a href="https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases">
    <img src="https://img.shields.io/github/downloads/Jeremy200045/XuperTV-webOS-Desktop/total?label=Descargas&color=22c55e" alt="Descargas" />
  </a>
  <img src="https://img.shields.io/badge/Plataformas-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-0ea5e9" alt="Plataformas" />
</p>

---

## Descargas Oficiales (Versión 3 y Variantes)

Todas las descargas oficiales compiladas se publican exclusivamente en la sección de **[Releases](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases)**.

### 1. Super TV v3.1.0 — Edición Principal de Escritorio (Rust + Tauri v2 + libmpv GPU)
👉 **[Ir a la Release v3.1.0](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/tag/v3.1.0)**

| Sistema | Archivo recomendado | Detalles |
| :--- | :--- | :--- |
| **Windows 7 / 8 / 10 / 11 (Instalador)** | `Super.TV_3.1.0_x64-setup.exe` | Todo incluido: `libmpv-2.dll`, shaders GPU (Anime4K / FSR / CAS) y verificación automática de librerías en el primer arranque. |
| **Windows 7 / 8 / 10 / 11 (Portable)** | `SuperTV-Windows-x64-Portable.zip` | Sin instalación: descomprimir y ejecutar `SuperTV.exe`. |
| **Windows (MSI)** | `Super.TV_3.1.0_x64_en-US.msi` | Instalador alternativo formato MSI. |
| **macOS (Apple Silicon)** | `Super.TV_3.1.0_aarch64.dmg` | Incluye `libmpv.2.dylib` y shaders integrados. |
| **Linux (Ubuntu / Debian)** | `Super.TV_3.1.0_amd64.deb` | Paquete `.deb` con dependencia `libmpv`. |
| **Linux (Universal)** | `Super.TV_3.1.0_amd64.AppImage` | Ejecutable portable para cualquier distribución Linux. |

### 2. Super Pancho v3.1.0 — Edición Android & Google TV (Kotlin Nativo + Media3 ExoPlayer)
👉 **[Descargar APK desde Releases v3.1.0](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/tag/v3.1.0)**

- **Interfaz móvil moderna de 4 pestañas:** `Inicio` (carrusel vertical destacado + categorías), `TV en vivo` (reproductor 16:9 fijado arriba, botones `⌃/⌄`, Favoritos e índice rápido A–Z), `Buscar` y `Mi Pancho`.
- **Seguir viendo persistente (SQLite):** guarda automáticamente el minuto exacto de tus películas y episodios para continuar justo donde lo dejaste.
- **Reproductor nativo Google Media3 / ExoPlayer:** prioridad automática de audio en Español Latino, selector de calidad/pistas/velocidad, Picture-in-Picture (PiP) y compatibilidad con control remoto de Android TV / Google TV.
- **Catálogo limpio:** sin contenido para adultos.

### 3. Variantes Nativas de Escritorio v3 (Windows x64)
- **Super TV — Variante C# Avalonia UI (.NET 8 + Skia + libmpv GPU):** 👉 **[avalonia-preview](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/tag/avalonia-preview)** (`SuperTV-Avalonia-Windows-x64.zip`).
- **Super TV — Variante C++ Qt 6 / QML (C++17 + libmpv GPU):** 👉 **[qt-preview](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/tag/qt-preview)** (`SuperTV-Qt-Windows-x64.zip`).

---

## Requisitos del sistema (PC Windows)

| Nivel | Procesador (CPU) | Memoria RAM | Gráficos (GPU) | Sistema e Internet |
| :--- | :--- | :--- | :--- | :--- |
| **Mínimos** | Intel Core i3 (3.ª gen o superior) / AMD 64-bit | **4 GB RAM** | Integrados o modo CPU automático | Windows 7 / 8 / 10 / 11 64-bit · 15 Mbps+ |
| **Recomendados** | Intel Core i3 / i5 / Ryzen 3 o superior | **8 GB RAM** | GPU Direct3D 11 (NVIDIA / AMD / Intel UHD) | Windows 10 / 11 64-bit · 30 Mbps+ |

> **Windows SmartScreen:** si Windows muestra *"Editor desconocido"* al abrir el instalador o `SuperTV.exe` por primera vez, hacé clic en **Más información → Ejecutar de todas formas**.

---

## Aviso de Propiedad y Distribución

Este repositorio funciona exclusivamente como **canal oficial de distribución de lanzamientos binarios y soporte de la comunidad** para **Super TV v3** y **Super Pancho**.

- El código fuente del proyecto es **privado (código cerrado)**.
- **Todos los derechos reservados © 2026 Jeremy200045.** Queda prohibida la copia, ingeniería inversa, suplantación de marca o redistribución comercial no autorizada.
- Ver [LICENSE](./LICENSE) y [CONTENT-SOURCES-POLICY.md](./CONTENT-SOURCES-POLICY.md).