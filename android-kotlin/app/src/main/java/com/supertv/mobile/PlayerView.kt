package com.supertv.mobile

import android.content.Intent
import android.net.Uri
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Fullscreen
import androidx.compose.material.icons.filled.FullscreenExit
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.C
import androidx.media3.common.MediaItem as ExoMediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay

private fun alternateStreamUrl(url: String, isLive: Boolean): String? {
    val lower = url.lowercase()
    return when {
        isLive && lower.endsWith(".m3u8") -> url.dropLast(5) + ".ts"
        isLive && lower.endsWith(".ts") -> url.dropLast(3) + ".m3u8"
        !isLive && lower.endsWith(".mkv") -> url.dropLast(4) + ".mp4"
        !isLive && lower.endsWith(".mp4") -> url.dropLast(4) + ".mkv"
        !isLive && lower.endsWith(".avi") -> url.dropLast(4) + ".mp4"
        else -> null
    }
}

@OptIn(UnstableApi::class)
@Composable
fun SuperTvVideoPlayer(
    streamUrl: String,
    title: String,
    isLive: Boolean,
    isFullscreen: Boolean,
    inPipMode: Boolean = false,
    onEnterPip: (() -> Unit)? = null,
    onToggleFullscreen: () -> Unit,
    onClose: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var currentUrl by remember(streamUrl) { mutableStateOf(streamUrl) }
    var triedFallback by remember(streamUrl) { mutableStateOf(false) }
    var errorMsg by remember(streamUrl) { mutableStateOf<String?>(null) }
    var isBuffering by remember(streamUrl) { mutableStateOf(true) }
    var isPlaying by remember { mutableStateOf(true) }
    var showLiveHud by remember(streamUrl, isFullscreen) { mutableStateOf(true) }

    // Auto-hide Live HUD after 3.5 seconds for a clean TV experience
    LaunchedEffect(showLiveHud, isLive) {
        if (isLive && showLiveHud) {
            delay(3500)
            showLiveHud = false
        }
    }

    val dataSourceFactory = remember {
        OkHttpDataSource.Factory(Repository.httpClient)
            .setUserAgent(Repository.VLC_UA)
    }

    val exoPlayer = remember(context) {
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                15_000, // minBufferMs (15s smooth reserve)
                45_000, // maxBufferMs
                1_800,  // bufferForPlaybackMs (fast start)
                3_500   // bufferForPlaybackAfterRebufferMs (prevents micro-stuttering)
            )
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()

        val extractorsFactory = DefaultExtractorsFactory()
            .setConstantBitrateSeekingEnabled(true)
            .setTsExtractorFlags(
                DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or
                    DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
            )
        val renderersFactory = DefaultRenderersFactory(context)
            .setEnableDecoderFallback(true)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)

        ExoPlayer.Builder(context, renderersFactory)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory, extractorsFactory))
            .build()
            .apply {
                videoScalingMode = C.VIDEO_SCALING_MODE_SCALE_TO_FIT
            }
    }

    fun startPlayback(url: String) {
        if (url.isBlank()) return
        errorMsg = null
        isBuffering = true
        val lower = url.lowercase()
        val itemBuilder = ExoMediaItem.Builder().setUri(Uri.parse(url))
        if (isLive) {
            itemBuilder.setLiveConfiguration(
                ExoMediaItem.LiveConfiguration.Builder()
                    .setMaxPlaybackSpeed(1.02f)
                    .setMinPlaybackSpeed(0.98f)
                    .build()
            )
        }
        if (lower.endsWith(".m3u8")) {
            itemBuilder.setMimeType(MimeTypes.APPLICATION_M3U8)
            val hlsSource = HlsMediaSource.Factory(dataSourceFactory)
                .setAllowChunklessPreparation(true)
                .createMediaSource(itemBuilder.build())
            exoPlayer.setMediaSource(hlsSource)
        } else {
            if (lower.endsWith(".mpd")) itemBuilder.setMimeType(MimeTypes.APPLICATION_MPD)
            exoPlayer.setMediaItem(itemBuilder.build())
        }
        exoPlayer.prepare()
        exoPlayer.playWhenReady = true
    }

    DisposableEffect(exoPlayer, isLive) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
            }

            override fun onPlaybackStateChanged(state: Int) {
                isBuffering = state == Player.STATE_BUFFERING
                if (state == Player.STATE_READY) {
                    errorMsg = null
                } else if (state == Player.STATE_ENDED && isLive) {
                    // Live streams must never stop when a rolling HLS window ends: jump back to live edge!
                    exoPlayer.seekToDefaultPosition()
                    exoPlayer.prepare()
                    exoPlayer.playWhenReady = true
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                if (isLive && error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                    // Automatically recover to the live edge without stopping
                    exoPlayer.seekToDefaultPosition()
                    exoPlayer.prepare()
                    exoPlayer.playWhenReady = true
                    return
                }
                val alt = if (!triedFallback) alternateStreamUrl(currentUrl, isLive) else null
                if (alt != null) {
                    triedFallback = true
                    currentUrl = alt
                    errorMsg = null
                    isBuffering = true
                } else {
                    errorMsg = "Error de reproducción: ${error.errorCodeName}"
                    isBuffering = false
                }
            }
        }
        exoPlayer.addListener(listener)
        onDispose {
            exoPlayer.removeListener(listener)
            exoPlayer.release()
        }
    }

    LaunchedEffect(currentUrl) {
        startPlayback(currentUrl)
    }

    Box(
        modifier = modifier
            .background(Color.Black)
            .clickable(
                indication = null,
                interactionSource = remember { MutableInteractionSource() },
                enabled = isLive,
            ) {
                showLiveHud = !showLiveHud
            }
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    player = exoPlayer
                    // Hide VOD seekbar & timer (02:39 · 00:26) on Live TV!
                    useController = !isLive
                    controllerAutoShow = !isLive
                    keepScreenOn = true
                    setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                    layoutParams = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                }
            },
            update = { view ->
                view.player = exoPlayer
                view.useController = !isLive && !inPipMode
                view.keepScreenOn = true
            },
            modifier = Modifier.fillMaxSize()
        )

        // Top HUD overlay (hidden cleanly in PiP mini-window)
        if (!inPipMode && (!isLive || showLiveHud || errorMsg != null)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter)
                    .background(Color.Black.copy(alpha = 0.52f))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (isLive) {
                        Surface(color = Color(0xFFEF4444), shape = RoundedCornerShape(99.dp)) {
                            Text(
                                "● EN VIVO",
                                color = Color.White,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                            )
                        }
                    }
                    Text(title, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (isLive) {
                        IconButton(
                            onClick = {
                                if (exoPlayer.isPlaying) exoPlayer.pause() else {
                                    exoPlayer.seekToDefaultPosition()
                                    exoPlayer.play()
                                }
                                showLiveHud = true
                            },
                            modifier = Modifier.size(34.dp)
                        ) {
                            Icon(
                                if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                contentDescription = "Pausa/Reanudar",
                                tint = Color.White,
                            )
                        }
                        IconButton(
                            onClick = {
                                startPlayback(currentUrl)
                                showLiveHud = true
                            },
                            modifier = Modifier.size(34.dp)
                        ) {
                            Icon(Icons.Default.Refresh, contentDescription = "Reconectar", tint = Color.White)
                        }
                    }
                    if (onEnterPip != null) {
                        IconButton(onClick = onEnterPip, modifier = Modifier.size(34.dp)) {
                            Icon(
                                Icons.Default.PictureInPictureAlt,
                                contentDescription = "Miniatura (PiP)",
                                tint = Color.White,
                            )
                        }
                    }
                    IconButton(onClick = onToggleFullscreen, modifier = Modifier.size(34.dp)) {
                        Icon(
                            if (isFullscreen) Icons.Default.FullscreenExit else Icons.Default.Fullscreen,
                            contentDescription = "Pantalla completa",
                            tint = Color.White,
                        )
                    }
                    if (onClose != null) {
                        IconButton(onClick = onClose, modifier = Modifier.size(34.dp)) {
                            Icon(Icons.Default.Close, contentDescription = "Cerrar", tint = Color.White)
                        }
                    }
                }
            }
        }

        if (isBuffering && errorMsg == null) {
            CircularProgressIndicator(
                color = Color(0xFF5EEAD4),
                modifier = Modifier.align(Alignment.Center).size(36.dp),
                strokeWidth = 3.dp
            )
        }

        errorMsg?.let { err ->
            Column(
                modifier = Modifier
                    .align(Alignment.Center)
                    .background(Color(0xEE111827), RoundedCornerShape(16.dp))
                    .padding(18.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(err, color = Color(0xFFFCA5A5), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            triedFallback = false
                            currentUrl = streamUrl
                            startPlayback(streamUrl)
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black)
                    ) {
                        Text("Reintentar", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = {
                            runCatching {
                                val intent = Intent(Intent.ACTION_VIEW).apply {
                                    setDataAndType(Uri.parse(streamUrl), "video/*")
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                                context.startActivity(Intent.createChooser(intent, "Abrir con reproductor"))
                            }
                        }
                    ) {
                        Text("Abrir en VLC", color = Color(0xFF5EEAD4), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}
