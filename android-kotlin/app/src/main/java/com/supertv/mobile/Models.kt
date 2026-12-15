package com.supertv.mobile

enum class NavSection(val label: String) {
    HOME("Inicio"),
    LIVE("TV en vivo"),
    MOVIES("Películas"),
    SERIES("Series"),
    ANIME("Anime"),
    KIDS("Kids"),
    NOVELAS("Novelas"),
    MY_LIST("Mi Lista"),
}

data class MediaItem(
    val id: String,
    val title: String,
    val kind: String, // "movie" | "series" | "live"
    val sourceName: String,
    val posterUrl: String? = null,
    val backdropUrl: String? = null,
    val description: String? = null,
    val rating: String? = null,
    val year: String? = null,
    val group: String = "",
    val categoryId: String = "",
    val countryCode: String = "INT",
    val streamUrl: String? = null,
    val xtreamSeriesId: String? = null,
    val tmdbId: Int? = null,
    val isAnime: Boolean = false,
    val isKids: Boolean = false,
    val isNovela: Boolean = false,
)

data class CountryBucket(
    val code: String,
    val name: String,
    val count: Int,
)

data class LiveCategory(
    val id: String,
    val name: String,
    val count: Int,
)

data class SeriesEpisode(
    val id: String,
    val title: String,
    val season: Int,
    val episode: Int,
    val streamUrl: String,
    val stillUrl: String? = null,
)

data class CatalogState(
    val loading: Boolean = true,
    val movies: List<MediaItem> = emptyList(),
    val series: List<MediaItem> = emptyList(),
    val live: List<MediaItem> = emptyList(),
    val liveCategories: List<LiveCategory> = emptyList(),
    val error: String? = null,
)
