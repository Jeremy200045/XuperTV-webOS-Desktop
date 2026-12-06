# Super TV PC Edition — v2.5.0

[![Release](https://img.shields.io/github/v/release/Jeremy200045/XuperTV-webOS-Desktop?label=Versi%C3%B3n&color=e50914)](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Jeremy200045/XuperTV-webOS-Desktop/total?label=Descargas&color=2ea44f)](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases)
[![Platforms](https://img.shields.io/badge/Plataformas-Windows%20%7C%20Linux%20%7C%20macOS-blue)](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/latest)
[![License: MIT](https://img.shields.io/badge/Licencia-MIT%20(c%C3%B3digo)-yellow.svg)](./LICENSE)

Cliente de escritorio multiplataforma para **Windows**, **Linux** y **macOS** (sin emuladores ni celular), basado en Electron con reproductor VOD **Google Shaka Player**, soporte **Multi-Servidores** (Xtream, M3U y API/JSON), transmisión **DLNA**, modo **Ver en mi TV (LAN)** y control parental.

![Super TV PC Edition — Inicio](docs/screenshots/01-inicio.jpg)

## Capturas de pantalla

| Reproductor VOD (Shaka Player · Audio 200% · Calidad) | Multi-Servidores (Xtream · Lista M3U · API/JSON) |
| :---: | :---: |
| ![Reproductor VOD](docs/screenshots/02-reproductor.jpg) | ![Multi-Servidores](docs/screenshots/03-servidores.jpg) |

| Catálogo de Películas | Anime e Infantiles |
| :---: | :---: |
| ![Películas](docs/screenshots/04-peliculas.jpg) | ![Anime](docs/screenshots/05-anime.jpg) |

## Novedades en v2.5.0
- **Multiplataforma (Windows, Linux y macOS):** paquetes listos para usar en **Windows 64-bit**, **Linux x64**, **macOS Apple Silicon (M1–M4)** y **macOS Intel (x64)** con Electron y FFmpeg incluidos.
- **Nuevo reproductor VOD con Google Shaka Player:** duración exacta, selector de calidad (`Auto / 1080p / 720p / 480p / 360p`), amplificador de audio hasta 200% con 4 perfiles (`Normal / Voces / Cine / Nocturno`), subtítulos, transmisión DLNA mejorada y avance automático estable de episodios (`1 → 2 → 3`).
- **Multi-Servidores (`Página 1, 2, 3…`):** agrega y administra tus propios servidores **Xtream Codes**, **Listas M3U/M3U8** y **APIs / JSON** (con API Key / Bearer Token opcional). Tus listas se guardan únicamente en tu equipo.
- **Imágenes más rápidas y rescate automático:** caché local en disco (`/img`), carga prioritaria en Inicio y búsqueda automática de carátulas ligeras cuando una tarjeta no incluye imagen.
- **Control parental (+18):** sección de adultos oculta por defecto y activable desde **Configuración**.
- **Ver en mi TV (LAN) y navegación táctil:** acceso rápido desde la barra superior para abrir el catálogo en tu Smart TV dentro de la misma red Wi-Fi, botón global `← Volver`, arrastre táctil/mouse y tutorial visual de bienvenida.

## Descargas (Releases)
Descarga el paquete correspondiente desde la sección **[Releases](https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/latest)** (`v2.5.0`):
- **Windows (64-bit):** `XuperTV-PC-v2.5.0-win64.zip` → descomprimir y ejecutar `INICIAR XUPERTV 3.1.96.bat`.
- **Windows Bajos Recursos / Sin Tarjeta de Video (si escuchas audio pero el video se ve negro):** [Descargar `XuperTV-PC-v2.5.0-win64-SinGPU-BajoRecursos.zip` (Google Drive)](https://drive.google.com/file/d/1WeRijRTuInHPK0_Hw4zK5MGDqw_sSytE/view?usp=sharing) → descomprimir y ejecutar `INICIAR XUPERTV (SIN GPU - BAJOS RECURSOS).bat`.
- **Linux (x64):** `XuperTV-PC-v2.5.0-linux-x64.zip` → descomprimir y ejecutar `./INICIAR-SUPER-TV.sh`.
- **macOS Apple Silicon (M1/M2/M3/M4):** `XuperTV-PC-v2.5.0-macos-arm64.zip` → descomprimir y abrir `INICIAR-SUPER-TV.command`.
- **macOS Intel (x64):** `XuperTV-PC-v2.5.0-macos-x64.zip` → descomprimir y abrir `INICIAR-SUPER-TV.command`.

## Licencias, Atribución y Cumplimiento
- **Licencia del código original:** [MIT License](./LICENSE) (ver sección de alcance y exclusiones).
- **Componentes de terceros y marcas registradas:** [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
- **Cumplimiento de FFmpeg (GPLv3):** [FFMPEG-COMPLIANCE.md](./FFMPEG-COMPLIANCE.md) y `data/resources/app/service/ffmpeg-LICENSE.txt`.
- **Política de fuentes de contenido:** [CONTENT-SOURCES-POLICY.md](./CONTENT-SOURCES-POLICY.md).
