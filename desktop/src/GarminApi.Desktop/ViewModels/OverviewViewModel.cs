using System.Collections.ObjectModel;
using System.Text.Json.Nodes;
using CommunityToolkit.Mvvm.ComponentModel;
using GarminApi.Core.Api;
using GarminApi.Desktop.Services;
using LiveChartsCore;
using LiveChartsCore.SkiaSharpView;
using MaterialDesignThemes.Wpf;

namespace GarminApi.Desktop.ViewModels;

public sealed record Tile(PackIconKind Icon, string Label, string Value, string Detail);

/// <summary>Fresh legend and tooltip paints in the current theme's colours.</summary>
public sealed class ChartLook
{
    public LiveChartsCore.SkiaSharpView.Painting.SolidColorPaint LegendText { get; } = Charts.LegendText;
    public LiveChartsCore.SkiaSharpView.Painting.SolidColorPaint TooltipText { get; } = Charts.TooltipText;
    public LiveChartsCore.SkiaSharpView.Painting.SolidColorPaint TooltipBackground { get; } = Charts.TooltipBackground;
}

public sealed record RecentActivity(string Date, string Type, string Name, string Distance, string Duration, string HeartRate, string Elevation);

public sealed partial class OverviewViewModel : PageViewModel
{
    public OverviewViewModel(AppContext app) : base(app)
    {
        _days = app.Settings.OverviewDays;
        ThemeService.Changed += BuildCharts;
    }

    public override string Title => "Tổng quan";

    public IReadOnlyList<int> DayOptions { get; } = [30, 90, 180, 365, 730];

    [ObservableProperty] private int _days;
    [ObservableProperty] private string _lastSync = "–";
    [ObservableProperty] private string _rangeText = "";

    public ObservableCollection<Tile> Tiles { get; } = [];
    public ObservableCollection<RecentActivity> Recent { get; } = [];

    // Legend and tooltip colours, one set per chart (LiveCharts paints are not shared between charts),
    // replaced when the theme changes.
    [ObservableProperty] private ChartLook _runLook = new();
    [ObservableProperty] private ChartLook _sleepLook = new();
    [ObservableProperty] private ChartLook _hrvLook = new();
    [ObservableProperty] private ChartLook _bbLook = new();

    [ObservableProperty] private ISeries[] _runSeries = [];
    [ObservableProperty] private Axis[] _runX = [];
    [ObservableProperty] private Axis[] _runY = [];
    [ObservableProperty] private ISeries[] _sleepSeries = [];
    [ObservableProperty] private Axis[] _sleepX = [];
    [ObservableProperty] private Axis[] _sleepY = [];
    [ObservableProperty] private ISeries[] _hrvSeries = [];
    [ObservableProperty] private Axis[] _hrvX = [];
    [ObservableProperty] private Axis[] _hrvY = [];
    [ObservableProperty] private ISeries[] _bbSeries = [];
    [ObservableProperty] private Axis[] _bbX = [];
    [ObservableProperty] private Axis[] _bbY = [];

    private JsonObject? _data;

    partial void OnDaysChanged(int value)
    {
        App.Settings.OverviewDays = value;
        App.Settings.Save();
        if (LoadedOnce) _ = RefreshAsync();
    }

    protected override async Task LoadAsync(GarminApiClient api)
    {
        _data = await api.DashboardAsync(Days);
        var d = _data;

        LastSync = d["lastSync"] is JsonObject ls
            ? $"{Fmt.Ago(Fmt.S(ls, "finishedAt"))} ({StatusText(Fmt.S(ls, "status"))})"
            : "chưa có";
        RangeText = $"{Fmt.LongDate(Fmt.S(d, "range.from"))} – {Fmt.LongDate(Fmt.S(d, "range.to"))}";

        Tiles.Clear();
        var t = d["tiles"];
        var extra = d["extra"];
        Tiles.Add(new Tile(PackIconKind.Run, "Chạy bộ 7 ngày", $"{Fmt.Num(Fmt.D(t, "runKm7d"), "0.0")} km", $"{Fmt.Num(Fmt.D(t, "runs7d"), "0")} buổi"));
        Tiles.Add(new Tile(PackIconKind.Sleep, "Ngủ trung bình 7 ngày", Fmt.Hours(Fmt.D(t, "sleepHours7d") * 3600), "mỗi đêm"));
        Tiles.Add(new Tile(PackIconKind.HeartPulse, "HRV đêm gần nhất", $"{Fmt.Num(Fmt.D(t, "hrvLast.value"), "0")} ms",
            $"{HrvStatus(Fmt.S(t, "hrvLast.status"))} · {Fmt.ShortDate(Fmt.S(t, "hrvLast.date"))}"));
        Tiles.Add(new Tile(PackIconKind.BatteryCharging, "Body Battery hôm nay",
            $"{Fmt.Num(Fmt.D(t, "bodyBatteryToday.highest"), "0")} / {Fmt.Num(Fmt.D(t, "bodyBatteryToday.lowest"), "0")}", "cao nhất / thấp nhất"));
        if (extra is JsonObject)
        {
            Tiles.Add(new Tile(PackIconKind.Lungs, "VO2 max", Fmt.Num(Fmt.D(extra, "vo2max.value"), "0"), Fmt.LongDate(Fmt.S(extra, "vo2max.date"))));
            Tiles.Add(new Tile(PackIconKind.HeartOutline, "Nhịp tim nghỉ", $"{Fmt.Num(Fmt.D(extra, "restingHr.value"), "0")} bpm", Fmt.LongDate(Fmt.S(extra, "restingHr.date"))));
            Tiles.Add(new Tile(PackIconKind.ShoePrint, "Bước chân TB 7 ngày", Fmt.Num(Fmt.D(extra, "steps7d"), "#,0"), "mỗi ngày"));
            Tiles.Add(new Tile(PackIconKind.ScaleBathroom, "Cân nặng", $"{Fmt.Num(Fmt.D(extra, "weight.kg"), "0.0")} kg", Fmt.LongDate(Fmt.S(extra, "weight.date"))));
        }

        Recent.Clear();
        foreach (var r in (d["recent"] as JsonArray ?? []).OfType<JsonObject>().Take(12))
        {
            Recent.Add(new RecentActivity(
                Fmt.LongDate(Fmt.S(r, "date")),
                Fmt.ActivityType(Fmt.S(r, "type")),
                Fmt.S(r, "name") ?? "",
                Fmt.D(r, "km") is double km ? $"{Fmt.Num(km, "0.00")} km" : "–",
                Fmt.D(r, "durationMin") is double m ? Fmt.Duration(m * 60) : "–",
                Fmt.D(r, "avgHr") is double hr ? $"{hr:0} bpm" : "–",
                Fmt.D(r, "elevationM") is double el ? $"{el:0} m" : "–"));
        }
        BuildCharts();
    }

    /// <summary>Charts are rebuilt from the last data whenever the theme changes, so their colours follow it.</summary>
    private void BuildCharts()
    {
        RunLook = new ChartLook();
        SleepLook = new ChartLook();
        HrvLook = new ChartLook();
        BbLook = new ChartLook();
        if (_data is not JsonObject d) return;

        var weeks = (d["weeklyRuns"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        RunSeries = [Charts.Columns("Km chạy", weeks.Select(w => Fmt.D(w, "km")), 0)];
        RunX = Charts.DateAxis(weeks.Select(w => Fmt.ShortDate(Fmt.S(w, "weekStart"))).ToList());
        RunY = Charts.ValueAxis("km", 0);

        var sleep = (d["sleep"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        SleepSeries =
        [
            Charts.Columns("Giờ ngủ", sleep.Select(s => Fmt.D(s, "hours")), 2),
            Charts.Line("Điểm ngủ / 10", sleep.Select(s => Fmt.D(s, "score") / 10), 1),
        ];
        SleepX = Charts.DateAxis(sleep.Select(s => Fmt.ShortDate(Fmt.S(s, "date"))).ToList());
        SleepY = Charts.ValueAxis("giờ", 0, 12);

        var hrv = (d["hrv"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        HrvSeries =
        [
            Charts.Line("HRV đêm", hrv.Select(h => Fmt.D(h, "lastNight")), 0),
            Charts.Line("Trung bình 7 ngày", hrv.Select(h => Fmt.D(h, "weeklyAvg")), 1, dashed: true),
        ];
        HrvX = Charts.DateAxis(hrv.Select(h => Fmt.ShortDate(Fmt.S(h, "date"))).ToList());
        HrvY = Charts.ValueAxis("ms");

        var bb = (d["bodyBattery"] as JsonArray ?? []).OfType<JsonObject>().ToList();
        BbSeries =
        [
            Charts.Line("Cao nhất", bb.Select(b => Fmt.D(b, "highest")), 0),
            Charts.Line("Thấp nhất", bb.Select(b => Fmt.D(b, "lowest")), 3),
        ];
        BbX = Charts.DateAxis(bb.Select(b => Fmt.ShortDate(Fmt.S(b, "date"))).ToList());
        BbY = Charts.ValueAxis(null, 0, 100);
    }

    internal static string StatusText(string? s) => s switch
    {
        "ok" => "thành công",
        "partial" => "một phần",
        "error" => "lỗi",
        "running" => "đang chạy",
        _ => s ?? "–",
    };

    private static string HrvStatus(string? s) => s switch
    {
        "BALANCED" => "cân bằng",
        "UNBALANCED" => "chưa cân bằng",
        "LOW" => "thấp",
        "POOR" => "kém",
        null => "–",
        _ => s.ToLowerInvariant(),
    };
}
