using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Text.Json.Nodes;
using System.Windows.Data;
using CommunityToolkit.Mvvm.ComponentModel;
using GarminApi.Core.Api;

namespace GarminApi.Desktop.ViewModels;

public sealed record ActivityRow(
    string Date, string Start, string Type, string Name, double? Km, string Duration, string Pace,
    double? AvgHr, double? MaxHr, double? Elevation, double? Kcal, string TrainingEffect, double? Vo2Max, bool Imported)
{
    public string KmText => Fmt.Num(Km, "0.00");
}

public sealed partial class ActivitiesViewModel : PageViewModel
{
    public ActivitiesViewModel(AppContext app) : base(app)
    {
        View = CollectionViewSource.GetDefaultView(Rows);
        View.Filter = o => o is ActivityRow r && Matches(r);
    }

    public override string Title => "Hoạt động";

    public IReadOnlyList<int> DayOptions { get; } = [30, 90, 180, 365, 730];

    [ObservableProperty] private int _days = 90;
    [ObservableProperty] private string _filter = "";
    [ObservableProperty] private string _summary = "";

    public ObservableCollection<ActivityRow> Rows { get; } = [];
    public ICollectionView View { get; }

    partial void OnDaysChanged(int value)
    {
        if (LoadedOnce) _ = RefreshAsync();
    }

    partial void OnFilterChanged(string value) => View.Refresh();

    private bool Matches(ActivityRow r) =>
        string.IsNullOrWhiteSpace(Filter) ||
        r.Name.Contains(Filter, StringComparison.CurrentCultureIgnoreCase) ||
        r.Type.Contains(Filter, StringComparison.CurrentCultureIgnoreCase) ||
        r.Date.Contains(Filter, StringComparison.CurrentCultureIgnoreCase);

    protected override async Task LoadAsync(GarminApiClient api)
    {
        var data = await api.DashboardAsync(Days, "activities");
        // The page's list holds the parsed numbers; the raw rows say whether an item came from the export.
        var raw = await api.RowsAsync("activities", Fmt.S(data, "range.from"), Fmt.S(data, "range.to"), 1000, includeRaw: true);
        var imported = raw
            .Where(r => Fmt.S(r, "raw._source") == Core.Export.ExportNormalizer.SourceTag)
            .Select(r => Fmt.D(r, "activity_id"))
            .OfType<double>()
            .ToHashSet();

        Rows.Clear();
        foreach (var a in (data["activities"] as JsonArray ?? []).OfType<JsonObject>())
        {
            var te = Fmt.D(a, "aerobicTE") is double ae ? $"{ae:0.0} / {Fmt.Num(Fmt.D(a, "anaerobicTE"), "0.0")}" : "–";
            Rows.Add(new ActivityRow(
                Fmt.LongDate(Fmt.S(a, "date")),
                Fmt.S(a, "start") is { Length: >= 16 } st ? st[11..16] : "",
                Fmt.ActivityType(Fmt.S(a, "type")),
                Fmt.S(a, "name") ?? "",
                Fmt.D(a, "km"),
                Fmt.Duration(Fmt.D(a, "movingS") ?? Fmt.D(a, "durationS")),
                Fmt.Pace(Fmt.D(a, "paceSPerKm")),
                Fmt.D(a, "avgHr"),
                Fmt.D(a, "maxHr"),
                Fmt.D(a, "elevGainM"),
                Fmt.D(a, "kcal"),
                te,
                Fmt.D(a, "vo2max"),
                Fmt.D(a, "id") is double id && imported.Contains(id)));
        }
        var km = Rows.Sum(r => r.Km ?? 0);
        Summary = $"{Rows.Count} hoạt động · {Fmt.Num(km, "#,0.0")} km · {Rows.Count(r => r.Imported)} nạp từ gói xuất";
        View.Refresh();
    }
}
