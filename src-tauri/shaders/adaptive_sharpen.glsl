//!HOOK OUTPUT
//!BIND HOOKED
//!DESC Adaptive Sharpen (Compression Deblur)

#define CURVE_HEIGHT @INTENSITY@

float luma(vec3 rgb) {
    return dot(rgb, vec3(0.299, 0.587, 0.114));
}

vec4 hook() {
    vec2 pos = HOOKED_pos;
    vec2 pt = HOOKED_pt;

    vec3 c  = HOOKED_tex(pos).rgb;
    vec3 n  = HOOKED_tex(pos + vec2(0.0, -pt.y)).rgb;
    vec3 s  = HOOKED_tex(pos + vec2(0.0, pt.y)).rgb;
    vec3 w  = HOOKED_tex(pos + vec2(-pt.x, 0.0)).rgb;
    vec3 e  = HOOKED_tex(pos + vec2(pt.x, 0.0)).rgb;
    vec3 nw = HOOKED_tex(pos + vec2(-pt.x, -pt.y)).rgb;
    vec3 ne = HOOKED_tex(pos + vec2(pt.x, -pt.y)).rgb;
    vec3 sw = HOOKED_tex(pos + vec2(-pt.x, pt.y)).rgb;
    vec3 se = HOOKED_tex(pos + vec2(pt.x, pt.y)).rgb;

    float lc = luma(c);
    vec3 blur = (n + s + w + e) * 0.15 + (nw + ne + sw + se) * 0.10;
    float lb = luma(blur);

    // Suppress sharpening on flat/noisy areas and extreme edges (anti-ringing)
    float diff = lc - lb;
    float edgeMag = abs(luma(n) - luma(s)) + abs(luma(w) - luma(e));
    float weight = CURVE_HEIGHT * smoothstep(0.015, 0.12, edgeMag) * (1.0 - smoothstep(0.25, 0.55, abs(diff)));

    vec3 mn = min(min(min(n, s), min(w, e)), c);
    vec3 mx = max(max(max(n, s), max(w, e)), c);

    vec3 outColor = c + (c - blur) * (1.25 * weight);
    return vec4(clamp(outColor, mn, mx), 1.0);
}
