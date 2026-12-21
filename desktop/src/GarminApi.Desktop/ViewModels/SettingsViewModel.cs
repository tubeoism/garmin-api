using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using GarminApi.Core.Api;
using GarminApi.Desktop.Services;

namespace GarminApi.Desktop.ViewModels;

public sealed partial class SettingsViewModel : PageViewModel
{
    public SettingsViewModel(AppContext app) : base(app)
    {
        _serverUrl = app.Settings.ServerUrl;
        _timeZone = app.Settings.TimeZone;
        _darkTheme = app.Settings.DarkTheme;
        _hasToken = TokenStore.HasToken;
    }

    public override string Title => "Cài đặt";

    [ObservableProperty] private string _serverUrl;
    [ObservableProperty] private string _timeZone;
    [ObservableProperty] private bool _darkTheme;
    [ObservableProperty] private bool _hasToken;
    [ObservableProperty] private string _connectionText = "";
    [ObservableProperty] private bool _connectionOk;

    public string DataFolder => AppPaths.Root;

    protected override Task LoadAsync(GarminApiClient api) => Task.CompletedTask;

    partial void OnDarkThemeChanged(bool value)
    {
        App.Settings.DarkTheme = value;
        App.Settings.Save();
        ThemeService.Apply(value);
    }

    [RelayCommand]
    private void SaveServer()
    {
        var url = ServerUrl.Trim();
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != Uri.UriSchemeHttps)
        {
            Error = "Địa chỉ phải bắt đầu bằng https://";
            return;
        }
        try
        {
            TimeZoneInfo.FindSystemTimeZoneById(TimeZone.Trim());
        }
        catch (TimeZoneNotFoundException)
        {
            Error = $"Không nhận ra múi giờ \"{TimeZone}\". Ví dụ đúng: Asia/Ho_Chi_Minh";
            return;
        }
        Error = null;
        App.Settings.ServerUrl = url;
        App.Settings.TimeZone = TimeZone.Trim();
        App.Settings.Save();
        App.Messages.Enqueue("Đã lưu địa chỉ máy chủ.");
        App.RaiseConnectionChanged();
    }

    /// <summary>The token comes straight from the PasswordBox; it is never kept in a property.</summary>
    [RelayCommand]
    private void SaveToken(System.Windows.Controls.PasswordBox? box)
    {
        var token = box?.Password ?? "";
        if (token.Trim().Length < 16)
        {
            Error = "Token có vẻ quá ngắn. Hãy dán đúng CLIENT_TOKEN (hoặc ADMIN_TOKEN) đã đặt trên Worker.";
            return;
        }
        TokenStore.Save(token);
        box!.Clear();
        Error = null;
        HasToken = true;
        App.Messages.Enqueue("Đã lưu token, mã hoá cho tài khoản Windows này.");
        App.RaiseConnectionChanged();
    }

    [RelayCommand]
    private void ForgetToken()
    {
        TokenStore.Delete();
        HasToken = false;
        ConnectionText = "";
        App.Messages.Enqueue("Đã xoá token khỏi máy này.");
        App.RaiseConnectionChanged();
    }

    [RelayCommand]
    private async Task TestConnectionAsync()
    {
        var (api, problem) = App.Api();
        if (api is null)
        {
            ConnectionOk = false;
            ConnectionText = problem ?? "";
            return;
        }
        IsBusy = true;
        try
        {
            if (!await api.HealthAsync())
            {
                ConnectionOk = false;
                ConnectionText = "Máy chủ trả lời nhưng không báo sẵn sàng.";
                return;
            }
            var coverage = await api.CoverageAsync(); // needs the token
            var acts = coverage.TryGetValue("activities", out var a) ? a.Rows : 0;
            ConnectionOk = true;
            ConnectionText = $"Kết nối tốt. Máy chủ đang có {acts:#,0} hoạt động.";
        }
        catch (GarminApiException ex)
        {
            ConnectionOk = false;
            ConnectionText = ex.Status == System.Net.HttpStatusCode.NotFound
                ? "Máy chủ chưa có bản cập nhật cho app này (thiếu /v1/coverage). Hãy deploy Worker mới."
                : ex.Message;
        }
        finally
        {
            IsBusy = false;
        }
    }
}
