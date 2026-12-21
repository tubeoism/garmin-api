using System.Globalization;
using System.Net.Http;
using System.Text.Json.Nodes;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using GarminApi.Core.Api;
using GarminApi.Core.Export;
using GarminApi.Desktop.Services;

namespace GarminApi.Desktop.ViewModels;

/// <summary>Shared app state: settings, the API client built from them, and a way to show short messages.</summary>
public sealed class AppContext
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(90) };

    static AppContext()
    {
        Http.DefaultRequestHeaders.UserAgent.ParseAdd("garmin-api-desktop/0.1");
    }

    public AppSettings Settings { get; } = AppSettings.Load();

    public MaterialDesignThemes.Wpf.SnackbarMessageQueue Messages { get; } = new(TimeSpan.FromSeconds(4));

    /// <summary>A client for the configured server, or null with the reason when it is not set up.</summary>
    public (GarminApiClient? Client, string? Problem) Api()
    {
        if (Settings.ServerUri is not Uri uri) return (null, "Chưa có địa chỉ máy chủ (https://…). Hãy nhập ở trang Cài đặt.");
        if (!TokenStore.HasToken) return (null, "Chưa có token. Hãy nhập ở trang Cài đặt.");
        return (new GarminApiClient(Http, uri, TokenStore.Read), null);
    }

    public event Action? ConnectionChanged;
    public void RaiseConnectionChanged() => ConnectionChanged?.Invoke();
}

/// <summary>A page that loads data from the server, with busy and error states.</summary>
public abstract partial class PageViewModel(AppContext app) : ObservableObject
{
    protected AppContext App { get; } = app;

    [ObservableProperty] private bool _isBusy;
    [ObservableProperty] private string? _error;
    [ObservableProperty] private bool _loadedOnce;

    public abstract string Title { get; }

    [RelayCommand]
    public async Task RefreshAsync()
    {
        var (api, problem) = App.Api();
        if (api is null)
        {
            Error = problem;
            return;
        }
        IsBusy = true;
        Error = null;
        try
        {
            await LoadAsync(api);
            LoadedOnce = true;
        }
        catch (GarminApiException ex)
        {
            Error = ex.Message;
        }
        finally
        {
            IsBusy = false;
        }
    }

    protected abstract Task LoadAsync(GarminApiClient api);
}

public static class Fmt
{
    public static readonly CultureInfo Vi = CultureInfo.GetCultureInfo("vi-VN");

    public static double? D(JsonNode? n, params string[] paths) => Json.Num(n, paths);
    public static string? S(JsonNode? n, params string[] paths) => Json.Str(n, paths);

    public static string Num(double? v, string format = "0.#", string empty = "–") =>
        v is double d ? d.ToString(format, Vi) : empty;

    /// <summary>Seconds as h:mm:ss or m:ss.</summary>
    public static string Duration(double? seconds)
    {
        if (seconds is not double s || s < 0) return "–";
        var t = TimeSpan.FromSeconds(Math.Round(s));
        return t.TotalHours >= 1 ? $"{(int)t.TotalHours}:{t.Minutes:00}:{t.Seconds:00}" : $"{t.Minutes}:{t.Seconds:00}";
    }

    public static string Hours(double? seconds) =>
        seconds is double s ? $"{(int)(s / 3600)} giờ {(int)(s % 3600 / 60):00} phút" : "–";

    public static string Pace(double? secondsPerKm) =>
        secondsPerKm is double s && s > 0 ? $"{(int)(s / 60)}:{(int)(s % 60):00}/km" : "–";

    public static string ShortDate(string? iso) =>
        iso is { Length: >= 10 } && DateOnly.TryParseExact(iso[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)
            ? d.ToString("dd/MM", Vi)
            : iso ?? "–";

    public static string LongDate(string? iso) =>
        iso is { Length: >= 10 } && DateOnly.TryParseExact(iso[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)
            ? d.ToString("dd/MM/yyyy", Vi)
            : iso ?? "–";

    /// <summary>"5 phút trước", from an ISO timestamp.</summary>
    public static string Ago(string? iso)
    {
        if (iso is null || !DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t)) return "chưa có";
        var span = DateTimeOffset.UtcNow - t;
        if (span.TotalMinutes < 1) return "vừa xong";
        if (span.TotalMinutes < 60) return $"{(int)span.TotalMinutes} phút trước";
        if (span.TotalHours < 24) return $"{(int)span.TotalHours} giờ trước";
        return $"{(int)span.TotalDays} ngày trước";
    }

    public static string LocalTime(string? iso) =>
        iso is not null && DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t)
            ? t.ToLocalTime().ToString("dd/MM/yyyy HH:mm", Vi)
            : "–";

    public static string ActivityType(string? key) => key switch
    {
        null => "–",
        "running" => "Chạy bộ",
        "trail_running" => "Chạy trail",
        "treadmill_running" => "Chạy máy",
        "track_running" => "Chạy sân",
        "indoor_running" => "Chạy trong nhà",
        "walking" or "casual_walking" or "speed_walking" => "Đi bộ",
        "hiking" => "Leo núi",
        "cycling" or "road_biking" or "mountain_biking" or "gravel_cycling" => "Đạp xe",
        "indoor_cycling" or "virtual_ride" => "Đạp xe trong nhà",
        "lap_swimming" or "open_water_swimming" => "Bơi",
        "strength_training" => "Tập sức mạnh",
        "yoga" => "Yoga",
        "cardio" or "indoor_cardio" => "Cardio",
        _ => key.Replace('_', ' '),
    };
}
