using System.Collections.ObjectModel;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Interactivity;
using Avalonia.Threading;
using SuperTV.Avalonia.Services;

namespace SuperTV.Avalonia;

public partial class MainWindow : Window
{
    private readonly MagisService _magis = new();
    private readonly MpvPlayer _mpv = new();
    private readonly ObservableCollection<MagisItem> _items = [];
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(500) };
    private bool _updatingSlider;
    private double _speed = 1.0;

    public MainWindow()
    {
        InitializeComponent();
        CatalogItems.ItemsSource = _items;
        _timer.Tick += (_, _) => UpdatePlayerStats();
        Opened += async (_, _) => await InitAsync();
        Closed += (_, _) =>
        {
            _timer.Stop();
            _mpv.Dispose();
            _magis.Dispose();
        };
    }

    private async Task InitAsync()
    {
        StatusText.Text = "Conectando al catálogo...";
        var ok = await _magis.StartAsync();
        if (!ok)
        {
            StatusText.Text = "No se pudo conectar al servidor.";
            return;
        }
        await LoadSectionAsync("featured", "Destacados");
    }

    private async void OnSectionClick(object? sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string sec } btn)
        {
            await LoadSectionAsync(sec, btn.Content?.ToString() ?? sec);
        }
    }

    private async void OnItemClick(object? sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: MagisItem item })
        {
            StatusText.Text = $"Resolviendo {item.Title}...";
            var url = await _magis.ResolveVodAsync(item.Id, item.Title);
            if (url == null)
            {
                StatusText.Text = $"No se encontró stream para {item.Title}.";
                return;
            }
            PlayerTitle.Text = item.Title;
            CatalogView.IsVisible = false;
            PlayerView.IsVisible = true;
            for (var i = 0; i < 20 && VideoHost.Handle == 0; i++)
                await Task.Delay(30);

            if (!_mpv.Play(url, item.Title, VideoHost.Handle))
            {
                StatusText.Text = "Falta libmpv-2.dll para reproducir.";
                PlayerView.IsVisible = false;
                CatalogView.IsVisible = true;
            }
            else
            {
                _timer.Start();
            }
        }
    }

    private void UpdatePlayerStats()
    {
        if (!PlayerView.IsVisible) return;
        var pos = _mpv.GetDouble("time-pos");
        var dur = _mpv.GetDouble("duration");
        var buf = _mpv.GetDouble("demuxer-cache-duration");

        TimePosText.Text = FormatTime(pos);
        DurationText.Text = FormatTime(dur);
        GpuBadgeText.Text = $"⚡ libmpv GPU · Buffer +{(int)buf}s";

        if (dur > 0)
        {
            _updatingSlider = true;
            SeekSlider.Maximum = dur;
            SeekSlider.Value = Math.Clamp(pos, 0, dur);
            _updatingSlider = false;
        }
    }

    private static string FormatTime(double secs)
    {
        if (secs <= 0 || double.IsNaN(secs)) return "00:00";
        var ts = TimeSpan.FromSeconds(secs);
        return ts.TotalHours >= 1 ? ts.ToString(@"h\:mm\:ss") : ts.ToString(@"mm\:ss");
    }

    private void OnPlayPauseClick(object? sender, RoutedEventArgs e) => _mpv.TogglePause();
    private void OnSeekBackClick(object? sender, RoutedEventArgs e) => _mpv.SeekRelative(-10);
    private void OnSeekFwdClick(object? sender, RoutedEventArgs e) => _mpv.SeekRelative(10);

    private void OnSeekSliderChanged(object? sender, AvaloniaPropertyChangedEventArgs e)
    {
        if (_updatingSlider || e.Property != RangeBase.ValueProperty || !PlayerView.IsVisible) return;
        if (e.NewValue is double val)
            _mpv.SeekAbsolute(val);
    }

    private void OnVolumeChanged(object? sender, AvaloniaPropertyChangedEventArgs e)
    {
        if (e.Property != RangeBase.ValueProperty) return;
        if (e.NewValue is double v)
        {
            _mpv.SetVolume(v);
            if (VolumeText != null) VolumeText.Text = $"{(int)v}%";
        }
    }

    private void OnSpeedClick(object? sender, RoutedEventArgs e)
    {
        _speed = _speed switch { 1.0 => 1.25, 1.25 => 1.5, 1.5 => 2.0, _ => 1.0 };
        _mpv.SetSpeed(_speed);
        SpeedBtn.Content = $"{_speed:0.##}x";
    }

    private void OnFullscreenClick(object? sender, RoutedEventArgs e)
    {
        WindowState = WindowState == WindowState.FullScreen ? WindowState.Normal : WindowState.FullScreen;
    }

    private void OnBackClick(object? sender, RoutedEventArgs e)
    {
        _timer.Stop();
        _mpv.Stop();
        PlayerView.IsVisible = false;
        CatalogView.IsVisible = true;
        StatusText.Text = "Listo.";
    }

    private async Task LoadSectionAsync(string section, string label)
    {
        HeaderTitle.Text = $"Catálogo · {label}";
        StatusText.Text = $"Cargando {label}...";
        _items.Clear();

        var list = await _magis.LoadHomeAsync(section, 1);
        foreach (var item in list)
        {
            _items.Add(item);
        }
        StatusText.Text = $"{list.Count} títulos cargados en {label}.";

        using var sem = new SemaphoreSlim(6);
        var tasks = list.Select(async item =>
        {
            await sem.WaitAsync();
            try
            {
                item.PosterBitmap = await _magis.LoadPosterAsync(item.PosterUrl);
            }
            finally
            {
                sem.Release();
            }
        });
        await Task.WhenAll(tasks);
    }
}
