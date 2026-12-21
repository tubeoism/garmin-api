using System.Text.Json.Nodes;

namespace GarminApi.Core.Export;

/// <summary>Where an imported item lands on the server.</summary>
public enum DataStream
{
    Activities,
    Sleep,
    Hrv,
    BodyBattery,
    DailySummary,
    Weight,
    /// <summary>Export-only data kept raw (Training Readiness, race predictions, training status, VO2 max history).</summary>
    Extra,
}

public static class DataStreams
{
    public static string Label(DataStream s) => s switch
    {
        DataStream.Activities => "Hoạt động",
        DataStream.Sleep => "Giấc ngủ",
        DataStream.Hrv => "HRV",
        DataStream.BodyBattery => "Body Battery",
        DataStream.DailySummary => "Chỉ số hằng ngày",
        DataStream.Weight => "Cân nặng",
        DataStream.Extra => "Dữ liệu bổ sung (chỉ có trong gói xuất)",
        _ => s.ToString(),
    };

    /// <summary>Stream names used by the server's purge endpoint.</summary>
    public static IReadOnlyList<string> PurgeNames(DataStream s) => s switch
    {
        DataStream.Activities => ["activities"],
        DataStream.Sleep => ["sleep"],
        DataStream.Hrv => ["hrv"],
        DataStream.BodyBattery => ["body_battery"],
        DataStream.DailySummary => ["payloads:daily_summary"],
        DataStream.Weight => ["payloads:weight"],
        DataStream.Extra =>
        [
            "payloads:export_training_readiness", "payloads:export_race_predictions",
            "payloads:export_training_history", "payloads:export_health_status", "payloads:export_vo2max",
        ],
        _ => [],
    };
}

/// <summary>
/// One item ready to send: the Personal API's JSON shape for the same data, so the server's
/// parsers and dashboard read it unchanged. The original export item is kept under "_export".
/// </summary>
public sealed record NormalizedItem(DataStream Stream, string Key, string? Date, JsonObject Raw, string? PayloadSource = null);

/// <summary>
/// How one Personal API field is filled from the export.
/// <para>Scale converts the export's unit to the API's. Scales come from public descriptions of
/// the export and are checked against data the server already holds (see Reconciler) before anything is sent.</para>
/// </summary>
/// <param name="ApiPath">Dotted path in the API-shaped item.</param>
/// <param name="Core">A core field decides whether the stream can be imported at all: a mismatch blocks the stream.
/// A mismatched non-core field is left out of the upload instead.</param>
/// <param name="AbsTolerance">Allowed absolute difference when comparing with the server.</param>
/// <param name="RelTolerance">Allowed relative difference when comparing with the server.</param>
public sealed record FieldSpec(string ApiPath, bool Core, double AbsTolerance, double RelTolerance = 0.02, string? Unit = null);

public sealed record ExportFileInfo(string Path, ExportFileKind Kind, long Bytes, int Items);

/// <summary>Everything read from one export.</summary>
public sealed class ExportContent
{
    public required string Location { get; init; }
    public required IReadOnlyList<ExportFileInfo> Files { get; init; }
    public required IReadOnlyList<NormalizedItem> Items { get; init; }
    /// <summary>Items read but not usable (no id or date), per file kind.</summary>
    public required IReadOnlyDictionary<ExportFileKind, int> Skipped { get; init; }
    public required IReadOnlyList<string> Warnings { get; init; }

    public IEnumerable<NormalizedItem> Of(DataStream s) => Items.Where(i => i.Stream == s);

    public (string From, string To)? Range(DataStream s)
    {
        var dates = Of(s).Select(i => i.Date).OfType<string>().ToList();
        if (dates.Count == 0) return null;
        return (dates.Min(StringComparer.Ordinal)!, dates.Max(StringComparer.Ordinal)!);
    }
}
