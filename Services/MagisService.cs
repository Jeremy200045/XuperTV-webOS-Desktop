using System.ComponentModel;
using System.Net;
using System.Runtime.CompilerServices;
using System.Text.Json;
using Avalonia.Media.Imaging;

namespace SuperTV.Avalonia.Services;

public sealed class MagisItem : INotifyPropertyChanged
{
    private Bitmap? _posterBitmap;

    public string Id { get; init; } = "";
    public string Title { get; init; } = "";
    public string Kind { get; init; } = "movie";
    public string? PosterUrl { get; init; }
    public string? Year { get; init; }
    public string? Rating { get; init; }
    public string? Group { get; init; }
    public string? StreamUrl { get; init; }
    public bool IsAnime { get; init; }
    public bool IsKids { get; init; }

    public Bitmap? PosterBitmap
    {
        get => _posterBitmap;
        set
        {
            if (!Equals(_posterBitmap, value))
            {
                _posterBitmap = value;
                OnPropertyChanged();
            }
        }
    }

    public event PropertyChangedEventHandler? PropertyChanged;
    private void OnPropertyChanged([CallerMemberName] string? name = null) =>
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
}

public sealed class MagisService : IDisposable
{
    private const string BootstrapUrl = "https://supertv-v3-worker.supertv-jeremy.workers.dev/api/bootstrap";
    private readonly HttpClient _http;
    private readonly List<MagisItem> _movies = [];
    private readonly List<MagisItem> _series = [];
    public bool IsReady { get; private set; }

    public MagisService()
    {
        var handler = new HttpClientHandler
        {
            AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate
        };
        _http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(25) };
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("VLC/3.0.20 LibVLC/3.0.20");
    }

    public async Task<bool> StartAsync()
    {
        if (IsReady) return true;
        try
        {
            var json = await _http.GetStringAsync(BootstrapUrl);
            using var doc = JsonDocument.Parse(json);
            _movies.Clear();
            _series.Clear();

            ParseArray(doc.RootElement, "movies", _movies);
            ParseArray(doc.RootElement, "series", _series);
            IsReady = _movies.Count > 0 || _series.Count > 0;
            return IsReady;
        }
        catch
        {
            return false;
        }
    }

    private static void ParseArray(JsonElement root, string prop, List<MagisItem> target)
    {
        if (!root.TryGetProperty(prop, out var arr) || arr.ValueKind != JsonValueKind.Array) return;
        foreach (var el in arr.EnumerateArray())
        {
            var id = el.TryGetProperty("id", out var idP) ? idP.GetString() ?? "" : "";
            var title = el.TryGetProperty("title", out var tP) ? tP.GetString() ?? "" : "";
            if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(title)) continue;

            target.Add(new MagisItem
            {
                Id = id,
                Title = title,
                Kind = el.TryGetProperty("kind", out var kP) ? kP.GetString() ?? "movie" : "movie",
                PosterUrl = el.TryGetProperty("poster_url", out var pP) ? pP.GetString() : null,
                Year = el.TryGetProperty("year", out var yP) ? yP.GetString() : null,
                Rating = el.TryGetProperty("rating", out var rP) ? rP.GetString() : null,
                Group = el.TryGetProperty("group", out var gP) ? gP.GetString() : null,
                StreamUrl = el.TryGetProperty("stream_url", out var sP) ? sP.GetString() : null,
                IsAnime = el.TryGetProperty("is_anime", out var aP) && aP.ValueKind == JsonValueKind.True,
                IsKids = el.TryGetProperty("is_kids", out var kdP) && kdP.ValueKind == JsonValueKind.True,
            });
        }
    }

    public Task<List<MagisItem>> LoadHomeAsync(string section, int page = 1)
    {
        IEnumerable<MagisItem> src = section switch
        {
            "movies" => _movies,
            "series" => _series,
            "anime" => _movies.Concat(_series).Where(i => i.IsAnime),
            "kids" => _movies.Concat(_series).Where(i => i.IsKids),
            _ => _movies.Where(i => !string.IsNullOrWhiteSpace(i.PosterUrl)),
        };
        return Task.FromResult(src.Take(60).ToList());
    }

    public Task<string?> ResolveVodAsync(string contentId, string title)
    {
        var found = _movies.FirstOrDefault(m => m.Id == contentId);
        return Task.FromResult(found?.StreamUrl);
    }

    public async Task<Bitmap?> LoadPosterAsync(string? url)
    {
        if (string.IsNullOrWhiteSpace(url) || !url.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            return null;
        try
        {
            var bytes = await _http.GetByteArrayAsync(url);
            using var ms = new MemoryStream(bytes);
            return Bitmap.DecodeToWidth(ms, 240);
        }
        catch
        {
            if (url.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    var proxied = $"https://supertv-v3-worker.supertv-jeremy.workers.dev/api/img?url={Uri.EscapeDataString(url)}";
                    var bytes = await _http.GetByteArrayAsync(proxied);
                    using var ms = new MemoryStream(bytes);
                    return Bitmap.DecodeToWidth(ms, 240);
                }
                catch { }
            }
            return null;
        }
    }

    public void Dispose() => _http.Dispose();
}
