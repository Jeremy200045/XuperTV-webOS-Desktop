#[cfg(not(target_os = "android"))]
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, PlatformConfig};
use std::sync::Mutex;
#[cfg(not(target_os = "android"))]
use tauri::Emitter;
use tauri::AppHandle;

pub struct SmtcController {
    #[cfg(not(target_os = "android"))]
    inner: Mutex<Option<MediaControls>>,
    #[cfg(target_os = "android")]
    _dummy: Mutex<()>,
}

impl SmtcController {
    pub fn new() -> Self {
        Self {
            #[cfg(not(target_os = "android"))]
            inner: Mutex::new(None),
            #[cfg(target_os = "android")]
            _dummy: Mutex::new(()),
        }
    }

    #[cfg(windows)]
    pub fn attach(&self, app: AppHandle, hwnd: isize) {
        let mut guard = match self.inner.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        if guard.is_some() {
            return;
        }
        let config = PlatformConfig {
            dbus_name: "supertv",
            display_name: "Super TV para Windows",
            hwnd: Some(hwnd as *mut std::ffi::c_void),
        };
        if let Ok(mut controls) = MediaControls::new(config) {
            let app_cb = app.clone();
            let _ = controls.attach(move |event: MediaControlEvent| {
                let action = match event {
                    MediaControlEvent::Toggle => "toggle",
                    MediaControlEvent::Play => "play",
                    MediaControlEvent::Pause => "pause",
                    MediaControlEvent::Next => "next",
                    MediaControlEvent::Previous => "prev",
                    MediaControlEvent::Stop => "stop",
                    _ => return,
                };
                let _ = app_cb.emit("media-control", action);
            });
            *guard = Some(controls);
        }
    }

    #[cfg(not(windows))]
    pub fn attach(&self, _app: AppHandle, _hwnd: isize) {}

    #[cfg(not(target_os = "android"))]
    pub fn set_now_playing(&self, title: &str, subtitle: &str, cover_url: Option<&str>, playing: bool) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(controls) = guard.as_mut() {
                let _ = controls.set_metadata(MediaMetadata {
                    title: Some(title),
                    artist: Some(subtitle),
                    album: Some("Super TV"),
                    cover_url,
                    duration: None,
                });
                let _ = controls.set_playback(if playing {
                    MediaPlayback::Playing { progress: None }
                } else {
                    MediaPlayback::Paused { progress: None }
                });
            }
        }
    }

    #[cfg(target_os = "android")]
    pub fn set_now_playing(&self, _title: &str, _subtitle: &str, _cover_url: Option<&str>, _playing: bool) {}

    #[cfg(not(target_os = "android"))]
    pub fn set_stopped(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(controls) = guard.as_mut() {
                let _ = controls.set_playback(MediaPlayback::Stopped);
            }
        }
    }

    #[cfg(target_os = "android")]
    pub fn set_stopped(&self) {}
}
