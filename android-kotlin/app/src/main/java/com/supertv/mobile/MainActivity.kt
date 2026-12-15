package com.supertv.mobile

import android.app.PictureInPictureParams
import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.launch

private val BgDark = Color(0xFF0B0E14)
private val CardGlass = Color(0xFF141926)
private val AccentTeal = Color(0xFF5EEAD4)
private val AccentGold = Color(0xFFFFB36B)

class MainActivity : ComponentActivity() {
    private val inPipState = mutableStateOf(false)
    private var hasActivePlayer = false

    fun enterPipWindow() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching {
                val params = PictureInPictureParams.Builder()
                    .setAspectRatio(Rational(16, 9))
                    .build()
                enterPictureInPictureMode(params)
            }
        }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (hasActivePlayer) {
            enterPipWindow()
        }
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        inPipState.value = isInPictureInPictureMode
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = AccentTeal,
                    background = BgDark,
                    surface = CardGlass,
                    onBackground = Color.White,
                    onSurface = Color.White,
                )
            ) {
                SuperTvApp(
                    inPipMode = inPipState.value,
                    onEnterPip = { enterPipWindow() },
                    onActivePlayerChange = { active -> hasActivePlayer = active },
                    onSetLandscape = { landscape ->
                        requestedOrientation = if (landscape) {
                            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        } else {
                            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                        }
                    }
                )
            }
        }
    }
}

private fun isTelevisionDevice(context: Context): Boolean {
    val uiModeManager = context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
    return uiModeManager?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
}

/**
 * Universal TV Remote / Google TV / Bluetooth Remote / Gamepad focus & Enter/OK handler.
 */
private fun Modifier.tvRemoteClickable(
    shape: Shape = RoundedCornerShape(14.dp),
    onClick: () -> Unit,
): Modifier = composed {
    var focused by remember { mutableStateOf(false) }
    this
        .clip(shape)
        .border(
            width = if (focused) 2.5.dp else 0.dp,
            color = if (focused) AccentTeal else Color.Transparent,
            shape = shape,
        )
        .onFocusChanged { focused = it.isFocused }
        .onKeyEvent { ev ->
            if (ev.type == KeyEventType.KeyUp && (
                    ev.key == Key.Enter ||
                    ev.key == Key.NumPadEnter ||
                    ev.key == Key.DirectionCenter ||
                    ev.key == Key.Spacebar ||
                    ev.key == Key.ButtonA
                )
            ) {
                onClick()
                true
            } else {
                false
            }
        }
        .clickable(onClick = onClick)
        .focusable()
}

private fun sectionIcon(s: NavSection): ImageVector = when (s) {
    NavSection.HOME -> Icons.Default.Home
    NavSection.LIVE -> Icons.Default.LiveTv
    NavSection.MOVIES -> Icons.Default.Movie
    NavSection.SERIES -> Icons.Default.Tv
    NavSection.ANIME -> Icons.Default.AutoAwesome
    NavSection.KIDS -> Icons.Default.ChildCare
    NavSection.NOVELAS -> Icons.Default.Favorite
    NavSection.MY_LIST -> Icons.Default.Bookmark
}

@Composable
fun SuperTvApp(
    inPipMode: Boolean,
    onEnterPip: () -> Unit,
    onActivePlayerChange: (Boolean) -> Unit,
    onSetLandscape: (Boolean) -> Unit,
) {
    val context = LocalContext.current
    val config = LocalConfiguration.current
    val prefs = remember { context.getSharedPreferences("supertv_prefs", Context.MODE_PRIVATE) }
    var uiModeOverride by remember { mutableStateOf(prefs.getString("ui_mode", "auto") ?: "auto") }
    val autoIsTv = remember { isTelevisionDevice(context) } || config.screenWidthDp >= 840
    val isTv = when (uiModeOverride) {
        "tv" -> true
        "phone" -> false
        else -> autoIsTv
    }
    val scope = rememberCoroutineScope()

    var catalog by remember { mutableStateOf(CatalogState(loading = true)) }
    var section by remember { mutableStateOf(NavSection.HOME) }
    var platformFilter by remember { mutableStateOf("Todo") }
    var searchOpen by remember { mutableStateOf(false) }
    var settingsOpen by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var myListIds by remember { mutableStateOf(setOf<String>()) }

    // Settings state
    var customM3uUrl by remember { mutableStateOf("") }
    var customM3uName by remember { mutableStateOf("Mi Lista IPTV") }
    var settingsMsg by remember { mutableStateOf<String?>(null) }

    // Live TV state
    var selectedLiveCat by remember { mutableStateOf("ALL") }
    var selectedCountry by remember { mutableStateOf("ALL") }
    var countryPickerOpen by remember { mutableStateOf(false) }
    var activeLiveChannel by remember { mutableStateOf<MediaItem?>(null) }
    var liveSearch by remember { mutableStateOf("") }

    // Fullscreen VOD / Live player state
    var fullscreenPlay by remember { mutableStateOf<Triple<String, String, Boolean>?>(null) } // url, title, isLive

    // Series episode modal state
    var selectedSeries by remember { mutableStateOf<MediaItem?>(null) }
    var seriesEpisodes by remember { mutableStateOf<List<SeriesEpisode>>(emptyList()) }
    var loadingEpisodes by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        catalog = Repository.loadCatalog()
        if (activeLiveChannel == null && catalog.live.isNotEmpty()) {
            activeLiveChannel = catalog.live.first()
        }
    }

    LaunchedEffect(fullscreenPlay) {
        onActivePlayerChange(fullscreenPlay != null)
        if (!isTv) onSetLandscape(fullscreenPlay != null)
    }

    fun openMedia(item: MediaItem) {
        if (item.kind == "live" && !item.streamUrl.isNullOrBlank()) {
            activeLiveChannel = item
            section = NavSection.LIVE
        } else if (item.kind == "series" && !item.xtreamSeriesId.isNullOrBlank()) {
            selectedSeries = item
            seriesEpisodes = emptyList()
            loadingEpisodes = true
            scope.launch {
                seriesEpisodes = Repository.loadSeriesEpisodes(item.xtreamSeriesId)
                loadingEpisodes = false
            }
        } else if (!item.streamUrl.isNullOrBlank()) {
            fullscreenPlay = Triple(item.streamUrl, item.title, false)
        }
    }

    // Hardware Back button handler (TV remote Back / Phone Back never exits app from player or modals!)
    BackHandler(
        enabled = fullscreenPlay != null ||
            countryPickerOpen ||
            settingsOpen ||
            searchOpen ||
            selectedSeries != null ||
            section != NavSection.HOME
    ) {
        when {
            fullscreenPlay != null -> fullscreenPlay = null
            countryPickerOpen -> countryPickerOpen = false
            settingsOpen -> {
                settingsOpen = false
                settingsMsg = null
            }
            searchOpen -> searchOpen = false
            selectedSeries != null -> selectedSeries = null
            section != NavSection.HOME -> section = NavSection.HOME
        }
    }

    // Fullscreen Player Mode
    fullscreenPlay?.let { (url, title, isLive) ->
        SuperTvVideoPlayer(
            streamUrl = url,
            title = title,
            isLive = isLive,
            isFullscreen = true,
            inPipMode = inPipMode,
            onEnterPip = onEnterPip,
            onToggleFullscreen = { fullscreenPlay = null },
            onClose = { fullscreenPlay = null },
            modifier = Modifier.fillMaxSize().background(Color.Black),
        )
        return
    }

    val allVod = remember(catalog) { catalog.movies + catalog.series }
    val filteredVod = remember(allVod, section, platformFilter, myListIds) {
        var list = when (section) {
            NavSection.MOVIES -> catalog.movies
            NavSection.SERIES -> catalog.series
            NavSection.ANIME -> allVod.filter { it.isAnime }
            NavSection.KIDS -> allVod.filter { it.isKids }
            NavSection.NOVELAS -> allVod.filter { it.isNovela }
            NavSection.MY_LIST -> allVod.filter { myListIds.contains(it.id) }
            else -> allVod
        }
        if (platformFilter != "Todo") {
            val pf = platformFilter.lowercase()
            val matched = list.filter { "${it.group} ${it.title}".lowercase().contains(pf) }
            if (matched.isNotEmpty()) list = matched
        }
        list
    }

    Surface(modifier = Modifier.fillMaxSize(), color = BgDark) {
        if (isTv) {
            // ─────────── GOOGLE TV / ANDROID TV (16:9 LEANBACK D-PAD LAYOUT) ───────────
            Row(modifier = Modifier.fillMaxSize().systemBarsPadding()) {
                // Left D-Pad Navigation Rail
                LazyColumn(
                    modifier = Modifier
                        .width(82.dp)
                        .fillMaxHeight()
                        .background(Color(0xFF0E121C))
                        .padding(vertical = 14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    item {
                        Box(
                            modifier = Modifier
                                .size(44.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .background(Brush.linearGradient(listOf(AccentTeal, Color(0xFF6366F1)))),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("ST", color = Color(0xFF081214), fontWeight = FontWeight.Black, fontSize = 16.sp)
                        }
                        Spacer(Modifier.height(6.dp))
                    }
                    items(NavSection.entries) { nav ->
                        val active = section == nav
                        Column(
                            modifier = Modifier
                                .width(66.dp)
                                .background(if (active) AccentTeal.copy(alpha = 0.2f) else Color.Transparent, RoundedCornerShape(14.dp))
                                .tvRemoteClickable(RoundedCornerShape(14.dp)) { section = nav }
                                .padding(vertical = 8.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Icon(
                                sectionIcon(nav),
                                contentDescription = nav.label,
                                tint = if (active) AccentTeal else Color.White.copy(alpha = 0.7f),
                                modifier = Modifier.size(22.dp)
                            )
                            Text(
                                nav.label,
                                color = if (active) AccentTeal else Color.White.copy(alpha = 0.65f),
                                fontSize = 10.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    item {
                        IconButton(onClick = { searchOpen = true }) {
                            Icon(Icons.Default.Search, contentDescription = "Buscar", tint = Color.White)
                        }
                        IconButton(onClick = { settingsOpen = true }) {
                            Icon(Icons.Default.Settings, contentDescription = "Configuración", tint = Color.White)
                        }
                    }
                }

                // Main TV Content
                Box(modifier = Modifier.weight(1f).fillMaxHeight()) {
                    if (catalog.loading) {
                        LoadingSplash()
                    } else if (section == NavSection.LIVE) {
                        TvLiveSplitScreen(
                            channels = catalog.live,
                            categories = catalog.liveCategories,
                            selectedCat = selectedLiveCat,
                            onSelectCat = { selectedLiveCat = it },
                            selectedCountry = selectedCountry,
                            onSelectCountry = { selectedCountry = it },
                            onOpenCountryPicker = { countryPickerOpen = true },
                            activeChannel = activeLiveChannel,
                            onSelectChannel = { activeLiveChannel = it },
                            onFullscreen = { ch ->
                                ch.streamUrl?.let { fullscreenPlay = Triple(it, ch.title, true) }
                            },
                        )
                    } else {
                        CatalogBrowser(
                            isTv = true,
                            section = section,
                            items = filteredVod,
                            platformFilter = platformFilter,
                            onPlatformChange = { platformFilter = it },
                            myListIds = myListIds,
                            onToggleMyList = { id ->
                                myListIds = if (myListIds.contains(id)) myListIds - id else myListIds + id
                            },
                            onOpenItem = ::openMedia,
                        )
                    }
                }
            }
        } else {
            // ─────────── SMARTPHONE MODERN LAYOUT (SAFE AREA + SCROLLABLE DOCK) ───────────
            Box(modifier = Modifier.fillMaxSize().statusBarsPadding()) {
                Column(modifier = Modifier.fillMaxSize()) {
                    // Compact Mobile Top Header (never overflows)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(
                                modifier = Modifier.size(10.dp).clip(CircleShape).background(AccentTeal)
                            )
                            Text("SUPER TV", color = Color.White, fontWeight = FontWeight.Black, fontSize = 16.sp, letterSpacing = 1.5.sp)
                            Text(
                                "v3",
                                color = AccentTeal,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Surface(
                                color = CardGlass,
                                shape = RoundedCornerShape(99.dp),
                                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.12f)),
                                modifier = Modifier.clickable { searchOpen = true }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Icon(Icons.Default.Search, contentDescription = "Buscar", tint = Color.White, modifier = Modifier.size(16.dp))
                                    Text("Buscar", color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
                                }
                            }
                            Surface(
                                color = CardGlass,
                                shape = CircleShape,
                                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.12f)),
                                modifier = Modifier.size(34.dp).clickable { settingsOpen = true }
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(Icons.Default.Settings, contentDescription = "Configuración", tint = Color.White, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }

                    // Main Phone Body
                    Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                        if (catalog.loading) {
                            LoadingSplash()
                        } else if (section == NavSection.LIVE) {
                            MobileLiveScreen(
                                channels = catalog.live,
                                categories = catalog.liveCategories,
                                selectedCat = selectedLiveCat,
                                onSelectCat = { selectedLiveCat = it },
                                selectedCountry = selectedCountry,
                                onSelectCountry = { selectedCountry = it },
                                onOpenCountryPicker = { countryPickerOpen = true },
                                liveSearch = liveSearch,
                                onLiveSearchChange = { liveSearch = it },
                                activeChannel = activeLiveChannel,
                                onSelectChannel = { activeLiveChannel = it },
                                onFullscreen = { ch ->
                                    ch.streamUrl?.let { fullscreenPlay = Triple(it, ch.title, true) }
                                },
                            )
                        } else {
                            CatalogBrowser(
                                isTv = false,
                                section = section,
                                items = filteredVod,
                                platformFilter = platformFilter,
                                onPlatformChange = { platformFilter = it },
                                myListIds = myListIds,
                                onToggleMyList = { id ->
                                    myListIds = if (myListIds.contains(id)) myListIds - id else myListIds + id
                                },
                                onOpenItem = ::openMedia,
                            )
                        }
                    }
                }

                // Floating Scrollable Liquid Glass Bottom Dock (All 8 Sections!)
                Surface(
                    color = Color(0xE6121724),
                    shape = RoundedCornerShape(24.dp),
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.14f)),
                    shadowElevation = 16.dp,
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .navigationBarsPadding()
                        .padding(horizontal = 10.dp, vertical = 8.dp)
                        .fillMaxWidth()
                ) {
                    LazyRow(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        items(NavSection.entries) { nav ->
                            val active = section == nav
                            Column(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(if (active) AccentTeal.copy(alpha = 0.18f) else Color.Transparent)
                                    .clickable { section = nav }
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Icon(
                                    sectionIcon(nav),
                                    contentDescription = nav.label,
                                    tint = if (active) AccentTeal else Color.White.copy(alpha = 0.7f),
                                    modifier = Modifier.size(20.dp),
                                )
                                Text(
                                    nav.label,
                                    color = if (active) AccentTeal else Color.White.copy(alpha = 0.72f),
                                    fontSize = 10.sp,
                                    fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                )
                            }
                        }
                    }
                }
            }
        }

        // Global Search Modal
        if (searchOpen) {
            val results = remember(searchQuery, allVod, catalog.live) {
                val q = searchQuery.trim().lowercase()
                if (q.length < 2) emptyList()
                else (allVod + catalog.live).filter { it.title.lowercase().contains(q) }.take(50)
            }
            AlertDialog(
                onDismissRequest = { searchOpen = false },
                containerColor = CardGlass,
                title = {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        placeholder = { Text("Buscar películas, series, anime, canales...", fontSize = 13.sp) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                },
                text = {
                    LazyColumn(modifier = Modifier.heightIn(max = 380.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(results, key = { it.id }) { item ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(Color.White.copy(alpha = 0.06f))
                                    .clickable {
                                        searchOpen = false
                                        openMedia(item)
                                    }
                                    .padding(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                AsyncImage(
                                    model = item.posterUrl,
                                    contentDescription = item.title,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.size(44.dp, 60.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFF1F2937)),
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(item.title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${item.kind.uppercase()} · ${item.group}", color = Color.White.copy(alpha = 0.6f), fontSize = 11.sp, maxLines = 1)
                                }
                            }
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { searchOpen = false }) { Text("Cerrar", color = AccentTeal) }
                },
            )
        }

        // Series Episodes Modal
        selectedSeries?.let { ser ->
            AlertDialog(
                onDismissRequest = { selectedSeries = null },
                containerColor = CardGlass,
                title = { Text(ser.title, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 16.sp) },
                text = {
                    if (loadingEpisodes) {
                        Box(Modifier.fillMaxWidth().height(140.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = AccentTeal)
                        }
                    } else if (seriesEpisodes.isEmpty()) {
                        Text("No se encontraron episodios disponibles para esta serie.", color = Color.White.copy(alpha = 0.7f), fontSize = 13.sp)
                    } else {
                        LazyColumn(modifier = Modifier.heightIn(max = 380.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(seriesEpisodes, key = { it.id }) { ep ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(Color.White.copy(alpha = 0.07f))
                                        .clickable {
                                            selectedSeries = null
                                            fullscreenPlay = Triple(ep.streamUrl, "${ser.title} · T${ep.season}E${ep.episode}", false)
                                        }
                                        .padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("T${ep.season} · Ep ${ep.episode}", color = AccentTeal, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                        Text(ep.title, color = Color.White, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                    Icon(Icons.Default.PlayArrow, contentDescription = "Ver", tint = Color.White)
                                }
                            }
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { selectedSeries = null }) { Text("Cerrar", color = AccentTeal) }
                },
            )
        }

        // Country Filter Modal ("Filtrar por país" — 2-column grid with badges & counts)
        if (countryPickerOpen) {
            val countryBuckets = remember(catalog.live) {
                catalog.live
                    .groupingBy { it.countryCode }
                    .eachCount()
                    .entries
                    .map { (code, cnt) -> CountryBucket(code, Repository.countryNames[code] ?: code, cnt) }
                    .sortedByDescending { it.count }
            }
            AlertDialog(
                onDismissRequest = { countryPickerOpen = false },
                containerColor = CardGlass,
                title = {
                    Column {
                        Text("Filtrar por país", color = Color.White, fontWeight = FontWeight.Black, fontSize = 18.sp)
                        Text("Todos · ${catalog.live.size} canales disponibles", color = Color.White.copy(alpha = 0.6f), fontSize = 12.sp)
                    }
                },
                text = {
                    LazyColumn(modifier = Modifier.heightIn(max = 420.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        item {
                            Surface(
                                color = if (selectedCountry == "ALL") AccentTeal.copy(alpha = 0.2f) else Color.White.copy(alpha = 0.06f),
                                shape = RoundedCornerShape(14.dp),
                                border = BorderStroke(1.dp, if (selectedCountry == "ALL") AccentTeal else Color.White.copy(alpha = 0.1f)),
                                modifier = Modifier.fillMaxWidth().tvRemoteClickable(RoundedCornerShape(14.dp)) {
                                    selectedCountry = "ALL"
                                    countryPickerOpen = false
                                }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text("🌍 Todos los países", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                    Text("${catalog.live.size}", color = AccentTeal, fontWeight = FontWeight.ExtraBold, fontSize = 12.sp)
                                }
                            }
                        }
                        items(countryBuckets.chunked(2)) { pair ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                for (b in pair) {
                                    val active = selectedCountry == b.code
                                    Surface(
                                        color = if (active) AccentTeal.copy(alpha = 0.22f) else Color.White.copy(alpha = 0.06f),
                                        shape = RoundedCornerShape(14.dp),
                                        border = BorderStroke(1.dp, if (active) AccentTeal else Color.White.copy(alpha = 0.1f)),
                                        modifier = Modifier.weight(1f).tvRemoteClickable(RoundedCornerShape(14.dp)) {
                                            selectedCountry = b.code
                                            selectedLiveCat = "ALL"
                                            countryPickerOpen = false
                                        }
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 10.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            Surface(color = Color(0xFF1E293B), shape = RoundedCornerShape(6.dp)) {
                                                Text(b.code, color = AccentTeal, fontWeight = FontWeight.ExtraBold, fontSize = 10.sp, modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp))
                                            }
                                            Text(b.name, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                            Text("${b.count}", color = Color(0xFFA78BFA), fontWeight = FontWeight.Bold, fontSize = 11.sp)
                                        }
                                    }
                                }
                                if (pair.size == 1) Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { countryPickerOpen = false }) { Text("Cerrar", color = AccentTeal) }
                },
            )
        }

        // Complete Settings Modal (⚙️ Configuración)
        if (settingsOpen) {
            AlertDialog(
                onDismissRequest = { settingsOpen = false; settingsMsg = null },
                containerColor = CardGlass,
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Default.Settings, contentDescription = null, tint = AccentTeal)
                        Text("Configuración · Super TV v3", color = Color.White, fontWeight = FontWeight.Black, fontSize = 16.sp)
                    }
                },
                text = {
                    LazyColumn(modifier = Modifier.heightIn(max = 440.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        // Stats summary
                        item {
                            Surface(color = Color.White.copy(alpha = 0.06f), shape = RoundedCornerShape(12.dp)) {
                                Column(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text("Motor: Kotlin Nativo + Google Media3 ExoPlayer", color = AccentTeal, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                    Text("Películas: ${catalog.movies.size} · Series: ${catalog.series.size} · TV en vivo: ${catalog.live.size}", color = Color.White.copy(alpha = 0.8f), fontSize = 12.sp)
                                }
                            }
                        }
                        // Interface mode selector
                        item {
                            Text("Modo de pantalla (Celular / Smart TV)", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            Spacer(Modifier.height(6.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf("auto" to "Auto", "phone" to "Celular", "tv" to "Smart TV").forEach { (key, lbl) ->
                                    FilterChip(
                                        selected = uiModeOverride == key,
                                        onClick = {
                                            uiModeOverride = key
                                            prefs.edit().putString("ui_mode", key).apply()
                                        },
                                        label = { Text(lbl, fontSize = 11.sp) }
                                    )
                                }
                            }
                        }
                        // Quick Actions: Reload & Check Updates
                        item {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = {
                                        settingsMsg = "Recargando catálogo..."
                                        scope.launch {
                                            catalog = CatalogState(loading = true)
                                            catalog = Repository.loadCatalog()
                                            settingsMsg = "Catálogo actualizado (${catalog.movies.size + catalog.series.size} títulos, ${catalog.live.size} canales)"
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = AccentTeal, contentColor = Color(0xFF081214)),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Recargar", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                }
                                OutlinedButton(
                                    onClick = {
                                        settingsMsg = "Buscando actualizaciones..."
                                        scope.launch {
                                            val rel = Repository.checkLatestRelease()
                                            if (rel != null) {
                                                settingsMsg = "Última versión en GitHub: ${rel.first}"
                                                runCatching {
                                                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(rel.second)))
                                                }
                                            } else {
                                                settingsMsg = "No se pudo consultar GitHub Releases."
                                            }
                                        }
                                    },
                                    border = BorderStroke(1.dp, AccentTeal),
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Actualizar", color = AccentTeal, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                }
                            }
                        }
                        // Add custom M3U list
                        item {
                            Text("Agregar lista M3U propia", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            Spacer(Modifier.height(6.dp))
                            OutlinedTextField(
                                value = customM3uName,
                                onValueChange = { customM3uName = it },
                                placeholder = { Text("Nombre de la lista", fontSize = 12.sp) },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(6.dp))
                            OutlinedTextField(
                                value = customM3uUrl,
                                onValueChange = { customM3uUrl = it },
                                placeholder = { Text("https://.../lista.m3u", fontSize = 12.sp) },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(6.dp))
                            Button(
                                onClick = {
                                    if (customM3uUrl.isBlank()) return@Button
                                    settingsMsg = "Importando lista M3U..."
                                    scope.launch {
                                        val added = Repository.loadCustomM3u(customM3uUrl, customM3uName)
                                        if (added.isNotEmpty()) {
                                            catalog = catalog.copy(
                                                live = catalog.live + added,
                                                liveCategories = catalog.liveCategories + LiveCategory("custom_m3u", customM3uName.ifBlank { "M3U" }, added.size)
                                            )
                                            settingsMsg = "✓ Agregados ${added.size} canales de $customM3uName"
                                            customM3uUrl = ""
                                        } else {
                                            settingsMsg = "No se encontraron canales válidos en ese enlace."
                                        }
                                    }
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Importar lista M3U", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        }
                        settingsMsg?.let { m ->
                            item {
                                Text(m, color = AccentGold, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { settingsOpen = false; settingsMsg = null }) { Text("Cerrar", color = AccentTeal) }
                },
            )
        }
    }
}

@Composable
private fun LoadingSplash() {
    Column(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CircularProgressIndicator(color = AccentTeal, strokeWidth = 3.dp)
        Spacer(Modifier.height(14.dp))
        Text("Cargando catálogo Super TV v3...", color = Color.White.copy(alpha = 0.85f), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        Text("StarLatino · TMDB · Media3 ExoPlayer", color = Color.White.copy(alpha = 0.5f), fontSize = 11.sp)
    }
}

@Composable
private fun CatalogBrowser(
    isTv: Boolean,
    section: NavSection,
    items: List<MediaItem>,
    platformFilter: String,
    onPlatformChange: (String) -> Unit,
    myListIds: Set<String>,
    onToggleMyList: (String) -> Unit,
    onOpenItem: (MediaItem) -> Unit,
) {
    val hero = items.firstOrNull { !it.backdropUrl.isNullOrBlank() || !it.posterUrl.isNullOrBlank() }
    val grouped = remember(items) {
        items.groupBy { it.group.ifBlank { section.label } }
            .entries
            .sortedByDescending { it.value.size }
            .take(18)
    }
    val platforms = listOf("Todo", "Netflix", "Disney", "HBO", "Prime", "Apple", "Paramount")

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = if (isTv) 24.dp else 110.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Hero Banner
        hero?.let { h ->
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp)
                        .height(if (isTv) 260.dp else 230.dp)
                        .clip(RoundedCornerShape(22.dp))
                        .background(CardGlass)
                ) {
                    AsyncImage(
                        model = h.backdropUrl ?: h.posterUrl,
                        contentDescription = h.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xE60B0E14))))
                    )
                    Column(
                        modifier = Modifier.align(Alignment.BottomStart).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            "★ DESTACADO · ${section.label.uppercase()}",
                            color = AccentTeal,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.ExtraBold,
                            letterSpacing = 1.2.sp,
                        )
                        Text(h.title, color = Color.White, fontSize = if (isTv) 26.sp else 20.sp, fontWeight = FontWeight.Black, maxLines = 2)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { onOpenItem(h) },
                                colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black),
                                shape = RoundedCornerShape(99.dp),
                            ) {
                                Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Reproducir", fontWeight = FontWeight.ExtraBold, fontSize = 12.sp)
                            }
                            OutlinedButton(
                                onClick = { onToggleMyList(h.id) },
                                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.35f)),
                                shape = RoundedCornerShape(99.dp),
                            ) {
                                Text(
                                    if (myListIds.contains(h.id)) "✓ En Mi Lista" else "+ Mi Lista",
                                    color = Color.White,
                                    fontSize = 12.sp,
                                )
                            }
                        }
                    }
                }
            }
        }

        // Platform Chips
        item {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 14.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(platforms) { p ->
                    val sel = platformFilter == p
                    Surface(
                        color = if (sel) Color.White else CardGlass,
                        shape = RoundedCornerShape(99.dp),
                        border = BorderStroke(1.dp, Color.White.copy(alpha = if (sel) 0f else 0.12f)),
                        modifier = Modifier.clickable { onPlatformChange(p) }.focusable(),
                    ) {
                        Text(
                            p,
                            color = if (sel) Color.Black else Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                        )
                    }
                }
            }
        }

        // Category Rows
        items(grouped, key = { it.key }) { (groupName, groupItems) ->
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(groupName, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${groupItems.size}", color = Color.White.copy(alpha = 0.5f), fontSize = 11.sp)
                }
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(groupItems.take(28), key = { it.id }) { item ->
                        PosterCard(item = item, isTv = isTv, onClick = { onOpenItem(item) })
                    }
                }
            }
        }
    }
}

@Composable
private fun PosterCard(item: MediaItem, isTv: Boolean, onClick: () -> Unit) {
    Column(
        modifier = Modifier
            .width(if (isTv) 136.dp else 112.dp)
            .tvRemoteClickable(RoundedCornerShape(14.dp), onClick = onClick),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(if (isTv) 196.dp else 164.dp)
                .clip(RoundedCornerShape(14.dp))
                .background(CardGlass)
        ) {
            AsyncImage(
                model = item.posterUrl,
                contentDescription = item.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            item.rating?.let { r ->
                Surface(
                    color = Color(0xCC0B0E14),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.align(Alignment.TopEnd).padding(6.dp),
                ) {
                    Text("★ $r", color = AccentGold, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp))
                }
            }
        }
        Text(
            item.title,
            color = Color.White.copy(alpha = 0.92f),
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun MobileLiveScreen(
    channels: List<MediaItem>,
    categories: List<LiveCategory>,
    selectedCat: String,
    onSelectCat: (String) -> Unit,
    selectedCountry: String,
    onSelectCountry: (String) -> Unit,
    onOpenCountryPicker: () -> Unit,
    liveSearch: String,
    onLiveSearchChange: (String) -> Unit,
    activeChannel: MediaItem?,
    onSelectChannel: (MediaItem) -> Unit,
    onFullscreen: (MediaItem) -> Unit,
) {
    val visible = remember(channels, selectedCat, selectedCountry, liveSearch) {
        channels.filter { ch ->
            val countryOk = selectedCountry == "ALL" || ch.countryCode == selectedCountry
            val catOk = selectedCat == "ALL" || ch.categoryId == selectedCat
            val qOk = liveSearch.isBlank() || ch.title.contains(liveSearch, ignoreCase = true)
            countryOk && catOk && qOk
        }
    }
    val quickCountries = remember(channels) {
        channels.groupingBy { it.countryCode }.eachCount()
            .entries.sortedByDescending { it.value }.map { it.key }.take(7)
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // 16:9 Media3 ExoPlayer on top
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(16.dp))
                .background(Color.Black),
        ) {
            activeChannel?.let { ch ->
                SuperTvVideoPlayer(
                    streamUrl = ch.streamUrl ?: "",
                    title = ch.title,
                    isLive = true,
                    isFullscreen = false,
                    onEnterPip = { onFullscreen(ch) },
                    onToggleFullscreen = { onFullscreen(ch) },
                    modifier = Modifier.fillMaxSize(),
                )
            } ?: Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Seleccioná un canal abajo", color = Color.White.copy(alpha = 0.7f), fontSize = 13.sp)
            }
        }

        // Country Filter Quick Bar (País ▾ | ALL | AR | CO | MX | CL | ES | US)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            item {
                FilterChip(
                    selected = selectedCountry != "ALL",
                    onClick = onOpenCountryPicker,
                    label = {
                        Text(
                            if (selectedCountry == "ALL") "País ▾" else "🌍 $selectedCountry ▾",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.ExtraBold,
                        )
                    }
                )
            }
            item {
                FilterChip(
                    selected = selectedCountry == "ALL",
                    onClick = { onSelectCountry("ALL") },
                    label = { Text("ALL", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                )
            }
            items(quickCountries) { code ->
                FilterChip(
                    selected = selectedCountry == code,
                    onClick = { onSelectCountry(code); onSelectCat("ALL") },
                    label = { Text(code, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                )
            }
        }

        // Quick channel search
        OutlinedTextField(
            value = liveSearch,
            onValueChange = onLiveSearchChange,
            placeholder = { Text("Buscar canal (${visible.size})...", fontSize = 12.sp) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )

        // Category pills
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            item {
                FilterChip(
                    selected = selectedCat == "ALL",
                    onClick = { onSelectCat("ALL") },
                    label = { Text("Todos (${visible.size})", fontSize = 11.sp) }
                )
            }
            items(categories, key = { it.id }) { cat ->
                FilterChip(
                    selected = selectedCat == cat.id,
                    onClick = { onSelectCat(cat.id); onSelectCountry("ALL") },
                    label = { Text("${cat.name} (${cat.count})", fontSize = 11.sp) }
                )
            }
        }

        // Channel list
        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(bottom = 110.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            items(visible, key = { it.id }) { ch ->
                val isCurrent = activeChannel?.id == ch.id
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (isCurrent) AccentTeal.copy(alpha = 0.18f) else CardGlass)
                        .clickable { onSelectChannel(ch) }
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    AsyncImage(
                        model = ch.posterUrl,
                        contentDescription = ch.title,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.size(40.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFF1F2937)),
                    )
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            if (isCurrent) "▶ ${ch.title}" else ch.title,
                            color = if (isCurrent) AccentTeal else Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text("${ch.countryCode} · ${ch.group}", color = Color.White.copy(alpha = 0.55f), fontSize = 11.sp, maxLines = 1)
                    }
                }
            }
        }
    }
}

@Composable
private fun TvLiveSplitScreen(
    channels: List<MediaItem>,
    categories: List<LiveCategory>,
    selectedCat: String,
    onSelectCat: (String) -> Unit,
    selectedCountry: String,
    onSelectCountry: (String) -> Unit,
    onOpenCountryPicker: () -> Unit,
    activeChannel: MediaItem?,
    onSelectChannel: (MediaItem) -> Unit,
    onFullscreen: (MediaItem) -> Unit,
) {
    val visible = remember(channels, selectedCat, selectedCountry) {
        channels.filter { ch ->
            val countryOk = selectedCountry == "ALL" || ch.countryCode == selectedCountry
            val catOk = selectedCat == "ALL" || ch.categoryId == selectedCat
            countryOk && catOk
        }
    }

    Row(
        modifier = Modifier.fillMaxSize().padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Left 65% ExoPlayer
        Box(
            modifier = Modifier
                .weight(0.65f)
                .fillMaxHeight()
                .clip(RoundedCornerShape(18.dp))
                .background(Color.Black),
        ) {
            activeChannel?.let { ch ->
                SuperTvVideoPlayer(
                    streamUrl = ch.streamUrl ?: "",
                    title = ch.title,
                    isLive = true,
                    isFullscreen = false,
                    onToggleFullscreen = { onFullscreen(ch) },
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }

        // Right 35% Country Filter + Categories + D-Pad Channel List
        Column(
            modifier = Modifier.weight(0.35f).fillMaxHeight(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                item {
                    FilterChip(
                        selected = selectedCountry != "ALL",
                        onClick = onOpenCountryPicker,
                        label = { Text(if (selectedCountry == "ALL") "🌍 País ▾" else "🌍 $selectedCountry ▾", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                    )
                }
                item {
                    FilterChip(
                        selected = selectedCat == "ALL" && selectedCountry == "ALL",
                        onClick = { onSelectCat("ALL"); onSelectCountry("ALL") },
                        label = { Text("Todos", fontSize = 11.sp) }
                    )
                }
                items(categories, key = { it.id }) { cat ->
                    FilterChip(
                        selected = selectedCat == cat.id,
                        onClick = { onSelectCat(cat.id); onSelectCountry("ALL") },
                        label = { Text(cat.name, fontSize = 11.sp) }
                    )
                }
            }
            LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(visible, key = { it.id }) { ch ->
                    val isCurrent = activeChannel?.id == ch.id
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(if (isCurrent) AccentTeal.copy(alpha = 0.22f) else CardGlass, RoundedCornerShape(12.dp))
                            .tvRemoteClickable(RoundedCornerShape(12.dp)) { onSelectChannel(ch) }
                            .padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        AsyncImage(
                            model = ch.posterUrl,
                            contentDescription = ch.title,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.size(36.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFF1F2937)),
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                if (isCurrent) "▶ ${ch.title}" else ch.title,
                                color = if (isCurrent) AccentTeal else Color.White,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(ch.group, color = Color.White.copy(alpha = 0.55f), fontSize = 11.sp, maxLines = 1)
                        }
                    }
                }
            }
        }
    }
}
