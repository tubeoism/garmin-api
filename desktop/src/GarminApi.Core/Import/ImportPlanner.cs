using System.Text.Json.Nodes;
using GarminApi.Core.Export;

namespace GarminApi.Core.Import;

public enum ImportMode
{
    /// <summary>Default and safe: only fill activities and days the server does not have yet.</summary>
    Fill,
    /// <summary>Dangerous: export items replace server rows with the same key. Other rows stay.</summary>
    Overwrite,
    /// <summary>Dangerous: delete every row of the chosen streams in the export's date range, then load the export.</summary>
    Replace,
}

public sealed class ImportOptions
{
    public ImportMode Mode { get; init; } = ImportMode.Fill;
    public required IReadOnlySet<DataStream> Streams { get; init; }
    /// <summary>Also send non-core fields that could not be checked against API data. Off by default.</summary>
    public bool IncludeUnverifiedFields { get; init; }
}

public sealed record StreamPlan(
    DataStream Stream,
    int Items,
    int New,
    int Existing,
    string? From,
    string? To,
    bool Blocked,
    IReadOnlyList<string> DroppedFields,
    IReadOnlyList<string> UnverifiedCoreFields);

/// <summary>What an import will send, decided before anything leaves the machine.</summary>
public sealed class PreparedImport
{
    public required ImportOptions Options { get; init; }
    public required IReadOnlyList<NormalizedItem> Items { get; init; }
    public required IReadOnlyList<StreamPlan> Streams { get; init; }
    /// <summary>Date range covered by the chosen streams; a replace clears exactly this range.</summary>
    public required string? From { get; init; }
    public required string? To { get; init; }

    public int ExistingTotal => Streams.Sum(s => s.Existing);
    public bool AnyBlockedSelected => Streams.Any(s => s.Blocked);
}

public static class ImportPlanner
{
    /// <summary>
    /// Apply the field policy: a field that disagrees with API data is always left out; a non-core
    /// field that could not be checked is left out unless the user asked for it. A stream whose core
    /// field disagrees is not sent at all.
    /// </summary>
    public static PreparedImport Prepare(ExportContent content, IReadOnlyList<StreamCheck> checks, ServerSnapshot server, ImportOptions options)
    {
        var items = new List<NormalizedItem>();
        var plans = new List<StreamPlan>();
        foreach (var stream in options.Streams.OrderBy(s => s))
        {
            var source = content.Of(stream).ToList();
            if (source.Count == 0) continue;
            var check = checks.FirstOrDefault(c => c.Stream == stream);
            var drop = new List<string>();
            var unverifiedCore = new List<string>();
            if (check is not null)
            {
                foreach (var f in check.Fields)
                {
                    if (f.Status == FieldStatus.Mismatch && !f.Core) drop.Add(f.ApiPath);
                    else if (f.Status == FieldStatus.Unverified && !f.Core && !options.IncludeUnverifiedFields) drop.Add(f.ApiPath);
                    else if (f.Status == FieldStatus.Unverified && f.Core) unverifiedCore.Add(f.ApiPath);
                }
            }
            var blocked = check?.Blocked ?? false;
            var serverKeys = server.Of(stream).Select(r => Key(r.PayloadSource, r.Key)).ToHashSet();
            var existing = source.Count(i => serverKeys.Contains(Key(i.PayloadSource, i.Key)));
            var dates = source.Select(i => i.Date).OfType<string>().OrderBy(d => d, StringComparer.Ordinal).ToList();
            plans.Add(new StreamPlan(stream, source.Count, source.Count - existing, existing,
                dates.FirstOrDefault(), dates.LastOrDefault(), blocked, drop, unverifiedCore));
            if (blocked) continue;
            foreach (var i in source)
            {
                if (drop.Count == 0)
                {
                    items.Add(i);
                    continue;
                }
                var raw = (JsonObject)i.Raw.DeepClone();
                foreach (var path in drop) Json.Remove(raw, path);
                items.Add(i with { Raw = raw });
            }
        }
        var sent = plans.Where(p => !p.Blocked && p.From is not null).ToList();
        return new PreparedImport
        {
            Options = options,
            Items = items,
            Streams = plans,
            From = sent.Count == 0 ? null : sent.Select(p => p.From!).Min(StringComparer.Ordinal),
            To = sent.Count == 0 ? null : sent.Select(p => p.To!).Max(StringComparer.Ordinal),
        };
    }

    private static string Key(string? source, string key) => source is null ? key : $"{source}#{key}";
}

public static class RestorePlanner
{
    /// <summary>A backup sent back as an overwrite import: every row returns to what it was.</summary>
    public static PreparedImport FromBackup(IReadOnlyList<NormalizedItem> rows)
    {
        var plans = rows.GroupBy(r => r.Stream).OrderBy(g => g.Key).Select(g =>
        {
            var dates = g.Select(i => i.Date).OfType<string>().OrderBy(d => d, StringComparer.Ordinal).ToList();
            return new StreamPlan(g.Key, g.Count(), 0, g.Count(), dates.FirstOrDefault(), dates.LastOrDefault(), false, [], []);
        }).ToList();
        var dated = plans.Where(p => p.From is not null).ToList();
        return new PreparedImport
        {
            Options = new ImportOptions { Mode = ImportMode.Overwrite, Streams = plans.Select(p => p.Stream).ToHashSet() },
            Items = rows,
            Streams = plans,
            From = dated.Count == 0 ? null : dated.Select(p => p.From!).Min(StringComparer.Ordinal),
            To = dated.Count == 0 ? null : dated.Select(p => p.To!).Max(StringComparer.Ordinal),
        };
    }
}
