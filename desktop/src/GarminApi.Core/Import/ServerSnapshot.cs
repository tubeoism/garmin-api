using System.Globalization;
using System.Text.Json.Nodes;
using GarminApi.Core.Api;
using GarminApi.Core.Export;

namespace GarminApi.Core.Import;

/// <summary>A row the server already holds: its key, date, raw API JSON and parsed columns.</summary>
public sealed record ServerRow(DataStream Stream, string Key, string? Date, JsonObject Raw, JsonObject Columns, string? PayloadSource = null);

/// <summary>
/// What the server holds for a date range, per stream. Used three ways: to compare the export
/// with API data (reconciliation), to count what an import would overwrite, and as the local
/// backup written before any overwrite or replace.
/// </summary>
public sealed class ServerSnapshot
{
    public required string From { get; init; }
    public required string To { get; init; }
    public required IReadOnlyDictionary<DataStream, IReadOnlyList<ServerRow>> Rows { get; init; }

    public IReadOnlyList<ServerRow> Of(DataStream s) => Rows.TryGetValue(s, out var r) ? r : [];

    public static readonly IReadOnlyList<string> ExtraSources =
    [
        "export_training_readiness", "export_race_predictions", "export_training_history", "export_health_status", "export_vo2max",
    ];

    /// <summary>Fetch every row of the given streams between from and to (inclusive), in date windows.</summary>
    public static async Task<ServerSnapshot> FetchAsync(
        GarminApiClient api, IEnumerable<DataStream> streams, string from, string to,
        IProgress<string>? progress = null, CancellationToken ct = default)
    {
        var rows = new Dictionary<DataStream, IReadOnlyList<ServerRow>>();
        foreach (var s in streams.Distinct())
        {
            ct.ThrowIfCancellationRequested();
            progress?.Report($"Đang đọc {DataStreams.Label(s)} trên máy chủ…");
            rows[s] = s switch
            {
                DataStream.Activities => await Windowed(from, to, 120, (f, t) => TableRows(api, s, "activities", f, t, ct), ct).ConfigureAwait(false),
                DataStream.Sleep => await Windowed(from, to, 300, (f, t) => TableRows(api, s, "sleep", f, t, ct), ct).ConfigureAwait(false),
                DataStream.Hrv => await Windowed(from, to, 300, (f, t) => TableRows(api, s, "hrv", f, t, ct), ct).ConfigureAwait(false),
                DataStream.BodyBattery => await Windowed(from, to, 300, (f, t) => TableRows(api, s, "body-battery", f, t, ct), ct).ConfigureAwait(false),
                DataStream.DailySummary => await Windowed(from, to, 300, (f, t) => Payloads(api, s, "daily_summary", f, t, ct), ct).ConfigureAwait(false),
                DataStream.Weight => await Windowed(from, to, 300, (f, t) => Payloads(api, s, "weight", f, t, ct), ct).ConfigureAwait(false),
                DataStream.Extra => await ExtraRows(api, from, to, ct).ConfigureAwait(false),
                _ => [],
            };
        }
        return new ServerSnapshot { From = from, To = to, Rows = rows };
    }

    private static async Task<IReadOnlyList<ServerRow>> ExtraRows(GarminApiClient api, string from, string to, CancellationToken ct)
    {
        var all = new List<ServerRow>();
        foreach (var src in ExtraSources)
            all.AddRange(await Windowed(from, to, 300, (f, t) => Payloads(api, DataStream.Extra, src, f, t, ct), ct).ConfigureAwait(false));
        return all;
    }

    private const int Limit = 1000;

    /// <summary>Walk [from, to] in windows of `days`; a window that hits the row limit is split in two.</summary>
    internal static async Task<IReadOnlyList<ServerRow>> Windowed(string from, string to, int days, Func<string, string, Task<List<ServerRow>>> fetch, CancellationToken ct)
    {
        var start = DateOnly.ParseExact(from, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var end = DateOnly.ParseExact(to, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var all = new List<ServerRow>();
        var pending = new Stack<(DateOnly f, DateOnly t)>();
        for (var f = start; f <= end; f = f.AddDays(days))
        {
            var t = f.AddDays(days - 1);
            pending.Push((f, t > end ? end : t));
        }
        while (pending.Count > 0)
        {
            ct.ThrowIfCancellationRequested();
            var (f, t) = pending.Pop();
            var got = await fetch(f.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), t.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).ConfigureAwait(false);
            if (got.Count >= Limit && f < t)
            {
                var mid = f.AddDays((t.DayNumber - f.DayNumber) / 2);
                pending.Push((f, mid));
                pending.Push((mid.AddDays(1), t));
                continue;
            }
            all.AddRange(got);
        }
        return all;
    }

    private static async Task<List<ServerRow>> TableRows(GarminApiClient api, DataStream s, string table, string from, string to, CancellationToken ct)
    {
        var items = await api.RowsAsync(table, from, to, Limit, includeRaw: true, ct).ConfigureAwait(false);
        var list = new List<ServerRow>(items.Count);
        foreach (var item in items)
        {
            var raw = item["raw"] as JsonObject ?? new JsonObject();
            var columns = (JsonObject)item.DeepClone();
            columns.Remove("raw");
            string? key, date;
            if (s == DataStream.Activities)
            {
                key = Json.Num(columns, "activity_id") is double id ? ((long)id).ToString(CultureInfo.InvariantCulture) : null;
                date = Json.Str(columns, "start_time_local") is { Length: >= 10 } st ? st[..10] : null;
            }
            else
            {
                key = date = Json.Str(columns, "calendar_date");
            }
            if (key is null) continue;
            list.Add(new ServerRow(s, key, date, (JsonObject)raw.DeepClone(), columns));
        }
        return list;
    }

    private static async Task<List<ServerRow>> Payloads(GarminApiClient api, DataStream s, string source, string from, string to, CancellationToken ct)
    {
        var items = await api.PayloadsAsync(source, from, to, Limit, ct).ConfigureAwait(false);
        var list = new List<ServerRow>(items.Count);
        foreach (var item in items)
        {
            var key = Json.Str(item, "key");
            if (key is null) continue;
            var raw = item["raw"] as JsonObject ?? new JsonObject();
            list.Add(new ServerRow(s, key, Json.Str(item, "calendar_date"), (JsonObject)raw.DeepClone(), new JsonObject(), source));
        }
        return list;
    }
}
