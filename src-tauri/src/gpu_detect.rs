use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectedGpuInfo {
    pub name: String,
    pub vendor: String,
    pub recommended_mode: String,
    pub recommended_hwdec: String,
    pub tier: String,
}

#[cfg(windows)]
pub fn detect_primary_gpu() -> DetectedGpuInfo {
    use windows_sys::Win32::Graphics::Gdi::{EnumDisplayDevicesW, DISPLAY_DEVICEW};
    let mut best_name = String::new();
    unsafe {
        let mut idx: u32 = 0;
        loop {
            let mut dev: DISPLAY_DEVICEW = std::mem::zeroed();
            dev.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
            if EnumDisplayDevicesW(std::ptr::null(), idx, &mut dev, 0) == 0 {
                break;
            }
            let end = dev
                .DeviceString
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(dev.DeviceString.len());
            let name = String::from_utf16_lossy(&dev.DeviceString[..end]).trim().to_string();
            if !name.is_empty() {
                let low = name.to_lowercase();
                // Prefer real discrete/integrated GPU over Microsoft Basic Render Driver
                if !low.contains("microsoft basic") && !low.contains("virtual") {
                    // Prefer NVIDIA/AMD over Intel if both are present
                    if best_name.is_empty()
                        || low.contains("nvidia")
                        || low.contains("geforce")
                        || low.contains("radeon")
                        || low.contains("amd")
                    {
                        best_name = name;
                    }
                } else if best_name.is_empty() {
                    best_name = name;
                }
            }
            idx += 1;
            if idx > 12 {
                break;
            }
        }
    }

    if best_name.is_empty() {
        best_name = "GPU DirectX / Windows".to_string();
    }

    let low = best_name.to_lowercase();
    if low.contains("nvidia") || low.contains("geforce") || low.contains("quadro") || low.contains("rtx") || low.contains("gtx") {
        let is_legacy = low.contains("gt 1030")
            || low.contains("gt 7")
            || low.contains("gt 6")
            || low.contains("gtx 7")
            || low.contains("gtx 9")
            || low.contains("mx");
        DetectedGpuInfo {
            name: best_name,
            vendor: "NVIDIA".to_string(),
            recommended_mode: if is_legacy { "nvidia_legacy".to_string() } else { "nvidia".to_string() },
            recommended_hwdec: "d3d11va-copy".to_string(),
            tier: if is_legacy { "Equilibrado (GPU NVIDIA clásica)".to_string() } else { "Alto (NVIDIA NVDEC/D3D11)".to_string() },
        }
    } else if low.contains("amd") || low.contains("radeon") || low.contains("rx ") {
        DetectedGpuInfo {
            name: best_name,
            vendor: "AMD".to_string(),
            recommended_mode: "amd".to_string(),
            recommended_hwdec: "d3d11va-copy".to_string(),
            tier: "Alto (AMD D3D11VA)".to_string(),
        }
    } else if low.contains("intel") {
        DetectedGpuInfo {
            name: best_name,
            vendor: "Intel".to_string(),
            recommended_mode: "intel".to_string(),
            recommended_hwdec: "d3d11va-copy".to_string(),
            tier: "Eficiente (Intel QuickSync / D3D11)".to_string(),
        }
    } else {
        DetectedGpuInfo {
            name: best_name,
            vendor: "Genérica".to_string(),
            recommended_mode: "auto".to_string(),
            recommended_hwdec: "auto-safe".to_string(),
            tier: "Compatible universal".to_string(),
        }
    }
}

#[cfg(not(windows))]
pub fn detect_primary_gpu() -> DetectedGpuInfo {
    DetectedGpuInfo {
        name: "GPU del sistema".to_string(),
        vendor: "Genérica".to_string(),
        recommended_mode: "auto".to_string(),
        recommended_hwdec: "auto-safe".to_string(),
        tier: "Compatible universal".to_string(),
    }
}
