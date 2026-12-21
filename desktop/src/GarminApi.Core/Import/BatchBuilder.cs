using System.Text;
using System.Text.Json;
using GarminApi.Core.Api;
using GarminApi.Core.Export;

namespace GarminApi.Core.Import;

/// <summary>
/// Packs items into request bodies the Worker accepts (at most 500 items and 2 MB; the server
/// also has a small CPU budget per request), staying well under both limits.
/// </summary>
public sealed record PlannedBatch(ImportBatch Batch, IReadOnlyList<NormalizedItem> Items);

public static class BatchBuilder
{
    public const int MaxItems = 150;
    public const int MaxBytes = 900 * 1024;
    /// <summary>An item larger than this cannot be sent at all (server body limit is 2 MB).</summary>
    public const int MaxItemBytes = 1800 * 1024;

    public static string WireMode(ImportMode mode) => mode == ImportMode.Overwrite ? "overwrite" : "fill";

    public static (List<PlannedBatch> Batches, List<NormalizedItem> TooLarge) Build(IEnumerable<NormalizedItem> items, ImportMode mode, string runId)
    {
        var batches = new List<PlannedBatch>();
        var tooLarge = new List<NormalizedItem>();
        ImportBatch? cur = null;
        List<NormalizedItem>? curItems = null;
        var bytes = 0;
        foreach (var item in items)
        {
            var size = Encoding.UTF8.GetByteCount(item.Raw.ToJsonString()) + 96;
            if (size > MaxItemBytes)
            {
                tooLarge.Add(item);
                continue;
            }
            if (cur is null || curItems is null || cur.Count >= MaxItems || bytes + size > MaxBytes)
            {
                cur = new ImportBatch { BatchId = $"{runId}-{batches.Count + 1:D4}", Mode = WireMode(mode) };
                curItems = [];
                batches.Add(new PlannedBatch(cur, curItems));
                bytes = 256;
            }
            Add(cur, item);
            curItems.Add(item);
            bytes += size;
        }
        return (batches, tooLarge);
    }

    internal static void Add(ImportBatch b, NormalizedItem item)
    {
        switch (item.Stream)
        {
            case DataStream.Activities: (b.Activities ??= []).Add(new RawItem(item.Raw)); break;
            case DataStream.Sleep: (b.Sleep ??= []).Add(new RawItem(item.Raw)); break;
            case DataStream.Hrv: (b.Hrv ??= []).Add(new RawItem(item.Raw)); break;
            case DataStream.BodyBattery: (b.BodyBattery ??= []).Add(new RawItem(item.Raw)); break;
            default:
                (b.Payloads ??= []).Add(new PayloadItem(
                    item.PayloadSource ?? throw new InvalidOperationException($"{item.Stream} item {item.Key} has no payload source"),
                    item.Key, item.Date, item.Raw));
                break;
        }
    }

    /// <summary>Split a batch the server refused as too large.</summary>
    internal static (PlannedBatch, PlannedBatch)? Split(PlannedBatch b)
    {
        if (b.Items.Count < 2) return null;
        var half = b.Items.Count / 2;
        PlannedBatch Make(string suffix, IEnumerable<NormalizedItem> part)
        {
            var batch = new ImportBatch { BatchId = b.Batch.BatchId + suffix, Mode = b.Batch.Mode };
            var list = part.ToList();
            foreach (var i in list) Add(batch, i);
            return new PlannedBatch(batch, list);
        }
        return (Make("a", b.Items.Take(half)), Make("b", b.Items.Skip(half)));
    }

    public static string Serialize(ImportBatch b) => JsonSerializer.Serialize(b, Json.Options);
}
