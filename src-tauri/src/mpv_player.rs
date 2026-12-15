use crate::models::{PlayerStatus, ScalingOptions, TrackInfo};
use libloading::{Library, Symbol};
use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_double, c_int, c_void};
use std::path::PathBuf;
use std::ptr;
use std::sync::Mutex;

#[cfg(windows)]
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
#[cfg(windows)]
use windows_sys::Win32::Graphics::Gdi::{ClientToScreen, GetStockObject, BLACK_BRUSH};
#[cfg(windows)]
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
#[cfg(windows)]
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, IsIconic, RegisterClassW, SetWindowPos,
    ShowWindow, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_HIDE, WNDCLASSW, WS_CLIPCHILDREN,
    WS_CLIPSIBLINGS, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_POPUP,
};

type MpvCreateFn = unsafe extern "C" fn() -> *mut c_void;
type MpvInitializeFn = unsafe extern "C" fn(*mut c_void) -> c_int;
type MpvSetOptionStringFn =
    unsafe extern "C" fn(*mut c_void, *const c_char, *const c_char) -> c_int;
type MpvSetPropertyStringFn =
    unsafe extern "C" fn(*mut c_void, *const c_char, *const c_char) -> c_int;
type MpvGetPropertyStringFn = unsafe extern "C" fn(*mut c_void, *const c_char) -> *mut c_char;
type MpvCommandFn = unsafe extern "C" fn(*mut c_void, *const *const c_char) -> c_int;
type MpvFreeFn = unsafe extern "C" fn(*mut c_void);
type MpvTerminateDestroyFn = unsafe extern "C" fn(*mut c_void);
type MpvSetPropertyDoubleFn =
    unsafe extern "C" fn(*mut c_void, *const c_char, c_int, *mut c_double) -> c_int;

const MPV_FORMAT_DOUBLE: c_int = 5;

#[derive(Clone, Copy, Default)]
struct VideoBounds {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    visible: bool,
}

struct MpvHandle {
    _lib: Library,
    ctx: *mut c_void,
    #[cfg(windows)]
    parent_hwnd: isize,
    #[cfg(windows)]
    video_hwnd: isize,
    bounds: VideoBounds,
    set_prop: MpvSetPropertyStringFn,
    get_prop: MpvGetPropertyStringFn,
    set_prop_double: MpvSetPropertyDoubleFn,
    command: MpvCommandFn,
    free: MpvFreeFn,
    destroy: MpvTerminateDestroyFn,
    active: bool,
    gpu_mode: String,
    shader_dir: PathBuf,
    shader_ver: u64,
}

unsafe impl Send for MpvHandle {}
unsafe impl Sync for MpvHandle {}

impl Drop for MpvHandle {
    fn drop(&mut self) {
        if !self.ctx.is_null() {
            unsafe { (self.destroy)(self.ctx) };
            self.ctx = ptr::null_mut();
        }
        #[cfg(windows)]
        if self.video_hwnd != 0 {
            unsafe {
                DestroyWindow(self.video_hwnd as HWND);
            }
            self.video_hwnd = 0;
        }
    }
}

pub struct MpvController {
    inner: Mutex<Option<MpvHandle>>,
}

impl MpvController {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }

    pub fn ensure_init(
        &self,
        parent_hwnd: isize,
        resource_dir: Option<PathBuf>,
    ) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        if guard.is_some() {
            return Ok(());
        }

        let dll_path = find_libmpv_dll(resource_dir.as_ref())
            .ok_or_else(|| "No se encontró libmpv-2.dll junto al ejecutable.".to_string())?;
        let shader_dir = find_shader_dir(resource_dir.as_ref());

        #[cfg(windows)]
        let video_hwnd = create_mpv_popup_hwnd()?;
        #[cfg(not(windows))]
        let video_hwnd: isize = 0;

        unsafe {
            let lib = Library::new(&dll_path)
                .map_err(|e| format!("Error cargando libmpv-2.dll ({:?}): {}", dll_path, e))?;

            let mpv_create: Symbol<MpvCreateFn> =
                lib.get(b"mpv_create\0").map_err(|e| e.to_string())?;
            let mpv_initialize: Symbol<MpvInitializeFn> =
                lib.get(b"mpv_initialize\0").map_err(|e| e.to_string())?;
            let mpv_set_option_string: Symbol<MpvSetOptionStringFn> = lib
                .get(b"mpv_set_option_string\0")
                .map_err(|e| e.to_string())?;
            let set_prop: MpvSetPropertyStringFn = *lib
                .get::<MpvSetPropertyStringFn>(b"mpv_set_property_string\0")
                .map_err(|e| e.to_string())?;
            let get_prop: MpvGetPropertyStringFn = *lib
                .get::<MpvGetPropertyStringFn>(b"mpv_get_property_string\0")
                .map_err(|e| e.to_string())?;
            let set_prop_double: MpvSetPropertyDoubleFn = *lib
                .get::<MpvSetPropertyDoubleFn>(b"mpv_set_property\0")
                .map_err(|e| e.to_string())?;
            let command: MpvCommandFn = *lib
                .get::<MpvCommandFn>(b"mpv_command\0")
                .map_err(|e| e.to_string())?;
            let free: MpvFreeFn = *lib
                .get::<MpvFreeFn>(b"mpv_free\0")
                .map_err(|e| e.to_string())?;
            let destroy: MpvTerminateDestroyFn = *lib
                .get::<MpvTerminateDestroyFn>(b"mpv_terminate_destroy\0")
                .map_err(|e| e.to_string())?;

            let ctx = mpv_create();
            if ctx.is_null() {
                return Err("mpv_create() devolvió null".to_string());
            }

            let set_opt = |k: &str, v: &str| {
                if let (Ok(ck), Ok(cv)) = (CString::new(k), CString::new(v)) {
                    mpv_set_option_string(ctx, ck.as_ptr(), cv.as_ptr());
                }
            };

            let wid_str = video_hwnd.to_string();
            set_opt("wid", &wid_str);
            // Smart GPU auto-detection: never force hardware GPU if user has no video card / basic adapter
            #[cfg(windows)]
            {
                let gpu = crate::gpu_detect::detect_primary_gpu();
                let low_name = gpu.name.to_lowercase();
                let has_real_gpu = !low_name.contains("microsoft basic")
                    && !low_name.contains("virtual")
                    && !low_name.contains("remote")
                    && gpu.vendor != "unknown";

                if has_real_gpu {
                    set_opt("vo", "gpu-next,gpu");
                    set_opt("gpu-api", "d3d11");
                    set_opt("gpu-context", "d3d11");
                    set_opt("d3d11-flip", "yes");
                    set_opt("hwdec", "d3d11va,auto-safe");
                    set_opt("tone-mapping", "bt.2446a");
                    set_opt("dither-depth", "auto");
                } else {
                    // PC without dedicated/integrated GPU driver: safe software path (no black screen)
                    set_opt("vo", "gpu,direct3d");
                    set_opt("hwdec", "no");
                }
            }
            #[cfg(not(windows))]
            {
                set_opt("vo", "gpu-next,gpu");
                set_opt("hwdec", "auto-safe");
                set_opt("tone-mapping", "bt.2446a");
                set_opt("dither-depth", "auto");
            }
            set_opt("vd-lavc-fast", "yes");
            set_opt("video-sync", "audio");
            set_opt("deinterlace", "auto");
            set_opt("tls-verify", "no");
            set_opt("cache", "yes");
            set_opt("cache-on-disk", "no");
            set_opt("cache-pause-initial", "no");
            set_opt("cache-pause-wait", "1.0");
            set_opt("cache-secs", "900");
            set_opt("stream-buffer-size", "4MiB");
            set_opt("demuxer-max-bytes", "384MiB");
            set_opt("demuxer-max-back-bytes", "96MiB");
            set_opt("demuxer-readahead-secs", "900");
            set_opt("demuxer-lavf-probesize", "1048576");
            set_opt("demuxer-lavf-analyzeduration", "1.5");
            set_opt("network-timeout", "10");
            set_opt(
                "demuxer-lavf-o",
                "reconnect=1,reconnect_streamed=1,reconnect_delay_max=4,reconnect_on_network_error=1",
            );
            set_opt("aid", "auto");
            set_opt("alang", "es-419,es-mx,lat,es,spa,en,eng");
            set_opt("audio-channels", "stereo");
            set_opt("audio-normalize-downmix", "yes");
            set_opt("audio-pitch-correction", "yes");
            set_opt("volume-max", "200");
            set_opt("keep-open", "no");
            set_opt("osc", "no");
            set_opt("osd-level", "0");

            let rc = mpv_initialize(ctx);
            if rc < 0 {
                destroy(ctx);
                return Err(format!("mpv_initialize falló con código {}", rc));
            }

            *guard = Some(MpvHandle {
                _lib: lib,
                ctx,
                #[cfg(windows)]
                parent_hwnd,
                #[cfg(windows)]
                video_hwnd,
                bounds: VideoBounds::default(),
                set_prop,
                get_prop,
                set_prop_double,
                command,
                free,
                destroy,
                active: false,
                gpu_mode: "auto".to_string(),
                shader_dir,
                shader_ver: 0,
            });
        }
        Ok(())
    }

    pub fn set_rect(&self, x: i32, y: i32, w: i32, h: i32, visible: bool) {
        let mut guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        let Some(mpv) = guard.as_mut() else { return };
        mpv.bounds = VideoBounds { x, y, w, h, visible };
        apply_window_bounds(mpv);
    }

    /// Called whenever the main Tauri window moves, resizes, minimizes, or focuses
    /// so the DWM-composited libmpv surface stays glued pixel-for-pixel behind WebView2.
    pub fn sync_bounds(&self) {
        let guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        let Some(mpv) = guard.as_ref() else { return };
        apply_window_bounds(mpv);
    }

    pub fn open(
        &self,
        url: &str,
        user_agent: Option<&str>,
        referer: Option<&str>,
        is_live: bool,
        muted: bool,
        start_sec: Option<f64>,
    ) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        let mpv = guard
            .as_mut()
            .ok_or_else(|| "Reproductor libmpv no inicializado".to_string())?;

        let ua = user_agent.unwrap_or("VLC/3.0.20 LibVLC/3.0.20");
        mpv_set_str(mpv, "user-agent", ua);
        if let Some(r) = referer {
            mpv_set_str(mpv, "referrer", r);
        } else {
            mpv_set_str(mpv, "referrer", "");
        }
        mpv_set_str(mpv, "cache-secs", if is_live { "12" } else { "600" });
        mpv_set_str(
            mpv,
            "demuxer-readahead-secs",
            if is_live { "12" } else { "600" },
        );
        mpv_set_str(
            mpv,
            "demuxer-lavf-probesize",
            if is_live { "524288" } else { "1048576" },
        );
        mpv_set_str(
            mpv,
            "demuxer-lavf-analyzeduration",
            if is_live { "0.6" } else { "1.5" },
        );
        if let Some(sec) = start_sec.filter(|&s| s > 5.0 && !is_live) {
            mpv_set_str(mpv, "start", &format!("{:.1}", sec));
        } else {
            mpv_set_str(mpv, "start", "none");
        }
        mpv_set_str(mpv, "mute", if muted { "yes" } else { "no" });
        mpv_set_str(mpv, "pause", "no");

        mpv_cmd(mpv, &["loadfile", url, "replace"])?;
        mpv.active = true;
        apply_window_bounds(mpv);
        Ok(())
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_mut() {
                let _ = mpv_cmd(mpv, &["stop"]);
                mpv.active = false;
                mpv.bounds.visible = false;
                apply_window_bounds(mpv);
            }
        }
    }

    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            *guard = None;
        }
    }

    pub fn toggle_pause(&self) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                let _ = mpv_cmd(mpv, &["cycle", "pause"]);
            }
        }
    }

    pub fn set_mute(&self, muted: bool) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                mpv_set_str(mpv, "mute", if muted { "yes" } else { "no" });
            }
        }
    }

    pub fn seek(&self, seconds: f64, relative: bool) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                let s = format!("{:.2}", seconds);
                let mode = if relative { "relative" } else { "absolute" };
                let _ = mpv_cmd(mpv, &["seek", &s, mode]);
            }
        }
    }

    pub fn set_volume(&self, vol: f64) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                let mut v = vol.clamp(0.0, 200.0);
                if let Ok(ck) = CString::new("volume") {
                    unsafe {
                        (mpv.set_prop_double)(mpv.ctx, ck.as_ptr(), MPV_FORMAT_DOUBLE, &mut v);
                    }
                }
                if v > 0.0 {
                    mpv_set_str(mpv, "mute", "no");
                }
            }
        }
    }

    pub fn set_speed(&self, rate: f64) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                mpv_set_str(mpv, "speed", &format!("{:.2}", rate.clamp(0.5, 2.5)));
            }
        }
    }

    pub fn set_fit_mode(&self, mode: i32) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                match mode {
                    1 => {
                        // Estirar 16:9
                        mpv_set_str(mpv, "keepaspect", "no");
                        mpv_set_str(mpv, "panscan", "0.0");
                    }
                    2 => {
                        // Zoom (cover)
                        mpv_set_str(mpv, "keepaspect", "yes");
                        mpv_set_str(mpv, "panscan", "1.0");
                    }
                    _ => {
                        // Ajustar (contain)
                        mpv_set_str(mpv, "keepaspect", "yes");
                        mpv_set_str(mpv, "panscan", "0.0");
                    }
                }
            }
        }
    }

    pub fn set_audio_delay(&self, sec: f64) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                mpv_set_str(mpv, "audio-delay", &format!("{:.2}", sec.clamp(-5.0, 5.0)));
            }
        }
    }

    pub fn set_sub_delay(&self, sec: f64) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                mpv_set_str(mpv, "sub-delay", &format!("{:.2}", sec.clamp(-15.0, 15.0)));
            }
        }
    }

    pub fn add_sub_url(&self, url: &str) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                let _ = mpv_cmd(mpv, &["sub-add", url, "select"]);
            }
        }
    }

    pub fn set_audio_track(&self, id: i64) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                mpv_set_str(mpv, "aid", &id.to_string());
            }
        }
    }

    pub fn set_sub_track(&self, id: i64) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                if id <= 0 {
                    mpv_set_str(mpv, "sid", "no");
                } else {
                    mpv_set_str(mpv, "sid", &id.to_string());
                }
            }
        }
    }

    pub fn set_gpu_mode(&self, mode: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_mut() {
                let hwdec = match mode {
                    "nvdec" | "nvidia" => "nvdec-copy,d3d11va-copy,auto-safe",
                    "d3d11" | "nvidia_legacy" | "amd" | "intel" => "d3d11va-copy,auto-safe",
                    "dxva2" => "dxva2-copy,auto-safe",
                    "cpu" => "no",
                    _ => "auto-safe",
                };
                mpv.gpu_mode = mode.to_string();
                mpv_set_str(mpv, "hwdec", hwdec);
            }
        }
    }

    /// Applies one of 3 startup/buffering profiles: "instant" | "balanced" | "stable"
    pub fn set_buffer_profile(&self, profile: &str) {
        if let Ok(guard) = self.inner.lock() {
            if let Some(mpv) = guard.as_ref() {
                match profile {
                    "instant" => {
                        mpv_set_str(mpv, "demuxer-lavf-probesize", "524288");
                        mpv_set_str(mpv, "demuxer-lavf-analyzeduration", "0.8");
                        mpv_set_str(mpv, "cache-pause-wait", "0.5");
                        mpv_set_str(mpv, "stream-buffer-size", "2MiB");
                    }
                    "stable" => {
                        mpv_set_str(mpv, "demuxer-lavf-probesize", "2097152");
                        mpv_set_str(mpv, "demuxer-lavf-analyzeduration", "2.5");
                        mpv_set_str(mpv, "cache-pause-wait", "3.0");
                        mpv_set_str(mpv, "stream-buffer-size", "8MiB");
                    }
                    _ => {
                        mpv_set_str(mpv, "demuxer-lavf-probesize", "1048576");
                        mpv_set_str(mpv, "demuxer-lavf-analyzeduration", "1.5");
                        mpv_set_str(mpv, "cache-pause-wait", "1.0");
                        mpv_set_str(mpv, "stream-buffer-size", "4MiB");
                    }
                }
            }
        }
    }

    pub fn apply_scaling(&self, opts: &ScalingOptions) -> Result<String, String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        let mpv = guard
            .as_mut()
            .ok_or_else(|| "Reproductor no inicializado".to_string())?;

        if !opts.enabled {
            mpv_set_str(mpv, "glsl-shaders", "");
            mpv_set_str(mpv, "vf", "");
            mpv_set_str(mpv, "scale", "bilinear");
            mpv_set_str(mpv, "deband", "no");
            return Ok("Escalado GPU desactivado".to_string());
        }

        let mut shaders: Vec<String> = Vec::new();
        let scale: &str;
        mpv.shader_ver += 1;
        let ver = mpv.shader_ver;

        let mut add_shader = |file_name: &str, intensity: f32| {
            let src_path = mpv.shader_dir.join(file_name);
            if let Ok(tpl) = std::fs::read_to_string(&src_path) {
                let rendered = tpl.replace(
                    "@INTENSITY@",
                    &format!("{:.2}", intensity.clamp(0.0, 1.0)),
                );
                let tmp = std::env::temp_dir()
                    .join(format!("supertv_tauri_{}_{}.glsl", file_name, ver));
                if std::fs::write(&tmp, rendered).is_ok() {
                    shaders.push(tmp.to_string_lossy().replace('\\', "/"));
                }
            }
        };

        let sharp = (opts.sharpness as f32 / 10.0).clamp(0.15, 1.0);
        match opts.scaling_type.as_str() {
            "Anime4K" => {
                let str_val = match opts.anime4k_size.as_str() {
                    "S" => 0.35,
                    "M" => 0.55,
                    "L" => 0.72,
                    "VL" => 0.85,
                    "UL" => 1.0,
                    _ => 0.55,
                };
                add_shader("anime4k_fast.glsl", str_val);
                scale = "ewa_lanczossharp";
            }
            "FSR" | "SGSR" => {
                add_shader("fsr1_easu_rcas.glsl", sharp);
                scale = "spline36";
            }
            "LS1" => {
                add_shader("cas_sharpen.glsl", sharp);
                add_shader("adaptive_sharpen.glsl", (sharp * 0.7).clamp(0.1, 0.85));
                scale = "ewa_lanczossharp";
            }
            "NIS" | "BCAS" => {
                add_shader("cas_sharpen.glsl", sharp);
                scale = if opts.scaling_type == "BCAS" {
                    "bicubic"
                } else {
                    "spline36"
                };
            }
            "SharpBilinear" => {
                scale = "bilinear";
            }
            "Integer" | "XBR" => {
                scale = "nearest";
            }
            _ => {
                scale = "bilinear";
            }
        }

        mpv_set_str(mpv, "scale", scale);
        mpv_set_str(mpv, "cscale", "spline36");
        mpv_set_str(mpv, "sigmoid-upscaling", "no");
        mpv_set_str(
            mpv,
            "deband",
            if opts.scaling_type == "OFF" {
                "no"
            } else {
                "yes"
            },
        );
        mpv_set_str(
            mpv,
            "tone-mapping",
            if opts.hdr_support { "hable" } else { "auto" },
        );
        mpv_set_str(mpv, "glsl-shaders", &shaders.join(";"));

        if opts.frame_gen != "OFF" {
            let fps = opts.target_fps.clamp(48, 120);
            mpv_set_str(
                mpv,
                "vf",
                &format!("lavfi=[minterpolate=fps={}:mi_mode=blend]", fps),
            );
        } else {
            mpv_set_str(mpv, "vf", "");
        }

        Ok(format!(
            "Escalado nativo activo: {} · {}",
            opts.scaling_type,
            if opts.frame_gen == "OFF" {
                "FPS nativos".to_string()
            } else {
                format!("{} {} FPS", opts.frame_gen, opts.target_fps)
            }
        ))
    }

    pub fn apply_custom_shaders(&self, items: &[(String, f32)]) -> Result<String, String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        let mpv = guard
            .as_mut()
            .ok_or_else(|| "Reproductor no inicializado".to_string())?;

        if items.is_empty() {
            mpv_set_str(mpv, "glsl-shaders", "");
            mpv_set_str(mpv, "scale", "bilinear");
            return Ok("Shaders GPU desactivados".to_string());
        }

        mpv.shader_ver += 1;
        let ver = mpv.shader_ver;
        let mut paths = Vec::new();
        for (file_name, intensity) in items {
            let src_path = mpv.shader_dir.join(file_name);
            if let Ok(tpl) = std::fs::read_to_string(&src_path) {
                let rendered = tpl.replace(
                    "@INTENSITY@",
                    &format!("{:.2}", intensity.clamp(0.0, 1.0)),
                );
                let tmp = std::env::temp_dir()
                    .join(format!("supertv_tauri_custom_{}_{}.glsl", file_name, ver));
                if std::fs::write(&tmp, rendered).is_ok() {
                    paths.push(tmp.to_string_lossy().replace('\\', "/"));
                }
            }
        }
        mpv_set_str(mpv, "scale", "spline36");
        mpv_set_str(mpv, "sigmoid-upscaling", "no");
        mpv_set_str(mpv, "glsl-shaders", &paths.join(";"));
        Ok(format!("Shaders GPU activos: {}", paths.len()))
    }

    pub fn get_status(&self) -> PlayerStatus {
        let guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return empty_status(),
        };
        let Some(mpv) = guard.as_ref() else {
            return empty_status();
        };
        let paused = mpv_get_str(mpv, "pause").as_deref() == Some("yes");
        let muted = mpv_get_str(mpv, "mute").as_deref() == Some("yes");
        let buffering = mpv_get_str(mpv, "paused-for-cache").as_deref() == Some("yes")
            || mpv_get_str(mpv, "core-idle").as_deref() == Some("yes");
        let pos = mpv_get_f64(mpv, "time-pos");
        let dur = mpv_get_f64(mpv, "duration");
        let buf = mpv_get_f64(mpv, "demuxer-cache-duration");
        let vol = mpv_get_f64(mpv, "volume");
        let fps = mpv_get_f64(mpv, "estimated-vf-fps");
        let src_fps = mpv_get_f64(mpv, "container-fps");

        let (audio_tracks, sub_tracks) = parse_tracks(mpv);

        PlayerStatus {
            active: mpv.active,
            playing: mpv.active && !paused,
            muted,
            buffering: mpv.active && buffering && pos <= 0.1,
            position: pos,
            duration: dur,
            buffer_secs: buf,
            volume: if vol >= 0.0 { vol } else { 100.0 },
            fps,
            source_fps: src_fps,
            audio_tracks,
            sub_tracks,
            error: None,
        }
    }

    pub fn get_stats(&self) -> serde_json::Value {
        let Ok(guard) = self.inner.lock() else {
            return serde_json::json!({});
        };
        let Some(mpv) = guard.as_ref() else {
            return serde_json::json!({});
        };
        let width = mpv_get_f64(mpv, "video-params/w") as i64;
        let height = mpv_get_f64(mpv, "video-params/h") as i64;
        let fps = mpv_get_f64(mpv, "estimated-vf-fps");
        let container_fps = mpv_get_f64(mpv, "container-fps");
        let vcodec = mpv_get_str(mpv, "video-codec").unwrap_or_else(|| "—".to_string());
        let acodec = mpv_get_str(mpv, "audio-codec").unwrap_or_else(|| "—".to_string());
        let hwdec = mpv_get_str(mpv, "hwdec-current").unwrap_or_else(|| "software".to_string());
        let dropped = mpv_get_f64(mpv, "frame-drop-count") as i64;
        let cache_secs = mpv_get_f64(mpv, "demuxer-cache-duration");
        let cache_kb = (mpv_get_f64(mpv, "demuxer-cache-state/fw-bytes") / 1024.0) as i64;
        let speed = mpv_get_f64(mpv, "speed");
        serde_json::json!({
            "width": width,
            "height": height,
            "fps": fps,
            "container_fps": container_fps,
            "video_codec": vcodec,
            "audio_codec": acodec,
            "hwdec": hwdec,
            "dropped_frames": dropped,
            "cache_secs": cache_secs,
            "cache_kb": cache_kb,
            "speed": speed,
            "gpu_mode": mpv.gpu_mode,
        })
    }
}

fn apply_window_bounds(mpv: &MpvHandle) {
    #[cfg(windows)]
    unsafe {
        let vhwnd = mpv.video_hwnd as HWND;
        let phwnd = mpv.parent_hwnd as HWND;
        if vhwnd.is_null() || phwnd.is_null() {
            return;
        }
        let b = mpv.bounds;
        if !b.visible || b.w <= 0 || b.h <= 0 || IsIconic(phwnd) != 0 {
            ShowWindow(vhwnd, SW_HIDE);
            return;
        }
        let mut pt = POINT { x: b.x, y: b.y };
        ClientToScreen(phwnd, &mut pt);
        // Position the borderless DWM popup immediately BEHIND the transparent
        // main WebView2 window so video shines cleanly through transparent regions
        // while Vesper Glass HUD controls float razor-sharp on top.
        SetWindowPos(
            vhwnd,
            phwnd,
            pt.x,
            pt.y,
            b.w,
            b.h,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
}

fn empty_status() -> PlayerStatus {
    PlayerStatus {
        active: false,
        playing: false,
        muted: false,
        buffering: false,
        position: 0.0,
        duration: 0.0,
        buffer_secs: 0.0,
        volume: 100.0,
        fps: 0.0,
        source_fps: 0.0,
        audio_tracks: vec![],
        sub_tracks: vec![],
        error: None,
    }
}

fn mpv_set_str(mpv: &MpvHandle, key: &str, val: &str) {
    if let (Ok(ck), Ok(cv)) = (CString::new(key), CString::new(val)) {
        unsafe { (mpv.set_prop)(mpv.ctx, ck.as_ptr(), cv.as_ptr()) };
    }
}

fn mpv_get_str(mpv: &MpvHandle, key: &str) -> Option<String> {
    let ck = CString::new(key).ok()?;
    unsafe {
        let ptr = (mpv.get_prop)(mpv.ctx, ck.as_ptr());
        if ptr.is_null() {
            return None;
        }
        let s = CStr::from_ptr(ptr).to_string_lossy().into_owned();
        (mpv.free)(ptr as *mut c_void);
        Some(s)
    }
}

fn mpv_get_f64(mpv: &MpvHandle, key: &str) -> f64 {
    mpv_get_str(mpv, key)
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0)
}

fn mpv_cmd(mpv: &MpvHandle, args: &[&str]) -> Result<(), String> {
    let c_args: Vec<CString> = args
        .iter()
        .map(|a| CString::new(*a).map_err(|e| e.to_string()))
        .collect::<Result<_, _>>()?;
    let mut ptrs: Vec<*const c_char> = c_args.iter().map(|c| c.as_ptr()).collect();
    ptrs.push(ptr::null());
    let rc = unsafe { (mpv.command)(mpv.ctx, ptrs.as_ptr()) };
    if rc < 0 {
        Err(format!("mpv_command {:?} falló ({})", args, rc))
    } else {
        Ok(())
    }
}

fn parse_tracks(mpv: &MpvHandle) -> (Vec<TrackInfo>, Vec<TrackInfo>) {
    let mut audio = Vec::new();
    let mut subs = Vec::new();
    let Some(raw) = mpv_get_str(mpv, "track-list") else {
        return (audio, subs);
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return (audio, subs);
    };
    if let Some(arr) = val.as_array() {
        for t in arr {
            let kind = t.get("type").and_then(|v| v.as_str()).unwrap_or("");
            let id = t.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
            let title = t
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let lang = t
                .get("lang")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let selected = t
                .get("selected")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let info = TrackInfo {
                id,
                title,
                lang,
                selected,
            };
            if kind == "audio" {
                audio.push(info);
            } else if kind == "sub" {
                subs.push(info);
            }
        }
    }
    (audio, subs)
}

fn find_libmpv_dll(resource_dir: Option<&PathBuf>) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let lib_names: &[&str] = &["libmpv-2.dll", "mpv-2.dll"];
    #[cfg(target_os = "macos")]
    let lib_names: &[&str] = &["libmpv.2.dylib", "libmpv.dylib"];
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let lib_names: &[&str] = &["libmpv.so.2", "libmpv.so.1", "libmpv.so"];

    let mut search_dirs: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            search_dirs.push(dir.to_path_buf());
            search_dirs.push(dir.join("resources"));
            #[cfg(target_os = "macos")]
            {
                if let Some(contents) = dir.parent() {
                    search_dirs.push(contents.join("Resources"));
                    search_dirs.push(contents.join("Frameworks"));
                }
            }
            #[cfg(target_os = "linux")]
            {
                if let Some(prefix) = dir.parent() {
                    search_dirs.push(prefix.join("lib"));
                    search_dirs.push(prefix.join("lib").join("supertv-tauri"));
                }
            }
        }
    }
    if let Some(res) = resource_dir {
        search_dirs.push(res.clone());
    }
    if let Ok(cwd) = std::env::current_dir() {
        search_dirs.push(cwd.clone());
        search_dirs.push(cwd.join("src-tauri"));
    }

    #[cfg(target_os = "macos")]
    {
        search_dirs.push(PathBuf::from("/opt/homebrew/lib"));
        search_dirs.push(PathBuf::from("/usr/local/lib"));
    }
    #[cfg(target_os = "linux")]
    {
        search_dirs.push(PathBuf::from("/usr/lib/x86_64-linux-gnu"));
        search_dirs.push(PathBuf::from("/usr/lib/aarch64-linux-gnu"));
        search_dirs.push(PathBuf::from("/usr/lib64"));
        search_dirs.push(PathBuf::from("/usr/lib"));
    }

    for dir in search_dirs {
        for name in lib_names {
            let p = dir.join(name);
            if p.exists() {
                return Some(p);
            }
        }
    }
    None
}

fn find_shader_dir(resource_dir: Option<&PathBuf>) -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let p = dir.join("shaders");
            if p.exists() {
                return p;
            }
        }
    }
    if let Some(res) = resource_dir {
        let p = res.join("shaders");
        if p.exists() {
            return p;
        }
    }
    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("shaders")
}

#[cfg(windows)]
unsafe extern "system" fn mpv_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

#[cfg(windows)]
fn create_mpv_popup_hwnd() -> Result<isize, String> {
    unsafe {
        let hinst = GetModuleHandleW(ptr::null());
        let class_name: Vec<u16> = "SuperTvMpvDwmHost\0".encode_utf16().collect();
        let wc = WNDCLASSW {
            style: 0,
            lpfnWndProc: Some(mpv_wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinst,
            hIcon: ptr::null_mut(),
            hCursor: ptr::null_mut(),
            hbrBackground: GetStockObject(BLACK_BRUSH),
            lpszMenuName: ptr::null(),
            lpszClassName: class_name.as_ptr(),
        };
        RegisterClassW(&wc);

        let popup = CreateWindowExW(
            WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT,
            class_name.as_ptr(),
            ptr::null(),
            WS_POPUP | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
            0,
            0,
            1280,
            720,
            ptr::null_mut(),
            ptr::null_mut(),
            hinst,
            ptr::null(),
        );
        if popup.is_null() {
            return Err("No se pudo crear ventana nativa DWM para libmpv".to_string());
        }
        ShowWindow(popup, SW_HIDE);
        Ok(popup as isize)
    }
}
