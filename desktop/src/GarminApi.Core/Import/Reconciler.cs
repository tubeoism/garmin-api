using System.Text.Json.Nodes;
using GarminApi.Core.Export;

namespace GarminApi.Core.Import;

public enum FieldStatus
{
    /// <summary>Agrees with the API data on at least 90% of the overlapping items.</summary>
    Verified,
    /// <summary>Disagrees: the unit or field name assumed for the export is wrong.</summary>
    Mismatch,
    /// <summary>No overlapping item had the field on both sides.</summary>
    Unverified,
}

public sealed record FieldCheck(string ApiPath, bool Core, string? Unit, int Compared, int Agreed, double? MedianRatio, FieldStatus Status, string? Example)
{
    public double AgreementRate => Compared == 0 ? 0 : (double)Agreed / Compared;
}

public sealed record StreamCheck(DataStream Stream, int ExportItems, int ServerItems, int Overlap, IReadOnlyList<FieldCheck> Fields)
{
    /// <summary>A core field disagrees with the API: importing this stream would store wrong values.</summary>
    public bool Blocked => Fields.Any(f => f.Core && f.Status == FieldStatus.Mismatch);

    public IEnumerable<FieldCheck> Mismatched => Fields.Where(f => f.Status == FieldStatus.Mismatch);
    public IEnumerable<FieldCheck> Unverified => Fields.Where(f => f.Status == FieldStatus.Unverified);
}

/// <summary>
/// Compares export items with the rows the server synced from the Personal API, on the activities
/// and days both hold. Each mapped field is checked separately, so a wrong unit in one field is caught
/// even when the rest of the item agrees.
/// </summary>
public static class Reconciler
{
    public const double AgreementNeeded = 0.9;

    public static IReadOnlyList<StreamCheck> Check(ExportContent content, ServerSnapshot server)
    {
        var result = new List<StreamCheck>();
        foreach (var stream in Enum.GetValues<DataStream>())
        {
            var mine = content.Of(stream).ToList();
            if (mine.Count == 0) continue;
            var theirs = server.Of(stream);
            var byKey = new Dictionary<string, ServerRow>();
            foreach (var r in theirs) byKey[KeyOf(r.PayloadSource, r.Key)] = r;
            var pairs = mine
                .Select(m => (mine: m, server: byKey.GetValueOrDefault(KeyOf(m.PayloadSource, m.Key))))
                .Where(p => p.server is not null)
                .Select(p => (p.mine, server: p.server!))
                .ToList();

            var specs = ExportNormalizer.Specs.TryGetValue(stream, out var list) ? list : [];
            var checks = specs.Select(spec => CheckField(stream, spec, pairs)).ToList();
            result.Add(new StreamCheck(stream, mine.Count, theirs.Count, pairs.Count, checks));
        }
        return result;
    }

    private static string KeyOf(string? source, string key) => source is null ? key : $"{source}#{key}";

    /// <summary>The server side of a comparison: its raw JSON, or for Body Battery its parsed columns.</summary>
    internal static JsonNode ServerValueSource(DataStream stream, ServerRow row)
    {
        if (stream != DataStream.BodyBattery) return row.Raw;
        // The API's Body Battery report has no highest/lowest fields: the server derives them from
        // the day's level series, so compare with the parsed columns.
        var o = new JsonObject();
        foreach (var c in new[] { "charged", "drained", "highest", "lowest" })
            if (row.Columns[c] is JsonNode n) o[c] = n.DeepClone();
        return o;
    }

    private static FieldCheck CheckField(DataStream stream, FieldSpec spec, List<(NormalizedItem mine, ServerRow server)> pairs)
    {
        var compared = 0;
        var agreed = 0;
        var ratios = new List<double>();
        string? example = null;
        foreach (var (mine, server) in pairs)
        {
            var (a, b) = Values(spec, mine.Raw, ServerValueSource(stream, server));
            if (a is not double x || b is not double y) continue;
            compared++;
            var tolerance = Math.Max(spec.AbsTolerance, spec.RelTolerance * Math.Abs(y));
            if (Math.Abs(x - y) <= tolerance + 1e-9)
            {
                agreed++;
            }
            else
            {
                example ??= $"{mine.Key}: gói {Format(spec, x)}, API {Format(spec, y)}";
            }
            if (y != 0 && spec.Unit != "time") ratios.Add(x / y);
        }
        double? median = null;
        if (ratios.Count > 0)
        {
            ratios.Sort();
            median = ratios[ratios.Count / 2];
        }
        var status = compared == 0
            ? FieldStatus.Unverified
            : (double)agreed / compared >= AgreementNeeded ? FieldStatus.Verified : FieldStatus.Mismatch;
        return new FieldCheck(spec.ApiPath, spec.Core, spec.Unit, compared, agreed, median, status, status == FieldStatus.Mismatch ? example : null);
    }

    /// <summary>
    /// Both sides of a field as numbers. Times written as text ("2024-03-01 06:12:00") become seconds,
    /// so a "time" field is compared to the second.
    /// </summary>
    internal static (double? mine, double? server) Values(FieldSpec spec, JsonNode mine, JsonNode server)
    {
        if (spec.Unit == "time" && Json.At(mine, spec.ApiPath) is JsonValue mv && mv.TryGetValue<string>(out _))
        {
            var a = Json.Time(mine, spec.ApiPath);
            var b = Json.Time(server, spec.ApiPath);
            return (a is DateTime ta ? (ta - DateTime.UnixEpoch).TotalSeconds : null,
                b is DateTime tb ? (tb - DateTime.UnixEpoch).TotalSeconds : null);
        }
        return (Json.Num(mine, spec.ApiPath), Json.Num(server, spec.ApiPath));
    }

    private static string Format(FieldSpec spec, double v) =>
        spec.Unit == "time"
            ? (v > 1e11 ? DateTime.UnixEpoch.AddMilliseconds(v) : DateTime.UnixEpoch.AddSeconds(v)).ToString("yyyy-MM-dd HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture)
            : Math.Round(v, 2).ToString(System.Globalization.CultureInfo.InvariantCulture) + (spec.Unit is null ? "" : $" {spec.Unit}");
}
