using System.Collections.ObjectModel;
using Avalonia.Controls;
using Avalonia.Interactivity;
using SuperTV.Avalonia.Services;

namespace SuperTV.Avalonia;

public partial class MainWindow : Window
{
    private readonly MagisService _magis = new();
    private readonly ObservableCollection<MagisItem> _items = [];

    public MainWindow()
    {
        InitializeComponent();
        CatalogItems.ItemsSource = _items;
        Opened += async (_, _) => await InitAsync();
        Closed += (_, _) => _magis.Dispose();
    }

    private async Task InitAsync()
    {
        StatusText.Text = "Conectando al motor Magis...";
        var ok = await _magis.StartAsync();
        if (!ok)
        {
            StatusText.Text = "No se encontró supertv-service o Node.js.";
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

    private async Task LoadSectionAsync(string section, string label)
    {
        HeaderTitle.Text = $"Catálogo Magis · {label}";
        StatusText.Text = $"Cargando {label}...";
        _items.Clear();

        var list = await _magis.LoadHomeAsync(section, 1);
        foreach (var item in list)
        {
            _items.Add(item);
        }
        StatusText.Text = $"{list.Count} títulos cargados en {label}.";

        foreach (var item in list)
        {
            item.PosterBitmap = await _magis.LoadPosterAsync(item.PosterUrl);
        }
    }
}
