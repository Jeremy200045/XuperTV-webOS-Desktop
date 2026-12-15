use std::env;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const KEYS: &[&str] = &[
    "STARLATINO_HOST",
    "STARLATINO_USER",
    "STARLATINO_PASS",
    "TMDB_API_KEY",
    "LAMOVIE_BASE",
    "ANDROIDLATINO_URL",
];

fn next_u64(state: &mut u64) -> u64 {
    *state = state.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = *state;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn generate_sealed_config() {
    for k in KEYS {
        println!("cargo:rerun-if-env-changed={}", k);
    }

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x517C_C1B7_2722_0A95);
    let mut seed = nanos ^ ((std::process::id() as u64).rotate_left(17)) ^ 0xA5A5_5A5A_1357_9BDF;

    let mut mask = [0u8; 32];
    for chunk in mask.chunks_mut(8) {
        let r = next_u64(&mut seed).to_le_bytes();
        chunk.copy_from_slice(&r);
    }

    let mut out = String::new();
    out.push_str(&format!("const SEAL_MASK: [u8; 32] = {:?};\n", mask));
    out.push_str("fn unseal(data: &[u8], salt: u8) -> String {\n");
    out.push_str("    let mut buf = Vec::with_capacity(data.len());\n");
    out.push_str("    for (i, &b) in data.iter().enumerate() {\n");
    out.push_str("        let k = SEAL_MASK[i % SEAL_MASK.len()].wrapping_add(salt).wrapping_add((i as u8).wrapping_mul(31));\n");
    out.push_str("        buf.push(b ^ k);\n");
    out.push_str("    }\n");
    out.push_str("    String::from_utf8(buf).unwrap_or_default()\n");
    out.push_str("}\n\n");
    out.push_str("pub fn sealed_secret(key: &str) -> Option<String> {\n");
    out.push_str("    match key {\n");

    for (idx, key) in KEYS.iter().enumerate() {
        let val = env::var(key).unwrap_or_default();
        let trimmed = val.trim();
        if trimmed.is_empty() {
            continue;
        }
        let salt = ((idx as u8).wrapping_mul(73)).wrapping_add(19);
        let bytes: Vec<u8> = trimmed
            .as_bytes()
            .iter()
            .enumerate()
            .map(|(i, &b)| {
                let k = mask[i % mask.len()]
                    .wrapping_add(salt)
                    .wrapping_add((i as u8).wrapping_mul(31));
                b ^ k
            })
            .collect();
        out.push_str(&format!(
            "        {:?} => Some(unseal(&{:?}, {})),\n",
            key, bytes, salt
        ));
    }

    out.push_str("        _ => None,\n");
    out.push_str("    }\n");
    out.push_str("}\n");

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR not set"));
    fs::write(out_dir.join("sealed_cfg.rs"), out).expect("failed to write sealed_cfg.rs");
}

fn main() {
    generate_sealed_config();
    tauri_build::build()
}
