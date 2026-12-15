import java.util.Base64

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

fun sealEnv(name: String, salt: Int): String {
    val raw = (System.getenv(name) ?: "").trim()
    if (raw.isEmpty()) return ""
    val bytes = raw.toByteArray(Charsets.UTF_8)
    val out = ByteArray(bytes.size) { i ->
        (bytes[i].toInt() xor ((salt + i * 31) and 0xFF)).toByte()
    }
    return Base64.getEncoder().encodeToString(out)
}

android {
    namespace = "com.supertv.mobile"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.supertv.mobile"
        minSdk = 23
        targetSdk = 34
        versionCode = 300
        versionName = "3.0.0"

        buildConfigField("String", "SL_BASE", "\"${sealEnv("STARLATINO_BASE", 73)}\"")
        buildConfigField("String", "SL_USER", "\"${sealEnv("STARLATINO_USER", 109)}\"")
        buildConfigField("String", "SL_PASS", "\"${sealEnv("STARLATINO_PASS", 145)}\"")
        buildConfigField("String", "TMDB_KEY", "\"${sealEnv("TMDB_API_KEY", 181)}\"")
        buildConfigField("String", "LAMOVIE_URL", "\"${sealEnv("LAMOVIE_BASE", 217)}\"")
        buildConfigField("String", "ANDROIDLATINO", "\"${sealEnv("ANDROIDLATINO_URL", 53)}\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.10.01")
    implementation(composeBom)

    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")

    // Google Media3 ExoPlayer (HLS, MPEG-TS, MP4, MKV, hardware decode)
    val media3 = "1.4.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-exoplayer-dash:$media3")
    implementation("androidx.media3:media3-ui:$media3")
    implementation("androidx.media3:media3-datasource-okhttp:$media3")

    // Networking, JSON & Image caching
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.code.gson:gson:2.11.0")
    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
