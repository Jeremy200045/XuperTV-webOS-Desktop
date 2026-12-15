//!HOOK OUTPUT
//!BIND HOOKED
//!DESC AMD FidelityFX FSR 1.0 (Edge-Adaptive Upscale + RCAS)

#define FSR_RCAS_SHARPNESS @INTENSITY@

vec4 hook() {
    vec2 pos = HOOKED_pos;
    vec2 pt = HOOKED_pt;

    // 3x3 directional neighborhood for edge-aware reconstruction + RCAS
    vec3 nw = HOOKED_tex(pos + vec2(-pt.x, -pt.y)).rgb;
    vec3 n  = HOOKED_tex(pos + vec2(0.0, -pt.y)).rgb;
    vec3 ne = HOOKED_tex(pos + vec2(pt.x, -pt.y)).rgb;
    vec3 w  = HOOKED_tex(pos + vec2(-pt.x, 0.0)).rgb;
    vec3 c  = HOOKED_tex(pos).rgb;
    vec3 e  = HOOKED_tex(pos + vec2(pt.x, 0.0)).rgb;
    vec3 sw = HOOKED_tex(pos + vec2(-pt.x, pt.y)).rgb;
    vec3 s  = HOOKED_tex(pos + vec2(0.0, pt.y)).rgb;
    vec3 se = HOOKED_tex(pos + vec2(pt.x, pt.y)).rgb;

    // Directional edge weights (EASU-inspired)
    float gx = dot(abs(e - w), vec3(0.299, 0.587, 0.114));
    float gy = dot(abs(s - n), vec3(0.299, 0.587, 0.114));
    float edgeDir = clamp((gx - gy) / (gx + gy + 1e-4), -1.0, 1.0);

    vec3 mn4 = min(min(n, s), min(w, e));
    vec3 mx4 = max(max(n, s), max(w, e));
    vec3 mn8 = min(mn4, min(min(nw, ne), min(sw, se)));
    vec3 mx8 = max(mx4, max(max(nw, ne), max(sw, se)));

    // RCAS robust contrast-adaptive sharpening
    vec3 hitMin = min(mn4, c) / max(4.0 * mx4, vec3(1e-5));
    vec3 hitMax = (1.0 - max(mx4, c)) / max(4.0 * mn4 - 4.0, vec3(-1e-5));
    vec3 lobe = max(-hitMin, hitMax);
    float sharp = mix(-0.12, -0.22, FSR_RCAS_SHARPNESS);
    vec3 wRCAS = clamp(lobe, sharp, 0.0);

    // Bias slightly along edge direction to keep diagonals crisp
    vec3 horiz = (w + e) * 0.5;
    vec3 vert  = (n + s) * 0.5;
    vec3 dirMix = mix(vert, horiz, edgeDir * 0.5 + 0.5);

    vec3 sharpened = (c + (n + s + w + e) * wRCAS) / (1.0 + 4.0 * wRCAS);
    vec3 outColor = mix(sharpened, clamp(sharpened + (c - dirMix) * 0.18, mn8, mx8), 0.35 * FSR_RCAS_SHARPNESS);
    return vec4(clamp(outColor, 0.0, 1.0), 1.0);
}
