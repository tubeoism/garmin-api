using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using GarminApi.Core.Export;

namespace GarminApi.Core.Import;

public sealed record BackupInfo(string Path, string From, string To, int Rows, string Sha256, DateTime CreatedUtc);

/// <summary>
/// Local copy of server rows, written before any overwrite or replace. The file holds each row's
/// raw API JSON, so it can be sent back with an overwrite import to undo the change.
/// </summary>
public static class BackupStore
{
    public static async Task<BackupInfo> WriteAsync(string root, ServerSnapshot snapshot, IEnumerable<DataStream> streams, string reason, Uri server, DateTime nowUtc, CancellationToken ct = default)
    {
        Directory.CreateDirectory(root);
        var stamp = nowUtc.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
        var path = Path.Combine(root, $"garmin-backup-{stamp}.json");
        for (var n = 2; File.Exists(path); n++) path = Path.Combine(root, $"garmin-backup-{stamp}-{n}.json");
        var rows = new JsonArray();
        var count = 0;
        foreach (var s in streams.Distinct().OrderBy(s => s))
        {
            foreach (var r in snapshot.Of(s))
            {
                rows.Add(new JsonObject
                {
                    ["stream"] = s.ToString(),
                    ["payloadSource"] = r.PayloadSource,
                    ["key"] = r.Key,
                    ["date"] = r.Date,
                    ["raw"] = r.Raw.DeepClone(),
                });
                count++;
            }
        }
        var doc = new JsonObject
        {
            ["format"] = "garmin-api-backup/1",
            ["createdUtc"] = nowUtc.ToString("o", CultureInfo.InvariantCulture),
            ["server"] = server.GetLeftPart(UriPartial.Authority),
            ["reason"] = reason,
            ["from"] = snapshot.From,
            ["to"] = snapshot.To,
            ["rowCount"] = count,
            ["rows"] = rows,
        };
        var bytes = JsonSerializer.SerializeToUtf8Bytes(doc, new JsonSerializerOptions { WriteIndented = false });
        var tmp = path + ".tmp";
        await File.WriteAllBytesAsync(tmp, bytes, ct).ConfigureAwait(false);
        File.Move(tmp, path, overwrite: false);

        // Read it back before anything is changed on the server.
        var check = await LoadAsync(path, ct).ConfigureAwait(false);
        if (check.Count != count) throw new IOException($"Bản sao lưu ghi ra {check.Count} dòng thay vì {count}.");
        var sha = Convert.ToHexStringLower(SHA256.HashData(bytes));
        await File.WriteAllTextAsync(path + ".sha256", $"{sha}  {Path.GetFileName(path)}\n", ct).ConfigureAwait(false);
        return new BackupInfo(path, snapshot.From, snapshot.To, count, sha, nowUtc);
    }

    /// <summary>Rows of a backup file as items that an overwrite import can send back.</summary>
    public static async Task<List<NormalizedItem>> LoadAsync(string path, CancellationToken ct = default)
    {
        await using var s = File.OpenRead(path);
        var doc = await JsonNode.ParseAsync(s, cancellationToken: ct).ConfigureAwait(false) as JsonObject
                  ?? throw new InvalidDataException("File sao lưu không hợp lệ.");
        if (Json.Str(doc, "format") != "garmin-api-backup/1") throw new InvalidDataException("Không phải file sao lưu của garmin-api.");
        var list = new List<NormalizedItem>();
        foreach (var row in (doc["rows"] as JsonArray ?? []).OfType<JsonObject>())
        {
            if (!Enum.TryParse<DataStream>(Json.Str(row, "stream"), out var stream)) continue;
            var key = Json.Str(row, "key");
            if (key is null || row["raw"] is not JsonObject raw) continue;
            list.Add(new NormalizedItem(stream, key, Json.Str(row, "date"), (JsonObject)raw.DeepClone(), Json.Str(row, "payloadSource")));
        }
        return list;
    }
}
