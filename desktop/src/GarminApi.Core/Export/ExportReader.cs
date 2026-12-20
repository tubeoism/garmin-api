using System.Text.Json;
using System.Text.Json.Nodes;

namespace GarminApi.Core.Export;

public sealed record ReadProgress(int FilesDone, int FilesTotal, string CurrentFile);

/// <summary>Reads a Garmin export and returns API-shaped items for every stream it recognises.</summary>
public static class ExportReader
{
    /// <summary>Largest single JSON file read (Garmin splits large lists across several files).</summary>
    public const long MaxJsonBytes = 512L * 1024 * 1024;

    public static ExportContent Read(string path, TimeZoneInfo zone, IProgress<ReadProgress>? progress = null, CancellationToken ct = default)
    {
        using var archive = ExportArchive.Open(path);
        return Read(archive, zone, progress, ct);
    }

    public static ExportContent Read(IExportArchive archive, TimeZoneInfo zone, IProgress<ReadProgress>? progress = null, CancellationToken ct = default)
    {
        var normalizer = new ExportNormalizer(zone);
        var files = new List<ExportFileInfo>();
        var warnings = new List<string>();
        var skipped = new Dictionary<ExportFileKind, int>();
        var byKind = new Dictionary<ExportFileKind, List<JsonObject>>();

        var wanted = archive.Entries
            .Select(e => (entry: e, kind: ExportFileClassifier.Classify(e.Path)))
            .Where(x => x.kind != ExportFileKind.Unknown)
            .OrderBy(x => x.entry.Path, StringComparer.Ordinal)
            .ToList();

        if (wanted.Count == 0)
        {
            warnings.Add("Không thấy file dữ liệu Garmin nào (thư mục DI_CONNECT). Hãy chọn đúng file ZIP Garmin gửi hoặc thư mục đã giải nén.");
        }
        if (archive.Entries.Any(e => e.Path.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) &&
                                     e.Path.Contains("UploadedFiles", StringComparison.OrdinalIgnoreCase)))
        {
            warnings.Add("Gói có file FIT gốc (UploadedFiles). App không gửi file FIT: máy chủ tự tải file gốc của từng hoạt động qua API.");
        }

        for (var i = 0; i < wanted.Count; i++)
        {
            ct.ThrowIfCancellationRequested();
            var (entry, kind) = wanted[i];
            progress?.Report(new ReadProgress(i, wanted.Count, entry.FileName));
            if (entry.Length > MaxJsonBytes)
            {
                warnings.Add($"Bỏ qua {entry.FileName}: file quá lớn ({entry.Length / 1024 / 1024} MB).");
                continue;
            }
            List<JsonObject> items;
            try
            {
                using var s = entry.Open();
                var root = JsonNode.Parse(s, documentOptions: new JsonDocumentOptions { AllowTrailingCommas = true });
                items = Json.Items(root).ToList();
            }
            catch (JsonException ex)
            {
                warnings.Add($"Không đọc được {entry.FileName}: {ex.Message}");
                continue;
            }
            files.Add(new ExportFileInfo(entry.Path, kind, entry.Length, items.Count));
            if (!byKind.TryGetValue(kind, out var list)) byKind[kind] = list = [];
            list.AddRange(items);
        }
        progress?.Report(new ReadProgress(wanted.Count, wanted.Count, ""));

        List<JsonObject> Of(ExportFileKind k) => byKind.TryGetValue(k, out var l) ? l : [];
        var output = new List<NormalizedItem>();

        void Add(ExportFileKind kind, IEnumerable<JsonObject> source, Func<JsonObject, NormalizedItem?> map)
        {
            foreach (var item in source)
            {
                var n = map(item);
                if (n is null) skipped[kind] = skipped.GetValueOrDefault(kind) + 1;
                else output.Add(n);
            }
        }

        Add(ExportFileKind.Activities, Of(ExportFileKind.Activities), normalizer.Activity);
        Add(ExportFileKind.Sleep, Of(ExportFileKind.Sleep), normalizer.Sleep);
        foreach (var e in Of(ExportFileKind.DailySummary))
        {
            var produced = normalizer.Daily(e).ToList();
            if (produced.Count == 0) skipped[ExportFileKind.DailySummary] = skipped.GetValueOrDefault(ExportFileKind.DailySummary) + 1;
            output.AddRange(produced);
        }
        output.AddRange(normalizer.Hrv(Of(ExportFileKind.HealthStatus), Of(ExportFileKind.TrainingReadiness)));
        output.AddRange(normalizer.Weight(Of(ExportFileKind.BioMetrics)));
        output.AddRange(normalizer.Extras(Of(ExportFileKind.TrainingReadiness), "export_training_readiness"));
        output.AddRange(normalizer.Extras(Of(ExportFileKind.RacePredictions), "export_race_predictions"));
        output.AddRange(normalizer.Extras(Of(ExportFileKind.TrainingHistory), "export_training_history"));
        output.AddRange(normalizer.Extras(Of(ExportFileKind.HealthStatus), "export_health_status"));
        output.AddRange(normalizer.Extras(Of(ExportFileKind.Vo2Max), "export_vo2max"));

        return new ExportContent
        {
            Location = archive.Location,
            Files = files,
            Items = Deduplicate(output),
            Skipped = skipped,
            Warnings = warnings,
        };
    }

    /// <summary>
    /// One item per server key. Garmin can list a night or a day twice (e.g. a re-synced night);
    /// the fuller record wins: longest sleep, or the item with more fields.
    /// </summary>
    internal static List<NormalizedItem> Deduplicate(IEnumerable<NormalizedItem> items)
    {
        var map = new Dictionary<(DataStream, string?, string), NormalizedItem>();
        var order = new List<(DataStream, string?, string)>();
        foreach (var item in items)
        {
            var k = (item.Stream, item.PayloadSource, item.Key);
            if (!map.TryGetValue(k, out var cur))
            {
                map[k] = item;
                order.Add(k);
            }
            else if (Score(item) > Score(cur))
            {
                map[k] = item;
            }
        }
        return order.Select(k => map[k]).ToList();
    }

    private static double Score(NormalizedItem i) => i.Stream == DataStream.Sleep
        ? Json.Num(i.Raw, "sleepTimeSeconds") ?? 0
        : i.Raw.Count;
}
