using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using GarminApi.Desktop.Services;

namespace GarminApi.Desktop.ViewModels;

public sealed partial class MainViewModel : ObservableObject
{
    public MainViewModel(AppContext app, Func<DangerRequest, string?> confirmDanger, Func<string?> pickBackup)
    {
        App = app;
        Overview = new OverviewViewModel(app);
        Activities = new ActivitiesViewModel(app);
        Sync = new SyncViewModel(app);
        Import = new ImportViewModel(app, confirmDanger, pickBackup);
        Settings = new SettingsViewModel(app);
        Pages = [Overview, Activities, Sync, Import, Settings];
        app.ConnectionChanged += UpdateSetupState;
        UpdateSetupState();
        // First run: no server or token yet, so open Settings.
        _selectedIndex = NeedsSetup ? Pages.IndexOf(Settings) : 0;
    }

    public AppContext App { get; }
    public OverviewViewModel Overview { get; }
    public ActivitiesViewModel Activities { get; }
    public SyncViewModel Sync { get; }
    public ImportViewModel Import { get; }
    public SettingsViewModel Settings { get; }
    public List<PageViewModel> Pages { get; }

    public MaterialDesignThemes.Wpf.SnackbarMessageQueue Messages => App.Messages;

    [ObservableProperty] private int _selectedIndex;
    [ObservableProperty] private bool _needsSetup;
    [ObservableProperty] private string _serverText = "";

    public PageViewModel Current => Pages[Math.Clamp(SelectedIndex, 0, Pages.Count - 1)];

    partial void OnSelectedIndexChanged(int value)
    {
        OnPropertyChanged(nameof(Current));
        if (!Current.LoadedOnce && !Current.IsBusy && Current is OverviewViewModel or ActivitiesViewModel or SyncViewModel)
            _ = Current.RefreshAsync();
    }

    private void UpdateSetupState()
    {
        NeedsSetup = App.Settings.ServerUri is null || !TokenStore.HasToken;
        ServerText = App.Settings.ServerUri?.Host ?? "chưa cấu hình máy chủ";
    }

    [RelayCommand]
    private void ToggleTheme() => Settings.DarkTheme = !Settings.DarkTheme; // saves and applies

    [RelayCommand]
    private Task RefreshCurrentAsync() => Current.RefreshAsync();

    [RelayCommand]
    private void Navigate(string? index)
    {
        if (int.TryParse(index, out var i) && i >= 0 && i < Pages.Count) SelectedIndex = i;
    }

    public async Task StartAsync()
    {
        if (!NeedsSetup) await Current.RefreshAsync();
    }
}
