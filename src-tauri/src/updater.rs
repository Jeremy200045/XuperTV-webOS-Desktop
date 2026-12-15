use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

const DEFAULT_GITHUB_RELEASE_API: &str =
    "https://api.github.com/repos/Jeremy200045/XuperTV-webOS-Desktop/releases/latest";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub notes: String,
    pub download_url: Option<String>,
    pub release_page_url: String,
}

fn parse_semver(raw: &str) -> (u32, u32, u32) {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let parts: Vec<u32> = clean
        .split('.')
        .take(3)
        .map(|p| {
            p.chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>()
                .parse::<u32>()
                .unwrap_or(0)
        })
        .collect();
    (
        *parts.first().unwrap_or(&0),
        *parts.get(1).unwrap_or(&0),
        *parts.get(2).unwrap_or(&0),
    )
}

pub async fn check_for_updates(client: &Client) -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let api_url = crate::env_config::get("SUPERTV_UPDATE_URL", DEFAULT_GITHUB_RELEASE_API);

    let resp = client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", format!("SuperTV/{}", current))
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .map_err(|e| format!("No se pudo consultar actualizaciones: {}", e))?;

    if !resp.status().is_success() {
        return Ok(UpdateCheckResult {
            current_version: current.clone(),
            latest_version: current,
            has_update: false,
            notes: "Aún no hay una versión publicada en GitHub Releases.".to_string(),
            download_url: None,
            release_page_url: "https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases".to_string(),
        });
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Respuesta inválida de actualizaciones: {}", e))?;

    let latest = json
        .get("tag_name")
        .or_else(|| json.get("version"))
        .and_then(|v| v.as_str())
        .unwrap_or(&current)
        .trim_start_matches(['v', 'V'])
        .to_string();

    let notes = json
        .get("body")
        .or_else(|| json.get("notes"))
        .and_then(|v| v.as_str())
        .unwrap_or("Mejoras de rendimiento y estabilidad.")
        .trim()
        .to_string();

    let release_page = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or("https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases")
        .to_string();

    // Pick best asset for current OS (Windows .exe installer/portable, macOS .dmg, Linux .AppImage)
    let mut dl_url: Option<String> = json
        .get("url")
        .and_then(|v| v.as_str())
        .filter(|u| u.ends_with(".exe") || u.ends_with(".dmg") || u.ends_with(".AppImage"))
        .map(|s| s.to_string());

    if dl_url.is_none() {
        if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
            #[cfg(windows)]
            let wanted: &[&str] = &[".exe", ".msi"];
            #[cfg(target_os = "macos")]
            let wanted: &[&str] = &[".dmg", ".app.tar.gz"];
            #[cfg(target_os = "linux")]
            let wanted: &[&str] = &[".AppImage", ".deb"];
            #[cfg(target_os = "android")]
            let wanted: &[&str] = &[".apk"];
            #[cfg(not(any(windows, target_os = "macos", target_os = "linux", target_os = "android")))]
            let wanted: &[&str] = &[".zip"];

            for ext in wanted {
                if let Some(found) = assets.iter().find(|a| {
                    a.get("name")
                        .and_then(|n| n.as_str())
                        .is_some_and(|n| n.to_lowercase().ends_with(&ext.to_lowercase()))
                }) {
                    if let Some(u) = found.get("browser_download_url").and_then(|v| v.as_str()) {
                        dl_url = Some(u.to_string());
                        break;
                    }
                }
            }
        }
    }

    let has_update = parse_semver(&latest) > parse_semver(&current);
    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: latest,
        has_update,
        notes,
        download_url: dl_url,
        release_page_url: release_page,
    })
}

pub async fn download_and_launch_update(client: &Client, download_url: &str) -> Result<String, String> {
    if !download_url.starts_with("https://") {
        return Err("Solo se permiten actualizaciones por HTTPS seguro.".to_string());
    }
    let resp = client
        .get(download_url)
        .header("User-Agent", "SuperTV-Updater/3.0")
        .timeout(Duration::from_secs(300))
        .send()
        .await
        .map_err(|e| format!("Error descargando actualización: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {} al descargar actualización", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Error leyendo instalador: {}", e))?;

    let is_setup = download_url.to_lowercase().contains("setup")
        || download_url.to_lowercase().contains("installer")
        || download_url.to_lowercase().ends_with(".msi");

    let tmp_path = std::env::temp_dir().join(if is_setup {
        "SuperTV_Setup_Update.exe"
    } else {
        "SuperTV_Portable_Update.exe"
    });
    tokio::fs::write(&tmp_path, &bytes)
        .await
        .map_err(|e| format!("No se pudo guardar actualización: {}", e))?;

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        if is_setup {
            let _ = std::process::Command::new(&tmp_path).spawn();
        } else if let Ok(cur_exe) = std::env::current_exe() {
            // Safe atomic swap for portable SuperTV.exe after exit, then auto-relaunch!
            let bat = std::env::temp_dir().join("supertv_apply_update.bat");
            let script = format!(
                "@echo off\r\ntimeout /t 2 /nobreak >nul\r\ncopy /Y \"{}\" \"{}\" >nul\r\nstart \"\" \"{}\"\r\ndel \"%~f0\"\r\n",
                tmp_path.display(),
                cur_exe.display(),
                cur_exe.display()
            );
            let _ = std::fs::write(&bat, script);
            let _ = std::process::Command::new("cmd")
                .args(["/C", &bat.to_string_lossy()])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
    }

    Ok("Actualización descargada. Reiniciando Super TV...".to_string())
}
