import './styles.css';
import { IS_TAURI, webInvoke, webListen, webCachedImg, mountWebToolbar } from './web-bridge';

// Tauri v2 global invoke & event listener (falls back to Web Adapter on GitHub Pages / browser)
const invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T> = IS_TAURI
  ? (window as any).__TAURI__.core.invoke
  : webInvoke;
const tauriListen: (event: string, cb: (ev: { payload: any }) => void) => Promise<() => void> = IS_TAURI
  ? (window as any).__TAURI__.event.listen
  : webListen;

if (!IS_TAURI) {
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => mountWebToolbar());
  } else {
    mountWebToolbar();
  }
}

function cachedImg(url?: string | null, maxW = 260): string {
  const u = (url || '').trim();
  if (!u) return '';
  if (!IS_TAURI) return webCachedImg(u);
  if (u.startsWith('http://') || u.startsWith('https://')) {
    // Windows/Android map custom schemes to http://<scheme>.localhost; macOS/Linux use <scheme>://localhost.
    const host = /Windows|Android/i.test(navigator.userAgent)
      ? 'http://supertvimg.localhost/'
      : 'supertvimg://localhost/';
    return `${host}?u=${encodeURIComponent(u)}&w=${maxW}`;
  }
  return u;
}

interface EpgNowNext {
  now_title: string;
  now_start: string;
  now_end: string;
  progress_pct: number;
  next_title?: string | null;
  next_start?: string | null;
}

interface DetectedGpuInfo {
  name: string;
  vendor: string;
  recommended_mode: string;
  recommended_hwdec: string;
  tier: string;
}

interface WatchProgressRow {
  profile_id: string;
  item_id: string;
  title: string;
  kind: string;
  poster_url?: string | null;
  season: number;
  episode: number;
  position_sec: number;
  duration_sec: number;
  updated_at: number;
  item_json: string;
}

interface OfflineDownloadRow {
  id: string;
  title: string;
  poster_url?: string | null;
  stream_url: string;
  file_path: string;
  downloaded_bytes: number;
  total_bytes: number;
  status: string;
  updated_at: number;
}

interface EpgSearchHit {
  channel_key: string;
  title: string;
  start_ts: number;
  end_ts: number;
  is_live_now: boolean;
}

/* ─────────────────────────── TYPES ─────────────────────────── */
interface MediaItem {
  id: string;
  title: string;
  kind: 'movie' | 'series' | 'live';
  source_id: string;
  source_name: string;
  poster_url?: string | null;
  backdrop_url?: string | null;
  description?: string | null;
  rating?: string | null;
  year?: string | null;
  group?: string | null;
  stream_url?: string | null;
  http_headers: Record<string, string>;
  tmdb_id?: number | null;
  imdb_id?: string | null;
  xtream_series_id?: string | null;
  lamovie_slug?: string | null;
  backend_content_id?: string | null;
  is_backend_item?: boolean;
  is_anime: boolean;
  is_kids: boolean;
}

interface SeriesEpisode {
  id: string;
  title: string;
  season: number;
  episode: number;
  stream_url: string;
  still_url?: string | null;
  overview?: string | null;
  backend_content_id?: string | null;
  backend_series_id?: string | null;
}

interface StreamServer {
  id: string;
  label: string;
  language: string;
  stream_url: string;
  http_headers: Record<string, string>;
  verified: boolean;
}

interface LiveCategory {
  id: string;
  name: string;
  count: number;
  is_magis?: boolean;
}

interface PersonCredit {
  id: number;
  name: string;
  role: string;
  profile_url?: string | null;
}

interface DetailMeta {
  tmdb_id?: number | null;
  imdb_id?: string | null;
  author?: string | null;
  logo_url?: string | null;
  backdrop_url?: string | null;
  overview?: string | null;
  rating?: string | null;
  year?: string | null;
  people: PersonCredit[];
  similar: MediaItem[];
}

interface CatalogRow {
  title: string;
  items: MediaItem[];
}

interface CatalogSnapshot {
  total_movies: number;
  total_series: number;
  total_anime: number;
  total_kids: number;
  total_live: number;
  starlatino_count: number;
  tmdb_count: number;
  lamovie_count: number;
  magis_count: number;
  magis_ready: boolean;
  live_categories: LiveCategory[];
  hero: MediaItem[];
  rows: CatalogRow[];
}

interface TrackInfo {
  id: number;
  title: string;
  lang: string;
  selected: boolean;
}

interface PlayerStatus {
  active: boolean;
  playing: boolean;
  muted: boolean;
  buffering: boolean;
  stalled: boolean;
  position: number;
  duration: number;
  buffer_secs: number;
  volume: number;
  fps: number;
  source_fps: number;
  audio_tracks: TrackInfo[];
  sub_tracks: TrackInfo[];
  error?: string | null;
  playback_serial: number;
  first_frame_ms?: number | null;
}

interface ScalingOptions {
  enabled: boolean;
  frame_gen: string;
  target_fps: number;
  scaling_type: string;
  anime4k_size: string;
  sharpness: number;
  hdr_support: boolean;
  draw_fps: boolean;
}

interface UserProfile {
  id: string;
  name: string;
  avatar: string;
  colorIndex: number;
  themeId: string;
}

/* ─────────────────────────── EXACT VESPER CONSTANTS ─────────────────────────── */
const VESPER_PALETTES = [
  { id: 'ember', name: 'Ember', desc: 'Ámbar cálido cinematográfico', accent: '#FFB36B', deep: '#E2853F', on: '#101114', rgb: '255, 179, 107' },
  { id: 'veil', name: 'Veil', desc: 'Violeta suave nocturno', accent: '#B9A7FF', deep: '#7C66DC', on: '#101114', rgb: '185, 167, 255' },
  { id: 'aurora', name: 'Aurora', desc: 'Turquesa boreal', accent: '#5EEAD4', deep: '#14B8A6', on: '#081414', rgb: '94, 234, 212' },
  { id: 'haze', name: 'Haze', desc: 'Azul niebla cristal', accent: '#93C5FD', deep: '#3B82F6', on: '#0A101D', rgb: '147, 197, 253' },
  { id: 'glacier', name: 'Glacier', desc: 'Cian glacial nítido', accent: '#A5F3FC', deep: '#22D3EE', on: '#081316', rgb: '165, 243, 252' },
  { id: 'bloom', name: 'Bloom', desc: 'Rosa cinematográfico', accent: '#F9A8D4', deep: '#EC4899', on: '#170B12', rgb: '249, 168, 212' },
  { id: 'mono', name: 'Mono', desc: 'Minimalista monocromo', accent: '#E5E7EB', deep: '#9CA3AF', on: '#101114', rgb: '229, 231, 235' },
  { id: 'gilded', name: 'Gilded', desc: 'Oro clásico de sala', accent: '#EAB308', deep: '#CA8A04', on: '#141004', rgb: '234, 179, 8' },
];

const ATMOSPHERES = [
  { id: 'cinema', label: 'Cine' },
  { id: 'none', label: 'Ninguna' },
  { id: 'snow', label: 'Nieve' },
  { id: 'rain', label: 'Lluvia' },
  { id: 'embers', label: 'Brasas' },
  { id: 'bloom', label: 'Bloom' },
  { id: 'autumn', label: 'Otoño' },
  { id: 'christmas', label: 'Navidad' },
];

const PROFILE_COLORS: [string, string][] = [
  ['#FF8A3D', '#E24E1B'],
  ['#8B5CF6', '#5B21B6'],
  ['#14B8A6', '#0F766E'],
  ['#3B82F6', '#1D4ED8'],
  ['#EC4899', '#BE185D'],
  ['#F59E0B', '#B45309'],
  ['#10B981', '#047857'],
  ['#6366F1', '#4338CA'],
];

const PROFILE_AVATARS = ['🐾', '🎬', '🚀', '⚡', '🦊', '🎧', '🌟', '🎮', '🍿', '👑', '🐉', '🔥'];

const SERVICE_SLOTS = [
  { id: 'all', label: 'Todo', color: '#FFB36B', tmdbId: 0, logo: '' },
  { id: 'netflix', label: 'Netflix', color: '#E50914', tmdbId: 8, logo: 'https://raw.githubusercontent.com/bramst0ne/prism-wallpapers/main/collections/networks/213-netflix/logos/color/213_color_1.png' },
  { id: 'appletv', label: 'Apple TV+', color: '#F2F4F8', tmdbId: 350, logo: 'https://raw.githubusercontent.com/bramst0ne/prism-wallpapers/main/collections/networks/2552-apple-tv/logos/color/2552_color_1.png' },
  { id: 'disney', label: 'Disney+', color: '#5B8CFF', tmdbId: 337, logo: 'https://raw.githubusercontent.com/bramst0ne/prism-wallpapers/main/collections/networks/2739-disney/logos/color/2739_color_4.png' },
  { id: 'max', label: 'HBO Max', color: '#9B7BFF', tmdbId: 1899, logo: 'https://imkaptain.github.io/nuvio-assets/assets/images/6e4c10d3.webp' },
  { id: 'hulu', label: 'Hulu', color: '#1CE783', tmdbId: 15, logo: 'https://raw.githubusercontent.com/bramst0ne/prism-wallpapers/main/collections/networks/453-hulu/logos/color/453_color_1.png' },
  { id: 'prime', label: 'Prime Video', color: '#53B8FF', tmdbId: 119, logo: 'https://imkaptain.github.io/nuvio-assets/assets/images/f9b1d40a.webp' },
  { id: 'paramount', label: 'Paramount+', color: '#3B7BFF', tmdbId: 531, logo: 'https://raw.githubusercontent.com/bramst0ne/prism-wallpapers/main/collections/networks/4330-paramount/logos/color/4330_color_2.png' },
  { id: 'crunchyroll', label: 'Crunchyroll', color: '#F47521', tmdbId: 283, logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/Crunchyroll_logo_2024.png/960px-Crunchyroll_logo_2024.png' },
];

const DOCK_ITEMS = [
  { id: 'home', label: 'Inicio', icon: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/>' },
  { id: 'live', label: 'TV en vivo', icon: '<rect x="2" y="6" width="20" height="14" rx="2"/><path d="M8 2l4 4 4-4"/>' },
  { id: 'movies', label: 'Películas', icon: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 12h20"/>' },
  { id: 'series', label: 'Series', icon: '<rect x="2" y="5" width="20" height="13" rx="2"/><path d="M8 21h8M12 18v3"/>' },
  { id: 'anime', label: 'Anime', icon: '<path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8z"/>' },
  { id: 'kids', label: 'Kids', icon: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>' },
  { id: 'novelas', label: 'Novelas', icon: '<path d="M12 21s-7-4.35-9.33-8.5C.6 8.8 3.2 4.5 7.5 4.5c2 0 3.5 1 4.5 2.5 1-1.5 2.5-2.5 4.5-2.5 4.3 0 6.9 4.3 4.83 8C19 16.65 12 21 12 21z"/>' },
  { id: 'history', label: 'Historial', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' },
];

/* ─────────────────────────── APP STATE ─────────────────────────── */
const state = {
  loading: true,
  section: 'home',
  sourceFilter: 'primary',
  serviceFilter: 'all',
  snapshot: null as CatalogSnapshot | null,
  heroIndex: 0,
  themeId: localStorage.getItem('supertv_theme') || 'glacier',
  atmosphere: localStorage.getItem('supertv_atmo') || 'cinema',
  gpuMode: localStorage.getItem('supertv_gpu') || 'auto',
  bufferProfile: (localStorage.getItem('supertv_buf_profile') || 'instant') as 'instant' | 'balanced' | 'stable',
  dockStyle: ((localStorage.getItem('supertv_dock_style') === 'duotone' ? 'duotone' : 'liquid')) as 'liquid' | 'duotone',
  dockAutoHide: localStorage.getItem('supertv_dock_autohide') === '1',

  // Profiles & Watchlist & History
  profiles: JSON.parse(localStorage.getItem('supertv_profiles') || 'null') as UserProfile[] || [
    { id: 'p1', name: 'Principal', avatar: '🐾', colorIndex: 0, themeId: 'glacier' },
  ],
  activeProfileId: localStorage.getItem('supertv_active_profile') || 'p1',
  watchlist: JSON.parse(localStorage.getItem('supertv_watchlist') || '[]') as MediaItem[],
  history: JSON.parse(localStorage.getItem('supertv_history') || '[]') as MediaItem[],

  // Live TV
  liveCatId: '',
  liveChannels: [] as MediaItem[],
  liveGroups: [] as string[],
  liveGroupFilter: '',
  liveSearch: '',
  liveShowSearch: false,
  liveOnlyFavs: false,
  liveShowCats: false,
  liveFavorites: new Set<string>(JSON.parse(localStorage.getItem('supertv_live_favs') || '[]')),
  liveActiveChannel: null as MediaItem | null,
  liveError: null as string | null,
  liveResolving: false,
  liveTuneToken: 0,
  liveTuneStartedAt: 0,
  liveZapMs: null as number | null,
  livePlaybackSerial: 0,
  liveEpg: {} as Record<string, EpgNowNext>,
  liveEpgHits: [] as EpgSearchHit[],
  liveDualMode: false,
  liveDualTargetSlot: 1 as 1 | 2,
  liveDualAudioSlot: 1 as 1 | 2,
  liveSecondChannel: null as MediaItem | null,
  pipMode: false,
  detectedGpu: null as DetectedGpuInfo | null,
  watchProgress: [] as WatchProgressRow[],
  offlineDownloads: [] as OfflineDownloadRow[],
  playerCurrentItem: null as MediaItem | null,
  playerSeries: null as MediaItem | null,
  playerEpisodeList: [] as SeriesEpisode[],
  playerCurrentEpisode: null as SeriesEpisode | null,
  autoNextCountdown: 0,
  autoNextCancelled: false,
  showNerdStats: false,
  nerdStats: null as Record<string, any> | null,
  lastProgressSaveAt: 0,
  liveDeadIds: new Set<string>(JSON.parse(localStorage.getItem('supertv_live_dead') || '[]')),
  liveAliveIds: new Set<string>(),
  liveHideDead: false,
  liveScanning: false,
  liveScanBanner: '',
  liveScanDone: 0,
  liveScanTotal: 0,
  liveScanAlive: 0,
  liveScanDead: 0,
  liveStallSince: 0,
  liveLastProgressAt: 0,
  liveLastPosition: 0,
  liveRecoveryAttempts: 0,
  liveLastRecoveryAt: 0,
  // Vesper v1.5 features
  customWallpaper: localStorage.getItem('supertv_wallpaper') || '',
  stremioAddons: JSON.parse(localStorage.getItem('supertv_stremio_addons') || '[]') as string[],
  stremioRows: [] as CatalogRow[],
  heroLogos: new Map<string, string>(),
  personDetail: null as null | {
    id: number;
    name: string;
    biography: string;
    birthday?: string | null;
    place_of_birth?: string | null;
    profile_url?: string | null;
    credits: MediaItem[];
  },

  // Detail Screen
  detailItem: null as MediaItem | null,
  detailMeta: null as DetailMeta | null,
  detailEpisodes: [] as SeriesEpisode[],
  detailSeason: 1,
  detailPreviewServers: [] as StreamServer[],
  detailPreviewPlaying: false,
  detailPreviewMuted: true,

  // Fullscreen Native Player
  playerOpen: false,
  playerTitle: '',
  playerSubtitle: '',
  playerIsLive: false,
  playerServers: [] as StreamServer[],
  playerServerIdx: 0,
  playerStatus: null as PlayerStatus | null,
  playerFitMode: 0, // 0=Ajustar, 1=Estirar 16:9, 2=Zoom
  playerSpeed: 1.0,
  playerAudioDelay: 0.0,
  playerSubDelay: 0.0,
  playerFullscreen: false,
  playerError: null as string | null,
  playerDownloading: false,
  playerDownloadStatus: '',
  controlsVisible: true,
  scaling: JSON.parse(localStorage.getItem('supertv_scaling') || 'null') as ScalingOptions || {
    enabled: false,
    frame_gen: 'LSFG3',
    target_fps: 60,
    scaling_type: 'Anime4K',
    anime4k_size: 'M',
    sharpness: 5,
    hdr_support: false,
    draw_fps: true,
  },
  scalingTab: 0, // 0 = Escalado & FPS, 1 = Shaders GPU (libmpv)
  customShaders: new Set<string>(),
  scalingExtra: {
    lsfg3Mode: 'ADAPTIVE',
    lsfg3Mult: 2,
    flowScale: 85,
    perfMode: false,
    captureApi: 'DXGI',
    queueTarget: 1,
    clipCursor: false,
    scaleCursor: false,
    scalingMode: 'Auto',
    fitMode: 'AspectRatio',
    syncMode: 'DEFAULT',
    maxLatency: 3,
    gsync: true,
    multiMonitor: false,
  },

  // Modals
  modal: null as null | 'search' | 'settings' | 'profiles' | 'services_hub' | 'add_m3u' | 'scaling' | 'servers' | 'audio' | 'subs' | 'speed' | 'source_picker' | 'person',
  settingsTab: 0,
  searchQuery: '',
  searchResults: [] as MediaItem[],
  popularItems: [] as MediaItem[],
  searchNumbersMode: false,
  serviceHubIdx: 1,
  serviceHubRows: [] as CatalogRow[],
};

let heroTimer: number | null = null;
let statusTimer: number | null = null;
let hideControlsTimer: number | null = null;
let toastTimer: number | null = null;

/* ─────────────────────────── HELPERS ─────────────────────────── */
function esc(s: string | null | undefined): string {
  return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const SVG_ICONS: Record<string, string> = {
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  bookmark_fill: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" fill="currentColor"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  tune: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  star_fill: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor"/>',
  plus_circle: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  shield: '<path d="M12 2l7 4v6c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-4z"/><path d="M12 8v4M10 10h4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  chev_up: '<path d="m18 15-6-6-6 6"/>',
  chev_down: '<path d="m6 9 6 6 6-6"/>',
  fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  hd: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M7 9v6M11 9v6M7 12h4M15 9h2a2 2 0 0 1 0 6h-2V9z"/>',
  aspect: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M7 9h2v2M17 15h-2v-2"/>',
  server: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><circle cx="7" cy="7" r="1" fill="currentColor"/><circle cx="7" cy="17" r="1" fill="currentColor"/>',
  replay10: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  fwd10: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  vol: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14"/>',
  vol_mute: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none"/><path d="m22 9-6 6M16 9l6 6"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  cc: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 10a2 2 0 1 0 0 4M17 10a2 2 0 1 0 0 4"/>',
  hub: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M6 4h12M8 2h8"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  palette: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.2" fill="currentColor"/><circle cx="13" cy="8" r="1.2" fill="currentColor"/><circle cx="16" cy="11" r="1.2" fill="currentColor"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
  puzzle: '<path d="M19 13v4a2 2 0 0 1-2 2h-4v-2a2 2 0 0 0-4 0v2H5a2 2 0 0 1-2-2v-4h2a2 2 0 0 0 0-4H3V5a2 2 0 0 1 2-2h4v2a2 2 0 0 0 4 0V3h4a2 2 0 0 1 2 2v4h-2a2 2 0 0 0 0 4h2z"/>',
  bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" fill="currentColor" stroke="none"/>',
  film: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 12h20"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m4.9 4.9 14.2 14.2"/>',
  snow: '<path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1"/>',
  rain: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  flame: '<path d="M12 2c2 4 6 6 6 11a6 6 0 1 1-12 0c0-2.5 1.5-5 3-6.5 0 2 1.5 3 2.5 3.5C11 7 12 4.5 12 2z"/>',
  tv: '<rect x="2" y="6" width="20" height="14" rx="2"/><path d="M8 2l4 4 4-4"/>',
};

function ico(name: string, size = 16): string {
  const path = SVG_ICONS[name] || '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">${path}</svg>`;
}

function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '00:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

function showToast(msg: string) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.style.display = 'none';
  }, 3200);
}

function applyTheme(themeId: string) {
  const pal = VESPER_PALETTES.find((p) => p.id === themeId) || VESPER_PALETTES[4];
  state.themeId = pal.id;
  localStorage.setItem('supertv_theme', pal.id);
  const root = document.documentElement.style;
  root.setProperty('--accent', pal.accent);
  root.setProperty('--accent-deep', pal.deep);
  root.setProperty('--on-accent', pal.on);
  root.setProperty('--accent-rgb', pal.rgb);
}

function getActiveProfile(): UserProfile {
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
}

function saveWatchlist() {
  localStorage.setItem('supertv_watchlist', JSON.stringify(state.watchlist.slice(0, 120)));
}

function addToHistory(item: MediaItem) {
  state.history = [item, ...state.history.filter((x) => x.id !== item.id)].slice(0, 80);
  localStorage.setItem('supertv_history', JSON.stringify(state.history));
}

function isInWatchlist(id: string): boolean {
  return state.watchlist.some((w) => w.id === id);
}

function toggleWatchlist(item: MediaItem) {
  if (isInWatchlist(item.id)) {
    state.watchlist = state.watchlist.filter((w) => w.id !== item.id);
    showToast(`Quitado de Mi Lista: ${item.title}`);
  } else {
    state.watchlist = [item, ...state.watchlist];
    showToast(`Agregado a Mi Lista: ${item.title}`);
  }
  saveWatchlist();
  renderAll();
}

function formatLiveClock(): string {
  const now = new Date();
  const days = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];
  const months = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
  const hh = now.getHours().toString().padStart(2, '0');
  const mm = now.getMinutes().toString().padStart(2, '0');
  return `${days[now.getDay()]} ${now.getDate()} ${months[now.getMonth()]} · ${hh}:${mm}`;
}

/* ─────────────────────────── DWM LIBMPV VIEWPORT SYNC ─────────────────────────── */
function syncVideoPassthrough() {
  const holeActive =
    state.playerOpen ||
    (state.section === 'live' && !state.detailItem) ||
    (state.detailItem !== null && state.detailPreviewPlaying);

  document.documentElement.classList.toggle('video-passthrough', holeActive);
  document.body.classList.toggle('video-passthrough', holeActive);
  document.body.classList.toggle('player-open', state.playerOpen);
  document.body.classList.toggle('mode-live', state.section === 'live' && !state.detailItem && !state.playerOpen);
  document.body.classList.toggle('detail-preview-active', state.detailItem !== null && state.detailPreviewPlaying && !state.playerOpen);
}

function getPhysicalRect(el: HTMLElement | null): { x: number; y: number; w: number; h: number } {
  const dpr = window.devicePixelRatio || 1;
  if (!el) {
    return { x: 0, y: 0, w: Math.round(window.innerWidth * dpr), h: Math.round(window.innerHeight * dpr) };
  }
  const r = el.getBoundingClientRect();
  return {
    x: Math.round(r.left * dpr),
    y: Math.round(r.top * dpr),
    w: Math.round(r.width * dpr),
    h: Math.round(r.height * dpr),
  };
}

async function syncMpvRectNow() {
  syncVideoPassthrough();
  if (state.pipMode) {
    const r = getPhysicalRect(null);
    await invoke('mpv_set_rect', { x: r.x, y: r.y, w: r.w, h: r.h, visible: true }).catch(() => {});
    return;
  }
  if (state.playerOpen) {
    const r = getPhysicalRect(null);
    await invoke('mpv_set_rect', { x: r.x, y: r.y, w: r.w, h: r.h, visible: true }).catch(() => {});
    return;
  }
  if (state.detailItem && state.detailPreviewPlaying) {
    const hole = document.getElementById('detail-preview-hole');
    if (hole) {
      const r = getPhysicalRect(hole);
      await invoke('mpv_set_rect', { x: r.x, y: r.y, w: r.w, h: r.h, visible: r.w > 40 && r.h > 40 }).catch(() => {});
    }
    return;
  }
  if (state.section === 'live' && state.liveActiveChannel) {
    const hole = document.getElementById('live-video-hole');
    if (hole) {
      const r = getPhysicalRect(hole);
      await invoke('mpv_set_rect', { x: r.x, y: r.y, w: r.w, h: r.h, visible: r.w > 40 && r.h > 40 }).catch(() => {});
    }
    if (state.liveDualMode && state.liveSecondChannel) {
      const hole2 = document.getElementById('live-video-hole-2');
      if (hole2) {
        const r2 = getPhysicalRect(hole2);
        await invoke('mpv2_set_rect', { x: r2.x, y: r2.y, w: r2.w, h: r2.h, visible: r2.w > 40 && r2.h > 40 }).catch(() => {});
      }
    } else {
      await invoke('mpv2_set_rect', { x: 0, y: 0, w: 0, h: 0, visible: false }).catch(() => {});
    }
    return;
  }
  await invoke('mpv_set_rect', { x: 0, y: 0, w: 0, h: 0, visible: false }).catch(() => {});
  await invoke('mpv2_set_rect', { x: 0, y: 0, w: 0, h: 0, visible: false }).catch(() => {});
}

/* ─────────────────────────── PLAYER CONTROL ─────────────────────────── */
async function openFullscreenPlayer(opts: {
  title: string;
  subtitle?: string;
  servers: StreamServer[];
  isLive?: boolean;
  seamlessHandoff?: boolean;
  startSec?: number;
}) {
  if (!opts.servers.length) {
    showToast('No se encontró un servidor activo para este título.');
    return;
  }
  state.playerOpen = true;
  state.playerTitle = opts.title;
  state.playerSubtitle = opts.subtitle || 'Super TV';
  invoke('set_now_playing_os', {
    title: opts.title,
    subtitle: opts.subtitle || 'Super TV',
    coverUrl: state.detailItem?.poster_url || null,
    playing: true,
  }).catch(() => {});
  state.playerIsLive = !!opts.isLive;
  state.playerServers = opts.servers;
  state.playerServerIdx = 0;
  state.playerError = null;
  state.controlsVisible = true;
  state.detailPreviewPlaying = false;
  syncVideoPassthrough();
  renderDetailOverlay();
  renderPlayerHud();
  resetHideControlsTimer();

  const r = getPhysicalRect(null);
  if (opts.seamlessHandoff) {
    // 0ms SEAMLESS HANDOFF from Detail Live Preview — ZERO reload!
    await invoke('mpv_set_mute', { muted: false }).catch(() => {});
    await invoke('mpv_set_rect', { x: r.x, y: r.y, w: r.w, h: r.h, visible: true }).catch(() => {});
  } else {
    const srv = opts.servers[0];
    try {
      await invoke('mpv_open', {
        url: srv.stream_url,
        userAgent: srv.http_headers['User-Agent'] || srv.http_headers['user-agent'] || null,
        referer: srv.http_headers['Referer'] || srv.http_headers['referer'] || null,
        isLive: !!opts.isLive,
        muted: false,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
        startSec: opts.startSec && opts.startSec > 5 ? opts.startSec : null,
      });
    } catch (e: any) {
      state.playerError = `Error abriendo stream: ${e}`;
      renderPlayerHud();
    }
  }
  startStatusPolling();
}

async function loadWatchProgress() {
  try {
    state.watchProgress = await invoke<WatchProgressRow[]>('get_watch_progress_list', {
      profileId: state.activeProfileId,
    });
  } catch {
    state.watchProgress = [];
  }
}

async function saveCurrentWatchProgress(force = false) {
  if (!state.playerOpen || state.playerIsLive) return;
  const item = state.playerCurrentItem || state.detailItem;
  const st = state.playerStatus;
  if (!item || !st || st.position < 15 || st.duration < 30) return;
  const nowMs = Date.now();
  if (!force && nowMs - state.lastProgressSaveAt < 8000) return;
  state.lastProgressSaveAt = nowMs;
  const activeSrv = state.playerServers[state.playerServerIdx] || null;
  // Never persist ephemeral localhost Magis proxy URLs across restarts (port changes!)
  const persistableSrv =
    activeSrv && activeSrv.stream_url && !activeSrv.stream_url.includes('127.0.0.1') && !activeSrv.stream_url.includes('localhost')
      ? activeSrv
      : null;
  const payloadWithResume = {
    ...item,
    _lastServer: persistableSrv,
    _lastEpisode: state.playerCurrentEpisode || null,
    _lastTitle: state.playerTitle,
    _lastSubtitle: state.playerSubtitle,
  };
  const row: WatchProgressRow = {
    profile_id: state.activeProfileId,
    item_id: item.id,
    title: item.title,
    kind: item.kind,
    poster_url: item.poster_url || null,
    season: state.playerCurrentEpisode?.season || 0,
    episode: state.playerCurrentEpisode?.episode || 0,
    position_sec: st.position,
    duration_sec: st.duration,
    updated_at: Math.floor(nowMs / 1000),
    item_json: JSON.stringify(payloadWithResume),
  };
  await invoke('save_watch_progress', { row }).catch(() => {});
  loadWatchProgress();
}

function getNextEpisode(): SeriesEpisode | null {
  if (!state.playerCurrentEpisode || !state.playerEpisodeList.length) return null;
  const cur = state.playerCurrentEpisode;
  const idx = state.playerEpisodeList.findIndex(
    (e) => e.season === cur.season && e.episode === cur.episode
  );
  if (idx >= 0 && idx + 1 < state.playerEpisodeList.length) {
    return state.playerEpisodeList[idx + 1];
  }
  return null;
}

function updateAutoNextOverlay() {
  let box = document.getElementById('auto-next-box');
  const nextEp = getNextEpisode();
  if (!state.playerOpen || state.playerIsLive || !nextEp || state.autoNextCountdown <= 0 || state.autoNextCancelled) {
    if (box) box.remove();
    return;
  }
  if (!box) {
    box = document.createElement('div');
    box.id = 'auto-next-box';
    box.className = 'auto-next-card';
    document.getElementById('player-hud')?.appendChild(box);
  }
  box.innerHTML = `
    <div style="font-size:11px;font-weight:800;color:var(--accent);letter-spacing:0.6px;text-transform:uppercase;">Siguiente episodio en ${state.autoNextCountdown}s</div>
    <div style="font-size:14px;font-weight:800;margin:4px 0 10px;">T${nextEp.season}E${nextEp.episode} · ${esc(nextEp.title)}</div>
    <div style="display:flex;gap:8px;">
      <button class="btn-vesper-primary" id="an-play-now" style="height:32px;padding:0 14px;font-size:12px;">Ver ahora</button>
      <button class="vesper-pill" id="an-cancel" style="height:32px;padding:0 12px;font-size:12px;">Cancelar</button>
    </div>
  `;
  document.getElementById('an-play-now')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.autoNextCountdown = 0;
    box?.remove();
    if (state.playerSeries && nextEp) playEpisode(state.playerSeries, nextEp);
  });
  document.getElementById('an-cancel')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.autoNextCancelled = true;
    state.autoNextCountdown = 0;
    box?.remove();
  });
}

function updateNerdStatsOverlay() {
  let box = document.getElementById('nerd-stats-box');
  if (!state.showNerdStats || (!state.playerOpen && state.section !== 'live')) {
    // Remove every possible instance: stale overlays from a previous player must
    // not survive a section change or a toggle.
    document
      .querySelectorAll('#nerd-stats-box, .nerd-stats-card')
      .forEach((el) => el.remove());
    return;
  }
  if (!box) {
    box = document.createElement('div');
    box.id = 'nerd-stats-box';
    box.className = 'nerd-stats-card';
    document.body.appendChild(box);
  }
  document.querySelectorAll('.nerd-stats-card').forEach((el) => {
    if (el !== box) el.remove();
  });
  const s = state.nerdStats || {};
  const res = s.width && s.height ? `${s.width}×${s.height}` : '—';
  const fps = s.fps ? `${Number(s.fps).toFixed(1)} fps` : '—';
  const buf = s.cache_secs ? `+${Number(s.cache_secs).toFixed(1)}s (${((Number(s.cache_kb) || 0) / 1024).toFixed(1)} MB)` : '—';
  const teleStr = s.is_live
    ? s.live_cache_hit
      ? '0 ms (Pre-resuelto ⚡)'
      : s.live_resolve_ms != null
      ? `${s.live_resolve_ms} ms`
      : '—'
    : s.cache_hit
    ? '0 ms (Pre-resuelto ⚡)'
    : s.resolve_ms != null
    ? `${s.resolve_ms} ms`
    : '—';
  const firstFrame = s.first_frame_ms != null ? `${s.first_frame_ms} ms` : '—';
  const zap = state.liveZapMs != null ? `${state.liveZapMs} ms` : '—';
  const stages = [
    `cmd ${s.open_cmd_ms != null ? `${s.open_cmd_ms} ms` : '—'}`,
    `archivo ${s.file_loaded_ms != null ? `${s.file_loaded_ms} ms` : '—'}`,
    `audio ${s.first_audio_ms != null ? `${s.first_audio_ms} ms` : '—'}`,
    `video ${s.first_video_ms != null ? `${s.first_video_ms} ms` : '—'}`,
  ].join(' · ');
  const profLabel = s.buffer_profile === 'instant' ? 'Instantáneo' : s.buffer_profile === 'stable' ? 'Estable' : 'Equilibrado';
  box.innerHTML = `
    <div style="font-weight:800;color:var(--accent);margin-bottom:6px;display:flex;justify-content:space-between;">
      <span>ESTADÍSTICAS LIBMPV (I)</span>
      <span style="opacity:0.7;">${esc(s.speed ? `${Number(s.speed).toFixed(2)}x` : '1.00x')}</span>
    </div>
    <div><b>Resolución:</b> ${esc(res)} · <b>FPS:</b> ${esc(fps)}</div>
    <div><b>Video:</b> ${esc(s.video_codec || '—')} · <b>HWDec:</b> ${esc(s.hwdec || '—')}</div>
    <div><b>Audio:</b> ${esc(s.audio_codec || '—')}</div>
    <div><b>Buffer:</b> ${esc(buf)} · <b>Drops:</b> ${esc(String(s.dropped_frames ?? 0))}</div>
    <div><b>API / Inicio:</b> ${esc(teleStr)} · <b>Modo:</b> ${esc(profLabel)}</div>
    <div><b>Primer frame:</b> ${esc(firstFrame)} · <b>Zapping:</b> ${esc(zap)} · <b>Aperturas:</b> ${esc(String(s.open_count ?? 0))}</div>
    <div><b>Etapas:</b> ${esc(stages)}</div>
    ${state.liveRecoveryAttempts > 0 ? `<div><b>Recuperación:</b> intento ${state.liveRecoveryAttempts}/4</div>` : ''}
    <div><b>GPU:</b> ${esc(s.gpu_name || state.detectedGpu?.name || 'Auto')}</div>
  `;
}

async function closeFullscreenPlayer() {
  await saveCurrentWatchProgress(true);
  state.playerOpen = false;
  state.autoNextCountdown = 0;
  state.autoNextCancelled = false;
  document.getElementById('auto-next-box')?.remove();
  if (state.playerFullscreen) {
    state.playerFullscreen = false;
    await invoke('toggle_fullscreen').catch(() => {});
  }
  if (state.section !== 'live') {
    await invoke('mpv_stop').catch(() => {});
    invoke('set_now_playing_os', { title: '', subtitle: '', coverUrl: null, playing: false }).catch(() => {});
  }
  syncVideoPassthrough();
  renderAll();
  updateNerdStatsOverlay();
  if (state.section === 'live' && state.liveActiveChannel) {
    setTimeout(() => syncMpvRectNow(), 60);
  }
}

async function playMediaItem(item: MediaItem, resumeAtSec?: number) {
  addToHistory(item);
  if (item.kind === 'live') {
    state.section = 'live';
    state.detailItem = null;
    renderAll();
    await tuneLiveChannel(item);
    return;
  }
  state.playerCurrentItem = item;
  state.playerSeries = null;
  state.playerCurrentEpisode = null;
  state.autoNextCountdown = 0;
  state.autoNextCancelled = false;
  showToast(`Conectando ${item.title}...`);
  const t0 = performance.now();
  try {
    const servers = await invoke<StreamServer[]>('resolve_playable', { item });
    const lat = performance.now() - t0;
    if (servers[0]) {
      const srcKey = servers[0].label.split('·')[0].trim();
      invoke('record_server_outcome', { sourceKey: srcKey, success: true, latencyMs: lat }).catch(() => {});
    }
    // Check SQLite saved progress if resumeAtSec not passed
    let seekPos = resumeAtSec || 0;
    if (!seekPos) {
      const saved = await invoke<WatchProgressRow | null>('get_item_watch_progress', {
        profileId: state.activeProfileId,
        itemId: item.id,
      }).catch(() => null);
      if (saved && saved.position_sec > 20 && saved.duration_sec > 60 && saved.position_sec < saved.duration_sec - 45) {
        seekPos = saved.position_sec;
      }
    }
    await openFullscreenPlayer({
      title: item.title,
      subtitle: item.source_name,
      servers,
      isLive: false,
      startSec: seekPos > 20 ? seekPos : undefined,
    });
    if (seekPos > 20) {
      showToast(`Reanudando desde ${fmtTime(seekPos)}`);
    }
  } catch (e: any) {
    invoke('record_server_outcome', { sourceKey: item.source_name, success: false, latencyMs: 5000 }).catch(() => {});
    showToast(`${e}`);
  }
}

function resetHideControlsTimer() {
  state.controlsVisible = true;
  const hud = document.getElementById('player-hud');
  if (hud) hud.classList.remove('controls-hidden');
  if (hideControlsTimer) clearTimeout(hideControlsTimer);
  hideControlsTimer = window.setTimeout(() => {
    if (state.playerOpen && state.playerStatus?.playing && !state.modal) {
      state.controlsVisible = false;
      document.getElementById('player-hud')?.classList.add('controls-hidden');
    }
  }, 4000);
}

function attemptLiveRecovery(ch: MediaItem, reason: string) {
  if (state.liveRecoveryAttempts >= 4) {
    state.liveError = `No se pudo recuperar ${ch.title}. Probá de nuevo.`;
    state.liveRecoveryAttempts = 0;
    state.liveStallSince = 0;
    invoke('mpv_stop').catch(() => {});
    renderAll();
    return;
  }
  state.liveRecoveryAttempts++;
  state.liveLastRecoveryAt = performance.now();
  state.liveStallSince = 0;
  state.liveLastProgressAt = performance.now();
  state.liveLastPosition = 0;
  console.debug(`[live] recovery ${state.liveRecoveryAttempts}/4 (${reason}) ${ch.title}`);
  invoke('mpv_set_speed', { rate: 1.0 }).catch(() => {});
  showToast(`Reconectando ${ch.title} (${state.liveRecoveryAttempts}/4)...`);
  tuneLiveChannel(ch, undefined, true);
}

function startStatusPolling(intervalMs = 450) {
  if (statusTimer) clearInterval(statusTimer);
  statusTimer = window.setInterval(async () => {
    if (!state.playerOpen && !state.detailPreviewPlaying && state.section !== 'live') return;
    try {
      const st = await invoke<PlayerStatus>('mpv_status');
      state.playerStatus = st;
      if (
        state.section === 'live' &&
        state.liveActiveChannel &&
        state.liveTuneStartedAt > 0 &&
        state.liveZapMs == null &&
        state.livePlaybackSerial > 0 &&
        st.playback_serial === state.livePlaybackSerial &&
        st.active &&
        st.first_frame_ms != null &&
        st.position > 0.01
      ) {
        state.liveZapMs = Math.round(performance.now() - state.liveTuneStartedAt);
        state.liveLastProgressAt = performance.now();
        state.liveLastPosition = st.position;
        state.liveStallSince = 0;
        // The fast tune poll has done its job; return to the low-cost cadence.
        if (intervalMs < 450) startStatusPolling(450);
      }
      if (state.playerOpen) {
        updatePlayerHudLive(st);
        saveCurrentWatchProgress(false);
        // Auto-Next Episode ("Siguiente en 10s") when <= 15s left
        if (!state.playerIsLive && st.duration > 60 && st.position > 10 && !state.autoNextCancelled) {
          const rem = st.duration - st.position;
          const nextEp = getNextEpisode();
          if (nextEp && rem <= 15 && rem > 0) {
            if (state.autoNextCountdown <= 0) {
              state.autoNextCountdown = 10;
            } else {
              state.autoNextCountdown = Math.max(0, state.autoNextCountdown - 0.5);
            }
            const shown = Math.ceil(state.autoNextCountdown);
            if (shown <= 0 && state.playerSeries) {
              state.autoNextCountdown = 0;
              document.getElementById('auto-next-box')?.remove();
              playEpisode(state.playerSeries, nextEp);
            } else {
              updateAutoNextOverlay();
            }
          }
        }
      }
      if (state.showNerdStats) {
        invoke<Record<string, any>>('mpv_get_stats')
          .then((ns) => {
            state.nerdStats = ns;
            updateNerdStatsOverlay();
          })
          .catch(() => {});
      }
      // Live stability: detect real progress instead of counting poll ticks.
      // A mid-stream stall reports `stalled` (paused-for-cache/core-idle) even
      // when position is already far from zero, which the old `buffering` flag
      // could not express.
      const now = performance.now();
      // Startup watchdog: a reconnect can finish resolving/opening yet never
      // produce a frame. Without this, recovery would only run after a first
      // frame and a bad retry would leave the channel loading forever.
      if (
        state.section === 'live' &&
        state.liveActiveChannel &&
        !state.liveError &&
        !state.liveResolving &&
        state.liveZapMs == null &&
        state.livePlaybackSerial > 0 &&
        st.playback_serial === state.livePlaybackSerial &&
        st.active &&
        st.first_frame_ms == null &&
        now - state.liveTuneStartedAt > 12000 + Math.min(state.liveRecoveryAttempts, 3) * 4000
      ) {
        attemptLiveRecovery(state.liveActiveChannel, 'startup');
      }
      if (
        state.section === 'live' &&
        state.liveActiveChannel &&
        state.liveZapMs != null &&
        !state.liveError &&
        !state.liveResolving &&
        state.livePlaybackSerial > 0 &&
        st.playback_serial === state.livePlaybackSerial &&
        st.active &&
        !st.paused
      ) {
        const advanced = st.position > state.liveLastPosition + 0.05;
        if (advanced) {
          state.liveLastPosition = st.position;
          state.liveLastProgressAt = now;
          state.liveStallSince = 0;
          if (state.liveRecoveryAttempts > 0 && now - state.liveLastRecoveryAt > 10000) {
            state.liveRecoveryAttempts = 0;
          }
        } else {
          if (st.stalled && state.liveStallSince === 0) {
            state.liveStallSince = now;
          }
          const bufferingFor = state.liveStallSince > 0 ? now - state.liveStallSince : 0;
          const frozenFor = state.liveLastProgressAt > 0 ? now - state.liveLastProgressAt : 0;
          const threshold = 3000 + Math.min(state.liveRecoveryAttempts, 3) * 3000;
          if ((st.stalled && bufferingFor >= threshold) || frozenFor >= threshold + 3000) {
            attemptLiveRecovery(state.liveActiveChannel, st.stalled ? 'stall' : 'frozen');
          }
        }
      } else {
        state.liveStallSince = 0;
        if (st.active) {
          state.liveLastProgressAt = now;
          state.liveLastPosition = st.position;
        }
      }
    } catch {}
    if (state.playerDownloading) {
      try {
        const dp = await invoke<{ active: boolean; status: string; file_path?: string | null }>('get_download_progress');
        state.playerDownloadStatus = dp.status;
        const btn = document.getElementById('p-download');
        if (btn) btn.innerHTML = `${ico('download', 15)} ${esc(dp.active ? dp.status || 'Descargando...' : dp.status)}`;
        if (!dp.active) {
          state.playerDownloading = false;
          showToast(dp.file_path ? `Descargado en: ${dp.file_path}` : dp.status);
          if (state.playerOpen) renderPlayerHud();
        }
      } catch {}
    }
  }, intervalMs);
}

/* ─────────────────────────── DETAIL SCREEN + LIVE PREVIEW ─────────────────────────── */
async function openDetail(item: MediaItem) {
  if (item.kind === 'live') {
    state.section = 'live';
    state.detailItem = null;
    renderAll();
    await tuneLiveChannel(item);
    return;
  }
  await invoke('mpv_stop').catch(() => {});
  state.detailItem = item;
  state.detailMeta = null;
  state.detailEpisodes = [];
  state.detailSeason = 1;
  state.detailPreviewServers = [];
  state.detailPreviewPlaying = false;
  state.detailPreviewMuted = true;
  renderAll();
  // Fast Stream Engine: silently pre-resolve servers while the user reads the synopsis!
  if (item.kind !== 'live') {
    invoke('prefetch_vod_servers', { item }).catch(() => {});
  }

  // Fetch TMDB metadata (logo, cast, director, similar) + episodes + live preview stream in parallel!
  const metaPromise = invoke<DetailMeta>('get_detail_meta', {
    title: item.title,
    kind: item.kind,
    year: item.year || null,
    tmdbId: item.tmdb_id || null,
  }).catch(() => null);

  const epPromise =
    item.kind === 'series'
      ? invoke<SeriesEpisode[]>('get_series_episodes', {
          xtreamSeriesId: item.xtream_series_id || null,
          backendContentId: item.backend_content_id || null,
          title: item.title,
        }).catch(() => [])
      : Promise.resolve([]);

  const srvPromise =
    item.kind === 'movie'
      ? invoke<StreamServer[]>('resolve_playable', { item }).catch(() => [])
      : Promise.resolve([]);

  const [meta, eps, servers] = await Promise.all([metaPromise, epPromise, srvPromise]);
  if (state.detailItem?.id !== item.id) return;

  state.detailMeta = meta;
  state.detailEpisodes = eps;
  if (eps.length > 0) state.detailSeason = eps[0].season;
  state.detailPreviewServers = servers;
  renderDetailOverlay();

  // Start automatic muted 16:9 Live Preview in right column (just like Flutter DetailScreen!)
  if (servers.length > 0) {
    startDetailPreview(servers[0]);
  }
}

async function startDetailPreview(srv: StreamServer) {
  const hole = document.getElementById('detail-preview-hole');
  if (!hole || !state.detailItem || state.playerOpen) return;
  state.detailPreviewPlaying = true;
  state.detailPreviewMuted = true;
  syncVideoPassthrough();
  renderDetailOverlay();

  setTimeout(async () => {
    const h = document.getElementById('detail-preview-hole');
    if (!h || !state.detailPreviewPlaying || state.playerOpen) return;
    const r = getPhysicalRect(h);
    try {
      await invoke('mpv_open', {
        url: srv.stream_url,
        userAgent: srv.http_headers['User-Agent'] || null,
        referer: srv.http_headers['Referer'] || null,
        isLive: false,
        muted: true,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
      });
      startStatusPolling();
    } catch {}
  }, 80);
}

async function closeDetail() {
  state.detailItem = null;
  state.detailPreviewPlaying = false;
  await invoke('mpv_stop').catch(() => {});
  syncVideoPassthrough();
  renderAll();
}

async function togglePipMode() {
  try {
    const active = await invoke<boolean>('toggle_pip_mode');
    state.pipMode = active;
    document.body.classList.toggle('pip-mode', active);
    let pipOverlay = document.getElementById('pip-overlay-shell');
    if (active) {
      if (!pipOverlay) {
        pipOverlay = document.createElement('div');
        pipOverlay.id = 'pip-overlay-shell';
        pipOverlay.innerHTML = `
          <div class="pip-drag-surface" id="pip-drag-surface" title="Arrastra para mover · Doble clic para volver"></div>
          <div id="pip-floating-bar">
            <div class="pip-drag-title">${esc(state.playerOpen ? state.playerTitle : state.liveActiveChannel?.title || 'Super TV PiP')}</div>
            <div class="pip-actions">
              <button class="pip-btn" id="pip-pause" title="Play / Pausa">⏯</button>
              <button class="pip-btn" id="pip-restore" title="Volver a ventana normal">⤢</button>
            </div>
          </div>
          <div class="pip-edge pip-n" data-pip-dir="n"></div>
          <div class="pip-edge pip-s" data-pip-dir="s"></div>
          <div class="pip-edge pip-e" data-pip-dir="e"></div>
          <div class="pip-edge pip-w" data-pip-dir="w"></div>
          <div class="pip-edge pip-nw" data-pip-dir="nw"></div>
          <div class="pip-edge pip-ne" data-pip-dir="ne"></div>
          <div class="pip-edge pip-sw" data-pip-dir="sw"></div>
          <div class="pip-edge pip-se" data-pip-dir="se" title="Arrastra para achicar o agrandar"></div>
        `;
        document.body.appendChild(pipOverlay);
        const startDrag = (e: MouseEvent) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest('button, [data-pip-dir]')) return;
          e.preventDefault();
          invoke('pip_start_drag').catch(() => {});
        };
        document.getElementById('pip-drag-surface')?.addEventListener('mousedown', startDrag);
        document.getElementById('pip-floating-bar')?.addEventListener('mousedown', startDrag);
        document.getElementById('pip-drag-surface')?.addEventListener('dblclick', () => {
          togglePipMode();
        });
        pipOverlay.querySelectorAll<HTMLElement>('[data-pip-dir]').forEach((edge) => {
          edge.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            invoke('pip_start_resize', { dir: edge.dataset.pipDir || 'se' }).catch(() => {});
          });
        });
        document.getElementById('pip-pause')?.addEventListener('click', (e) => {
          e.stopPropagation();
          invoke('mpv_toggle_pause').catch(() => {});
        });
        document.getElementById('pip-restore')?.addEventListener('click', (e) => {
          e.stopPropagation();
          togglePipMode();
        });
      }
    } else if (pipOverlay) {
      pipOverlay.remove();
    }
    setTimeout(() => {
      syncMpvRectNow();
      renderAll();
    }, 90);
    setTimeout(() => syncMpvRectNow(), 240);
  } catch (e: any) {
    showToast(`PiP: ${e}`);
  }
}

async function refreshLiveEpg() {
  if (!state.liveChannels.length) return;
  try {
    const titles = state.liveChannels.slice(0, 250).map((c) => c.title);
    const data = await invoke<Record<string, EpgNowNext>>('get_epg_now_next', { titles });
    if (data && Object.keys(data).length > 0) {
      state.liveEpg = { ...state.liveEpg, ...data };
      if (state.section === 'live' && !state.liveShowCats && !state.playerOpen) {
        const stage = document.getElementById('stage');
        if (stage) renderLiveTvStage(stage);
      }
    }
  } catch {}
}

/* ─────────────────────────── LIVE TV LOGIC ─────────────────────────── */
async function loadLiveCategory(catId: string) {
  state.liveCatId = catId;
  state.liveGroupFilter = '';
  state.liveShowCats = false;
  renderAll();
  try {
    const [channels, groups] = await invoke<[MediaItem[], string[]]>('get_live_channels', {
      categoryId: catId,
      groupFilter: null,
      query: state.liveSearch || null,
    });
    state.liveChannels = channels;
    state.liveGroups = groups;
    renderAll();
    refreshLiveEpg();
    if (channels.length > 0) {
      // Warm the first channel and the next two neighbors before the first zap.
      const warm = invoke<StreamServer | null>('prefetch_live_channels', {
        channels: channels.slice(0, 3),
      }).catch(() => null);
      if (!state.liveActiveChannel) {
        await tuneLiveChannel(channels[0], warm);
      }
    }
  } catch (e: any) {
    showToast(`Error cargando canales: ${e}`);
  }
}

async function tuneLiveChannel(
  ch: MediaItem,
  preResolved?: Promise<StreamServer | null> | StreamServer | null,
  recovering = false,
) {
  const token = ++state.liveTuneToken;
  const previousChannel = state.liveActiveChannel;
  const isRetry = previousChannel?.id === ch.id;
  // A live->live zap can replace the file in place. Keeping the old frame on
  // screen until mpv swaps avoids the black gap caused by stop + fixed delay.
  const isLiveSwitch = state.section === 'live' && previousChannel != null && previousChannel.id !== ch.id;
  state.liveTuneStartedAt = performance.now();
  state.liveZapMs = null;
  state.livePlaybackSerial = 0;
  state.liveActiveChannel = ch;
  state.liveError = null;
  state.liveResolving = true;
  state.liveStallSince = 0;
  state.liveLastProgressAt = performance.now();
  state.liveLastPosition = 0;
  if (!recovering) {
    state.liveRecoveryAttempts = 0;
    state.liveLastRecoveryAt = 0;
  }
  renderAll();
  if (!isLiveSwitch) {
    await invoke('mpv_stop').catch(() => {});
    if (token !== state.liveTuneToken) return;
  }
  try {
    const srv = preResolved
      ? (await preResolved) ||
        (await invoke<StreamServer>('resolve_live_channel', {
          channel: ch,
          isRetry,
        }))
      : await invoke<StreamServer>('resolve_live_channel', {
          channel: ch,
          isRetry,
        });
    if (token !== state.liveTuneToken) return;
    state.liveResolving = false;
    renderAll();
    syncVideoPassthrough();
    // Update Windows SMTC Now Playing card
    const epg = state.liveEpg[ch.title];
    invoke('set_now_playing_os', {
      title: ch.title,
      subtitle: epg ? `${epg.now_start} · ${epg.now_title}` : ch.group || 'TV en vivo',
      coverUrl: ch.poster_url || null,
      playing: true,
    }).catch(() => {});
    // Zero-Latency Zapping: pre-resolve next & previous channel silently in background
    const list = getFilteredLiveChannels();
    const curIdx = list.findIndex((c) => c.id === ch.id);
    if (curIdx >= 0 && list.length > 1) {
      const neighbors = [
        list[(curIdx + 1) % list.length],
        list[(curIdx - 1 + list.length) % list.length],
      ].filter(Boolean);
      invoke('prefetch_live_channels', { channels: neighbors }).catch(() => {});
    }
    if (token !== state.liveTuneToken || state.section !== 'live') return;
    const hole = document.getElementById('live-video-hole');
    const r = getPhysicalRect(state.pipMode ? null : hole);
    const serial = await invoke<number>('mpv_open', {
      url: srv.stream_url,
      userAgent: srv.http_headers['User-Agent'] || null,
      referer: srv.http_headers['Referer'] || null,
      isLive: true,
      muted: false,
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
    });
    if (token !== state.liveTuneToken) return;
    state.livePlaybackSerial = serial;
    // Faster status sampling only while zapping; the first frame restores 450 ms.
    startStatusPolling(80);
    window.setTimeout(() => {
      if (state.liveTuneToken === token && state.liveZapMs == null) startStatusPolling(450);
    }, 15000);
  } catch (e: any) {
    if (token !== state.liveTuneToken) return;
    await invoke('mpv_stop').catch(() => {});
    state.livePlaybackSerial = 0;
    state.liveResolving = false;
    state.liveError = `${e}`;
    renderAll();
  }
}

function getFilteredLiveChannels(): MediaItem[] {
  let list = state.liveChannels;
  if (state.liveHideDead && state.liveDeadIds.size > 0) {
    list = list.filter((c) => !state.liveDeadIds.has(c.id) || c.id === state.liveActiveChannel?.id);
  }
  if (state.liveOnlyFavs) {
    list = list.filter((c) => state.liveFavorites.has(c.id));
  }
  if (state.liveGroupFilter) {
    list = list.filter((c) => (c.group || '').startsWith(state.liveGroupFilter));
  }
  const q = state.liveSearch.trim().toLowerCase();
  if (q) {
    list = list.filter((c) => c.title.toLowerCase().includes(q));
  }
  return list;
}

async function runLiveChannelScan() {
  if (state.liveScanning) {
    state.liveScanning = false;
    state.liveScanBanner = 'Escaneo detenido.';
    renderAll();
    return;
  }
  const visible = getFilteredLiveChannels();
  // Match Flutter live_tv_screen.dart:1086 exactly: probe all channels with a direct HTTP URL
  // (excluding local proxy 127.0.0.1 and the currently playing channel so it never interrupts!)
  const directTargets = visible.filter((c) => {
    const u = (c.stream_url || '').trim();
    return (
      u.startsWith('http') &&
      !u.includes('127.0.0.1') &&
      !u.includes('localhost') &&
      c.id !== state.liveActiveChannel?.id
    );
  });

  if (directTargets.length === 0) {
    state.liveScanBanner =
      'Estos canales se resuelven en vivo con el motor Magis/TvPlus y se verifican al abrirlos (para no cortar el canal actual).';
    showToast(state.liveScanBanner);
    renderStage();
    return;
  }

  state.liveScanning = true;
  state.liveScanDone = 0;
  state.liveScanTotal = directTargets.length;
  state.liveScanAlive = 0;
  state.liveScanDead = 0;
  state.liveScanBanner = `Verificando 0/${directTargets.length}...`;
  renderStage();

  const batchSize = 14;
  for (let i = 0; i < directTargets.length && state.liveScanning; i += batchSize) {
    const batch = directTargets.slice(i, i + batchSize);
    const pairs = batch.map((c) => [c.id, c.stream_url || '']);
    try {
      const results = await invoke<{ id: string; alive: boolean }[]>('probe_live_channels', { channels: pairs });
      for (const r of results) {
        state.liveScanDone++;
        if (r.alive) {
          state.liveScanAlive++;
          state.liveAliveIds.add(r.id);
          state.liveDeadIds.delete(r.id);
        } else {
          state.liveScanDead++;
          state.liveAliveIds.delete(r.id);
          state.liveDeadIds.add(r.id);
        }
      }
      state.liveScanBanner = `Verificando ${state.liveScanDone}/${state.liveScanTotal} · ${state.liveScanAlive} activos · ${state.liveScanDead} caídos`;
      localStorage.setItem('supertv_live_dead', JSON.stringify([...state.liveDeadIds]));
      if (state.section === 'live') renderStage();
    } catch {
      break;
    }
  }
  state.liveScanning = false;
  state.liveScanBanner = `Listo: ${state.liveScanAlive} activos · ${state.liveScanDead} caídos`;
  showToast(state.liveScanBanner);
  if (state.section === 'live') renderStage();
}

async function refreshStremioAddons() {
  const rows: CatalogRow[] = [];
  for (const url of state.stremioAddons.slice(0, 6)) {
    try {
      const r = await invoke<CatalogRow[]>('load_stremio_addon', { manifestUrl: url });
      rows.push(...r);
    } catch {}
  }
  state.stremioRows = rows;
  if (state.section === 'home') renderStage();
}

async function openPersonModal(personId: number) {
  if (!personId) return;
  showToast('Cargando filmografía...');
  try {
    const det = await invoke<typeof state.personDetail>('get_person_detail', { personId });
    if (!det) {
      showToast('No se encontró información de esta persona.');
      return;
    }
    state.personDetail = det;
    state.modal = 'person';
    renderModal();
  } catch (e: any) {
    showToast(`${e}`);
  }
}

/* ─────────────────────────── CATALOG LOADING ─────────────────────────── */
async function refreshCatalogView() {
  try {
    const snap = await invoke<CatalogSnapshot>('get_catalog_view', {
      section: state.section === 'history' || state.section === 'live' ? 'home' : state.section,
      sourceFilter: state.sourceFilter,
      serviceFilter: state.serviceFilter,
      maxRows: 16,
    });
    state.snapshot = snap;
    state.heroIndex = 0;
    renderAll();
  } catch (e: any) {
    showToast(`Error cargando vista: ${e}`);
  }
}

async function bootApp() {
  applyTheme(state.themeId);
  startAtmosphere();
  window.setInterval(() => {
    const clk = document.getElementById('live-clock');
    if (clk) clk.textContent = formatLiveClock();
  }, 15000);

  // 0) Detect real GPU via Windows DXGI/GDI, load SQLite Watch Progress, apply FastStream buffer profile, check GitHub Updates, start Joystick & wire SMTC
  loadWatchProgress();
  startGamepadLoop();
  invoke('mpv_set_buffer_profile', { profile: state.bufferProfile }).catch(() => {});
  // Silent background check against GitHub Releases (Jeremy200045/XuperTV-webOS-Desktop)
  invoke<{
    current_version: string;
    latest_version: string;
    has_update: boolean;
    notes: string;
    download_url?: string | null;
    release_page_url: string;
  }>('check_app_update')
    .then((u) => {
      if (u && u.has_update) {
        showUpdateBanner(u);
      }
    })
    .catch(() => {});
  invoke<DetectedGpuInfo>('get_detected_gpu')
    .then((gpu) => {
      state.detectedGpu = gpu;
      if (state.gpuMode === 'auto' && gpu?.recommended_mode) {
        invoke('mpv_set_gpu', { mode: gpu.recommended_mode }).catch(() => {});
      }
    })
    .catch(() => {});

  if (typeof tauriListen === 'function') {
    tauriListen('epg-ready', () => {
      if (state.section === 'live' && state.liveChannels.length > 0) {
        refreshLiveEpg();
      }
    }).catch(() => {});
    tauriListen('media-control', (ev) => {
      const action = String(ev.payload || '');
      if (action === 'toggle' || action === 'play' || action === 'pause') {
        invoke('mpv_toggle_pause').catch(() => {});
      } else if (action === 'next' && state.section === 'live') {
        document.getElementById('live-next')?.click();
      } else if (action === 'prev' && state.section === 'live') {
        document.getElementById('live-prev')?.click();
      } else if (action === 'stop') {
        invoke('mpv_stop').catch(() => {});
      }
    }).catch(() => {});
  }

  window.setInterval(() => {
    if (state.section === 'live' && state.liveChannels.length > 0) {
      refreshLiveEpg();
    }
  }, 60000);

  // 1) Instant disk cache load (< 200ms, ZERO "Cargando catálogo..." wait!)
  let usedCache = false;
  try {
    const cached = await invoke<CatalogSnapshot | null>('load_cached_catalog');
    if (cached && (cached.rows.length > 0 || cached.live_categories.length > 0)) {
      state.snapshot = cached;
      state.loading = false;
      if (cached.live_categories.length > 0) {
        state.liveCatId = cached.live_categories[0].id;
      }
      usedCache = true;
      renderAll();
      startHeroRotation();
      if (state.stremioAddons.length > 0) refreshStremioAddons();
    }
  } catch {}

  if (!usedCache) {
    renderAll();
  }

  // 2) Fresh network + Magis load (silent in background when cache is already on screen!)
  try {
    const snap = await invoke<CatalogSnapshot>('load_all_catalogs');
    const prevCatId = state.liveCatId;
    state.snapshot = snap;
    state.loading = false;
    if (!prevCatId && snap.live_categories.length > 0) {
      state.liveCatId = snap.live_categories[0].id;
    }
    if (!usedCache) {
      renderAll();
      startHeroRotation();
      if (state.stremioAddons.length > 0) refreshStremioAddons();
    } else if (!state.playerOpen && !state.detailItem && state.section !== 'live') {
      renderAll();
    } else if (state.section === 'live' && state.liveShowCats) {
      // Gently refresh only the category list without touching the playing video!
      const stage = document.getElementById('stage');
      if (stage) renderLiveTvStage(stage);
    }
  } catch (e: any) {
    state.loading = false;
    if (!usedCache) {
      showToast(`Error iniciando catálogos: ${e}`);
      renderAll();
    }
  }
}

function startHeroRotation() {
  if (heroTimer) clearInterval(heroTimer);
  heroTimer = window.setInterval(() => {
    if (state.playerOpen || state.detailItem || state.section === 'live') return;
    const len = state.snapshot?.hero.length || 0;
    if (len > 1) {
      state.heroIndex = (state.heroIndex + 1) % len;
      renderStage();
    }
  }, 9000);
}

/* ─────────────────────────── ATMOSPHERE PARTICLES ─────────────────────────── */
function startAtmosphere() {
  const canvas = document.getElementById('atmosphere-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resize();
  window.addEventListener('resize', resize);

  let phase = 0;
  const draw = () => {
    if (state.playerOpen) {
      requestAnimationFrame(draw);
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const mode = state.atmosphere;
    if (mode === 'snow' || mode === 'rain' || mode === 'embers') {
      phase = (phase + 0.0018) % 1;
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FFB36B';
      for (let i = 0; i < 44; i++) {
        const seed = i * 37.17 + 11.3;
        const x = (((Math.sin(seed) * 0.5 + 0.5) * canvas.width + Math.sin(phase * Math.PI * 2 + seed) * 26) + canvas.width) % canvas.width;
        const speed = 0.16 + (i % 5) * 0.055;
        const y = (((Math.cos(seed * 1.7) * 0.5 + 0.5 + phase * speed) % 1) * canvas.height);
        if (mode === 'snow') {
          ctx.fillStyle = `rgba(255,255,255,${0.16 + (i % 3) * 0.06})`;
          ctx.beginPath();
          ctx.arc(x, y, 1.2 + (i % 3) * 0.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (mode === 'rain') {
          ctx.strokeStyle = 'rgba(156, 200, 255, 0.35)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - 2, y + 12);
          ctx.stroke();
        } else {
          ctx.fillStyle = accent;
          ctx.globalAlpha = 0.12 + (i % 4) * 0.03;
          ctx.beginPath();
          ctx.arc(x, y, 1.3 + (i % 4) * 0.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

/* ─────────────────────────── RENDERERS ─────────────────────────── */
function renderAll() {
  syncVideoPassthrough();
  renderTopBar();
  renderStage();
  renderDock();
  renderDetailOverlay();
  renderPlayerHud();
  renderModal();
  if (state.section === 'live' && !state.detailItem && !state.playerOpen) {
    setTimeout(() => syncMpvRectNow(), 40);
  }
}

function renderTopBar() {
  const el = document.getElementById('vesper-topbar');
  if (!el) return;
  const profile = getActiveProfile();
  const grad = PROFILE_COLORS[profile.colorIndex % PROFILE_COLORS.length];
  const secLabel = DOCK_ITEMS.find((d) => d.id === state.section)?.label.toUpperCase() || 'INICIO';
  const srcLabel =
    state.sourceFilter === 'starlatino'
      ? 'STARLATINO'
      : state.sourceFilter === 'lamovie'
      ? 'SERVIDOR LAMOVIE'
      : state.sourceFilter === 'magis'
      ? 'MAGIS TV'
      : state.sourceFilter === 'tmdb'
      ? 'TMDB'
      : 'TODO EL CATÁLOGO';

  const activeSvc = state.serviceFilter !== 'all' ? SERVICE_SLOTS.find((s) => s.id === state.serviceFilter) : null;
  const svcBadge = activeSvc ? ` · <span style="color:${activeSvc.color};font-weight:900;">${esc(activeSvc.label.toUpperCase())}</span>` : '';

  el.innerHTML = `
    <div class="topbar-brand">
      <div class="brand-row">
        <span class="brand-dot"></span>
        <span class="brand-word">SUPER TV</span>
        ${activeSvc ? `<span class="vesper-pill active" style="height:22px;padding:0 9px;font-size:10.5px;border-color:${activeSvc.color};color:${activeSvc.color};">${esc(activeSvc.label)}</span>` : ''}
        <span class="brand-clock" id="live-clock">${formatLiveClock()}</span>
      </div>
      <div class="brand-eyebrow">${secLabel} · ${srcLabel}${svcBadge}</div>
    </div>
    <div class="topbar-actions">
      <button class="vesper-pill" id="btn-hub">
        <span class="pill-icon">${ico('hub', 14)}</span> Servicios
      </button>
      <button class="vesper-pill" id="btn-source-picker">
        <span class="pill-icon">${ico('server', 14)}</span> ${srcLabel} ${ico('chev_down', 13)}
      </button>
      <button class="vesper-circle-btn" id="btn-search" title="Buscar (Ctrl+K)">
        ${ico('search', 16)}
      </button>
      <button class="vesper-circle-btn" id="btn-settings" title="Configuración Vesper">
        ${ico('tune', 16)}
      </button>
      <button class="avatar-circle" id="btn-profile" title="Perfil: ${esc(profile.name)}" style="background:linear-gradient(135deg,${grad[0]},${grad[1]})">
        ${profile.avatar}
      </button>
    </div>
  `;

  document.getElementById('btn-hub')?.addEventListener('click', () => {
    state.modal = 'services_hub';
    loadServiceHubPreview(state.serviceHubIdx);
    renderModal();
  });
  document.getElementById('btn-source-picker')?.addEventListener('click', () => {
    state.modal = 'source_picker';
    renderModal();
  });
  document.getElementById('btn-search')?.addEventListener('click', async () => {
    state.modal = 'search';
    if (state.popularItems.length === 0) {
      state.popularItems = await invoke<MediaItem[]>('get_popular_items').catch(() => []);
    }
    renderModal();
    setTimeout(() => document.getElementById('global-search-input')?.focus(), 40);
  });
  document.getElementById('btn-settings')?.addEventListener('click', () => {
    state.modal = 'settings';
    renderModal();
  });
  document.getElementById('btn-profile')?.addEventListener('click', () => {
    state.modal = 'profiles';
    renderModal();
  });
}

function renderStage() {
  const stage = document.getElementById('stage');
  if (!stage) return;

  if (state.loading) {
    stage.innerHTML = `
      <div style="height:100%;display:flex;align-items:center;justify-content:center;">
        <div class="vesper-glass" style="padding:28px 40px;border-radius:24px;text-align:center;">
          <div class="spinner"></div>
          <div style="font-size:18px;font-weight:800;margin-bottom:6px;">Cargando tu catálogo...</div>
          <div style="font-size:13px;color:var(--muted);">Conectando StarLatino, Magis TV, TMDB y TV en vivo con motor Rust nativo.</div>
        </div>
      </div>`;
    return;
  }

  if (state.section === 'live') {
    renderLiveTvStage(stage);
    return;
  }

  if (state.section === 'history') {
    const items = state.history;
    stage.innerHTML = `
      <div style="padding:24px 44px;">
        <div style="font-size:10px;font-weight:800;letter-spacing:2px;color:var(--accent);margin-bottom:6px;">CONTINUAR VIENDO</div>
        <div style="font-size:32px;font-weight:800;margin-bottom:20px;">Historial y Mi Lista</div>
        ${renderRailHtml('Visto recientemente', items)}
        ${renderRailHtml('Mi Lista', state.watchlist)}
      </div>`;
    bindRailClicks(stage, [...items, ...state.watchlist]);
    return;
  }

  const snap = state.snapshot;
  if (!snap) return;

  const heroItem = snap.hero[state.heroIndex] || snap.hero[0];
  const bgEl = document.getElementById('global-backdrop');
  if (bgEl) {
    const bgImg = state.customWallpaper || heroItem?.backdrop_url || '';
    if (bgImg) bgEl.style.backgroundImage = `url('${bgImg}')`;
  }
  if (heroItem && heroItem.tmdb_id && !state.heroLogos.has(heroItem.id)) {
    state.heroLogos.set(heroItem.id, '');
    invoke<string | null>('get_hero_logo', { tmdbId: heroItem.tmdb_id, kind: heroItem.kind })
      .then((u) => {
        if (u) {
          state.heroLogos.set(heroItem.id, u);
          if (state.section === 'home' && !state.detailItem && !state.playerOpen) renderStage();
        }
      })
      .catch(() => {});
  }

  let html = '';

  // 1. VesperHero
  if (heroItem) {
    const kind = heroItem.kind === 'series' ? 'SERIE' : 'PELÍCULA';
    const inList = isInWatchlist(heroItem.id);
    const heroLogo = state.heroLogos.get(heroItem.id) || '';
    html += `
      <section class="vesper-hero">
        <div class="hero-bg" style="background-image:url('${esc(cachedImg(heroItem.backdrop_url || heroItem.poster_url || '', 800))}')"></div>
        <div class="hero-scrim-h"></div>
        <div class="hero-scrim-v"></div>
        <div class="hero-content">
          <div class="hero-chip-row">
            <span class="hero-service-chip">◈ ${esc(heroItem.source_name)}</span>
            <span class="hero-on-supertv">EN SUPER TV</span>
          </div>
          <div class="hero-eyebrow">${kind} · DESTACADO</div>
          ${heroLogo ? `<img src="${esc(cachedImg(heroLogo, 440))}" alt="${esc(heroItem.title)}" decoding="async" style="max-width:440px;max-height:112px;object-fit:contain;margin-bottom:12px;display:block;">` : `<h1 class="hero-title">${esc(heroItem.title)}</h1>`}
          <div class="hero-meta">
            ${heroItem.year ? `<span>${esc(heroItem.year)}</span>` : ''}
            ${heroItem.rating ? `<span class="hero-rating"><span>★</span> ${esc(heroItem.rating)}</span>` : ''}
            ${heroItem.group ? `<span>${esc(heroItem.group)}</span>` : ''}
          </div>
          ${heroItem.description ? `<p class="hero-desc">${esc(heroItem.description)}</p>` : ''}
          <div class="hero-actions">
            <button class="btn-vesper-primary" id="hero-play">${ico('play', 16)} Reproducir</button>
            <button class="btn-vesper-outline" id="hero-info">${ico('info', 16)} Más información</button>
            <button class="btn-vesper-outline ${inList ? 'active' : ''}" id="hero-watchlist">${ico(inList ? 'bookmark_fill' : 'bookmark', 15)} ${inList ? 'En Mi Lista' : 'Mi Lista'}</button>
          </div>
        </div>
        <div class="hero-dots">
          ${snap.hero
            .map((_, i) => `<div class="hero-dot ${i === state.heroIndex ? 'active' : ''}" data-hero-idx="${i}"></div>`)
            .join('')}
        </div>
      </section>
    `;
  }

  // 2.5 "Seguir viendo" (SQLite per-profile exact resume row!)
  if (state.section === 'home' && state.watchProgress.length > 0) {
    html += `
      <section class="catalog-row" style="margin-top:10px;">
        <div class="row-header"><h2 class="row-title">Seguir viendo</h2></div>
        <div class="rail-scroller">
          ${state.watchProgress
            .map((wp) => {
              const pct = wp.duration_sec > 0 ? Math.min(100, Math.round((wp.position_sec / wp.duration_sec) * 100)) : 0;
              const epBadge = wp.season > 0 && wp.episode > 0 ? `T${wp.season}E${wp.episode} · ` : '';
              return `
                <div class="vesper-card" data-resume-id="${esc(wp.item_id)}">
                  <div class="card-poster-box">
                    ${wp.poster_url ? `<img src="${esc(cachedImg(wp.poster_url))}" alt="${esc(wp.title)}" loading="lazy" onerror="this.style.display='none'">` : `<div style="height:100%;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,0.22);">${ico('movie', 32)}</div>`}
                    <span class="card-kind-pill" style="background:rgba(229,9,20,0.88);">${epBadge}${fmtTime(wp.position_sec)}</span>
                    <div class="resume-bar-wrap"><div class="resume-bar-fill" style="width:${pct}%;"></div></div>
                  </div>
                  <div class="card-title">${esc(wp.title)}</div>
                  <div class="card-sub">Continuar en ${fmtTime(wp.position_sec)}</div>
                </div>`;
            })
            .join('')}
        </div>
      </section>`;
  }

  // 2. VesperServiceRail (exact frosted glass brand cards)
  html += `
    <div class="service-rail-wrap">
      <div class="service-rail">
        ${SERVICE_SLOTS.map(
          (s) => `
          <button class="service-card ${s.id === 'all' ? 'is-all' : ''} ${state.serviceFilter === s.id ? 'active' : ''}" data-service="${s.id}" title="${esc(s.label)}">
            ${
              s.logo
                ? `<img src="${s.logo}" alt="${esc(s.label)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='inline'"><span class="brand-fallback" style="display:none;color:${s.color}">${esc(s.label)}</span>`
                : `<span class="brand-fallback" style="color:${s.color}">⊞ Todo</span>`
            }
          </button>`
        ).join('')}
      </div>
      <button class="vesper-circle-btn" id="btn-open-hub-rail" title="Configurar servicios">${ico('tune', 15)}</button>
    </div>
  `;

  if (state.serviceFilter !== 'all') {
    const svc = SERVICE_SLOTS.find((s) => s.id === state.serviceFilter);
    if (svc) {
      html += `
        <div class="active-platform-banner" style="margin:12px 32px 6px;padding:12px 18px;border-radius:14px;background:rgba(255,255,255,0.05);border:1px solid ${svc.color}55;display:flex;align-items:center;justify-content:space-between;gap:14px;">
          <div style="display:flex;align-items:center;gap:14px;">
            ${svc.logo ? `<img src="${svc.logo}" alt="${esc(svc.label)}" style="height:26px;object-fit:contain;">` : `<span style="font-size:18px;font-weight:900;color:${svc.color};">${esc(svc.label)}</span>`}
            <div>
              <div style="font-size:15px;font-weight:800;">Catálogo de ${esc(svc.label)}</div>
              <div style="font-size:11.5px;color:var(--muted);">Mostrando películas y series disponibles en ${esc(svc.label)}</div>
            </div>
          </div>
          <button class="vesper-pill" id="btn-clear-service" style="height:32px;font-size:12px;">← Ver todas las plataformas</button>
        </div>`;
    }
  }

  // 3. Continue Watching rail (if history exists)
  if (state.section === 'home' && state.history.length > 0) {
    html += renderRailHtml('Continuar viendo · Principal', state.history.slice(0, 16));
  }

  // 4. Stremio Custom Addon Shelves (Vesper v1.5) + All Catalog Rails
  const allItems: MediaItem[] = [...state.history];
  if (state.section === 'home' && state.stremioRows.length > 0) {
    for (const srow of state.stremioRows) {
      html += renderRailHtml(srow.title, srow.items);
      allItems.push(...srow.items);
    }
  }
  for (const row of snap.rows) {
    html += renderRailHtml(row.title, row.items);
    allItems.push(...row.items);
  }

  stage.innerHTML = html;

  // Bind "Seguir viendo" SQLite resume cards (instant direct open OR fresh episode/movie resolve with native libmpv startSec!)
  stage.querySelectorAll<HTMLElement>('[data-resume-id]').forEach((card) => {
    card.addEventListener('click', async () => {
      const id = card.dataset.resumeId || '';
      const wp = state.watchProgress.find((w) => w.item_id === id);
      if (!wp) return;
      try {
        const parsed = JSON.parse(wp.item_json) as MediaItem & {
          _lastServer?: StreamServer | null;
          _lastEpisode?: SeriesEpisode | null;
          _lastTitle?: string;
          _lastSubtitle?: string;
        };
        const srvUrl = parsed._lastServer?.stream_url || '';
        const isLiveDirect =
          srvUrl.startsWith('http') && !srvUrl.includes('127.0.0.1') && !srvUrl.includes('localhost');
        if (isLiveDirect && parsed._lastServer) {
          state.playerCurrentItem = parsed;
          state.playerCurrentEpisode = parsed._lastEpisode || null;
          state.autoNextCountdown = 0;
          state.autoNextCancelled = false;
          showToast(`Reanudando ${wp.title} en ${fmtTime(wp.position_sec)}...`);
          await openFullscreenPlayer({
            title: parsed._lastTitle || wp.title,
            subtitle: parsed._lastSubtitle || parsed.source_name,
            servers: [parsed._lastServer],
            isLive: false,
            startSec: wp.position_sec,
          });
          return;
        }
        // If it's a series episode whose previous URL was ephemeral localhost, re-resolve the exact episode!
        if (parsed._lastEpisode) {
          await playEpisode(parsed, parsed._lastEpisode, wp.position_sec);
          return;
        }
        // If it's a series without _lastEpisode saved (legacy row), open its detail so user picks the episode
        if (parsed.kind === 'series') {
          openDetail(parsed);
          return;
        }
        playMediaItem(parsed, wp.position_sec);
      } catch {}
    });
  });

  // Bind Hero actions
  if (heroItem) {
    document.getElementById('hero-play')?.addEventListener('click', () => playMediaItem(heroItem));
    document.getElementById('hero-info')?.addEventListener('click', () => openDetail(heroItem));
    document.getElementById('hero-watchlist')?.addEventListener('click', () => toggleWatchlist(heroItem));
  }
  stage.querySelectorAll<HTMLElement>('[data-hero-idx]').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.heroIndex = Number(dot.dataset.heroIdx || 0);
      renderStage();
    });
  });

  // Bind Service Rail
  stage.querySelectorAll<HTMLElement>('[data-service]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.serviceFilter = btn.dataset.service || 'all';
      refreshCatalogView();
    });
  });
  document.getElementById('btn-clear-service')?.addEventListener('click', () => {
    state.serviceFilter = 'all';
    refreshCatalogView();
  });
  document.getElementById('btn-open-hub-rail')?.addEventListener('click', () => {
    state.modal = 'services_hub';
    loadServiceHubPreview(state.serviceHubIdx);
    renderModal();
  });

  bindRailClicks(stage, allItems);
}

function renderRailHtml(title: string, items: MediaItem[]): string {
  if (!items.length) return '';
  return `
    <section class="vesper-rail">
      <div class="rail-header">
        <div class="rail-title">${esc(title)}</div>
        <div class="rail-see-more">${items.length} títulos</div>
      </div>
      <div class="rail-scroller">
        ${items
          .map(
            (it) => `
          <div class="vesper-card" data-item-id="${esc(it.id)}">
            <div class="card-poster-box" data-p-title="${esc(it.title)}" data-p-year="${esc(it.year || '')}" data-p-kind="${esc(it.kind)}">
              ${it.poster_url ? `<img class="poster-img-auto" src="${esc(cachedImg(it.poster_url, 260))}" alt="${esc(it.title)}" loading="lazy" decoding="async">` : `<div class="poster-fallback-box">${ico('movie', 26)}<span>${esc(it.title)}</span></div>`}
              <span class="card-kind-pill ${it.kind === 'live' ? 'live' : ''}">${it.kind === 'series' ? 'SERIE' : it.kind === 'live' ? 'EN VIVO' : 'PELÍCULA'}</span>
              ${it.rating ? `<span class="card-rating-pill">★ ${esc(it.rating)}</span>` : ''}
            </div>
            <div class="card-title">${esc(it.title)}</div>
            <div class="card-sub">${it.kind === 'series' ? 'Serie' : it.kind === 'live' ? 'En vivo' : 'Película'}${it.year ? ` · ${esc(it.year)}` : ''}</div>
          </div>`
          )
          .join('')}
      </div>
    </section>
  `;
}

const posterRecoveryCache = new Map<string, string | null>();
let posterRecoveryInFlight = 0;

async function triggerPosterRecovery(box: HTMLElement) {
  if (box.dataset.pRecovered === '1') return;
  box.dataset.pRecovered = '1';
  const title = box.dataset.pTitle || '';
  const year = box.dataset.pYear || null;
  const kind = box.dataset.pKind || 'movie';
  if (!title) return;
  const key = `${title.toLowerCase()}|${year || ''}`;
  const applyUrl = (u: string | null) => {
    if (u) {
      let img = box.querySelector('img');
      if (!img) {
        box.querySelector('.poster-fallback-box')?.remove();
        img = document.createElement('img');
        img.alt = title;
        box.prepend(img);
      }
      img.style.display = '';
      img.src = cachedImg(u);
    } else if (!box.querySelector('.poster-fallback-box')) {
      box.querySelector('img')?.remove();
      const fb = document.createElement('div');
      fb.className = 'poster-fallback-box';
      fb.innerHTML = `${ico('movie', 26)}<span>${esc(title)}</span>`;
      box.prepend(fb);
    }
  };
  if (posterRecoveryCache.has(key)) {
    applyUrl(posterRecoveryCache.get(key) || null);
    return;
  }
  if (posterRecoveryInFlight >= 4) return;
  posterRecoveryInFlight++;
  try {
    const recovered = await invoke<string | null>('recover_missing_poster', { title, year, kind });
    posterRecoveryCache.set(key, recovered || null);
    applyUrl(recovered || null);
  } catch {
    applyUrl(null);
  } finally {
    posterRecoveryInFlight = Math.max(0, posterRecoveryInFlight - 1);
  }
}

function bindRailClicks(root: HTMLElement, pool: MediaItem[]) {
  // Auto-recover any broken or missing posters via TMDB API (cached in SQLite!)
  root.querySelectorAll<HTMLImageElement>('.card-poster-box img.poster-img-auto').forEach((img) => {
    img.addEventListener('error', () => {
      const box = img.closest<HTMLElement>('.card-poster-box');
      if (box) triggerPosterRecovery(box);
    }, { once: true });
  });
  root.querySelectorAll<HTMLElement>('.card-poster-box').forEach((box) => {
    if (!box.querySelector('img') && box.dataset.pTitle) {
      triggerPosterRecovery(box);
    }
  });
  const byId = new Map(pool.map((i) => [i.id, i]));
  let draggedRecently = false;

  // Touch-like click-and-drag horizontal scrolling (zero visible horizontal scrollbar!)
  root.querySelectorAll<HTMLElement>('.rail-scroller, .service-rail').forEach((scroller) => {
    let down = false;
    let startX = 0;
    let startScroll = 0;
    let moved = 0;

    scroller.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      down = true;
      moved = 0;
      startX = e.pageX;
      startScroll = scroller.scrollLeft;
    });
    window.addEventListener('mousemove', (e) => {
      if (!down) return;
      const dx = e.pageX - startX;
      moved = Math.max(moved, Math.abs(dx));
      if (moved > 6) {
        scroller.classList.add('dragging');
        scroller.scrollLeft = startScroll - dx;
      }
    });
    window.addEventListener('mouseup', () => {
      if (!down) return;
      down = false;
      scroller.classList.remove('dragging');
      if (moved > 6) {
        draggedRecently = true;
        setTimeout(() => { draggedRecently = false; }, 60);
      }
    });
  });

  root.querySelectorAll<HTMLElement>('[data-item-id]').forEach((card) => {
    card.addEventListener('click', () => {
      if (draggedRecently) return;
      const it = byId.get(card.dataset.itemId || '');
      if (it) openDetail(it);
    });
  });
}

function renderLiveTvStage(stage: HTMLElement) {
  const cats = state.snapshot?.live_categories || [];
  const filtered = getFilteredLiveChannels();
  const active = state.liveActiveChannel;

  const statusHtml = state.liveError
    ? `<div class="player-center-card" style="position:absolute;">
        <div style="color:var(--danger);font-weight:800;margin-bottom:8px;">⚠ ${esc(state.liveError)}</div>
        <button class="btn-vesper-primary" id="live-retry-btn" style="height:36px;padding:0 16px;font-size:12px;">Reintentar</button>
      </div>`
    : state.liveResolving && active
    ? `<div class="player-center-card" style="position:absolute;">
        <div class="spinner" style="margin:0 auto 10px;"></div>
        <div style="font-size:14px;font-weight:700;">Conectando ${esc(active.title)}...</div>
      </div>`
    : !active
    ? `<div class="player-center-card" style="position:absolute;">
        <div style="font-size:15px;font-weight:700;">Selecciona un canal a la derecha</div>
      </div>`
    : '';

  const sidebarHtml = `
        <div class="live-toolbar">
          <button class="live-tool-btn ${state.liveShowSearch ? 'active' : ''}" id="lt-search" title="Buscar canal">${ico('search', 16)}</button>
          <button class="live-tool-btn ${state.liveOnlyFavs ? 'active' : ''}" id="lt-fav" title="Solo favoritos">${ico('star', 16)}</button>
          <button class="live-tool-btn" id="lt-add" title="Agregar lista M3U">${ico('plus_circle', 16)}</button>
          <button class="live-tool-btn ${state.liveShowCats ? 'active' : ''}" id="lt-cats" title="Categorías y grupos">${ico('tune', 16)}</button>
          <button class="live-tool-btn ${state.liveScanning ? 'active' : ''}" id="lt-scan" title="${state.liveScanning ? 'Detener escaneo' : 'Verificar qué canales funcionan'}">${ico('shield', 16)}</button>
          <button class="live-tool-btn ${state.liveHideDead ? 'active' : ''}" id="lt-hidedead" title="${state.liveHideDead ? 'Ocultando caídos (toca para mostrar todos)' : 'Mostrando todos (toca para ocultar caídos)'}">${ico('eye', 16)}</button>
          <button class="live-tool-btn ${state.showNerdStats ? 'active' : ''}" id="lt-stats" title="Estadísticas técnicas: primer frame, zapping, resolución y caché (I)">${ico('stats', 16)}</button>
        </div>

        ${
          state.liveScanning || state.liveScanBanner
            ? `<div style="margin-top:10px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid var(--line-soft);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <div style="font-size:11px;color:rgba(255,255,255,0.84);line-height:1.35;">${esc(state.liveScanBanner)}</div>
                  ${!state.liveScanning && state.liveScanDead > 0 && !state.liveHideDead ? `<button class="vesper-pill" id="lt-quick-hide" style="height:24px;padding:0 9px;font-size:10px;">Ocultar caídos</button>` : ''}
                </div>
                ${
                  state.liveScanning
                    ? `<div style="height:4px;border-radius:4px;background:rgba(255,255,255,0.12);overflow:hidden;margin-top:6px;">
                        <div style="height:100%;background:#4ADE80;width:${state.liveScanTotal > 0 ? Math.round((state.liveScanDone / state.liveScanTotal) * 100) : 0}%;"></div>
                      </div>`
                    : ''
                }
              </div>`
            : ''
        }

        ${
          state.liveShowSearch
            ? `<input class="live-search-input" id="live-search-box" placeholder="Buscar canal o programa en vivo (EPG)..." value="${esc(state.liveSearch)}">
               ${
                 state.liveEpgHits.length > 0
                   ? `<div class="epg-hits-box">
                        <div style="font-size:10px;font-weight:800;color:var(--accent);margin-bottom:4px;">PROGRAMAS EN VIVO / GUÍA EPG</div>
                        ${state.liveEpgHits
                          .slice(0, 6)
                          .map(
                            (h) => `<div class="epg-hit-chip" data-epg-ch="${esc(h.channel_key)}">
                              <span style="font-weight:700;">${h.is_live_now ? '● ' : ''}${esc(h.title)}</span>
                              <span style="opacity:0.65;font-size:10px;">${esc(h.channel_key)}</span>
                            </div>`
                          )
                          .join('')}
                      </div>`
                   : ''
               }`
            : ''
        }

        ${
          active
            ? (() => {
                const epg = state.liveEpg[active.title];
                return `<div class="live-active-card">
                <div class="live-ch-logo">${active.poster_url ? `<img src="${esc(cachedImg(active.poster_url))}" onerror="this.style.display='none';this.parentElement.innerHTML='${ico('tv', 18).replace(/"/g, '&quot;')}'">` : ico('tv', 18)}</div>
                <div style="min-width:0;flex:1;">
                  <div style="font-size:13.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(active.title)}</div>
                  ${
                    epg
                      ? `<div style="font-size:11px;color:rgba(255,255,255,0.88);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${esc(epg.now_start)}–${esc(epg.now_end)} · ${esc(epg.now_title)}</div>
                         <div class="live-epg-bar"><div class="live-epg-fill" style="width:${epg.progress_pct}%;"></div></div>
                         ${epg.next_title ? `<div style="font-size:10px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">Luego ${esc(epg.next_start || '')}: ${esc(epg.next_title)}</div>` : ''}`
                      : `<div style="font-size:11px;color:var(--muted);">Sin guía EPG para este canal</div>`
                  }
                </div>
              </div>`;
              })()
            : ''
        }

        <div class="live-list">
          ${
            state.liveShowCats
              ? `
                <div class="live-cat-row ${!state.liveGroupFilter ? 'active' : ''}" data-live-grp="">
                  <span>Todos los grupos</span>
                </div>
                ${cats
                  .map(
                    (c) => `<div class="live-cat-row ${!state.liveGroupFilter && state.liveCatId === c.id ? 'active' : ''}" data-live-cat="${esc(c.id)}">
                      <span>${esc(c.name)}</span>
                      ${c.count > 0 ? `<span style="font-size:11px;opacity:0.6;">${c.count}</span>` : ''}
                    </div>`
                  )
                  .join('')}
                ${state.liveGroups
                  .map(
                    (g) => `<div class="live-cat-row ${state.liveGroupFilter === g ? 'active' : ''}" data-live-grp="${esc(g)}">
                      <span>${esc(g)}</span>
                    </div>`
                  )
                  .join('')}
              `
              : filtered
                  .map((ch, idx) => {
                    const isCur = active?.id === ch.id && active?.title === ch.title;
                    const isFav = state.liveFavorites.has(ch.id);
                    const isAlive = state.liveAliveIds.has(ch.id);
                    const isDead = state.liveDeadIds.has(ch.id);
                    const dot = isAlive
                      ? '<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:#4ADE80;margin-right:5px;" title="Activo"></span>'
                      : isDead
                      ? '<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:#F87171;margin-right:5px;" title="Caído"></span>'
                      : '';
                    const epgRow = state.liveEpg[ch.title];
                    const subLine = epgRow ? `${epgRow.now_start} · ${epgRow.now_title}` : ch.group || 'TV en vivo';
                    return `
                      <div class="live-row ${isCur ? 'active' : ''}" data-ch-idx="${idx}">
                        <div class="live-row-num">${(idx + 1).toString().padStart(3, '0')}</div>
                        <div class="live-ch-logo">${ch.poster_url ? `<img src="${esc(cachedImg(ch.poster_url))}" loading="lazy" onerror="this.style.display='none'">` : ico('tv', 18)}</div>
                        <div class="live-row-info">
                          <div class="live-row-name">${dot}${isCur ? '▶ ' : ''}${esc(ch.title)}</div>
                          <div class="live-row-group">${esc(subLine)}</div>
                        </div>
                        <button class="live-fav-btn" data-fav-id="${esc(ch.id)}">${isFav ? '★' : '☆'}</button>
                      </div>`;
                  })
                  .join('')
          }
        </div>
  `;

  // Preserve #live-video-hole when already mounted so scrolling/browsing NEVER blacks out the video!
  const existingShell = stage.querySelector('.live-shell');
  const prevScrollTop = stage.querySelector('.live-list')?.scrollTop || 0;
  if (existingShell) {
    const statusSlot = document.getElementById('live-video-status-slot');
    if (statusSlot) statusSlot.innerHTML = statusHtml;
    const titleEl = document.getElementById('live-ch-title-el');
    if (titleEl) titleEl.textContent = active?.title || 'TV en vivo';
    const sidebarEl = existingShell.querySelector('.live-sidebar');
    if (sidebarEl) sidebarEl.innerHTML = sidebarHtml;
    const newList = existingShell.querySelector('.live-list');
    if (newList && prevScrollTop > 0) newList.scrollTop = prevScrollTop;
  } else {
    stage.innerHTML = `
      <div class="live-shell">
        <div class="live-video-frame" id="live-video-frame">
          <div class="live-video-stage" id="live-video-hole">
            <div id="live-video-status-slot" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;">
              ${statusHtml}
            </div>
            <div class="live-overlay-bottom">
              <div>
                <span class="live-badge-red">EN VIVO</span>
                <div class="live-ch-title" id="live-ch-title-el">${esc(active?.title || 'TV en vivo')}</div>
              </div>
              <div class="live-mini-controls">
                <button class="live-mini-btn" id="live-prev" title="Canal anterior">${ico('chev_up', 16)}</button>
                <button class="live-mini-btn" id="live-next" title="Siguiente canal">${ico('chev_down', 16)}</button>
                <button class="live-mini-btn ${state.liveDualMode ? 'active' : ''}" id="live-dual" title="Ver 2 canales a la vez (Vista Doble)" style="font-size:11px;font-weight:800;">2x</button>
                <button class="live-mini-btn" id="live-pip" title="Modo ventana flotante (PiP)" style="font-size:11px;font-weight:800;">PiP</button>
                <button class="live-mini-btn" id="live-full" title="Pantalla completa">${ico('fullscreen', 15)}</button>
              </div>
            </div>
          </div>
        </div>
        <aside class="live-sidebar">${sidebarHtml}</aside>
      </div>
    `;
  }
  const slotCard = document.querySelector<HTMLElement>('#live-video-status-slot .player-center-card');
  if (slotCard) slotCard.style.pointerEvents = 'auto';

  const retryBtn = document.getElementById('live-retry-btn');
  if (retryBtn) retryBtn.onclick = () => { if (active) tuneLiveChannel(active); };
  const prevBtn = document.getElementById('live-prev');
  if (prevBtn) prevBtn.onclick = () => {
    const curList = getFilteredLiveChannels();
    if (!curList.length) return;
    const idx = curList.findIndex((c) => c.id === state.liveActiveChannel?.id);
    const prev = curList[(idx - 1 + curList.length) % curList.length];
    if (prev) tuneLiveChannel(prev);
  };
  const nextBtn = document.getElementById('live-next');
  if (nextBtn) nextBtn.onclick = () => {
    const curList = getFilteredLiveChannels();
    if (!curList.length) return;
    const idx = curList.findIndex((c) => c.id === state.liveActiveChannel?.id);
    const next = curList[(idx + 1) % curList.length];
    if (next) tuneLiveChannel(next);
  };
  const dualBtn = document.getElementById('live-dual');
  if (dualBtn) dualBtn.onclick = async () => {
    state.liveDualMode = !state.liveDualMode;
    if (!state.liveDualMode) {
      state.liveDualTargetSlot = 1;
      state.liveSecondChannel = null;
      await invoke('mpv2_stop').catch(() => {});
      await invoke('mpv_set_mute', { muted: false }).catch(() => {});
      document.getElementById('live-dual-bar')?.remove();
      document.getElementById('live-video-hole-2')?.remove();
      document.getElementById('live-video-hole')?.classList.remove('is-dual-primary');
    } else {
      state.liveDualTargetSlot = 2;
      state.liveDualAudioSlot = 1;
      const frame = document.getElementById('live-video-frame');
      const hole = document.getElementById('live-video-hole');
      if (frame && hole) {
        hole.classList.add('is-dual-primary');
        const hole2 = document.createElement('div');
        hole2.id = 'live-video-hole-2';
        hole2.className = 'live-video-stage is-dual-secondary';
        hole2.innerHTML = `<div class="player-center-card" style="position:absolute;font-size:12px;">Elige el 2° canal en la lista</div>`;
        frame.appendChild(hole2);
        const bar = document.createElement('div');
        bar.id = 'live-dual-bar';
        bar.className = 'live-dual-bar';
        bar.innerHTML = `
          <button class="vesper-pill" id="dual-slot-1" style="height:26px;font-size:11px;">Sintonizar Canal 1</button>
          <button class="vesper-pill active" id="dual-slot-2" style="height:26px;font-size:11px;">Sintonizar Canal 2</button>
          <button class="vesper-pill" id="dual-audio-toggle" style="height:26px;font-size:11px;">🔊 Audio: Canal 1</button>
          <button class="vesper-pill" id="dual-exit" style="height:26px;font-size:11px;color:var(--danger);">✕ Salir 2x</button>
        `;
        frame.appendChild(bar);
        document.getElementById('dual-exit')?.addEventListener('click', () => dualBtn.click());
        document.getElementById('dual-slot-1')?.addEventListener('click', () => {
          state.liveDualTargetSlot = 1;
          document.getElementById('dual-slot-1')?.classList.add('active');
          document.getElementById('dual-slot-2')?.classList.remove('active');
        });
        document.getElementById('dual-slot-2')?.addEventListener('click', () => {
          state.liveDualTargetSlot = 2;
          document.getElementById('dual-slot-2')?.classList.add('active');
          document.getElementById('dual-slot-1')?.classList.remove('active');
        });
        document.getElementById('dual-audio-toggle')?.addEventListener('click', () => {
          state.liveDualAudioSlot = state.liveDualAudioSlot === 1 ? 2 : 1;
          invoke('mpv_set_mute', { muted: state.liveDualAudioSlot !== 1 }).catch(() => {});
          invoke('mpv2_set_mute', { muted: state.liveDualAudioSlot !== 2 }).catch(() => {});
          const b = document.getElementById('dual-audio-toggle');
          if (b) b.textContent = `🔊 Audio: Canal ${state.liveDualAudioSlot}`;
        });
      }
      showToast('Vista Doble activa: elige el 2° canal en la lista derecha');
    }
    dualBtn.classList.toggle('active', state.liveDualMode);
    setTimeout(() => syncMpvRectNow(), 60);
  };
  const pipBtn = document.getElementById('live-pip');
  if (pipBtn) pipBtn.onclick = () => togglePipMode();
  const fullBtn = document.getElementById('live-full');
  if (fullBtn) fullBtn.onclick = async () => {
    const cur = state.liveActiveChannel;
    if (!cur) return;
    await openFullscreenPlayer({
      title: cur.title,
      subtitle: cur.group || 'TV en vivo',
      servers: [{ id: cur.id, label: cur.source_name, language: 'Latino', stream_url: cur.stream_url || '', http_headers: cur.http_headers, verified: true }],
      isLive: true,
      seamlessHandoff: true,
    });
  };

  document.getElementById('lt-search')?.addEventListener('click', () => {
    state.liveShowSearch = !state.liveShowSearch;
    renderAll();
  });
  document.getElementById('lt-fav')?.addEventListener('click', () => {
    state.liveOnlyFavs = !state.liveOnlyFavs;
    renderAll();
  });
  document.getElementById('lt-add')?.addEventListener('click', () => {
    state.modal = 'add_m3u';
    renderModal();
  });
  document.getElementById('lt-cats')?.addEventListener('click', () => {
    state.liveShowCats = !state.liveShowCats;
    renderAll();
  });
  document.getElementById('lt-scan')?.addEventListener('click', () => {
    runLiveChannelScan();
  });
  document.getElementById('lt-hidedead')?.addEventListener('click', () => {
    state.liveHideDead = !state.liveHideDead;
    showToast(state.liveHideDead ? 'Ocultando canales caídos' : 'Mostrando todos los canales');
    renderAll();
  });
  document.getElementById('lt-stats')?.addEventListener('click', () => {
    state.showNerdStats = !state.showNerdStats;
    updateNerdStatsOverlay();
    renderAll();
  });
  document.getElementById('lt-quick-hide')?.addEventListener('click', () => {
    state.liveHideDead = true;
    showToast('Ocultando canales caídos');
    renderAll();
  });
  document.getElementById('live-search-box')?.addEventListener('input', (e) => {
    state.liveSearch = (e.target as HTMLInputElement).value;
    const q = state.liveSearch.trim();
    if (q.length >= 3) {
      invoke<EpgSearchHit[]>('search_epg_live', { query: q })
        .then((hits) => {
          state.liveEpgHits = hits || [];
          renderLiveTvStage(stage);
          const inp = document.getElementById('live-search-box') as HTMLInputElement | null;
          if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
        })
        .catch(() => {});
    } else {
      state.liveEpgHits = [];
    }
    renderLiveTvStage(stage);
    const inp = document.getElementById('live-search-box') as HTMLInputElement | null;
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  });
  stage.querySelectorAll<HTMLElement>('[data-epg-ch]').forEach((chip) => {
    chip.addEventListener('click', async () => {
      const key = (chip.dataset.epgCh || '').trim();
      if (!key) return;
      const match = await invoke<[string, MediaItem] | null>('find_channel_by_epg_key', { channelKey: key }).catch(() => null);
      if (match) {
        const [catId, ch] = match;
        state.liveSearch = '';
        state.liveEpgHits = [];
        state.liveShowSearch = false;
        showToast(`Sintonizando ${ch.title}...`);
        if (state.liveCatId !== catId) {
          await loadLiveCategory(catId);
        }
        await tuneLiveChannel(ch);
      } else {
        showToast(`No se encontró un canal activo para "${key}"`);
      }
    });
  });

  stage.querySelectorAll<HTMLElement>('[data-live-cat]').forEach((el) => {
    el.addEventListener('click', () => loadLiveCategory(el.dataset.liveCat || ''));
  });
  stage.querySelectorAll<HTMLElement>('[data-live-grp]').forEach((el) => {
    el.addEventListener('click', () => {
      state.liveGroupFilter = el.dataset.liveGrp || '';
      state.liveShowCats = false;
      renderAll();
    });
  });
  stage.querySelectorAll<HTMLElement>('[data-ch-idx]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-fav-id]')) return;
      const idx = Number(row.dataset.chIdx);
      const ch = Number.isInteger(idx) ? filtered[idx] : undefined;
      if (!ch) return;
      if (state.liveDualMode && state.liveDualTargetSlot === 2) {
        tuneSecondLiveChannel(ch);
      } else {
        tuneLiveChannel(ch);
      }
    });
  });
  stage.querySelectorAll<HTMLElement>('[data-fav-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.favId || '';
      if (state.liveFavorites.has(id)) state.liveFavorites.delete(id);
      else state.liveFavorites.add(id);
      localStorage.setItem('supertv_live_favs', JSON.stringify([...state.liveFavorites]));
      renderLiveTvStage(stage);
    });
  });
}

function applyDockClasses() {
  document.body.classList.remove('dock-style-liquid', 'dock-style-duotone', 'dock-style-sidebar', 'dock-autohide');
  document.body.classList.add(`dock-style-${state.dockStyle}`);
  if (state.dockAutoHide) {
    document.body.classList.add('dock-autohide');
  }
}

function renderDock() {
  applyDockClasses();
  const el = document.getElementById('vesper-dock');
  if (!el) return;
  const brandLogoHtml = `
    <div class="dock-brand-logo" title="Super TV">
      <svg class="supertv-anim-logo" viewBox="0 0 36 36" fill="none">
        <defs>
          <linearGradient id="stvGrad" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="var(--accent)"/>
            <stop offset="100%" stop-color="#a855f7"/>
          </linearGradient>
        </defs>
        <rect x="3" y="3" width="30" height="30" rx="9" fill="url(#stvGrad)" fill-opacity="0.18" stroke="url(#stvGrad)" stroke-width="1.8"/>
        <polygon class="logo-play" points="14,11.5 25.5,18 14,24.5" fill="url(#stvGrad)"/>
        <circle class="logo-pulse" cx="27" cy="9" r="3" fill="#4ADE80"/>
      </svg>
      <span class="dock-brand-text">Super TV</span>
    </div>
  `;
  el.innerHTML = `
    <div class="dock-hover-sensor" id="dock-hover-sensor"></div>
    <nav class="vesper-dock">
      ${brandLogoHtml}
      ${DOCK_ITEMS.map(
        (d) => `
        <button class="dock-tile ${state.section === d.id ? 'active' : ''}" data-dock="${d.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d.icon}</svg>
          <span>${d.label}</span>
        </button>`
      ).join('')}
      <div class="dock-divider"></div>
      <button class="dock-tile" id="dock-offline" title="Biblioteca Sin Internet (Descargas)">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        <span>Offline</span>
      </button>
      <button class="dock-tile" id="dock-more">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
        <span>Más</span>
      </button>
      <button class="dock-pin-btn ${state.dockAutoHide ? 'is-autohide' : ''}" id="dock-pin-btn" title="${state.dockAutoHide ? 'Dock auto-ocultable (clic para dejarlo fijo visible)' : 'Dock fijo visible (clic para auto-ocultar al ver portadas)'}">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${state.dockAutoHide ? '<path d="M18 15l-6-6-6 6"/>' : '<path d="M6 9l6 6 6-6"/>'}</svg>
      </button>
    </nav>
  `;

  el.querySelectorAll<HTMLElement>('[data-dock]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.dataset.dock || 'home';
      if (state.section === 'live' && next !== 'live') {
        await invoke('mpv_stop').catch(() => {});
      }
      state.section = next;
      state.detailItem = null;
      if (next === 'live') {
        renderAll();
        if (state.liveCatId && state.liveChannels.length === 0) {
          await loadLiveCategory(state.liveCatId);
        } else {
          syncMpvRectNow();
        }
      } else if (next === 'history') {
        renderAll();
      } else {
        await refreshCatalogView();
      }
    });
  });

  document.getElementById('dock-pin-btn')?.addEventListener('click', () => {
    state.dockAutoHide = !state.dockAutoHide;
    localStorage.setItem('supertv_dock_autohide', state.dockAutoHide ? '1' : '0');
    renderDock();
    showToast(state.dockAutoHide ? 'Dock en modo auto-ocultable (acerca el mouse abajo)' : 'Dock fijado siempre visible');
  });

  document.getElementById('dock-offline')?.addEventListener('click', async () => {
    await openOfflineLibraryModal();
  });

  document.getElementById('dock-more')?.addEventListener('click', () => {
    state.modal = 'services_hub';
    loadServiceHubPreview(state.serviceHubIdx);
    renderModal();
  });
}

function renderDetailOverlay() {
  const container = document.getElementById('detail-root');
  if (!container) return;
  const item = state.detailItem;
  if (!item || state.playerOpen) {
    container.innerHTML = '';
    return;
  }

  const meta = state.detailMeta;
  const backdrop = meta?.backdrop_url || item.backdrop_url || item.poster_url || '';
  const overview = meta?.overview || item.description || 'Sin sinopsis disponible.';
  const rating = meta?.rating || item.rating;
  const year = meta?.year || item.year;
  const inList = isInWatchlist(item.id);
  const seasons = [...new Set(state.detailEpisodes.map((e) => e.season))].sort((a, b) => a - b);
  const seasonEps = state.detailEpisodes.filter((e) => e.season === state.detailSeason);

  const playBtnLabel =
    item.kind === 'series' && seasonEps.length > 0
      ? `Reproducir T${seasonEps[0].season}E${seasonEps[0].episode}`
      : 'Reproducir ahora';

  container.innerHTML = `
    <div class="detail-overlay">
      <div class="detail-backdrop" style="background-image:url('${esc(cachedImg(backdrop, 800))}')"></div>
      <div class="detail-topbar" style="background:transparent;border-bottom:none;">
        <div style="display:flex;align-items:center;gap:10px;">
          <button class="vesper-circle-btn" id="det-back" title="Volver">${ico('back', 17)}</button>
          <span class="vesper-pill" style="cursor:default;"><span class="pill-icon">${ico('server', 14)}</span> ${esc(item.source_name)}</span>
        </div>
        <div style="font-size:11px;font-weight:800;letter-spacing:2px;color:rgba(255,255,255,0.62);">${item.kind === 'series' ? 'SERIE' : 'PELÍCULA'}</div>
      </div>

      <div class="detail-grid" style="padding-top:6px;">
        <div class="detail-left-sheet">
          <div class="detail-hero-row">
            ${item.poster_url ? `<img class="detail-poster" src="${esc(cachedImg(item.poster_url, 320))}" alt="${esc(item.title)}" decoding="async">` : ''}
            <div style="flex:1;min-width:0;">
              <div class="hero-eyebrow" style="margin-bottom:6px;">${esc((item.group || item.source_name).toUpperCase())} · DESTACADO</div>
              ${meta?.logo_url ? `<img class="detail-logo-img" src="${esc(cachedImg(meta.logo_url, 400))}" alt="${esc(item.title)}" decoding="async">` : `<h2 class="detail-title">${esc(item.title)}</h2>`}
              <div class="detail-meta-row">
                <span class="detail-chip-pill">${item.kind === 'series' ? 'SERIE' : 'PELÍCULA'}</span>
                <span class="detail-chip-pill">${esc(year || '—')}</span>
                ${rating ? `<span class="detail-chip-pill" style="color:var(--accent);">${ico('star_fill', 11)} ${esc(rating)}</span>` : ''}
                ${meta?.author ? `<span style="font-size:12px;color:var(--muted);">Dir: ${esc(meta.author)}</span>` : ''}
              </div>
              <p class="detail-overview">${esc(overview)}</p>
              <div class="hero-actions">
                <button class="btn-vesper-primary" id="det-play-now">${ico('play', 15)} ${playBtnLabel}</button>
                <button class="btn-vesper-outline ${inList ? 'active' : ''}" id="det-watchlist">${ico(inList ? 'bookmark_fill' : 'bookmark', 15)} ${inList ? 'En Mi Lista' : 'Mi Lista'}</button>
              </div>
            </div>
          </div>

          <div class="detail-info-strip">
            <span style="display:inline-flex;align-items:center;gap:8px;"><span style="color:var(--accent);">${ico('bolt', 14)}</span> Reproducción directa con libmpv GPU · audio y subtítulos nativos</span>
            <span style="color:var(--accent);font-weight:800;">${item.kind === 'series' ? 'Serie completa' : 'HD Nativo'}</span>
          </div>

          ${
            seasons.length > 0
              ? `
              <div style="margin-top:20px;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <div class="rail-title">EPISODIOS</div>
                  <span style="font-size:11px;color:var(--muted);">${seasonEps.length} en esta temporada</span>
                </div>
                <div class="season-tabs">
                  ${seasons
                    .map(
                      (s) => `<button class="season-tab ${s === state.detailSeason ? 'active' : ''}" data-season="${s}">${s === state.detailSeason ? '✓ ' : ''}T${s}</button>`
                    )
                    .join('')}
                </div>
                <div>
                  ${seasonEps
                    .map(
                      (ep) => `
                    <div class="episode-row" data-ep-id="${esc(ep.id)}">
                      <span style="width:24px;text-align:center;font-weight:800;font-size:12px;color:var(--muted);">${ep.episode}</span>
                      ${ep.still_url ? `<img class="episode-thumb" src="${esc(cachedImg(ep.still_url, 260))}" loading="lazy" decoding="async">` : ''}
                      <div style="flex:1;min-width:0;">
                        <div style="font-size:13.5px;font-weight:800;">${esc(ep.title)}</div>
                        ${ep.overview ? `<div style="font-size:11.5px;color:var(--muted);margin-top:2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${esc(ep.overview)}</div>` : ''}
                      </div>
                      <span style="color:var(--accent);">${ico('play', 14)}</span>
                    </div>`
                    )
                    .join('')}
                </div>
              </div>`
              : ''
          }

          ${
            meta && meta.people.length > 0
              ? `
              <div style="margin-top:22px;">
                <div class="rail-title" style="margin-bottom:10px;">Elenco y Dirección</div>
                <div class="detail-cast-rail">
                  ${meta.people
                    .map(
                      (p) => `
                    <div class="cast-card" data-person-id="${p.id}" style="cursor:pointer;" title="Ver biografía y filmografía de ${esc(p.name)}">
                      ${p.profile_url ? `<img class="cast-avatar" src="${esc(cachedImg(p.profile_url, 160))}" loading="lazy" decoding="async">` : `<div class="cast-avatar" style="display:flex;align-items:center;justify-content:center;">${ico('user', 20)}</div>`}
                      <div class="cast-name">${esc(p.name)}</div>
                      <div class="cast-role">${esc(p.role)}</div>
                    </div>`
                    )
                    .join('')}
                </div>
              </div>`
              : ''
          }

          ${
            meta && meta.similar.length > 0
              ? `
              <div style="margin-top:22px;">
                <div class="rail-title" style="margin-bottom:10px;">Más como esto</div>
                <div style="display:flex;gap:12px;overflow-x:auto;padding-bottom:8px;">
                  ${meta.similar
                    .map(
                      (s) => `
                    <div class="vesper-card" style="width:120px;" data-sim-id="${esc(s.id)}">
                      <div class="card-poster-box" style="width:120px;height:176px;">
                        ${s.poster_url ? `<img src="${esc(cachedImg(s.poster_url, 260))}" loading="lazy" decoding="async">` : ''}
                      </div>
                      <div class="card-title" style="font-size:11.5px;">${esc(s.title)}</div>
                    </div>`
                    )
                    .join('')}
                </div>
              </div>`
              : ''
          }
        </div>

        <div class="detail-right-col" style="justify-content:center;position:relative;">
          <div class="detail-preview-card" id="detail-preview-hole">
            ${
              !state.detailPreviewPlaying
                ? `<div class="detail-preview-fallback" style="background-image:linear-gradient(180deg,rgba(7,8,11,0.22),rgba(7,8,11,0.68)),url('${esc(backdrop)}')">
                    <div class="detail-loading-pill"><span class="spinner" style="width:12px;height:12px;border-width:2px;margin:0;"></span> CARGANDO VISTA PREVIA...</div>
                  </div>`
                : ''
            }
            <div class="detail-preview-controls">
              <div style="display:flex;gap:8px;">
                ${state.detailPreviewPlaying ? `<button class="live-mini-btn" id="prev-play-toggle" title="Pausar/Reanudar">${ico('pause', 14)}</button><button class="live-mini-btn" id="prev-mute-toggle" title="Silenciar/Activar sonido">${ico(state.detailPreviewMuted ? 'vol_mute' : 'vol', 15)}</button>` : '<div></div>'}
              </div>
              <button class="btn-vesper-primary" id="prev-fullscreen" style="height:36px;padding:0 16px;font-size:12px;">${ico('fullscreen', 14)} Pantalla completa</button>
            </div>
          </div>

          <div style="position:absolute;right:6px;bottom:4px;text-align:right;z-index:10;pointer-events:none;">
            <div style="font-size:11px;font-weight:800;letter-spacing:1.4px;color:rgba(255,255,255,0.86);">EN SUPER TV</div>
            <div style="font-size:10px;font-weight:700;letter-spacing:1px;color:var(--muted);margin-top:2px;">${esc(item.source_name.toUpperCase())}</div>
            ${item.group ? `<div style="font-size:10px;color:rgba(255,255,255,0.45);margin-top:1px;">${esc(item.group)}</div>` : ''}
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('det-back')?.addEventListener('click', closeDetail);
  document.getElementById('det-watchlist')?.addEventListener('click', () => toggleWatchlist(item));
  document.getElementById('det-play-now')?.addEventListener('click', async () => {
    if (state.detailPreviewPlaying && state.detailPreviewServers.length > 0) {
      await openFullscreenPlayer({
        title: item.title,
        subtitle: item.source_name,
        servers: state.detailPreviewServers,
        seamlessHandoff: true,
      });
    } else if (item.kind === 'series' && seasonEps.length > 0) {
      await playEpisode(item, seasonEps[0]);
    } else {
      await playMediaItem(item);
    }
  });

  document.getElementById('prev-play-toggle')?.addEventListener('click', () => {
    invoke('mpv_toggle_pause').catch(() => {});
  });
  document.getElementById('prev-mute-toggle')?.addEventListener('click', () => {
    state.detailPreviewMuted = !state.detailPreviewMuted;
    invoke('mpv_set_mute', { muted: state.detailPreviewMuted }).catch(() => {});
    renderDetailOverlay();
  });
  document.getElementById('prev-fullscreen')?.addEventListener('click', async () => {
    if (state.detailPreviewPlaying && state.detailPreviewServers.length > 0) {
      await openFullscreenPlayer({
        title: item.title,
        subtitle: item.source_name,
        servers: state.detailPreviewServers,
        seamlessHandoff: true,
      });
    } else {
      await playMediaItem(item);
    }
  });

  container.querySelectorAll<HTMLElement>('[data-season]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.detailSeason = Number(btn.dataset.season || 1);
      renderDetailOverlay();
    });
  });

  const epMap = new Map(seasonEps.map((e) => [e.id, e]));
  container.querySelectorAll<HTMLElement>('[data-ep-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const ep = epMap.get(row.dataset.epId || '');
      if (ep) playEpisode(item, ep);
    });
  });

  const simMap = new Map((meta?.similar || []).map((s) => [s.id, s]));
  container.querySelectorAll<HTMLElement>('[data-sim-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const sim = simMap.get(card.dataset.simId || '');
      if (sim) openDetail(sim);
    });
  });

  container.querySelectorAll<HTMLElement>('[data-person-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const pid = Number(card.dataset.personId || 0);
      if (pid > 0) openPersonModal(pid);
    });
  });
}

async function playEpisode(series: MediaItem, ep: SeriesEpisode, resumeAtSec?: number) {
  addToHistory(series);
  state.playerCurrentItem = series;
  state.playerSeries = series;
  state.playerEpisodeList = state.detailEpisodes.slice();
  state.playerCurrentEpisode = ep;
  state.autoNextCountdown = 0;
  state.autoNextCancelled = false;
  showToast(`Cargando T${ep.season}E${ep.episode} · ${ep.title}...`);
  try {
    const servers = await invoke<StreamServer[]>('resolve_episode', {
      episode: ep,
      seriesTitle: series.title,
    });
    await openFullscreenPlayer({
      title: `${series.title} · T${ep.season}E${ep.episode}`,
      subtitle: ep.title,
      servers,
      startSec: resumeAtSec && resumeAtSec > 15 ? resumeAtSec : undefined,
    });
    // Fast Stream Engine: silently pre-resolve the next episode in background!
    const nextEp = getNextEpisode();
    if (nextEp) {
      invoke('prefetch_episode_servers', { episode: nextEp, seriesTitle: series.title }).catch(() => {});
    }
  } catch (e: any) {
    showToast(`${e}`);
  }
}

/* ─────────────────────────── FULLSCREEN PLAYER HUD ─────────────────────────── */
function renderPlayerHud() {
  const hud = document.getElementById('player-hud');
  if (!hud) return;
  if (!state.playerOpen) {
    hud.innerHTML = '';
    return;
  }

  const st = state.playerStatus;
  const fitLabel = state.playerFitMode === 1 ? 'Estirar 16:9' : state.playerFitMode === 2 ? 'Zoom' : 'Ajustar';
  const hdLabel = state.scaling.enabled
    ? `${state.scaling.scaling_type}${state.scaling.frame_gen !== 'OFF' ? ` · ${state.scaling.target_fps} FPS` : ''}`
    : 'OFF';

  hud.innerHTML = `
    <div class="player-top">
      <button class="ctrl-icon-btn" id="p-back" title="Volver (Esc)">${ico('back', 19)}</button>
      <div class="player-title-box">
        <div class="player-title">${esc(state.playerTitle)}</div>
        <div class="player-subtitle">${esc(state.playerSubtitle)}</div>
      </div>
      <div class="mpv-gpu-pill" id="p-gpu-pill">⚡ libmpv GPU</div>
      ${state.playerServers.length > 1 ? `<button class="player-top-btn bordered" id="p-servers">${ico('server', 14)} Servidores (${state.playerServers.length})</button>` : ''}
      ${!state.playerIsLive ? `<button class="player-top-btn" id="p-download">${ico('download', 15)} ${state.playerDownloading ? 'Descargando...' : 'Descargar'}</button>` : ''}
      <button class="player-top-btn" id="p-repair">${ico('wrench', 14)} Reparar</button>
      <button class="player-top-btn ${state.scaling.enabled ? 'active' : ''}" id="p-hd">${ico('hd', 15)} Mejora HD: ${esc(hdLabel)}</button>
      <button class="player-top-btn" id="p-fit">${ico('aspect', 15)} ${fitLabel}</button>
      <button class="player-top-btn ${state.showNerdStats ? 'active' : ''}" id="p-stats" title="Estadísticas técnicas (I)">Stats</button>
      <button class="player-top-btn" id="p-pip" title="Ventana flotante (PiP)">PiP</button>
      <button class="ctrl-icon-btn" id="p-full-top" title="Pantalla completa (F)">${ico('fullscreen', 17)}</button>
    </div>

    ${state.scaling.enabled && state.scaling.draw_fps ? `<div class="player-fps-badge" id="p-fps-badge">GPU ${state.scaling.target_fps} FPS</div>` : ''}

    <div id="p-center-slot">
      ${
        state.playerError
          ? `<div class="player-center-card" style="border-color:var(--danger);">
              <div style="color:var(--danger);font-weight:800;margin-bottom:10px;">${esc(state.playerError)}</div>
              <button class="btn-vesper-primary" id="p-retry" style="height:36px;padding:0 16px;font-size:12px;">Reintentar</button>
            </div>`
          : st?.buffering
          ? `<div class="player-center-card"><div class="spinner"></div><div>Conectando con libmpv GPU...</div></div>`
          : ''
      }
    </div>

    <div class="player-bottom">
      ${
        !state.playerIsLive
          ? `<div class="seek-row">
              <span id="p-pos">${fmtTime(st?.position || 0)}</span>
              <div class="seek-track-wrap">
                <div class="seek-buffer-bg">
                  <div class="seek-buffer-fill" id="p-buf-fill"></div>
                  <div class="seek-progress-fill" id="p-prog-fill"></div>
                </div>
                <input type="range" class="seek-slider" id="p-seek" min="0" max="${Math.max(st?.duration || 1, 1)}" step="0.5" value="${st?.position || 0}">
              </div>
              <span id="p-dur">${fmtTime(st?.duration || 0)}</span>
            </div>`
          : ''
      }
      <div class="controls-row">
        <button class="player-play-circle" id="p-play">${ico(st?.playing ? 'pause' : 'play', 16)}</button>
        ${
          !state.playerIsLive
            ? `<button class="ctrl-icon-btn" id="p-rew" title="-10s">${ico('replay10', 18)}</button>
               <button class="ctrl-icon-btn" id="p-fwd" title="+10s">${ico('fwd10', 18)}</button>`
            : `<span class="live-badge-red" style="margin:0 8px;">EN VIVO</span>`
        }
        <button class="ctrl-icon-btn" id="p-mute">${ico((st?.volume ?? 100) === 0 ? 'vol_mute' : 'vol', 18)}</button>
        <input type="range" class="vol-slider" id="p-vol" min="0" max="200" value="${Math.round(st?.volume ?? 100)}">
        <span id="p-vol-lbl" style="font-size:11.5px;color:rgba(255,255,255,0.75);min-width:36px;">${Math.round(st?.volume ?? 100)}%</span>
        <div style="flex:1;"></div>
        <button class="player-top-btn" id="p-audio">${ico('music', 15)} Audio / Sync</button>
        <button class="player-top-btn" id="p-subs">${ico('cc', 15)} CC</button>
        ${!state.playerIsLive ? `<button class="player-top-btn" id="p-speed">${state.playerSpeed.toFixed(1)}x</button>` : ''}
        <button class="ctrl-icon-btn" id="p-full-bot" title="Pantalla completa (F)">${ico('fullscreen', 17)}</button>
      </div>
    </div>
  `;

  hud.onmousemove = () => resetHideControlsTimer();
  hud.ondblclick = (e) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    invoke('mpv_toggle_pause').catch(() => {});
  };

  document.getElementById('p-back')?.addEventListener('click', closeFullscreenPlayer);
  document.getElementById('p-play')?.addEventListener('click', () => invoke('mpv_toggle_pause').catch(() => {}));
  document.getElementById('p-rew')?.addEventListener('click', () => invoke('mpv_seek', { seconds: -10, relative: true }).catch(() => {}));
  document.getElementById('p-fwd')?.addEventListener('click', () => invoke('mpv_seek', { seconds: 10, relative: true }).catch(() => {}));
  document.getElementById('p-mute')?.addEventListener('click', () => {
    const nextVol = (state.playerStatus?.volume ?? 100) > 0 ? 0 : 100;
    invoke('mpv_set_volume', { volume: nextVol }).catch(() => {});
  });
  document.getElementById('p-vol')?.addEventListener('input', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    const lbl = document.getElementById('p-vol-lbl');
    if (lbl) lbl.textContent = `${v}%`;
    invoke('mpv_set_volume', { volume: v }).catch(() => {});
  });
  document.getElementById('p-seek')?.addEventListener('change', (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    invoke('mpv_seek', { seconds: v, relative: false }).catch(() => {});
  });

  document.getElementById('p-servers')?.addEventListener('click', () => {
    state.modal = 'servers';
    renderModal();
  });
  document.getElementById('p-hd')?.addEventListener('click', () => {
    state.modal = 'scaling';
    renderModal();
  });
  document.getElementById('p-audio')?.addEventListener('click', () => {
    state.modal = 'audio';
    renderModal();
  });
  document.getElementById('p-subs')?.addEventListener('click', () => {
    state.modal = 'subs';
    renderModal();
  });
  document.getElementById('p-speed')?.addEventListener('click', () => {
    state.modal = 'speed';
    renderModal();
  });
  document.getElementById('p-fit')?.addEventListener('click', () => {
    state.playerFitMode = (state.playerFitMode + 1) % 3;
    invoke('mpv_set_fit_mode', { mode: state.playerFitMode }).catch(() => {});
    renderPlayerHud();
  });
  document.getElementById('p-repair')?.addEventListener('click', async () => {
    const srv = state.playerServers[state.playerServerIdx];
    if (!srv) return;
    showToast('Reconectando servidor...');
    const r = getPhysicalRect(null);
    await invoke('mpv_open', {
      url: srv.stream_url,
      userAgent: srv.http_headers['User-Agent'] || null,
      referer: srv.http_headers['Referer'] || null,
      isLive: state.playerIsLive,
      muted: false,
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
    }).catch(() => {});
  });
  document.getElementById('p-download')?.addEventListener('click', async () => {
    if (state.playerDownloading) {
      await invoke('pause_offline_download').catch(() => {});
      state.playerDownloading = false;
      state.playerDownloadStatus = '';
      showToast('Descarga pausada (puedes reanudarla desde Offline)');
      renderPlayerHud();
      return;
    }
    const srv = state.playerServers[state.playerServerIdx];
    if (!srv) return;
    state.playerDownloading = true;
    state.playerDownloadStatus = 'Conectando...';
    renderPlayerHud();
    showToast('Descargando en Biblioteca Offline (toca de nuevo para pausar)');
    try {
      await invoke<string>('start_resumable_download', {
        id: state.playerCurrentItem?.id || `dl_${Date.now()}`,
        title: state.playerTitle,
        posterUrl: state.playerCurrentItem?.poster_url || null,
        url: srv.stream_url,
      });
    } catch (e: any) {
      state.playerDownloading = false;
      showToast(`Error descargando: ${e}`);
      renderPlayerHud();
    }
  });

  const doFull = async () => {
    state.playerFullscreen = await invoke<boolean>('toggle_fullscreen').catch(() => !state.playerFullscreen);
    setTimeout(() => syncMpvRectNow(), 80);
  };
  document.getElementById('p-stats')?.addEventListener('click', () => {
    state.showNerdStats = !state.showNerdStats;
    updateNerdStatsOverlay();
    renderPlayerHud();
  });
  document.getElementById('p-pip')?.addEventListener('click', () => togglePipMode());
  document.getElementById('p-full-top')?.addEventListener('click', doFull);
  document.getElementById('p-full-bot')?.addEventListener('click', doFull);
  document.getElementById('p-retry')?.addEventListener('click', () => document.getElementById('p-repair')?.click());
}

function updatePlayerHudLive(st: PlayerStatus) {
  const posEl = document.getElementById('p-pos');
  const durEl = document.getElementById('p-dur');
  const seekEl = document.getElementById('p-seek') as HTMLInputElement | null;
  const bufFill = document.getElementById('p-buf-fill');
  const progFill = document.getElementById('p-prog-fill');
  const playBtn = document.getElementById('p-play');
  const pill = document.getElementById('p-gpu-pill');
  const fpsBadge = document.getElementById('p-fps-badge');
  const center = document.getElementById('p-center-slot');

  if (posEl) posEl.textContent = fmtTime(st.position);
  if (durEl) durEl.textContent = fmtTime(st.duration);
  if (seekEl && st.duration > 0) {
    seekEl.max = String(st.duration);
    seekEl.value = String(st.position);
  }
  if (bufFill && st.duration > 0) {
    const pct = Math.min(100, ((st.position + st.buffer_secs) / st.duration) * 100);
    bufFill.style.width = `${pct.toFixed(1)}%`;
  }
  if (progFill && st.duration > 0) {
    const pct = Math.min(100, (st.position / st.duration) * 100);
    progFill.style.width = `${pct.toFixed(2)}%`;
  }
  if (playBtn) playBtn.innerHTML = ico(st.playing ? 'pause' : 'play', 16);
  if (pill) {
    const buf = st.buffer_secs > 0 ? ` • Buffer +${Math.round(st.buffer_secs)}s` : '';
    pill.textContent = `⚡ libmpv GPU${buf}`;
  }
  if (fpsBadge) {
    fpsBadge.textContent =
      st.source_fps > 0
        ? `${Math.round(st.source_fps)} / ${Math.round(st.fps || st.source_fps)} FPS · ${state.scaling.scaling_type}`
        : `GPU ${state.scaling.target_fps} FPS`;
  }
  if (center && !state.playerError) {
    center.innerHTML = st.buffering
      ? `<div class="player-center-card"><div class="spinner"></div><div>Conectando con libmpv GPU...</div></div>`
      : '';
  }
}

/* ─────────────────────────── MODALS (SCALING 3.1, SETTINGS, PROFILES, SERVICES HUB, SEARCH) ─────────────────────────── */
async function loadServiceHubPreview(idx: number) {
  state.serviceHubIdx = idx;
  const s = SERVICE_SLOTS[idx];
  if (!s || !s.tmdbId) return;
  try {
    state.serviceHubRows = await invoke<CatalogRow[]>('get_service_sections', {
      providerId: s.tmdbId,
      serviceLabel: s.label,
    });
    if (state.modal === 'services_hub') renderModal();
  } catch {}
}

function renderModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  if (!state.modal) {
    root.innerHTML = '';
    return;
  }

  let body = '';

  if (state.modal === 'source_picker') {
    const snap = state.snapshot;
    const sources = [
      { id: 'primary', icon: 'shield', title: 'Catálogo Principal (Magis + StarLatino + TMDB)', sub: `${(snap?.starlatino_count || 0) + (snap?.tmdb_count || 0) + (snap?.magis_count || 0)} títulos activos` },
      { id: 'starlatino', icon: 'star_fill', title: 'StarLatino (Catálogo Viejo · 10.500+)', sub: `${snap?.starlatino_count || 0} películas y series activas` },
      { id: 'lamovie', icon: 'film', title: 'Servidor LaMovie', sub: `${snap?.lamovie_count || 0} títulos (separado del principal)` },
      { id: 'magis', icon: 'server', title: 'Servidor 2 (Magis TV / Motor Local)', sub: `${snap?.magis_count || 0} títulos · ${snap?.magis_ready ? 'Conectado' : 'Sin detectar'}` },
      { id: 'tmdb', icon: 'hub', title: 'Catálogo Tercero (TMDB)', sub: `${snap?.tmdb_count || 0} estrenos y tendencias` },
    ];
    body = `
      <div class="modal-card" style="width:540px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px;">
          <div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="color:var(--accent);">${ico('server', 20)}</span>
              <h3 style="font-size:19px;font-weight:800;">Fuentes y servidores</h3>
            </div>
            <div style="font-size:12px;color:var(--muted);margin-top:4px;">Elige qué catálogo alimenta Inicio y las secciones.</div>
          </div>
          <button class="ctrl-icon-btn" id="m-close">${ico('close', 18)}</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:9px;">
          ${sources
            .map(
              (s) => `
            <div class="source-card-row ${state.sourceFilter === s.id ? 'active' : ''}" data-pick-src="${s.id}">
              <span style="color:${state.sourceFilter === s.id ? 'var(--accent)' : 'rgba(255,255,255,0.68)'};">${ico(s.icon, 18)}</span>
              <div style="flex:1;min-width:0;">
                <div style="font-weight:800;font-size:13.5px;color:${state.sourceFilter === s.id ? 'var(--accent)' : '#fff'};">${s.title}</div>
                <div style="font-size:11px;color:var(--muted);margin-top:2px;">${s.sub}</div>
              </div>
              ${state.sourceFilter === s.id ? '<span class="palette-check">✓</span>' : ''}
            </div>`
            )
            .join('')}
        </div>
      </div>`;
  } else if (state.modal === 'search') {
    const hasQ = state.searchQuery.trim().length > 0;
    const displayList = hasQ ? state.searchResults : state.popularItems;
    const bgUrl = displayList[0]?.backdrop_url || displayList[0]?.poster_url || '';
    const alphaRows = [
      ['A', 'Á', 'B', 'C', 'D', 'E', 'É'],
      ['F', 'G', 'H', 'I', 'Í', 'J', 'K'],
      ['L', 'M', 'N', 'Ñ', 'O', 'Ó', 'P'],
      ['Q', 'R', 'S', 'T', 'U', 'Ú', 'Ü'],
      ['V', 'W', 'X', 'Y', 'Z'],
    ];
    const numRows = [
      ['1', '2', '3', '4', '5', '6', '7'],
      ['8', '9', '0', '-', ':', '.', '&'],
    ];
    const rows = state.searchNumbersMode ? numRows : alphaRows;

    root.innerHTML = `
      <div class="search-fullscreen">
        <div class="search-bg" style="background-image:url('${esc(cachedImg(bgUrl, 800))}')"></div>
        <aside class="search-left">
          <div>
            <button class="vesper-pill" id="m-close" style="height:36px;">${ico('back', 15)} Volver</button>
          </div>
          <input id="global-search-input" class="live-search-input" style="margin:0;height:44px;font-size:14px;" placeholder="Buscar películas, series, actores..." value="${esc(state.searchQuery)}">
          <div class="search-kbd-actions">
            <button class="kbd-btn" id="kbd-mode">${state.searchNumbersMode ? 'ABC' : '123'}</button>
            <button class="kbd-btn" id="kbd-clear" title="Limpiar">⊗</button>
            <button class="kbd-btn" id="kbd-bs" title="Borrar">⌫</button>
            <button class="kbd-btn primary" id="kbd-go">Buscar</button>
          </div>
          <div class="kbd-grid">
            ${rows
              .map(
                (r, ri) => `
              <div class="kbd-row">
                ${r.map((k) => `<button class="kbd-btn" data-key="${k.toLowerCase()}">${k}</button>`).join('')}
                ${!state.searchNumbersMode && ri === rows.length - 1 ? `<button class="kbd-btn" data-key=" " style="grid-column:span 2;font-size:12px;">Espacio</button>` : ''}
              </div>`
              )
              .join('')}
          </div>
        </aside>

        <section class="search-right">
          <div class="search-header">
            <div class="search-title-bar">${hasQ ? `Resultados para "${esc(state.searchQuery.trim())}"` : 'Búsqueda popular'}</div>
            <div style="font-size:12.5px;font-weight:800;color:var(--accent);">Total: ${displayList.length}</div>
          </div>
          <div class="search-grid-5">
            ${displayList
              .map(
                (it) => `
              <div class="search-card" data-search-id="${esc(it.id)}">
                <div class="search-card-poster">
                  ${it.poster_url ? `<img src="${esc(cachedImg(it.poster_url, 260))}" loading="lazy" decoding="async">` : ''}
                  <span class="card-kind-pill">${it.kind === 'series' ? 'SERIE' : 'PELÍCULA'}</span>
                  ${it.rating ? `<span class="card-rating-pill" style="color:#FACC15;border-color:rgba(250,204,21,0.45);">★ ${esc(it.rating)}</span>` : ''}
                </div>
                <div class="card-title" style="margin-top:8px;">${esc(it.title)}</div>
                ${it.description ? `<div class="search-card-desc">${esc(it.description)}</div>` : `<div class="card-sub">${esc(it.source_name)}${it.year ? ` · ${esc(it.year)}` : ''}</div>`}
              </div>`
              )
              .join('')}
          </div>
        </section>
      </div>`;

    const close = () => {
      state.modal = null;
      renderModal();
    };
    const runSearch = async (q: string) => {
      state.searchQuery = q;
      if (q.trim().length >= 2) {
        state.searchResults = await invoke<MediaItem[]>('search_catalog', { query: q }).catch(() => []);
      } else {
        state.searchResults = [];
      }
      renderModal();
      const inp = document.getElementById('global-search-input') as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    };

    document.getElementById('m-close')?.addEventListener('click', close);
    document.getElementById('kbd-mode')?.addEventListener('click', () => {
      state.searchNumbersMode = !state.searchNumbersMode;
      renderModal();
    });
    document.getElementById('kbd-clear')?.addEventListener('click', () => runSearch(''));
    document.getElementById('kbd-bs')?.addEventListener('click', () => runSearch(state.searchQuery.slice(0, -1)));
    document.getElementById('kbd-go')?.addEventListener('click', () => runSearch(state.searchQuery));
    root.querySelectorAll<HTMLElement>('[data-key]').forEach((btn) => {
      btn.addEventListener('click', () => runSearch(state.searchQuery + (btn.dataset.key || '')));
    });

    const sInput = document.getElementById('global-search-input') as HTMLInputElement | null;
    if (sInput) {
      let t: number | null = null;
      sInput.addEventListener('input', () => {
        state.searchQuery = sInput.value;
        if (t) clearTimeout(t);
        t = window.setTimeout(() => runSearch(state.searchQuery), 220);
      });
    }

    const searchMap = new Map(displayList.map((i) => [i.id, i]));
    root.querySelectorAll<HTMLElement>('[data-search-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const it = searchMap.get(card.dataset.searchId || '');
        if (it) {
          close();
          openDetail(it);
        }
      });
    });
    return;
  } else if (state.modal === 'scaling') {
    const sc = state.scaling;
    const ex = state.scalingExtra;
    const sw = (id: string, label: string, checked: boolean) => `
      <div class="ls-row">
        <span>${label}</span>
        <label class="fluent-switch">
          <span style="font-size:11px;color:${checked ? '#38BDF8' : 'rgba(255,255,255,0.48)'};">${checked ? 'On' : 'Off'}</span>
          <input type="checkbox" id="${id}" ${checked ? 'checked' : ''}>
        </label>
      </div>`;

    const shaderPresets = [
      { id: 'cas_sharpen.glsl', title: 'CAS HD+', desc: 'AMD FidelityFX CAS — nitidez y contraste para películas/series', intensity: 0.35 },
      { id: 'fsr1_easu_rcas.glsl', title: 'FSR 1.0', desc: 'AMD FidelityFX FSR 1.0 — reescalado + nitidez 480p/720p a monitor', intensity: 0.45 },
      { id: 'adaptive_sharpen.glsl', title: 'Adaptive', desc: 'Adaptive Sharpen — limpia borrosidad sin exagerar ruido', intensity: 0.50 },
      { id: 'anime4k_fast.glsl', title: 'Anime4K', desc: 'Anime4K Fast (Mode A) — reconstruye líneas en anime y animación', intensity: 0.55 },
    ];

    body = `
      <div class="modal-card ls-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:13px;border-bottom:1px solid rgba(255,255,255,0.10);gap:12px;">
          <div style="display:flex;align-items:center;gap:12px;">
            <span style="color:#38BDF8;">${ico('hd', 20)}</span>
            <h3 style="font-size:16px;font-weight:800;white-space:nowrap;">Super TV Scaling · Motor GPU Integrado</h3>
            <div style="display:flex;gap:6px;margin-left:8px;">
              <button class="player-top-btn bordered ${state.scalingTab === 0 ? 'active' : ''}" id="ls-tab-0" style="border-radius:10px;${state.scalingTab === 0 ? 'border-color:rgba(255,255,255,0.38);color:#fff;background:rgba(255,255,255,0.12);' : ''}">Escalado &amp; FPS</button>
              <button class="player-top-btn bordered ${state.scalingTab === 1 ? 'active' : ''}" id="ls-tab-1" style="border-radius:10px;${state.scalingTab === 1 ? 'border-color:rgba(255,255,255,0.38);color:#fff;background:rgba(255,255,255,0.12);' : ''}">Shaders GPU (libmpv)</button>
            </div>
          </div>
          <div style="display:flex;gap:10px;align-items:center;">
            ${
              state.scalingTab === 0
                ? `<button class="btn-vesper-primary" id="ls-apply" style="height:34px;padding:0 18px;font-size:12.5px;border-radius:10px;background:${sc.enabled ? '#EF4444' : '#0078D4'};color:#fff;">${sc.enabled ? 'Detener' : 'Escalar'}</button>`
                : `<button class="player-top-btn" id="ls-clear-shaders" style="color:rgba(255,255,255,0.75);">Apagar shaders</button>`
            }
            <button class="ctrl-icon-btn" id="m-close">${ico('close', 18)}</button>
          </div>
        </div>

        ${
          state.scalingTab === 1
            ? `
            <div style="margin-top:16px;">
              <div style="font-size:12px;color:var(--muted);margin-bottom:12px;">Shaders GLSL nativos de libmpv en tiempo real (0 procesos externos):</div>
              <div style="display:flex;flex-direction:column;gap:10px;">
                ${shaderPresets
                  .map((sp) => {
                    const checked = state.customShaders.has(sp.id);
                    return `
                      <label class="source-card-row ${checked ? 'active' : ''}" style="justify-content:space-between;">
                        <div>
                          <div style="font-weight:800;font-size:13.5px;color:#fff;">${sp.title}</div>
                          <div style="font-size:11.5px;color:var(--muted);margin-top:2px;">${sp.desc}</div>
                        </div>
                        <input type="checkbox" data-shader-file="${sp.id}" data-shader-int="${sp.intensity}" ${checked ? 'checked' : ''} style="width:18px;height:18px;accent-color:#0078D4;cursor:pointer;">
                      </label>`;
                  })
                  .join('')}
              </div>
            </div>`
            : `
            <div class="ls-grid">
              <div>
                <div class="ls-section">
                  <h4>Generación de Fotogramas</h4>
                  <div class="ls-row">
                    <span>Tipo</span>
                    <select id="ls-fg">
                      ${[
                        ['OFF', 'Apagado'],
                        ['LSFG3', 'LSFG 3.1'],
                        ['LSFG2', 'LSFG 2.3'],
                        ['LSFG1', 'LSFG 1.1'],
                      ]
                        .map(([v, l]) => `<option value="${v}" ${sc.frame_gen === v ? 'selected' : ''}>${l}</option>`)
                        .join('')}
                    </select>
                  </div>
                  ${
                    sc.frame_gen === 'LSFG3'
                      ? `
                      <div class="ls-row">
                        <span>Modo</span>
                        <select id="ls-fg-mode">
                          <option value="ADAPTIVE" ${ex.lsfg3Mode === 'ADAPTIVE' ? 'selected' : ''}>Adaptativo</option>
                          <option value="FIXED" ${ex.lsfg3Mode === 'FIXED' ? 'selected' : ''}>Fijo</option>
                        </select>
                      </div>
                      ${
                        ex.lsfg3Mode === 'ADAPTIVE'
                          ? `<div class="ls-row">
                              <span>Objetivo</span>
                              <select id="ls-fps">
                                ${[48, 60, 75, 90, 120, 144].map((v) => `<option value="${v}" ${sc.target_fps === v ? 'selected' : ''}>${v} FPS</option>`).join('')}
                              </select>
                            </div>`
                          : `<div class="ls-row">
                              <span>Multiplicador</span>
                              <select id="ls-mult">
                                ${[2, 3, 4].map((v) => `<option value="${v}" ${ex.lsfg3Mult === v ? 'selected' : ''}>X${v}</option>`).join('')}
                              </select>
                            </div>`
                      }
                      <div class="ls-row">
                        <span>Escala de flujo</span>
                        <div style="display:flex;align-items:center;gap:8px;">
                          <input type="range" class="vol-slider" id="ls-flow" min="25" max="100" step="5" value="${ex.flowScale}" style="width:110px;accent-color:#0078D4;">
                          <span style="font-size:11.5px;min-width:34px;">${ex.flowScale}%</span>
                        </div>
                      </div>
                      ${sw('ls-perf', 'Rendimiento', ex.perfMode)}`
                      : ''
                  }
                </div>

                <div class="ls-section">
                  <h4>Captura</h4>
                  <div class="ls-row">
                    <span>API de Captura</span>
                    <select id="ls-cap">
                      ${['DXGI', 'WGC', 'GDI'].map((v) => `<option value="${v}" ${ex.captureApi === v ? 'selected' : ''}>${v}</option>`).join('')}
                    </select>
                  </div>
                  <div class="ls-row">
                    <span>Objetivo de la cola</span>
                    <select id="ls-queue">
                      ${[0, 1, 2].map((v) => `<option value="${v}" ${ex.queueTarget === v ? 'selected' : ''}>${v}</option>`).join('')}
                    </select>
                  </div>
                </div>

                <div class="ls-section">
                  <h4>Opciones del Cursor</h4>
                  ${sw('ls-clip-cur', 'Cursor exclusivo', ex.clipCursor)}
                  ${sw('ls-scale-cur', 'Escalar cursor', ex.scaleCursor)}
                </div>
              </div>

              <div>
                <div class="ls-section">
                  <h4>Escalado</h4>
                  <div class="ls-row">
                    <span>Tipo</span>
                    <select id="ls-type">
                      ${[
                        ['OFF', 'Apagado'],
                        ['LS1', 'LS1'],
                        ['FSR', 'AMD FSR'],
                        ['NIS', 'NVIDIA NIS'],
                        ['Anime4K', 'Anime4K'],
                        ['SGSR', 'SGSR'],
                        ['BCAS', 'Bicubic CAS'],
                        ['SharpBilinear', 'Sharp Bilinear'],
                        ['Integer', 'Integer'],
                        ['XBR', 'xBR'],
                      ]
                        .map(([v, l]) => `<option value="${v}" ${sc.scaling_type === v ? 'selected' : ''}>${l}</option>`)
                        .join('')}
                    </select>
                  </div>
                  ${
                    sc.scaling_type === 'Anime4K'
                      ? `<div class="ls-row">
                          <span>Tamaño</span>
                          <select id="ls-a4k">
                            ${[
                              ['S', 'Pequeño'],
                              ['M', 'Mediano'],
                              ['L', 'Grande'],
                              ['VL', 'Muy grande'],
                              ['UL', 'Ultra'],
                            ]
                              .map(([v, l]) => `<option value="${v}" ${sc.anime4k_size === v ? 'selected' : ''}>${l}</option>`)
                              .join('')}
                          </select>
                        </div>`
                      : ''
                  }
                  ${
                    sc.scaling_type !== 'OFF'
                      ? `<div class="ls-row">
                          <span>Nitidez</span>
                          <div style="display:flex;align-items:center;gap:8px;">
                            <input type="range" class="vol-slider" id="ls-sharp" min="0" max="10" value="${sc.sharpness}" style="width:110px;accent-color:#0078D4;">
                            <span style="font-size:11.5px;min-width:18px;">${sc.sharpness}</span>
                          </div>
                        </div>`
                      : ''
                  }
                  <div class="ls-row">
                    <span>Modo</span>
                    <select id="ls-smode">
                      <option value="Auto" ${ex.scalingMode === 'Auto' ? 'selected' : ''}>Automático</option>
                      <option value="Custom" ${ex.scalingMode === 'Custom' ? 'selected' : ''}>Personalizado</option>
                    </select>
                  </div>
                  <div class="ls-row">
                    <span>Ajuste</span>
                    <select id="ls-sfit">
                      <option value="AspectRatio" ${ex.fitMode === 'AspectRatio' ? 'selected' : ''}>Relación de aspecto</option>
                      <option value="Fullscreen" ${ex.fitMode === 'Fullscreen' ? 'selected' : ''}>Pantalla completa</option>
                    </select>
                  </div>
                </div>

                <div class="ls-section">
                  <h4>Opciones de Renderizado</h4>
                  <div class="ls-row">
                    <span>Modo de sincronización</span>
                    <select id="ls-sync">
                      <option value="DEFAULT" ${ex.syncMode === 'DEFAULT' ? 'selected' : ''}>Por defecto</option>
                      <option value="OFF" ${ex.syncMode === 'OFF' ? 'selected' : ''}>Desactivado</option>
                      <option value="VSYNC" ${ex.syncMode === 'VSYNC' ? 'selected' : ''}>VSync</option>
                      <option value="VSYNC_HALF" ${ex.syncMode === 'VSYNC_HALF' ? 'selected' : ''}>VSync 1/2</option>
                    </select>
                  </div>
                  <div class="ls-row">
                    <span>Latencia máxima de fotogramas</span>
                    <select id="ls-lat">
                      ${[1, 2, 3, 4, 5].map((v) => `<option value="${v}" ${ex.maxLatency === v ? 'selected' : ''}>${v}</option>`).join('')}
                    </select>
                  </div>
                  ${sw('ls-hdr', 'Soporte HDR', sc.hdr_support)}
                  ${sw('ls-gsync', 'Soporte de G-Sync', ex.gsync)}
                  ${sw('ls-drawfps', 'Mostrar FPS', sc.draw_fps)}
                </div>

                <div class="ls-section">
                  <h4>GPU / Pantalla</h4>
                  ${sw('ls-multi', 'Modo Multi-monitor', ex.multiMonitor)}
                </div>
              </div>
            </div>`
        }
      </div>`;
  } else if (state.modal === 'servers') {
    body = `
      <div class="modal-card" style="width:480px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <h3 style="font-size:17px;font-weight:800;">Servidores disponibles</h3>
          <button class="ctrl-icon-btn" id="m-close">✕</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${state.playerServers
            .map(
              (s, i) => `
            <div class="live-cat-row ${i === state.playerServerIdx ? 'active' : ''}" data-srv-idx="${i}">
              <span>${esc(s.label)} (${esc(s.language)})</span>
              <span>${i === state.playerServerIdx ? 'Activo' : 'Usar'}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>`;
  } else if (state.modal === 'audio') {
    const tracks = state.playerStatus?.audio_tracks || [];
    body = `
      <div class="modal-card" style="width:460px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <h3 style="font-size:17px;font-weight:800;">Audio y Sincronización A/V</h3>
          <button class="ctrl-icon-btn" id="m-close">✕</button>
        </div>
        <div class="ls-row" style="margin-bottom:14px;">
          <span>Desfase de audio</span>
          <div style="display:flex;gap:6px;align-items:center;">
            <button class="player-top-btn" id="ad-minus">-0.1s</button>
            <strong style="min-width:52px;text-align:center;">${state.playerAudioDelay >= 0 ? '+' : ''}${state.playerAudioDelay.toFixed(1)}s</strong>
            <button class="player-top-btn" id="ad-plus">+0.1s</button>
            <button class="player-top-btn" id="ad-reset">0.0s</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;">
          ${
            tracks.length
              ? tracks
                  .map(
                    (t) => `<div class="live-cat-row ${t.selected ? 'active' : ''}" data-aid="${t.id}">
                      <span>${esc(t.title || `Pista ${t.id}`)} ${t.lang ? `· ${t.lang.toUpperCase()}` : ''}</span>
                      ${t.selected ? '✓' : ''}
                    </div>`
                  )
                  .join('')
              : `<div style="color:var(--muted);font-size:13px;">Este stream tiene una sola pista de audio (estéreo Latino automático).</div>`
          }
        </div>
      </div>`;
  } else if (state.modal === 'subs') {
    const tracks = state.playerStatus?.sub_tracks || [];
    body = `
      <div class="modal-card" style="width:480px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <h3 style="font-size:17px;font-weight:800;">Subtítulos (CC)</h3>
          <button class="ctrl-icon-btn" id="m-close">✕</button>
        </div>
        <div class="ls-row" style="margin-bottom:14px;">
          <span>Sincronizar subtítulos</span>
          <div style="display:flex;gap:6px;align-items:center;">
            <button class="player-top-btn" id="sd-minus">-0.5s</button>
            <strong style="min-width:52px;text-align:center;">${state.playerSubDelay >= 0 ? '+' : ''}${state.playerSubDelay.toFixed(1)}s</strong>
            <button class="player-top-btn" id="sd-plus">+0.5s</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:14px;">
          <div class="live-cat-row" data-sid="0"><span>Desactivados</span></div>
          ${tracks
            .map(
              (t) => `<div class="live-cat-row ${t.selected ? 'active' : ''}" data-sid="${t.id}">
                <span>${esc(t.title || `Subtítulo ${t.id}`)} ${t.lang ? `· ${t.lang.toUpperCase()}` : ''}</span>
                ${t.selected ? '✓' : ''}
              </div>`
            )
            .join('')}
        </div>
        <div style="display:flex;gap:8px;">
          <input id="ext-sub-url" class="live-search-input" style="margin:0;" placeholder="Cargar URL .SRT o .VTT externa...">
          <button class="btn-vesper-primary" id="ext-sub-load" style="height:38px;padding:0 16px;font-size:12px;">Cargar</button>
        </div>
      </div>`;
  } else if (state.modal === 'speed') {
    body = `
      <div class="modal-card" style="padding:18px 22px;border-radius:22px;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:nowrap;">
          ${[0.5, 0.75, 1.0, 1.25, 1.5, 2.0]
            .map((s) => {
              const active = Math.abs(state.playerSpeed - s) < 0.01;
              return `<button class="season-tab ${active ? 'active' : ''}" data-spd="${s}" style="padding:8px 16px;">${active ? '✓ ' : ''}${s.toFixed(s % 1 === 0 ? 1 : 2).replace(/0$/, '')}x</button>`;
            })
            .join('')}
        </div>
      </div>`;
  } else if (state.modal === 'add_m3u') {
    body = `
      <div class="modal-card" style="width:480px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <h3 style="font-size:18px;font-weight:800;">Agregar lista M3U personalizada</h3>
          <button class="ctrl-icon-btn" id="m-close">✕</button>
        </div>
        <input id="m3u-name" class="live-search-input" placeholder="Nombre del canal o lista (ej: Deportes Latino)">
        <input id="m3u-url" class="live-search-input" placeholder="https://... (URL de la lista M3U)">
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">
          <button class="btn-vesper-outline" id="m-close-2" style="height:38px;">Cancelar</button>
          <button class="btn-vesper-primary" id="m3u-save" style="height:38px;">Agregar lista</button>
        </div>
      </div>`;
  } else if (state.modal === 'person' && state.personDetail) {
    const pd = state.personDetail;
    body = `
      <div class="modal-card" style="width:min(940px,94vw);max-height:88vh;display:flex;flex-direction:column;">
        <div style="display:flex;gap:20px;align-items:flex-start;margin-bottom:20px;">
          ${pd.profile_url ? `<img src="${esc(cachedImg(pd.profile_url, 220))}" decoding="async" style="width:110px;height:146px;border-radius:16px;object-fit:cover;flex-shrink:0;border:1px solid var(--line);">` : ''}
          <div style="flex:1;min-width:0;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;">
              <div>
                <div class="hero-eyebrow" style="margin-bottom:4px;">ELENCO Y DIRECCIÓN</div>
                <h2 style="font-size:26px;font-weight:800;">${esc(pd.name)}</h2>
                <div style="font-size:12px;color:var(--muted);margin-top:3px;">${[pd.birthday, pd.place_of_birth].filter(Boolean).map(esc).join(' · ')}</div>
              </div>
              <button class="ctrl-icon-btn" id="m-close">${ico('close', 18)}</button>
            </div>
            <p style="font-size:13px;line-height:1.5;color:rgba(255,255,255,0.82);margin-top:10px;max-height:110px;overflow-y:auto;">${esc(pd.biography || 'Sin biografía disponible en español.')}</p>
          </div>
        </div>
        <div class="rail-title" style="margin-bottom:12px;">Filmografía (${pd.credits.length})</div>
        <div style="flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:14px;">
          ${pd.credits
            .map(
              (c) => `
            <div class="vesper-card" style="width:100%;" data-person-credit="${esc(c.id)}">
              <div class="card-poster-box" style="width:100%;height:192px;">
                ${c.poster_url ? `<img src="${esc(cachedImg(c.poster_url, 260))}" loading="lazy" decoding="async">` : ''}
                ${c.rating ? `<span class="card-rating-pill">★ ${esc(c.rating)}</span>` : ''}
              </div>
              <div class="card-title" style="font-size:12px;">${esc(c.title)}</div>
              <div class="card-sub">${esc(c.year || '')}</div>
            </div>`
            )
            .join('')}
        </div>
      </div>`;
  } else if (state.modal === 'profiles') {
    body = `
      <div class="modal-card" style="width:min(760px,94vw);text-align:center;padding:36px;">
        <div style="display:flex;justify-content:flex-end;"><button class="ctrl-icon-btn" id="m-close">✕</button></div>
        <h2 style="font-size:32px;font-weight:800;letter-spacing:-0.8px;">¿Quién está viendo?</h2>
        <p style="font-size:13.5px;color:var(--muted);margin-top:6px;">Mi Lista, Historial y tema Vesper cambian con tu perfil</p>
        <div class="profile-grid">
          ${state.profiles
            .map((p) => {
              const g = PROFILE_COLORS[p.colorIndex % PROFILE_COLORS.length];
              return `
                <div class="profile-tile ${p.id === state.activeProfileId ? 'active' : ''}" data-prof-id="${esc(p.id)}">
                  <div class="profile-big-avatar" style="background:linear-gradient(135deg,${g[0]},${g[1]})">${p.avatar}</div>
                  <div style="font-weight:800;font-size:15px;">${esc(p.name)}</div>
                </div>`;
            })
            .join('')}
          ${
            state.profiles.length < 6
              ? `<div class="profile-tile" id="add-profile-btn">
                  <div class="profile-big-avatar" style="background:rgba(255,255,255,0.06);border-style:dashed;">＋</div>
                  <div style="font-weight:700;font-size:14px;color:var(--muted);">Agregar perfil</div>
                </div>`
              : ''
          }
        </div>
      </div>`;
  } else if (state.modal === 'services_hub') {
    const activeSlot = SERVICE_SLOTS[state.serviceHubIdx] || SERVICE_SLOTS[1];
    body = `
      <div class="modal-card" style="width:min(1120px,95vw);height:min(740px,90vh);display:flex;flex-direction:column;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:2px;color:var(--accent);">VESPER STREAMING HUB</div>
            <h2 style="font-size:24px;font-weight:800;">Explorar por plataforma</h2>
          </div>
          <button class="ctrl-icon-btn" id="m-close">✕</button>
        </div>
        <div class="service-rail" style="margin-bottom:16px;flex-shrink:0;">
          ${SERVICE_SLOTS.filter((s) => s.id !== 'all')
            .map((s, idx) => {
              const realIdx = idx + 1;
              return `
                <button class="service-card ${state.serviceHubIdx === realIdx ? 'active' : ''}" data-hub-idx="${realIdx}">
                  ${s.logo ? `<img src="${s.logo}" alt="${esc(s.label)}">` : `<span style="color:${s.color};font-weight:800;">${esc(s.label)}</span>`}
                </button>`;
            })
            .join('')}
        </div>
        <div style="flex:1;overflow-y:auto;">
          <div style="font-size:13px;color:var(--muted);margin-bottom:10px;">Catálogo destacado en ${esc(activeSlot.label)}</div>
          ${
            state.serviceHubRows.length
              ? state.serviceHubRows.map((r) => renderRailHtml(r.title, r.items)).join('')
              : `<div style="padding:40px;text-align:center;"><div class="spinner"></div>Cargando ${esc(activeSlot.label)}...</div>`
          }
        </div>
      </div>`;
  } else if (state.modal === 'settings') {
    const profile = getActiveProfile();
    const grad = PROFILE_COLORS[profile.colorIndex % PROFILE_COLORS.length];
    const activePal = VESPER_PALETTES.find((p) => p.id === state.themeId) || VESPER_PALETTES[4];
    const activeAtmo = ATMOSPHERES.find((a) => a.id === state.atmosphere) || ATMOSPHERES[0];

    const navGroups = [
      {
        label: 'PARA TI',
        items: [
          { idx: 0, icon: 'palette', title: 'Look & theme', sub: 'Tema, atmósfera e Inicio' },
          { idx: 1, icon: 'grid', title: 'Servicios', sub: 'Netflix, Apple TV+ y más' },
        ],
      },
      {
        label: 'BIBLIOTECA',
        items: [
          { idx: 2, icon: 'user', title: 'Mi cuenta', sub: 'Tu perfil en este equipo' },
          { idx: 3, icon: 'bookmark', title: 'Mi lista', sub: 'Historial y favoritos' },
          { idx: 4, icon: 'puzzle', title: 'Addons', sub: 'Xtream, M3U y Stremio' },
        ],
      },
      {
        label: 'SISTEMA',
        items: [
          { idx: 5, icon: 'tune', title: 'Configuración global', sub: 'GPU, TMDB e Identidad' },
          { idx: 6, icon: 'shield', title: 'Diagnóstico', sub: 'Motor Magis y estado' },
        ],
      },
    ];

    const atmoIcons: Record<string, string> = {
      cinema: 'film',
      none: 'ban',
      snow: 'snow',
      rain: 'rain',
      embers: 'flame',
      bloom: 'star',
      autumn: 'hub',
      christmas: 'star_fill',
    };

    let panelHtml = '';
    if (state.settingsTab === 0) {
      panelHtml = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:22px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:6px;">LOOK & THEME</div>
            <h2 style="font-size:28px;font-weight:800;letter-spacing:-0.6px;margin-bottom:5px;">Mira y siente</h2>
            <p style="font-size:13px;color:var(--muted);">El tema tiñe el cristal, el foco y los servicios de Inicio.</p>
          </div>
          <button class="ctrl-icon-btn" id="m-close-panel">${ico('close', 18)}</button>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="font-size:10.5px;font-weight:800;letter-spacing:1.8px;color:var(--muted);">TEMA</div>
          <div style="font-size:12px;font-weight:800;color:var(--accent);">${activePal.name}</div>
        </div>
        <div class="palette-grid">
          ${VESPER_PALETTES.map(
            (p) => `
            <div class="palette-card ${state.themeId === p.id ? 'active' : ''}" data-pal="${p.id}">
              <div class="palette-swatch" style="background:radial-gradient(circle at 35% 35%, #fff, ${p.accent} 45%, ${p.deep});box-shadow:0 0 18px rgba(${p.rgb},0.55);"></div>
              <div style="font-weight:800;font-size:13.5px;color:${state.themeId === p.id ? 'var(--accent)' : '#fff'};">${p.name}</div>
              ${state.themeId === p.id ? '<span class="palette-check">✓</span>' : ''}
            </div>`
          ).join('')}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
          <div style="font-size:10.5px;font-weight:800;letter-spacing:1.8px;color:var(--muted);">ATMÓSFERA</div>
          <div style="font-size:12px;font-weight:800;color:var(--accent);">${activeAtmo.label}</div>
        </div>
        <div class="atmo-grid">
          ${ATMOSPHERES.map(
            (a) => `<button class="atmo-pill ${state.atmosphere === a.id ? 'active' : ''}" data-atmo="${a.id}">${ico(atmoIcons[a.id] || 'film', 15)} ${a.label}</button>`
          ).join('')}
        </div>
        <div style="margin-top:24px;">
          <div style="font-size:10.5px;font-weight:800;letter-spacing:1.8px;color:var(--muted);margin-bottom:8px;">ESTILO DE BARRA DE NAVEGACIÓN (DOCK)</div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:14px;">
            ${[
              { id: 'liquid', name: 'Liquid Glass', desc: 'Flotante + micro-animaciones' },
              { id: 'duotone', name: 'Logo + Duotono', desc: 'Logo animado e íconos color' },
            ]
              .map(
                (ds) => `
              <div class="source-card-row ${state.dockStyle === ds.id ? 'active' : ''}" data-dock-style="${ds.id}" style="flex-direction:column;align-items:flex-start;gap:3px;padding:12px;">
                <div style="font-weight:800;font-size:13px;color:${state.dockStyle === ds.id ? 'var(--accent)' : '#fff'};">${ds.name} ${state.dockStyle === ds.id ? '✓' : ''}</div>
                <div style="font-size:11px;color:var(--muted);">${ds.desc}</div>
              </div>`
              )
              .join('')}
          </div>
          <div class="source-card-row" id="set-dock-autohide-row" style="justify-content:space-between;cursor:pointer;">
            <div>
              <div style="font-weight:800;font-size:13px;">Auto-ocultar Dock inferior (Modo Cine)</div>
              <div style="font-size:11px;color:var(--muted);margin-top:2px;">También puedes cambiarlo rápido desde el botoncito al final del Dock</div>
            </div>
            <span class="vesper-pill ${state.dockAutoHide ? 'active' : ''}" style="height:28px;font-size:11px;pointer-events:none;">${state.dockAutoHide ? 'Auto-ocultable' : 'Siempre visible'}</span>
          </div>
        </div>
        <div style="margin-top:24px;">
          <div style="font-size:10.5px;font-weight:800;letter-spacing:1.8px;color:var(--muted);margin-bottom:8px;">FONDO PERSONALIZADO (VESPER v1.5)</div>
          <div style="display:flex;gap:8px;">
            <input id="set-wallpaper-url" class="live-search-input" style="margin:0;flex:1;" placeholder="Pegá una URL de imagen para fondo personalizado (vacío = automático)" value="${esc(state.customWallpaper)}">
            <button class="btn-vesper-primary" id="set-wallpaper-save" style="height:38px;padding:0 16px;font-size:12px;">Guardar</button>
          </div>
        </div>`;
    } else if (state.settingsTab === 1) {
      panelHtml = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:6px;">SERVICIOS</div>
            <h2 style="font-size:26px;font-weight:800;">Plataformas de Inicio</h2>
          </div>
          <button class="ctrl-icon-btn" id="m-close-panel">${ico('close', 18)}</button>
        </div>
        <p style="font-size:13px;color:var(--muted);margin-bottom:18px;">Elegí qué plataforma explorar directamente desde Super TV.</p>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">
          ${SERVICE_SLOTS.filter((s) => s.id !== 'all')
            .map(
              (s, idx) => `
            <button class="service-card" style="width:100%;height:78px;" data-set-hub="${idx + 1}">
              ${s.logo ? `<img src="${s.logo}" alt="${esc(s.label)}">` : `<span style="color:${s.color};font-weight:800;">${esc(s.label)}</span>`}
            </button>`
            )
            .join('')}
        </div>`;
    } else if (state.settingsTab === 2) {
      panelHtml = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:6px;">MI CUENTA</div>
            <h2 style="font-size:26px;font-weight:800;">Tu perfil en este equipo</h2>
          </div>
          <button class="ctrl-icon-btn" id="m-close-panel">${ico('close', 18)}</button>
        </div>
        <div class="ls-section">
          <div class="ls-row"><span>Perfil activo</span><strong>${esc(profile.name)}</strong></div>
          <div class="ls-row"><span>Tema personal</span><strong>${activePal.name}</strong></div>
          <div class="ls-row"><span>Títulos en Mi Lista</span><strong>${state.watchlist.length}</strong></div>
          <div class="ls-row"><span>Vistos recientemente</span><strong>${state.history.length}</strong></div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn-vesper-primary" id="set-open-profiles">Cambiar o administrar perfiles</button>
          <button class="btn-vesper-outline" id="set-export-backup">Exportar copia de seguridad (.json)</button>
          <button class="btn-vesper-outline" id="set-import-backup">Restaurar copia (.json)</button>
        </div>`;
    } else if (state.settingsTab === 3) {
      panelHtml = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:6px;">MI LISTA</div>
            <h2 style="font-size:26px;font-weight:800;">Guardados (${state.watchlist.length})</h2>
          </div>
          <button class="ctrl-icon-btn" id="m-close-panel">${ico('close', 18)}</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(135px,1fr));gap:14px;">
          ${state.watchlist
            .map(
              (it) => `
            <div class="vesper-card" style="width:100%;" data-wl-id="${esc(it.id)}">
              <div class="card-poster-box" style="width:100%;height:195px;">${it.poster_url ? `<img src="${esc(cachedImg(it.poster_url, 260))}" loading="lazy" decoding="async">` : ''}</div>
              <div class="card-title">${esc(it.title)}</div>
            </div>`
            )
            .join('')}
        </div>`;
    } else if (state.settingsTab === 4) {
      panelHtml = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:18px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:6px;">ADDONS Y FUENTES</div>
            <h2 style="font-size:26px;font-weight:800;">Xtream, M3U y TV en vivo</h2>
          </div>
          <button class="ctrl-icon-btn" id="m-close-panel">${ico('close', 18)}</button>
        </div>
        <button class="btn-vesper-primary" id="set-add-m3u">${ico('plus_circle', 15)} Agregar nueva lista M3U</button>
        <div style="margin-top:22px;">
          <div style="font-size:10.5px;font-weight:800;letter-spacing:1.8px;color:var(--muted);margin-bottom:8px;">COMPLEMENTOS DE LISTAS DE STREMIO (MDBList, Trakt, AIOLists · máx. 6)</div>
          <div style="display:flex;gap:8px;margin-bottom:10px;">
            <input id="set-stremio-url" class="live-search-input" style="margin:0;flex:1;" placeholder="https://.../manifest.json">
            <button class="btn-vesper-primary" id="set-stremio-add" style="height:38px;padding:0 16px;font-size:12px;">Agregar</button>
          </div>
          ${state.stremioAddons
            .map(
              (u, i) => `<div class="source-card-row" style="margin-bottom:6px;padding:10px 14px;">
                <span style="color:var(--accent);">${ico('puzzle', 15)}</span>
                <div style="flex:1;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(u)}</div>
                <button class="player-top-btn" data-del-stremio="${i}" style="color:var(--danger);">Quitar</button>
              </div>`
            )
            .join('')}
        </div>
        <div style="margin-top:18px;display:flex;flex-direction:column;gap:8px;">
          ${(state.snapshot?.live_categories || [])
            .map((c) => `<div class="source-card-row"><span>${ico('tv', 16)}</span><div style="flex:1;font-weight:700;">${esc(c.name)}</div><span style="font-size:12px;color:var(--muted);">${c.count > 0 ? `${c.count} canales` : 'Motor Magis'}</span></div>`)
            .join('')}
        </div>`;
    } else if (state.settingsTab === 5) {
      const gpus = [
        { id: 'auto', name: 'Automático (Recomendado)', desc: 'Detecta NVIDIA, AMD o Intel (hwdec=auto-safe)' },
        { id: 'nvdec', name: 'NVIDIA GPU (NVDEC / CUDA)', desc: 'Ideal para GeForce GT 1030, GTX y RTX' },
        { id: 'd3d11', name: 'Direct3D 11 (Universal Windows)', desc: 'Compatible con cualquier tarjeta gráfica moderna o integrada' },
        { id: 'dxva2', name: 'DXVA2 (Gráficas antiguas)', desc: 'Para GPUs clásicas Intel HD / Radeon / GeForce antiguas' },
        { id: 'cpu', name: 'Solo Procesador (CPU)', desc: 'Decodificación por software si tu GPU tiene drivers viejos' },
      ];
      panelHtml = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:18px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:6px;">CONFIGURACIÓN GLOBAL</div>
            <h2 style="font-size:26px;font-weight:800;">Tarjeta Gráfica (GPU) y Motor</h2>
          </div>
          <button class="ctrl-icon-btn" id="m-close-panel">${ico('close', 18)}</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${
            state.detectedGpu
              ? `<div class="source-card-row" style="border-color:var(--accent);background:rgba(56,189,248,0.08);">
                  <div style="flex:1;">
                    <div style="font-size:11px;font-weight:800;color:var(--accent);text-transform:uppercase;letter-spacing:0.6px;">GPU detectada automáticamente</div>
                    <div style="font-weight:800;font-size:14px;margin-top:2px;">${esc(state.detectedGpu.name)}</div>
                    <div style="font-size:11.5px;color:var(--muted);margin-top:2px;">${esc(state.detectedGpu.vendor)} · Perfil sugerido: ${esc(state.detectedGpu.tier)} (${esc(state.detectedGpu.recommended_hwdec)})</div>
                  </div>
                </div>`
              : ''
          }
          ${gpus
            .map(
              (g) => `
            <div class="source-card-row ${state.gpuMode === g.id ? 'active' : ''}" data-gpu="${g.id}">
              <div style="flex:1;">
                <div style="font-weight:800;font-size:13.5px;color:${state.gpuMode === g.id ? 'var(--accent)' : '#fff'};">${g.name}</div>
                <div style="font-size:11.5px;color:var(--muted);margin-top:2px;">${g.desc}</div>
              </div>
              ${state.gpuMode === g.id ? '<span class="palette-check">✓</span>' : ''}
            </div>`
            )
            .join('')}
        <div style="margin-top:22px;">
          <div style="font-size:10.5px;font-weight:800;letter-spacing:1.8px;color:var(--muted);margin-bottom:8px;">MODO DE INICIO RÁPIDO / BÚFER (FAST STREAM ENGINE)</div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">
            ${[
              { id: 'instant', name: 'Instantáneo', desc: 'Arranca lo antes posible (menor espera)' },
              { id: 'balanced', name: 'Equilibrado', desc: 'Balance entre inicio y estabilidad' },
              { id: 'stable', name: 'Estable', desc: 'Mayor reserva para redes inestables' },
            ]
              .map(
                (bp) => `
              <div class="source-card-row ${state.bufferProfile === bp.id ? 'active' : ''}" data-buf-profile="${bp.id}" style="flex-direction:column;align-items:flex-start;gap:3px;padding:12px;">
                <div style="font-weight:800;font-size:13px;color:${state.bufferProfile === bp.id ? 'var(--accent)' : '#fff'};">${bp.name} ${state.bufferProfile === bp.id ? '✓' : ''}</div>
                <div style="font-size:11px;color:var(--muted);">${bp.desc}</div>
              </div>`
              )
              .join('')}
          </div>
        </div>
        </div>`;
    } else {
      const snap = state.snapshot;
      panelHtml = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:18px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:6px;">DIAGNÓSTICO</div>
            <h2 style="font-size:26px;font-weight:800;">Estado del sistema y Magis</h2>
          </div>
          <button class="ctrl-icon-btn" id="m-close-panel">${ico('close', 18)}</button>
        </div>
        <div class="ls-section">
          <div class="ls-row"><span>Motor Magis local (XuperTV)</span><strong>${snap?.magis_ready ? 'Conectado' : 'No detectado'}</strong></div>
          <div class="ls-row"><span>Películas StarLatino + TMDB + Magis</span><strong>${snap?.total_movies || 0}</strong></div>
          <div class="ls-row"><span>Series totales</span><strong>${snap?.total_series || 0}</strong></div>
          <div class="ls-row"><span>Canales TV en vivo cargados</span><strong>${snap?.total_live || 0}</strong></div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;">
          <button class="btn-vesper-primary" id="diag-identity">${ico('shield', 15)} Nueva identidad Magis</button>
          <button class="btn-vesper-outline" id="diag-reload">Recargar todos los catálogos</button>
        </div>`;
    }

    body = `
      <div class="settings-shell">
        <div class="settings-rail">
          <div style="display:flex;align-items:center;gap:8px;">
            <button class="ctrl-icon-btn" id="m-close">${ico('back', 18)}</button>
            <span style="font-size:11.5px;font-weight:800;letter-spacing:2px;color:rgba(255,255,255,0.72);">VESPER SETTINGS</span>
          </div>
          <div class="settings-profile-card">
            <div class="avatar-circle" style="width:42px;height:42px;background:linear-gradient(135deg,${grad[0]},${grad[1]});cursor:default;">${profile.avatar}</div>
            <div style="flex:1;min-width:0;">
              <div style="font-size:13.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(profile.name)}</div>
              <div style="font-size:10.5px;color:var(--muted);">Activo · ${activePal.name}</div>
            </div>
            <button class="vesper-pill" id="rail-switch-profile" style="height:28px;padding:0 11px;font-size:11px;">Cambiar</button>
          </div>
          ${navGroups
            .map(
              (grp) => `
            <div class="settings-group-lbl">${grp.label}</div>
            ${grp.items
              .map(
                (it) => `
              <button class="settings-nav-btn ${state.settingsTab === it.idx ? 'active' : ''}" data-stab="${it.idx}">
                <span>${ico(it.icon, 17)}</span>
                <div>
                  <div class="settings-nav-title">${it.title}</div>
                  <div class="settings-nav-sub">${it.sub}</div>
                </div>
              </button>`
              )
              .join('')}`
            )
            .join('')}
        </div>
        <div class="settings-body">${panelHtml}</div>
      </div>`;
  }

  const isBottomSheet =
    state.modal === 'speed' ||
    state.modal === 'audio' ||
    state.modal === 'subs' ||
    state.modal === 'servers';
  root.innerHTML = `<div class="modal-backdrop ${isBottomSheet ? 'bottom-sheet' : ''}" id="modal-bg">${body}</div>`;

  const close = () => {
    state.modal = null;
    renderModal();
  };
  document.getElementById('modal-bg')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) close();
  });
  document.getElementById('m-close')?.addEventListener('click', close);
  document.getElementById('m-close-2')?.addEventListener('click', close);
  document.getElementById('m-close-panel')?.addEventListener('click', close);
  document.getElementById('rail-switch-profile')?.addEventListener('click', () => {
    state.modal = 'profiles';
    renderModal();
  });
  document.getElementById('set-open-profiles')?.addEventListener('click', () => {
    state.modal = 'profiles';
    renderModal();
  });
  root.querySelectorAll<HTMLElement>('[data-set-hub]').forEach((el) => {
    el.addEventListener('click', () => {
      state.modal = 'services_hub';
      loadServiceHubPreview(Number(el.dataset.setHub || 1));
      renderModal();
    });
  });

  // Source picker events
  root.querySelectorAll<HTMLElement>('[data-pick-src]').forEach((el) => {
    el.addEventListener('click', () => {
      state.sourceFilter = el.dataset.pickSrc || 'primary';
      close();
      refreshCatalogView();
    });
  });

  // Search events
  const sInput = document.getElementById('global-search-input') as HTMLInputElement | null;
  if (sInput) {
    let t: number | null = null;
    sInput.addEventListener('input', () => {
      state.searchQuery = sInput.value;
      if (t) clearTimeout(t);
      t = window.setTimeout(async () => {
        state.searchResults = await invoke<MediaItem[]>('search_catalog', { query: state.searchQuery }).catch(() => []);
        renderModal();
        const inp = document.getElementById('global-search-input') as HTMLInputElement | null;
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      }, 180);
    });
  }
  const searchMap = new Map(state.searchResults.map((i) => [i.id, i]));
  root.querySelectorAll<HTMLElement>('[data-search-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const it = searchMap.get(card.dataset.searchId || '');
      if (it) {
        close();
        openDetail(it);
      }
    });
  });

  // Lossless Scaling 3.1 (2-tab) events
  const collectScaling = (forceEnable?: boolean) => {
    const fgEl = document.getElementById('ls-fg') as HTMLSelectElement | null;
    const fpsEl = document.getElementById('ls-fps') as HTMLSelectElement | null;
    const typeEl = document.getElementById('ls-type') as HTMLSelectElement | null;
    const a4kEl = document.getElementById('ls-a4k') as HTMLSelectElement | null;
    const sharpEl = document.getElementById('ls-sharp') as HTMLInputElement | null;
    const hdrEl = document.getElementById('ls-hdr') as HTMLInputElement | null;
    const drawEl = document.getElementById('ls-drawfps') as HTMLInputElement | null;

    state.scaling = {
      enabled: forceEnable !== undefined ? forceEnable : state.scaling.enabled,
      frame_gen: fgEl ? fgEl.value : state.scaling.frame_gen,
      target_fps: fpsEl ? Number(fpsEl.value) : state.scaling.target_fps,
      scaling_type: typeEl ? typeEl.value : state.scaling.scaling_type,
      anime4k_size: a4kEl ? a4kEl.value : state.scaling.anime4k_size,
      sharpness: sharpEl ? Number(sharpEl.value) : state.scaling.sharpness,
      hdr_support: hdrEl ? hdrEl.checked : state.scaling.hdr_support,
      draw_fps: drawEl ? drawEl.checked : state.scaling.draw_fps,
    };
    const fgModeEl = document.getElementById('ls-fg-mode') as HTMLSelectElement | null;
    const multEl = document.getElementById('ls-mult') as HTMLSelectElement | null;
    const flowEl = document.getElementById('ls-flow') as HTMLInputElement | null;
    const perfEl = document.getElementById('ls-perf') as HTMLInputElement | null;
    const capEl = document.getElementById('ls-cap') as HTMLSelectElement | null;
    const qEl = document.getElementById('ls-queue') as HTMLSelectElement | null;
    const clipEl = document.getElementById('ls-clip-cur') as HTMLInputElement | null;
    const scaleCurEl = document.getElementById('ls-scale-cur') as HTMLInputElement | null;
    const smodeEl = document.getElementById('ls-smode') as HTMLSelectElement | null;
    const sfitEl = document.getElementById('ls-sfit') as HTMLSelectElement | null;
    const syncEl = document.getElementById('ls-sync') as HTMLSelectElement | null;
    const latEl = document.getElementById('ls-lat') as HTMLSelectElement | null;
    const gsyncEl = document.getElementById('ls-gsync') as HTMLInputElement | null;
    const multiEl = document.getElementById('ls-multi') as HTMLInputElement | null;

    state.scalingExtra = {
      lsfg3Mode: fgModeEl ? fgModeEl.value : state.scalingExtra.lsfg3Mode,
      lsfg3Mult: multEl ? Number(multEl.value) : state.scalingExtra.lsfg3Mult,
      flowScale: flowEl ? Number(flowEl.value) : state.scalingExtra.flowScale,
      perfMode: perfEl ? perfEl.checked : state.scalingExtra.perfMode,
      captureApi: capEl ? capEl.value : state.scalingExtra.captureApi,
      queueTarget: qEl ? Number(qEl.value) : state.scalingExtra.queueTarget,
      clipCursor: clipEl ? clipEl.checked : state.scalingExtra.clipCursor,
      scaleCursor: scaleCurEl ? scaleCurEl.checked : state.scalingExtra.scaleCursor,
      scalingMode: smodeEl ? smodeEl.value : state.scalingExtra.scalingMode,
      fitMode: sfitEl ? sfitEl.value : state.scalingExtra.fitMode,
      syncMode: syncEl ? syncEl.value : state.scalingExtra.syncMode,
      maxLatency: latEl ? Number(latEl.value) : state.scalingExtra.maxLatency,
      gsync: gsyncEl ? gsyncEl.checked : state.scalingExtra.gsync,
      multiMonitor: multiEl ? multiEl.checked : state.scalingExtra.multiMonitor,
    };
    localStorage.setItem('supertv_scaling', JSON.stringify(state.scaling));
  };

  document.getElementById('ls-tab-0')?.addEventListener('click', () => {
    state.scalingTab = 0;
    renderModal();
  });
  document.getElementById('ls-tab-1')?.addEventListener('click', () => {
    state.scalingTab = 1;
    renderModal();
  });
  ['ls-fg', 'ls-fg-mode', 'ls-type', 'ls-flow', 'ls-sharp', 'ls-perf', 'ls-hdr', 'ls-gsync', 'ls-drawfps', 'ls-clip-cur', 'ls-scale-cur', 'ls-multi'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      collectScaling();
      renderModal();
    });
  });

  document.getElementById('ls-apply')?.addEventListener('click', async () => {
    const nextEnabled = !state.scaling.enabled;
    collectScaling(nextEnabled);
    try {
      const msg = await invoke<string>('mpv_apply_scaling', { opts: state.scaling });
      showToast(msg);
      renderModal();
      renderPlayerHud();
    } catch (e: any) {
      showToast(`${e}`);
    }
  });

  root.querySelectorAll<HTMLInputElement>('[data-shader-file]').forEach((cb) => {
    cb.addEventListener('change', async () => {
      const f = cb.dataset.shaderFile || '';
      if (cb.checked) state.customShaders.add(f);
      else state.customShaders.delete(f);
      const items: [string, number][] = [];
      root.querySelectorAll<HTMLInputElement>('[data-shader-file]').forEach((el) => {
        if (el.checked) items.push([el.dataset.shaderFile || '', Number(el.dataset.shaderInt || 0.45)]);
      });
      try {
        const msg = await invoke<string>('mpv_apply_custom_shaders', { items });
        showToast(msg);
        renderModal();
      } catch (e: any) {
        showToast(`${e}`);
      }
    });
  });

  document.getElementById('ls-clear-shaders')?.addEventListener('click', async () => {
    state.customShaders.clear();
    try {
      const msg = await invoke<string>('mpv_apply_custom_shaders', { items: [] });
      showToast(msg);
      renderModal();
    } catch {}
  });

  // Servers switch
  root.querySelectorAll<HTMLElement>('[data-srv-idx]').forEach((el) => {
    el.addEventListener('click', async () => {
      const idx = Number(el.dataset.srvIdx || 0);
      state.playerServerIdx = idx;
      const srv = state.playerServers[idx];
      close();
      if (!srv) return;
      const r = getPhysicalRect(null);
      await invoke('mpv_open', {
        url: srv.stream_url,
        userAgent: srv.http_headers['User-Agent'] || null,
        referer: srv.http_headers['Referer'] || null,
        isLive: state.playerIsLive,
        muted: false,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
      }).catch(() => {});
    });
  });

  // Audio / Sync
  document.getElementById('ad-minus')?.addEventListener('click', () => {
    state.playerAudioDelay = Math.max(-5, state.playerAudioDelay - 0.1);
    invoke('mpv_set_audio_delay', { sec: state.playerAudioDelay }).catch(() => {});
    renderModal();
  });
  document.getElementById('ad-plus')?.addEventListener('click', () => {
    state.playerAudioDelay = Math.min(5, state.playerAudioDelay + 0.1);
    invoke('mpv_set_audio_delay', { sec: state.playerAudioDelay }).catch(() => {});
    renderModal();
  });
  document.getElementById('ad-reset')?.addEventListener('click', () => {
    state.playerAudioDelay = 0;
    invoke('mpv_set_audio_delay', { sec: 0 }).catch(() => {});
    renderModal();
  });
  root.querySelectorAll<HTMLElement>('[data-aid]').forEach((el) => {
    el.addEventListener('click', () => {
      invoke('mpv_set_audio', { id: Number(el.dataset.aid) }).catch(() => {});
      close();
    });
  });

  // Subs
  document.getElementById('sd-minus')?.addEventListener('click', () => {
    state.playerSubDelay = Math.max(-15, state.playerSubDelay - 0.5);
    invoke('mpv_set_sub_delay', { sec: state.playerSubDelay }).catch(() => {});
    renderModal();
  });
  document.getElementById('sd-plus')?.addEventListener('click', () => {
    state.playerSubDelay = Math.min(15, state.playerSubDelay + 0.5);
    invoke('mpv_set_sub_delay', { sec: state.playerSubDelay }).catch(() => {});
    renderModal();
  });
  root.querySelectorAll<HTMLElement>('[data-sid]').forEach((el) => {
    el.addEventListener('click', () => {
      invoke('mpv_set_sub', { id: Number(el.dataset.sid) }).catch(() => {});
      close();
    });
  });
  document.getElementById('ext-sub-load')?.addEventListener('click', () => {
    const url = (document.getElementById('ext-sub-url') as HTMLInputElement)?.value.trim();
    if (url) {
      invoke('mpv_add_sub_url', { url }).catch(() => {});
      showToast('Subtítulo externo cargado');
      close();
    }
  });

  // Speed
  root.querySelectorAll<HTMLElement>('[data-spd]').forEach((el) => {
    el.addEventListener('click', () => {
      state.playerSpeed = Number(el.dataset.spd || 1);
      invoke('mpv_set_speed', { rate: state.playerSpeed }).catch(() => {});
      close();
      renderPlayerHud();
    });
  });

  // Add M3U
  document.getElementById('m3u-save')?.addEventListener('click', async () => {
    const name = (document.getElementById('m3u-name') as HTMLInputElement)?.value.trim();
    const url = (document.getElementById('m3u-url') as HTMLInputElement)?.value.trim();
    try {
      const cat = await invoke<LiveCategory>('add_custom_m3u', { name, url });
      if (state.snapshot) state.snapshot.live_categories.push(cat);
      showToast(`Lista agregada: ${cat.name} (${cat.count} canales)`);
      close();
      state.section = 'live';
      await loadLiveCategory(cat.id);
    } catch (e: any) {
      showToast(`${e}`);
    }
  });

  // Profiles
  root.querySelectorAll<HTMLElement>('[data-prof-id]').forEach((el) => {
    el.addEventListener('click', () => {
      state.activeProfileId = el.dataset.profId || 'p1';
      localStorage.setItem('supertv_active_profile', state.activeProfileId);
      const p = getActiveProfile();
      applyTheme(p.themeId);
      close();
      renderAll();
    });
  });
  document.getElementById('add-profile-btn')?.addEventListener('click', () => {
    const name = window.prompt('Nombre del nuevo perfil:', `Perfil ${state.profiles.length + 1}`);
    if (!name || !name.trim()) return;
    const p: UserProfile = {
      id: `p_${Date.now()}`,
      name: name.trim(),
      avatar: PROFILE_AVATARS[state.profiles.length % PROFILE_AVATARS.length],
      colorIndex: state.profiles.length % PROFILE_COLORS.length,
      themeId: state.themeId,
    };
    state.profiles.push(p);
    localStorage.setItem('supertv_profiles', JSON.stringify(state.profiles));
    state.activeProfileId = p.id;
    localStorage.setItem('supertv_active_profile', p.id);
    renderModal();
    renderTopBar();
  });

  // Services Hub
  root.querySelectorAll<HTMLElement>('[data-hub-idx]').forEach((el) => {
    el.addEventListener('click', () => loadServiceHubPreview(Number(el.dataset.hubIdx || 1)));
  });
  const hubItems = state.serviceHubRows.flatMap((r) => r.items);
  bindRailClicks(root, hubItems);

  // Settings
  root.querySelectorAll<HTMLElement>('[data-stab]').forEach((el) => {
    el.addEventListener('click', () => {
      state.settingsTab = Number(el.dataset.stab || 0);
      renderModal();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-pal]').forEach((el) => {
    el.addEventListener('click', () => {
      applyTheme(el.dataset.pal || 'glacier');
      renderModal();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-dock-style]').forEach((el) => {
    el.addEventListener('click', () => {
      state.dockStyle = el.dataset.dockStyle === 'duotone' ? 'duotone' : 'liquid';
      localStorage.setItem('supertv_dock_style', state.dockStyle);
      renderDock();
      renderModal();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-buf-profile]').forEach((el) => {
    el.addEventListener('click', () => {
      state.bufferProfile = (el.dataset.bufProfile as 'instant' | 'balanced' | 'stable') || 'instant';
      localStorage.setItem('supertv_buf_profile', state.bufferProfile);
      invoke('mpv_set_buffer_profile', { profile: state.bufferProfile }).catch(() => {});
      showToast(`Modo de inicio aplicado: ${state.bufferProfile === 'instant' ? 'Instantáneo' : state.bufferProfile === 'stable' ? 'Estable' : 'Equilibrado'}`);
      renderModal();
    });
  });
  document.getElementById('set-dock-autohide-row')?.addEventListener('click', () => {
    state.dockAutoHide = !state.dockAutoHide;
    localStorage.setItem('supertv_dock_autohide', state.dockAutoHide ? '1' : '0');
    applyDockClasses();
    renderModal();
  });
  root.querySelectorAll<HTMLElement>('[data-atmo]').forEach((el) => {
    el.addEventListener('click', () => {
      state.atmosphere = el.dataset.atmo || 'cinema';
      localStorage.setItem('supertv_atmo', state.atmosphere);
      renderModal();
    });
  });
  root.querySelectorAll<HTMLElement>('[data-gpu]').forEach((el) => {
    el.addEventListener('click', () => {
      state.gpuMode = el.dataset.gpu || 'auto';
      localStorage.setItem('supertv_gpu', state.gpuMode);
      invoke('mpv_set_gpu', { mode: state.gpuMode }).catch(() => {});
      showToast(`Modo GPU aplicado: ${state.gpuMode.toUpperCase()}`);
      renderModal();
    });
  });
  document.getElementById('set-add-m3u')?.addEventListener('click', () => {
    state.modal = 'add_m3u';
    renderModal();
  });
  document.getElementById('set-wallpaper-save')?.addEventListener('click', () => {
    const u = (document.getElementById('set-wallpaper-url') as HTMLInputElement)?.value.trim() || '';
    state.customWallpaper = u;
    localStorage.setItem('supertv_wallpaper', u);
    const bgEl = document.getElementById('global-backdrop');
    if (bgEl && u) bgEl.style.backgroundImage = `url('${u}')`;
    showToast(u ? 'Fondo personalizado guardado' : 'Fondo automático restaurado');
  });
  document.getElementById('set-stremio-add')?.addEventListener('click', async () => {
    const u = (document.getElementById('set-stremio-url') as HTMLInputElement)?.value.trim() || '';
    if (!u.startsWith('http')) {
      showToast('Ingresá una URL http/https válida de manifest.json');
      return;
    }
    if (state.stremioAddons.length >= 6) {
      showToast('Máximo 6 complementos Stremio');
      return;
    }
    state.stremioAddons = [...state.stremioAddons, u];
    localStorage.setItem('supertv_stremio_addons', JSON.stringify(state.stremioAddons));
    showToast('Cargando listas del complemento Stremio...');
    await refreshStremioAddons();
    renderModal();
  });
  root.querySelectorAll<HTMLElement>('[data-del-stremio]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.delStremio || 0);
      state.stremioAddons.splice(idx, 1);
      localStorage.setItem('supertv_stremio_addons', JSON.stringify(state.stremioAddons));
      await refreshStremioAddons();
      renderModal();
    });
  });
  document.getElementById('set-export-backup')?.addEventListener('click', () => {
    const payload = {
      themeId: state.themeId,
      atmosphere: state.atmosphere,
      gpuMode: state.gpuMode,
      customWallpaper: state.customWallpaper,
      profiles: state.profiles,
      watchlist: state.watchlist,
      history: state.history,
      stremioAddons: state.stremioAddons,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'supertv_vesper_backup.json';
    a.click();
    showToast('Copia de seguridad descargada (supertv_vesper_backup.json)');
  });
  document.getElementById('set-import-backup')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (data.themeId) applyTheme(data.themeId);
        if (data.atmosphere) {
          state.atmosphere = data.atmosphere;
          localStorage.setItem('supertv_atmo', state.atmosphere);
        }
        if (data.customWallpaper !== undefined) {
          state.customWallpaper = data.customWallpaper;
          localStorage.setItem('supertv_wallpaper', state.customWallpaper);
        }
        if (Array.isArray(data.profiles)) {
          state.profiles = data.profiles;
          localStorage.setItem('supertv_profiles', JSON.stringify(state.profiles));
        }
        if (Array.isArray(data.watchlist)) {
          state.watchlist = data.watchlist;
          saveWatchlist();
        }
        if (Array.isArray(data.stremioAddons)) {
          state.stremioAddons = data.stremioAddons;
          localStorage.setItem('supertv_stremio_addons', JSON.stringify(state.stremioAddons));
          refreshStremioAddons();
        }
        showToast('Copia de seguridad restaurada');
        renderAll();
      } catch {
        showToast('Archivo de copia de seguridad inválido');
      }
    };
    inp.click();
  });
  if (state.personDetail) {
    const credMap = new Map(state.personDetail.credits.map((c) => [c.id, c]));
    root.querySelectorAll<HTMLElement>('[data-person-credit]').forEach((card) => {
      card.addEventListener('click', () => {
        const it = credMap.get(card.dataset.personCredit || '');
        if (it) {
          close();
          openDetail(it);
        }
      });
    });
  }
  const wlMap = new Map(state.watchlist.map((w) => [w.id, w]));
  root.querySelectorAll<HTMLElement>('[data-wl-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const it = wlMap.get(card.dataset.wlId || '');
      if (it) {
        close();
        openDetail(it);
      }
    });
  });
  document.getElementById('diag-identity')?.addEventListener('click', async () => {
    showToast('Generando nueva identidad y cargando categorías Magis...');
    try {
      const cats = await invoke<LiveCategory[]>('magis_reset_identity');
      if (state.snapshot) {
        state.snapshot.live_categories = cats;
        state.snapshot.magis_ready = true;
      }
      const magisCount = cats.filter((c) => c.is_magis).length;
      showToast(`Nueva identidad aplicada · ${magisCount} categorías Magis TV cargadas`);
      renderModal();
    } catch (e: any) {
      showToast(`${e}`);
    }
  });
  document.getElementById('diag-reload')?.addEventListener('click', async () => {
    close();
    state.loading = true;
    renderAll();
    state.snapshot = await invoke<CatalogSnapshot>('load_all_catalogs');
    state.loading = false;
    renderAll();
    showToast('Catálogos recargados');
  });
}

/* ─────────────────────────── GLOBAL KEYBOARD & RESIZE ─────────────────────────── */
window.addEventListener('resize', () => {
  syncMpvRectNow();
});

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    state.modal = 'search';
    if (state.popularItems.length === 0) {
      invoke<MediaItem[]>('get_popular_items')
        .then((items) => {
          state.popularItems = items;
          if (state.modal === 'search') renderModal();
        })
        .catch(() => {});
    }
    renderModal();
    setTimeout(() => document.getElementById('global-search-input')?.focus(), 40);
    return;
  }
  if (state.modal) {
    if (e.key === 'Escape') {
      state.modal = null;
      renderModal();
    }
    return;
  }
  if (!state.playerOpen && state.section === 'live' && e.key.toLowerCase() === 'i') {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
      state.showNerdStats = !state.showNerdStats;
      updateNerdStatsOverlay();
      renderAll();
    }
    return;
  }
  if (state.playerOpen) {
    resetHideControlsTimer();
    if (e.key === ' ' || e.key.toLowerCase() === 'k') {
      e.preventDefault();
      invoke('mpv_toggle_pause').catch(() => {});
    } else if (e.key === 'ArrowRight') {
      invoke('mpv_seek', { seconds: 10, relative: true }).catch(() => {});
    } else if (e.key === 'ArrowLeft') {
      invoke('mpv_seek', { seconds: -10, relative: true }).catch(() => {});
    } else if (e.key === 'ArrowUp') {
      const v = Math.min(200, (state.playerStatus?.volume ?? 100) + 10);
      invoke('mpv_set_volume', { volume: v }).catch(() => {});
    } else if (e.key === 'ArrowDown') {
      const v = Math.max(0, (state.playerStatus?.volume ?? 100) - 10);
      invoke('mpv_set_volume', { volume: v }).catch(() => {});
    } else if (e.key.toLowerCase() === 'i') {
      state.showNerdStats = !state.showNerdStats;
      updateNerdStatsOverlay();
      renderPlayerHud();
    } else if (e.key.toLowerCase() === 'm') {
      const v = (state.playerStatus?.volume ?? 100) > 0 ? 0 : 100;
      invoke('mpv_set_volume', { volume: v }).catch(() => {});
    } else if (e.key.toLowerCase() === 'f' || e.key === 'F11') {
      e.preventDefault();
      invoke<boolean>('toggle_fullscreen').then((v) => {
        state.playerFullscreen = v;
        setTimeout(() => syncMpvRectNow(), 80);
      });
    } else if (e.key === 'Escape') {
      if (state.playerFullscreen) {
        invoke<boolean>('toggle_fullscreen').then((v) => {
          state.playerFullscreen = v;
          setTimeout(() => syncMpvRectNow(), 80);
        });
      } else {
        closeFullscreenPlayer();
      }
    }
    return;
  }
  if (state.detailItem && e.key === 'Escape') {
    closeDetail();
  }
});

/* ───────── DUAL-SCREEN CHANNEL 2, OFFLINE LIBRARY & XBOX/PS JOYSTICK (LIVING MODE) ───────── */
async function tuneSecondLiveChannel(ch: MediaItem) {
  state.liveSecondChannel = ch;
  const hole2 = document.getElementById('live-video-hole-2');
  if (hole2) {
    hole2.innerHTML = `<div class="player-center-card" style="position:absolute;font-size:12px;">Conectando ${esc(ch.title)}...</div>`;
  }
  try {
    const srv = await invoke<StreamServer>('resolve_live_channel', { channel: ch, isRetry: false });
    if (hole2) {
      hole2.innerHTML = `<div class="live-overlay-bottom" style="padding:10px 14px;"><div><span class="live-badge-red">CANAL 2</span><div class="live-ch-title" style="font-size:14px;">${esc(ch.title)}</div></div></div>`;
    }
    const r2 = getPhysicalRect(hole2);
    await invoke('mpv2_open', {
      url: srv.stream_url,
      userAgent: srv.http_headers['User-Agent'] || null,
      referer: srv.http_headers['Referer'] || null,
      muted: state.liveDualAudioSlot !== 2,
      x: r2.x,
      y: r2.y,
      w: r2.w,
      h: r2.h,
    });
  } catch (e: any) {
    if (hole2) {
      hole2.innerHTML = `<div class="player-center-card" style="position:absolute;font-size:12px;color:var(--danger);">⚠ ${esc(String(e))}</div>`;
    }
  }
}

async function openOfflineLibraryModal() {
  state.offlineDownloads = await invoke<OfflineDownloadRow[]>('list_offline_downloads').catch(() => []);
  const root = document.getElementById('modal-root');
  if (!root) return;
  const rowsHtml = state.offlineDownloads.length
    ? state.offlineDownloads
        .map((d) => {
          const pct = d.total_bytes > 0 ? Math.min(100, Math.round((d.downloaded_bytes / d.total_bytes) * 100)) : d.status === 'completed' ? 100 : 0;
          const mb = (d.downloaded_bytes / (1024 * 1024)).toFixed(1);
          const totMb = d.total_bytes > 0 ? ` / ${(d.total_bytes / (1024 * 1024)).toFixed(1)} MB` : ' MB';
          const statusLabel = d.status === 'completed' ? 'Listo sin internet' : d.status === 'downloading' ? `Descargando ${pct}%` : `Pausado (${pct}%)`;
          return `
            <div class="source-card-row" style="gap:12px;align-items:center;">
              <div style="width:44px;height:62px;border-radius:8px;overflow:hidden;background:rgba(255,255,255,0.08);flex-shrink:0;">
                ${d.poster_url ? `<img src="${esc(cachedImg(d.poster_url))}" style="width:100%;height:100%;object-fit:cover;">` : ''}
              </div>
              <div style="flex:1;min-width:0;">
                <div style="font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(d.title)}</div>
                <div style="font-size:11.5px;color:var(--muted);margin-top:2px;">${statusLabel} · ${mb}${totMb}</div>
                <div class="live-epg-bar" style="margin-top:6px;"><div class="live-epg-fill" style="width:${pct}%;"></div></div>
              </div>
              <div style="display:flex;gap:6px;">
                ${
                  d.status === 'completed'
                    ? `<button class="btn-vesper-primary" data-off-play="${esc(d.id)}" style="height:32px;padding:0 12px;font-size:12px;">Ver Offline</button>`
                    : d.status === 'downloading'
                    ? `<button class="vesper-pill" data-off-pause="${esc(d.id)}" style="height:32px;font-size:12px;">Pausar</button>`
                    : `<button class="btn-vesper-primary" data-off-resume="${esc(d.id)}" style="height:32px;padding:0 12px;font-size:12px;">Reanudar</button>`
                }
                <button class="vesper-pill" data-off-del="${esc(d.id)}" style="height:32px;font-size:12px;color:var(--danger);">Borrar</button>
              </div>
            </div>`;
        })
        .join('')
    : `<div style="padding:32px;text-align:center;color:var(--muted);font-size:13.5px;">Todavía no descargaste películas o capítulos.<br>Abre cualquier título y toca <b>Descargar</b> para verlo sin internet (con pausa y reanudación).</div>`;

  root.innerHTML = `
    <div class="modal-backdrop" id="off-backdrop">
      <div class="modal-panel" style="width:min(760px,92vw);max-height:82vh;display:flex;flex-direction:column;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <div>
            <div class="hero-eyebrow" style="margin-bottom:4px;">BIBLIOTECA SIN INTERNET · SQLITE</div>
            <h2 style="font-size:22px;font-weight:800;">Descargas y Base de Datos</h2>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="vesper-pill" id="off-export-db" style="height:34px;font-size:12px;">Respaldar supertv.db</button>
            <button class="ctrl-icon-btn" id="off-close">${ico('close', 18)}</button>
          </div>
        </div>
        <div style="overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:4px;">
          ${rowsHtml}
        </div>
      </div>
    </div>
  `;

  const closeOff = () => { root.innerHTML = ''; };
  document.getElementById('off-close')?.addEventListener('click', closeOff);
  document.getElementById('off-backdrop')?.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).id === 'off-backdrop') closeOff();
  });
  document.getElementById('off-export-db')?.addEventListener('click', async () => {
    try {
      const path = await invoke<string>('export_sqlite_backup');
      showToast(`Base de datos respaldada en: ${path}`);
    } catch (e: any) {
      showToast(`Error exportando DB: ${e}`);
    }
  });
  root.querySelectorAll<HTMLElement>('[data-off-play]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const d = state.offlineDownloads.find((x) => x.id === btn.dataset.offPlay);
      if (!d) return;
      closeOff();
      await openFullscreenPlayer({
        title: d.title,
        subtitle: 'Biblioteca Sin Internet (Local)',
        servers: [{ id: d.id, label: 'Archivo Local Offline', language: 'Latino', stream_url: d.file_path, http_headers: {}, verified: true }],
        isLive: false,
      });
    });
  });
  root.querySelectorAll<HTMLElement>('[data-off-pause]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await invoke('pause_offline_download').catch(() => {});
      state.playerDownloading = false;
      showToast('Descarga pausada');
      setTimeout(() => openOfflineLibraryModal(), 300);
    });
  });
  root.querySelectorAll<HTMLElement>('[data-off-resume]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const d = state.offlineDownloads.find((x) => x.id === btn.dataset.offResume);
      if (!d) return;
      try {
        await invoke('start_resumable_download', { id: d.id, title: d.title, posterUrl: d.poster_url || null, url: d.stream_url });
        state.playerDownloading = true;
        showToast(`Reanudando "${d.title}"...`);
        setTimeout(() => openOfflineLibraryModal(), 400);
      } catch (e: any) {
        showToast(`${e}`);
      }
    });
  });
  root.querySelectorAll<HTMLElement>('[data-off-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.offDel || '';
      await invoke('delete_offline_download', { id }).catch(() => {});
      showToast('Descarga eliminada');
      openOfflineLibraryModal();
    });
  });
}

function startGamepadLoop() {
  let lastAction = 0;
  let focusIdx = 0;
  window.addEventListener('gamepadconnected', (e: any) => {
    showToast(`Mando conectado: ${e.gamepad?.id?.slice(0, 32) || 'Joystick'} · Modo Living activo`);
  });

  const step = () => {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = Array.from(pads).find((p) => p && p.connected);
    if (gp) {
      const now = performance.now();
      if (now - lastAction > 180) {
        const axX = gp.axes[0] || 0;
        const axY = gp.axes[1] || 0;
        const up = gp.buttons[12]?.pressed || axY < -0.55;
        const down = gp.buttons[13]?.pressed || axY > 0.55;
        const left = gp.buttons[14]?.pressed || axX < -0.55;
        const right = gp.buttons[15]?.pressed || axX > 0.55;
        const btnA = gp.buttons[0]?.pressed;
        const btnB = gp.buttons[1]?.pressed;
        const btnX = gp.buttons[2]?.pressed;
        const btnLB = gp.buttons[4]?.pressed;
        const btnRB = gp.buttons[5]?.pressed;
        const btnLT = gp.buttons[6]?.pressed;
        const btnRT = gp.buttons[7]?.pressed;

        if (up || down || left || right || btnA || btnB || btnX || btnLB || btnRB || btnLT || btnRT) {
          lastAction = now;
          if (state.playerOpen) {
            resetHideControlsTimer();
            if (btnA || btnX) invoke('mpv_toggle_pause').catch(() => {});
            else if (btnB) closeFullscreenPlayer();
            else if (right || btnRT) invoke('mpv_seek', { seconds: 10, relative: true }).catch(() => {});
            else if (left || btnLT) invoke('mpv_seek', { seconds: -10, relative: true }).catch(() => {});
            else if (up) invoke('mpv_set_volume', { volume: Math.min(200, (state.playerStatus?.volume ?? 100) + 10) }).catch(() => {});
            else if (down) invoke('mpv_set_volume', { volume: Math.max(0, (state.playerStatus?.volume ?? 100) - 10) }).catch(() => {});
          } else {
            if (btnB) {
              if (state.modal) { state.modal = null; renderModal(); }
              else if (state.detailItem) closeDetail();
            } else if (btnLB && state.section === 'live') {
              document.getElementById('live-prev')?.click();
            } else if (btnRB && state.section === 'live') {
              document.getElementById('live-next')?.click();
            } else {
              const focusables = Array.from(
                document.querySelectorAll<HTMLElement>('.vesper-card, .live-row, .live-cat-row, .dock-tile, .btn-vesper-primary')
              ).filter((el) => el.offsetParent !== null);
              if (focusables.length > 0) {
                focusables.forEach((el) => el.classList.remove('gp-focus'));
                if (right || down) focusIdx = (focusIdx + 1) % focusables.length;
                else if (left || up) focusIdx = (focusIdx - 1 + focusables.length) % focusables.length;
                const target = focusables[focusIdx % focusables.length];
                if (target) {
                  target.classList.add('gp-focus');
                  target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
                  if (btnA) target.click();
                }
              }
            }
          }
        }
      }
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function showUpdateBanner(u: {
  current_version: string;
  latest_version: string;
  notes: string;
  download_url?: string | null;
  release_page_url: string;
}) {
  document.getElementById('supertv-update-banner')?.remove();
  const bar = document.createElement('div');
  bar.id = 'supertv-update-banner';
  bar.style.cssText =
    'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99999;padding:10px 16px;border-radius:14px;background:rgba(12,18,28,0.94);border:1px solid var(--accent);box-shadow:0 12px 34px rgba(0,0,0,0.65);backdrop-filter:blur(18px);display:flex;align-items:center;gap:12px;max-width:92vw;';
  bar.innerHTML = `
    <div style="font-size:12.5px;">
      <b style="color:var(--accent);">¡Nueva versión v${esc(u.latest_version)} disponible!</b>
      <span style="color:var(--muted);margin-left:6px;">(Tienes v${esc(u.current_version)})</span>
    </div>
    ${
      u.download_url
        ? `<button class="btn-vesper-primary" id="upd-install-now" style="height:30px;padding:0 12px;font-size:11.5px;">Actualizar ahora</button>`
        : `<a href="${esc(u.release_page_url)}" target="_blank" class="btn-vesper-primary" style="height:30px;padding:0 12px;font-size:11.5px;display:inline-flex;align-items:center;text-decoration:none;">Ver descarga</a>`
    }
    <button class="vesper-pill" id="upd-later" style="height:30px;font-size:11.5px;">Después</button>
  `;
  document.body.appendChild(bar);
  document.getElementById('upd-later')?.addEventListener('click', () => bar.remove());
  document.getElementById('upd-install-now')?.addEventListener('click', async () => {
    const btn = document.getElementById('upd-install-now');
    if (btn) btn.textContent = 'Descargando...';
    try {
      const msg = await invoke<string>('install_app_update', { downloadUrl: u.download_url });
      showToast(msg);
    } catch (e: any) {
      showToast(`Error actualizando: ${e}`);
      if (btn) btn.textContent = 'Reintentar';
    }
  });
}

/* ─────────────────────────── MOUNT ─────────────────────────── */
document.getElementById('app')!.innerHTML = `
  <div id="global-backdrop"></div>
  <canvas id="atmosphere-canvas"></canvas>
  <div id="shell">
    <header class="vesper-topbar" id="vesper-topbar"></header>
    <main id="stage"></main>
    <div class="vesper-dock-wrap" id="vesper-dock"></div>
  </div>
  <div id="detail-root"></div>
  <div id="player-hud"></div>
  <div id="modal-root"></div>
  <div id="toast"></div>
`;

bootApp();
