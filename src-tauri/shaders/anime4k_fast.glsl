//!HOOK OUTPUT
//!BIND HOOKED
//!DESC Anime4K Fast Mode A (Line Reconstruction + Deblur)

#define STRENGTH @INTENSITY@

float lum(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
}

vec4 hook() {
    vec2 pos = HOOKED_pos;
    vec2 pt = HOOKED_pt;

    vec3 mc = HOOKED_tex(pos).rgb;
    vec3 tc = HOOKED_tex(pos + vec2(0.0, -pt.y)).rgb;
    vec3 bc = HOOKED_tex(pos + vec2(0.0, pt.y)).rgb;
    vec3 ml = HOOKED_tex(pos + vec2(-pt.x, 0.0)).rgb;
    vec3 mr = HOOKED_tex(pos + vec2(pt.x, 0.0)).rgb;
    vec3 tl = HOOKED_tex(pos + vec2(-pt.x, -pt.y)).rgb;
    vec3 tr = HOOKED_tex(pos + vec2(pt.x, -pt.y)).rgb;
    vec3 bl = HOOKED_tex(pos + vec2(-pt.x, pt.y)).rgb;
    vec3 br = HOOKED_tex(pos + vec2(pt.x, pt.y)).rgb;

    // Gradient magnitude (Sobel) to detect anime outlines
    float gx = lum(tr + 2.0 * mr + br) - lum(tl + 2.0 * ml + bl);
    float gy = lum(bl + 2.0 * bc + br) - lum(tl + 2.0 * tc + tr);
    float grad = clamp(sqrt(gx * gx + gy * gy), 0.0, 1.0);

    // Line-thinning: push pixels toward darker/lighter neighbor along gradient
    vec3 minN = min(min(min(tc, bc), min(ml, mr)), min(min(tl, tr), min(bl, br)));
    vec3 maxN = max(max(max(tc, bc), max(ml, mr)), max(max(tl, tr), max(bl, br)));

    float lMc = lum(mc);
    float lMid = 0.5 * (lum(minN) + lum(maxN));
    vec3 target = (lMc < lMid) ? minN : maxN;

    vec3 outColor = mix(mc, target, grad * 0.42 * STRENGTH);
    // Crisp final contrast
    vec3 sharp = outColor + (outColor - (tc + bc + ml + mr) * 0.25) * (0.55 * STRENGTH);
    return vec4(clamp(sharp, minN, maxN), 1.0);
}
