package com.supertv.mobile

import android.util.Base64

object Config {
    private fun unseal(encoded: String, salt: Int): String {
        if (encoded.isBlank()) return ""
        return try {
            val bytes = Base64.decode(encoded, Base64.DEFAULT)
            val out = ByteArray(bytes.size) { i ->
                (bytes[i].toInt() xor ((salt + i * 31) and 0xFF)).toByte()
            }
            String(out, Charsets.UTF_8).trim()
        } catch (_: Exception) {
            ""
        }
    }

    val starLatinoBase: String by lazy { unseal(BuildConfig.SL_BASE, 73).trimEnd('/') }
    val starLatinoUser: String by lazy { unseal(BuildConfig.SL_USER, 109) }
    val starLatinoPass: String by lazy { unseal(BuildConfig.SL_PASS, 145) }
    val tmdbKey: String by lazy { unseal(BuildConfig.TMDB_KEY, 181) }
    val laMovieBase: String by lazy { unseal(BuildConfig.LAMOVIE_URL, 217).trimEnd('/') }
    val androidLatinoUrl: String by lazy { unseal(BuildConfig.ANDROIDLATINO, 53) }
}
