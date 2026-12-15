package com.supertv.mobile

import com.google.gson.JsonParser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

object Repository {
    const val VLC_UA = "VLC/3.0.20 LibVLC/3.0.20"

    val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private fun fetchString(url: String): String? {
        if (url.isBlank()) return null
        return try {
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", VLC_UA)
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) null else resp.body?.string()
            }
        } catch (_: Exception) {
            null
        }
    }

    private val animeRegex = Regex(
        "\\b(anime|crunchyroll|shonen|seinen|dragon ball|naruto|one piece|bleach|jujutsu|kimetsu|demon slayer|attack on titan|saint seiya|pokemon)\\b",
        RegexOption.IGNORE_CASE
    )
    private val kidsRegex = Regex(
        "\\b(kids|infantil|niños|animacion|animación|cartoon|disney|pixar|nick|peppa|bluey|paw patrol)\\b",
        RegexOption.IGNORE_CASE
    )
    private val novelaRegex = Regex(
        "\\b(novela|telenovela|turca|turcas|dorama|kdrama)\\b",
        RegexOption.IGNORE_CASE
    )
    private val yearRegex = Regex("\\b(19\\d{2}|20\\d{2})\\b")

    val countryNames: Map<String, String> = mapOf(
        "AR" to "Argentina",
        "CO" to "Colombia",
        "MX" to "México",
        "CL" to "Chile",
        "PE" to "Perú",
        "ES" to "España",
        "US" to "Estados Unidos",
        "EC" to "Ecuador",
        "VE" to "Venezuela",
        "UY" to "Uruguay",
        "PY" to "Paraguay",
        "BO" to "Bolivia",
        "DO" to "Rep. Dominicana",
        "CR" to "Costa Rica",
        "HN" to "Honduras",
        "PA" to "Panamá",
        "GT" to "Guatemala",
        "SV" to "El Salvador",
        "NI" to "Nicaragua",
        "PR" to "Puerto Rico",
        "BR" to "Brasil",
        "DE" to "Alemania",
        "INT" to "Internacional",
    )

    fun detectCountryCode(title: String, group: String): String {
        val t = title.trim().uppercase()
        val g = group.trim().uppercase()
        val prefix = Regex("^([A-Z]{2})\\s*[|:\\-]").find(t)?.groupValues?.getOrNull(1)
        if (prefix != null && countryNames.containsKey(prefix)) return prefix
        val combined = "$g $t"
        return when {
            combined.contains("ARGENTIN") || combined.contains(" AR ") -> "AR"
            combined.contains("COLOMBI") || combined.contains(" CO ") -> "CO"
            combined.contains("MEXIC") || combined.contains("MÉXIC") || combined.contains(" MX ") -> "MX"
            combined.contains("CHILE") || combined.contains(" CL ") -> "CL"
            combined.contains("PERU") || combined.contains("PERÚ") || combined.contains(" PE ") -> "PE"
            combined.contains("ESPAÑ") || combined.contains("ESPAN") || combined.contains(" ES ") -> "ES"
            combined.contains("USA") || combined.contains("ESTADOS UNIDOS") || combined.contains(" US ") -> "US"
            combined.contains("ECUADOR") || combined.contains(" EC ") -> "EC"
            combined.contains("VENEZUEL") || combined.contains(" VE ") -> "VE"
            combined.contains("URUGUAY") || combined.contains(" UY ") -> "UY"
            combined.contains("PARAGUAY") || combined.contains(" PY ") -> "PY"
            combined.contains("BOLIVIA") || combined.contains(" BO ") -> "BO"
            combined.contains("DOMINICAN") || combined.contains("REP. DOM") || combined.contains(" DO ") -> "DO"
            combined.contains("COSTA RICA") || combined.contains(" CR ") -> "CR"
            combined.contains("HONDURAS") || combined.contains(" HN ") -> "HN"
            combined.contains("PANAM") -> "PA"
            combined.contains("GUATEMAL") -> "GT"
            combined.contains("SALVADOR") -> "SV"
            combined.contains("NICARAGU") -> "NI"
            combined.contains("PUERTO RICO") -> "PR"
            combined.contains("BRASIL") || combined.contains("BRAZIL") -> "BR"
            combined.contains("ALEMANIA") || combined.contains("GERMAN") -> "DE"
            else -> "INT"
        }
    }

    suspend fun loadCustomM3u(url: String, label: String): List<MediaItem> = withContext(Dispatchers.IO) {
        val raw = fetchString(url.trim()) ?: return@withContext emptyList()
        val list = mutableListOf<MediaItem>()
        var curTitle: String? = null
        var curLogo: String? = null
        var curGroup = label.ifBlank { "Lista M3U" }
        for (line in raw.lineSequence()) {
            val t = line.trim()
            if (t.startsWith("#EXTINF")) {
                curLogo = Regex("tvg-logo=\"([^\"]+)\"").find(t)?.groupValues?.getOrNull(1)
                curGroup = Regex("group-title=\"([^\"]+)\"").find(t)?.groupValues?.getOrNull(1) ?: label.ifBlank { "Lista M3U" }
                curTitle = t.substringAfterLast(',', "").trim().ifBlank { "Canal" }
            } else if (t.startsWith("http") && curTitle != null) {
                list.add(
                    MediaItem(
                        id = "custom_m3u_${list.size}_${curTitle.hashCode()}",
                        title = curTitle,
                        kind = "live",
                        sourceName = label.ifBlank { "M3U" },
                        posterUrl = curLogo,
                        group = curGroup,
                        categoryId = "custom_m3u",
                        countryCode = detectCountryCode(curTitle, curGroup),
                        streamUrl = t,
                    )
                )
                curTitle = null
            }
        }
        list
    }

    suspend fun checkLatestRelease(): Pair<String, String>? = withContext(Dispatchers.IO) {
        val raw = fetchString("https://api.github.com/repos/Jeremy200045/XuperTV-webOS-Desktop/releases/latest")
            ?: return@withContext null
        runCatching {
            val o = JsonParser.parseString(raw).asJsonObject
            val tag = o.get("tag_name")?.asString ?: return@runCatching null
            val url = o.get("html_url")?.asString ?: "https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/latest"
            tag to url
        }.getOrNull()
    }

    suspend fun loadCatalog(): CatalogState = withContext(Dispatchers.IO) {
        coroutineScope {
            val slDeferred = async { loadStarLatino() }
            val tmdbDeferred = async { loadTmdbTrending() }
            val extraLiveDeferred = async { loadAndroidLatinoM3u() }

            val sl = slDeferred.await()
            val tmdb = tmdbDeferred.await()
            val extraLive = extraLiveDeferred.await()

            val movies = sl.movies + tmdb.filter { it.kind == "movie" }
            val series = sl.series + tmdb.filter { it.kind == "series" }
            val allLive = sl.live + extraLive.first
            val allCats = sl.liveCategories + extraLive.second

            CatalogState(
                loading = false,
                movies = movies,
                series = series,
                live = allLive,
                liveCategories = allCats,
                error = if (movies.isEmpty() && allLive.isEmpty()) "No se pudo conectar con los servidores. Revisá tu conexión." else null,
            )
        }
    }

    private data class SlBundle(
        val movies: List<MediaItem>,
        val series: List<MediaItem>,
        val live: List<MediaItem>,
        val liveCategories: List<LiveCategory>,
    )

    private suspend fun loadStarLatino(): SlBundle = coroutineScope {
        val base = Config.starLatinoBase
        val user = Config.starLatinoUser
        val pass = Config.starLatinoPass
        if (base.isBlank() || user.isBlank() || pass.isBlank()) {
            return@coroutineScope SlBundle(emptyList(), emptyList(), emptyList(), emptyList())
        }

        fun api(action: String): String =
            "$base/player_api.php?username=${URLEncoder.encode(user, "UTF-8")}&password=${URLEncoder.encode(pass, "UTF-8")}&action=$action"

        val vodCatsD = async { fetchString(api("get_vod_categories")) }
        val vodD = async { fetchString(api("get_vod_streams")) }
        val serCatsD = async { fetchString(api("get_series_categories")) }
        val serD = async { fetchString(api("get_series")) }
        val liveCatsD = async { fetchString(api("get_live_categories")) }
        val liveD = async { fetchString(api("get_live_streams")) }

        val vodCatMap = parseCatMap(vodCatsD.await())
        val serCatMap = parseCatMap(serCatsD.await())
        val liveCatList = parseCatList(liveCatsD.await())
        val liveCatNameMap = liveCatList.associate { it.first to it.second }

        val movies = mutableListOf<MediaItem>()
        vodD.await()?.let { raw ->
            runCatching {
                val arr = JsonParser.parseString(raw).asJsonArray
                for (el in arr) {
                    val o = el.asJsonObject
                    val sid = o.get("stream_id")?.asString ?: continue
                    val title = o.get("name")?.asString?.trim() ?: continue
                    val catId = o.get("category_id")?.asString ?: ""
                    val group = vodCatMap[catId] ?: "Películas"
                    val ext = o.get("container_extension")?.asString?.ifBlank { "mp4" } ?: "mp4"
                    val icon = o.get("stream_icon")?.takeIf { !it.isJsonNull }?.asString?.ifBlank { null }
                    val rating = o.get("rating")?.takeIf { !it.isJsonNull }?.asString?.ifBlank { null }
                    val combined = "$title $group"
                    movies.add(
                        MediaItem(
                            id = "sl_vod_$sid",
                            title = title,
                            kind = "movie",
                            sourceName = "StarLatino",
                            posterUrl = icon,
                            backdropUrl = icon,
                            rating = rating,
                            year = yearRegex.find(title)?.value,
                            group = group,
                            categoryId = catId,
                            streamUrl = "$base/movie/$user/$pass/$sid.$ext",
                            isAnime = animeRegex.containsMatchIn(combined),
                            isKids = kidsRegex.containsMatchIn(combined),
                            isNovela = novelaRegex.containsMatchIn(combined),
                        )
                    )
                }
            }
        }

        val series = mutableListOf<MediaItem>()
        serD.await()?.let { raw ->
            runCatching {
                val arr = JsonParser.parseString(raw).asJsonArray
                for (el in arr) {
                    val o = el.asJsonObject
                    val sid = o.get("series_id")?.asString ?: continue
                    val title = o.get("name")?.asString?.trim() ?: continue
                    val catId = o.get("category_id")?.asString ?: ""
                    val group = serCatMap[catId] ?: "Series"
                    val cover = o.get("cover")?.takeIf { !it.isJsonNull }?.asString?.ifBlank { null }
                    val plot = o.get("plot")?.takeIf { !it.isJsonNull }?.asString?.ifBlank { null }
                    val rating = o.get("rating")?.takeIf { !it.isJsonNull }?.asString?.ifBlank { null }
                    val combined = "$title $group"
                    series.add(
                        MediaItem(
                            id = "sl_ser_$sid",
                            title = title,
                            kind = "series",
                            sourceName = "StarLatino",
                            posterUrl = cover,
                            backdropUrl = cover,
                            description = plot,
                            rating = rating,
                            year = yearRegex.find(title)?.value,
                            group = group,
                            categoryId = catId,
                            xtreamSeriesId = sid,
                            isAnime = animeRegex.containsMatchIn(combined),
                            isKids = kidsRegex.containsMatchIn(combined),
                            isNovela = novelaRegex.containsMatchIn(combined),
                        )
                    )
                }
            }
        }

        val live = mutableListOf<MediaItem>()
        val counts = mutableMapOf<String, Int>()
        liveD.await()?.let { raw ->
            runCatching {
                val arr = JsonParser.parseString(raw).asJsonArray
                for (el in arr) {
                    val o = el.asJsonObject
                    val sid = o.get("stream_id")?.asString ?: continue
                    val title = o.get("name")?.asString?.trim() ?: continue
                    val catId = o.get("category_id")?.asString ?: "other"
                    val group = liveCatNameMap[catId] ?: "TV en vivo"
                    val icon = o.get("stream_icon")?.takeIf { !it.isJsonNull }?.asString?.ifBlank { null }
                    counts[catId] = (counts[catId] ?: 0) + 1
                    live.add(
                        MediaItem(
                            id = "sl_ch_$sid",
                            title = title,
                            kind = "live",
                            sourceName = "StarLatino",
                            posterUrl = icon,
                            backdropUrl = icon,
                            group = group,
                            categoryId = catId,
                            countryCode = detectCountryCode(title, group),
                            streamUrl = "$base/live/$user/$pass/$sid.m3u8",
                        )
                    )
                }
            }
        }

        val finalCats = liveCatList.mapNotNull { (cid, cname) ->
            val c = counts[cid] ?: 0
            if (c > 0) LiveCategory(cid, cname, c) else null
        }

        SlBundle(movies, series, live, finalCats)
    }

    private fun parseCatMap(raw: String?): Map<String, String> {
        val map = mutableMapOf<String, String>()
        if (raw.isNullOrBlank()) return map
        runCatching {
            val arr = JsonParser.parseString(raw).asJsonArray
            for (el in arr) {
                val o = el.asJsonObject
                val id = o.get("category_id")?.asString ?: continue
                val name = o.get("category_name")?.asString?.trim() ?: continue
                map[id] = name
            }
        }
        return map
    }

    private fun parseCatList(raw: String?): List<Pair<String, String>> {
        val list = mutableListOf<Pair<String, String>>()
        if (raw.isNullOrBlank()) return list
        runCatching {
            val arr = JsonParser.parseString(raw).asJsonArray
            for (el in arr) {
                val o = el.asJsonObject
                val id = o.get("category_id")?.asString ?: continue
                val name = o.get("category_name")?.asString?.trim() ?: continue
                list.add(id to name)
            }
        }
        return list
    }

    private fun loadAndroidLatinoM3u(): Pair<List<MediaItem>, List<LiveCategory>> {
        val url = Config.androidLatinoUrl
        if (url.isBlank()) return emptyList<MediaItem>() to emptyList()
        val raw = fetchString(url) ?: return emptyList<MediaItem>() to emptyList()
        val list = mutableListOf<MediaItem>()
        var curTitle: String? = null
        var curLogo: String? = null
        var curGroup = "Latinoamérica"
        for (line in raw.lineSequence()) {
            val t = line.trim()
            if (t.startsWith("#EXTINF")) {
                curLogo = Regex("tvg-logo=\"([^\"]+)\"").find(t)?.groupValues?.getOrNull(1)
                curGroup = Regex("group-title=\"([^\"]+)\"").find(t)?.groupValues?.getOrNull(1) ?: "Latinoamérica"
                curTitle = t.substringAfterLast(',', "").trim().ifBlank { "Canal" }
            } else if (t.startsWith("http") && curTitle != null) {
                list.add(
                    MediaItem(
                        id = "al_ch_${list.size}",
                        title = curTitle,
                        kind = "live",
                        sourceName = "Latino TV",
                        posterUrl = curLogo,
                        group = curGroup,
                        categoryId = "androidlatino",
                        countryCode = detectCountryCode(curTitle, curGroup),
                        streamUrl = t,
                    )
                )
                curTitle = null
            }
        }
        val cats = if (list.isNotEmpty()) listOf(LiveCategory("androidlatino", "Latinoamérica Extra", list.size)) else emptyList()
        return list to cats
    }

    private fun loadTmdbTrending(): List<MediaItem> {
        val key = Config.tmdbKey
        if (key.isBlank()) return emptyList()
        val out = mutableListOf<MediaItem>()
        val raw = fetchString("https://api.themoviedb.org/3/trending/all/week?api_key=$key&language=es-MX") ?: return out
        runCatching {
            val results = JsonParser.parseString(raw).asJsonObject.getAsJsonArray("results")
            for (el in results) {
                val o = el.asJsonObject
                val mediaType = o.get("media_type")?.asString ?: "movie"
                if (mediaType != "movie" && mediaType != "tv") continue
                val id = o.get("id")?.asInt ?: continue
                val title = (o.get("title") ?: o.get("name"))?.asString?.trim() ?: continue
                val poster = o.get("poster_path")?.takeIf { !it.isJsonNull }?.asString?.let { "https://image.tmdb.org/t/p/w342$it" }
                val backdrop = o.get("backdrop_path")?.takeIf { !it.isJsonNull }?.asString?.let { "https://image.tmdb.org/t/p/w1280$it" }
                val overview = o.get("overview")?.takeIf { !it.isJsonNull }?.asString
                val rating = o.get("vote_average")?.takeIf { !it.isJsonNull }?.asDouble?.let { String.format("%.1f", it) }
                val date = (o.get("release_date") ?: o.get("first_air_date"))?.takeIf { !it.isJsonNull }?.asString?.take(4)
                out.add(
                    MediaItem(
                        id = "tmdb_${mediaType}_$id",
                        title = title,
                        kind = if (mediaType == "tv") "series" else "movie",
                        sourceName = "TMDB",
                        posterUrl = poster,
                        backdropUrl = backdrop,
                        description = overview,
                        rating = rating,
                        year = date,
                        group = "Tendencias",
                        tmdbId = id,
                        isAnime = animeRegex.containsMatchIn(title),
                    )
                )
            }
        }
        return out
    }

    suspend fun loadSeriesEpisodes(seriesId: String): List<SeriesEpisode> = withContext(Dispatchers.IO) {
        val base = Config.starLatinoBase
        val user = Config.starLatinoUser
        val pass = Config.starLatinoPass
        if (base.isBlank() || user.isBlank() || pass.isBlank() || seriesId.isBlank()) return@withContext emptyList()
        val url = "$base/player_api.php?username=${URLEncoder.encode(user, "UTF-8")}&password=${URLEncoder.encode(pass, "UTF-8")}&action=get_series_info&series_id=$seriesId"
        val raw = fetchString(url) ?: return@withContext emptyList()
        val eps = mutableListOf<SeriesEpisode>()
        runCatching {
            val epsObj = JsonParser.parseString(raw).asJsonObject.getAsJsonObject("episodes") ?: return@runCatching
            for (seasonKey in epsObj.keySet()) {
                val arr = epsObj.getAsJsonArray(seasonKey) ?: continue
                for (el in arr) {
                    val o = el.asJsonObject
                    val epId = o.get("id")?.asString ?: continue
                    val ext = o.get("container_extension")?.asString?.ifBlank { "mp4" } ?: "mp4"
                    val sNum = o.get("season")?.asInt ?: seasonKey.toIntOrNull() ?: 1
                    val eNum = o.get("episode_num")?.asInt ?: 1
                    val title = o.get("title")?.asString?.trim() ?: "Episodio $eNum"
                    val still = o.getAsJsonObject("info")?.get("movie_image")?.takeIf { !it.isJsonNull }?.asString
                    eps.add(
                        SeriesEpisode(
                            id = epId,
                            title = title,
                            season = sNum,
                            episode = eNum,
                            streamUrl = "$base/series/$user/$pass/$epId.$ext",
                            stillUrl = still,
                        )
                    )
                }
            }
        }
        eps.sortedWith(compareBy({ it.season }, { it.episode }))
    }
}
