# Super TV — Prototipo Flutter (GPU Nativo `libmpv`)

Copia experimental de **Super TV** construida con **Flutter + `media_kit` (`libmpv`)** para comparar fluidez, tiempo de arranque de video y sincronización de audio/subtítulos frente a la versión de Electron.

## Qué incluye este prototipo
- **Motor de video nativo `libmpv` en GPU** (`hwdec=auto-safe`, `deinterlace=auto`) sin FFmpeg intermedio.
- **Pistas de Audio y Subtítulos nativas** + ajuste de sincronización de audio (`±0.1s`) y subtítulos (`±0.5s`) en vivo.
- **Soporte multi-fuente**:
  - **Xtream Codes** (`servidor + usuario + contraseña` o URL `get.php`) → TV en vivo, Películas y Series.
  - **Listas M3U / M3U8** (incluyendo listas grandes).
  - **Plugins Stremio / Nuvio** (`manifest.json`).
  - **Importador local en 1 clic** desde tu instalación de Super TV Electron (solo en tu PC, sin subir credenciales).
- **Interfaz nativa 60/120 FPS** con barra superior tipo Super TV (`Inicio`, `TV en vivo`, `Películas`, `Series`, `Servidores`).
