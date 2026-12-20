using System.Collections.ObjectModel;
using System.Text.Json.Nodes;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using GarminApi.Core.Api;

namespace GarminApi.Desktop.ViewModels;

public sealed record CoverageRow(string Stream, int Rows, string First, string Last);

public sealed record RunRow(string Started, string Trigger, string Status, bool IsProblem, int Requests, string Details);

public sealed record ImportLogRow(string When, string Summary);

public sealed partial class SyncViewModel(AppContext app) : PageViewModel(app)
{
    public override string Title => "Đồng bộ";

    public ObservableCollection<CoverageRow> Coverage { get; } = [];
    public ObservableCollection<RunRow> Runs { get; } = [];
    public ObservableCollection<ImportLogRow> Imports { get; } = [];

    [ObservableProperty] private string _lastRun = "–";
    [ObservableProperty] private bool _isSyncing;

    protected override async Task LoadAsync(GarminApiClient api)
    {
        var coverage = await api.CoverageAsync();
        var runs = await api.SyncRunsAsync();
        var log = await api.PayloadsAsync("import_log", null, null, 20);

        Coverage.Clear();
        foreach (var (key, c) in coverage.OrderBy(k => Order(k.Key)))
            Coverage.Add(new CoverageRow(StreamName(key), c.Rows, Fmt.LongDate(c.First), Fmt.LongDate(c.Last)));

        Runs.Clear();
        foreach (var r in runs)
        {
            Runs.Add(new RunRow(
                Fmt.LocalTime(r.StartedAt),
                r.Trigger == "cron" ? "Tự động" : "Thủ công",
                OverviewViewModel.StatusText(r.Status),
                r.Status is "error" or "partial",
                r.RequestsMade,
                RunDetails(r.Details)));
        }
        LastRun = runs.Count == 0 ? "chưa có" : $"{Fmt.Ago(runs[0].FinishedAt ?? runs[0].StartedAt)}, {OverviewViewModel.StatusText(runs[0].Status)}";

        Imports.Clear();
        foreach (var l in log)
        {
            var raw = l["raw"];
            string summary;
            if (raw?["purge"] is JsonObject p)
            {
                summary = $"Xoá dữ liệu {Fmt.LongDate(Fmt.S(p, "from"))} – {Fmt.LongDate(Fmt.S(p, "to"))}: " +
                          string.Join(", ", (p["rows"] as JsonObject ?? []).Select(kv => $"{StreamName(kv.Key)} {kv.Value}"));
            }
            else
            {
                var mode = Fmt.S(raw, "mode") == "overwrite" ? "Ghi đè" : "Điền chỗ trống";
                var parts = new[] { "activities", "sleep", "hrv", "bodyBattery", "payloads" }
                    .Select(k => (k, ins: Fmt.D(raw, $"{k}.inserted") ?? 0, rep: Fmt.D(raw, $"{k}.replaced") ?? 0))
                    .Where(x => x.ins + x.rep > 0)
                    .Select(x => $"{StreamName(x.k)} +{x.ins:0}{(x.rep > 0 ? $" (thay {x.rep:0})" : "")}");
                summary = $"{mode}: {string.Join(", ", parts)}";
            }
            Imports.Add(new ImportLogRow(Fmt.LocalTime(Fmt.S(l, "fetched_at")), summary));
        }
    }

    [RelayCommand]
    private async Task SyncNowAsync()
    {
        var (api, problem) = App.Api();
        if (api is null)
        {
            Error = problem;
            return;
        }
        IsSyncing = true;
        try
        {
            var report = await api.SyncNowAsync();
            App.Messages.Enqueue($"Đồng bộ xong: {OverviewViewModel.StatusText(Fmt.S(report, "status"))}, {Fmt.Num(Fmt.D(report, "requestsMade"), "0")} lượt gọi Garmin.");
            await RefreshAsync();
        }
        catch (GarminApiException ex)
        {
            Error = ex.Message;
        }
        finally
        {
            IsSyncing = false;
        }
    }

    private static string RunDetails(JsonNode? d)
    {
        if (d is null) return "";
        var parts = new List<string>();
        // Report shape: streams[] of { stream, windows[{ rows }], error? } (src/sync/runner.ts).
        foreach (var s in (d["streams"] as JsonArray ?? []).OfType<JsonObject>())
        {
            var rows = (s["windows"] as JsonArray ?? []).OfType<JsonObject>().Sum(w => Fmt.D(w, "rows") ?? 0);
            if (rows > 0) parts.Add($"{StreamName(Fmt.S(s, "stream") ?? "?")} {rows:0}");
            if (Fmt.S(s, "error") is string se) parts.Add($"{StreamName(Fmt.S(s, "stream") ?? "?")}: lỗi {se}");
        }
        if (Fmt.D(d, "fit.stored") is > 0 and var f) parts.Add($"FIT {f:0}");
        if (Fmt.D(d, "fit.pending") is > 0 and var fp) parts.Add($"FIT chờ {fp:0}");
        if (Fmt.S(d, "error") is string e) parts.Add($"lỗi: {e}");
        return string.Join(" · ", parts);
    }

    private static int Order(string key) => key switch
    {
        "activities" => 0, "sleep" => 1, "hrv" => 2, "body_battery" => 3, _ => 10,
    };

    internal static string StreamName(string key) => key switch
    {
        "activities" => "Hoạt động",
        "sleep" => "Giấc ngủ",
        "hrv" => "HRV",
        "body_battery" or "bodyBattery" or "body-battery" => "Body Battery",
        "payloads" => "Dữ liệu khác",
        "payloads:daily_summary" or "daily_summary" => "Chỉ số hằng ngày",
        "payloads:weight" or "weight" => "Cân nặng",
        "payloads:sleep_detail" => "Chi tiết giấc ngủ",
        "payloads:activity_detail" => "Chi tiết hoạt động",
        "payloads:spo2" => "SpO2",
        "payloads:fitness_age" => "Tuổi thể chất",
        "payloads:heart_rate_zones" => "Vùng nhịp tim",
        "payloads:user_profile" => "Hồ sơ",
        "payloads:wellness_activities" => "Hoạt động sức khoẻ",
        "payloads:export_training_readiness" => "Training Readiness (gói xuất)",
        "payloads:export_race_predictions" => "Dự báo thành tích (gói xuất)",
        "payloads:export_training_history" => "Training Status (gói xuất)",
        "payloads:export_health_status" => "Health Status (gói xuất)",
        "payloads:export_vo2max" => "VO2 max (gói xuất)",
        _ => key.StartsWith("payloads:", StringComparison.Ordinal) ? key[9..] : key,
    };
}
