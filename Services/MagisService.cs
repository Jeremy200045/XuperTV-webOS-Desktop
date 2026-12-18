using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text.Json;
using Avalonia.Media.Imaging;

namespace SuperTV.Avalonia.Services;

public sealed class MagisItem
{
    public string Id { get; init; } = "";
    public string Title { get; init; } = "";
    public string Kind { get; init; } = "movie";
    public string? PosterUrl { get; init; }
    public string? Year { get; init; }
    public string? Rating { get; init; }
    public string? Group { get; init; }
    public Bitmap? PosterBitmap { get; set; }
}

public sealed class MagisService : IDisposable
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(15) };
    private Process? _proc;
    private int _port;
    private string _token = "";
    public bool IsReady { get; private set; }

    public async Task<bool> StartAsync()
    {
        if (IsReady) return true;
        var svcDir = FindServiceDir();
        if (svcDir == null) return false;

        _port = PickFreePort();
        var relayPort = PickFreePort();
        _token = Guid.NewGuid().ToString("N");

        var psi = new ProcessStartInfo
        {
            FileName = "node",
            Arguments = "index.js",
            WorkingDirectory = svcDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        psi.Environment["XUPER_SERVICE_PORT"] = _port.ToString();
        psi.Environment["XUPER_RELAY_PORT"] = relayPort.ToString();
        psi.Environment["XUPER_API_TOKEN"] = _token;

        try
        {
            _proc = Process.Start(psi);
            if (_proc == null) return false;
        }
        catch
        {
            return false;
        }

        for (var i = 0; i < 30; i++)
        {
            await Task.Delay(350);
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{_port}/health");
                req.Headers.Add("X-Xuper-Token", _token);
                var res = await _http.SendAsync(req);
                if (res.IsSuccessStatusCode)
                {
                    IsReady = true;
                    return true;
                }
            }
            catch { }
        }
        return false;
    }

    public async Task<List<MagisItem>> LoadHomeAsync(string section, int page = 1)
    {
        if (!IsReady) return [];
        try
        {
            var body = JsonSerializer.Serialize(new { root = section, pageNum = page });
            using var req = new HttpRequestMessage(HttpMethod.Post, $"http://127.0.0.1:{_port}/home");
            req.Headers.Add("X-Xuper-Token", _token);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _token);
            req.Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");
            var res = await _http.SendAsync(req);
            if (!res.IsSuccessStatusCode) return [];

            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
            var list = new List<MagisItem>();
            if (doc.RootElement.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array)
            {
                foreach (var el in items.EnumerateArray())
                {
                    var id = el.TryGetProperty("contentId", out var cidP) ? cidP.ToString()
                        : el.TryGetProperty("id", out var idP) ? idP.ToString() : "";
                    var title = el.TryGetProperty("title", out var tP) ? tP.GetString() ?? ""
                        : el.TryGetProperty("name", out var nP) ? nP.GetString() ?? "" : "";
                    if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(title)) continue;
                    var poster = el.TryGetProperty("poster", out var pP) ? pP.GetString()
                        : el.TryGetProperty("cover", out var cP) ? cP.GetString() : null;
                    list.Add(new MagisItem
                    {
                        Id = id,
                        Title = title,
                        Kind = el.TryGetProperty("kind", out var kP) ? kP.GetString() ?? "movie" : "movie",
                        PosterUrl = poster,
                        Year = el.TryGetProperty("year", out var yP) ? yP.ToString() : null,
                        Rating = el.TryGetProperty("rating", out var rP) ? rP.ToString() : null,
                        Group = section,
                    });
                }
            }
            return list;
        }
        catch
        {
            return [];
        }
    }

    public async Task<string?> ResolveVodAsync(string contentId, string title)
    {
        if (!IsReady) return null;
        try
        {
            var body = JsonSerializer.Serialize(new { contentId, title, quality = "1080" });
            using var req = new HttpRequestMessage(HttpMethod.Post, $"http://127.0.0.1:{_port}/resolve");
            req.Headers.Add("X-Xuper-Token", _token);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _token);
            req.Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");
            var res = await _http.SendAsync(req);
            if (!res.IsSuccessStatusCode) return null;

            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
            if (doc.RootElement.TryGetProperty("url", out var uP))
            {
                var u = uP.GetString();
                if (!string.IsNullOrWhiteSpace(u) && u.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                    return u;
            }
            if (doc.RootElement.TryGetProperty("proxyPath", out var ppP))
            {
                var u = ppP.GetString();
                if (!string.IsNullOrWhiteSpace(u) && u.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                    return u;
            }
            return null;
        }
        catch
        {
            return null;
        }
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
            return null;
        }
    }

    private static int PickFreePort()
    {
        var l = new TcpListener(System.Net.IPAddress.Loopback, 0);
        l.Start();
        var port = ((System.Net.IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return port;
    }

    private static string? FindServiceDir()
    {
        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "supertv-service"),
            @"C:\Users\Usuario\Desktop\SuperTV-Tauri\src-tauri\supertv-service",
            @"C:\Users\Usuario\Desktop\SuperTV-Tauri-App\supertv-service",
        };
        return candidates.FirstOrDefault(d => File.Exists(Path.Combine(d, "index.js")));
    }

    public void Dispose()
    {
        try
        {
            if (_proc is { HasExited: false })
                _proc.Kill(entireProcessTree: true);
        }
        catch { }
        _http.Dispose();
    }
}
