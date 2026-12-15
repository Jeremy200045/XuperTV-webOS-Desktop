//!HOOK OUTPUT
//!BIND HOOKED
//!DESC AMD FidelityFX CAS HD+ (High Clarity)

#define CAS_SHARPEN @INTENSITY@

vec4 hook() {
    vec2 pos = HOOKED_pos;
    vec2 pt = HOOKED_pt;

    vec3 a = HOOKED_tex(pos + vec2(0.0, -pt.y)).rgb;
    vec3 b = HOOKED_tex(pos + vec2(-pt.x, 0.0)).rgb;
    vec3 c = HOOKED_tex(pos).rgb;
    vec3 d = HOOKED_tex(pos + vec2(pt.x, 0.0)).rgb;
    vec3 e = HOOKED_tex(pos + vec2(0.0, pt.y)).rgb;

    vec3 minRGB = min(min(min(a, b), min(d, e)), c);
    vec3 maxRGB = max(max(max(a, b), max(d, e)), c);

    vec3 rcpMax = 1.0 / max(maxRGB, vec3(1e-5));
    vec3 amp = clamp(min(minRGB, 2.0 - maxRGB) * rcpMax, 0.0, 1.0);
    amp = inversesqrt(max(amp, vec3(1e-5))) * amp;

    float peak = -1.0 / mix(7.0, 4.2, CAS_SHARPEN);
    vec3 w = amp * peak;

    vec3 outColor = (c + (a + b + d + e) * w) / (1.0 + 4.0 * w);
    // Subtle micro-contrast boost
    outColor = mix(outColor, smoothstep(0.0, 1.0, outColor), 0.05 * CAS_SHARPEN);
    return vec4(clamp(outColor, 0.0, 1.0), 1.0);
}
