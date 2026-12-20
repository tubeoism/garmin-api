using System.Globalization;
using System.Net;
using GarminApi.Core.Api;
using GarminApi.Core.Export;

namespace GarminApi.Core.Import;

public sealed record ImportProgress(string Stage, int Done, int Total);

public sealed class StreamTotals
{
    public int Inserted { get; set; }
    public int Replaced { get; set; }
    public int Existing { get; set; }
    public int Rejected { get; set; }
}

public sealed class ImportOutcome
{
    public BackupInfo? Backup { get; set; }
    public Dictionary<string, int> Purged { get; } = [];
    public Dictionary<string, StreamTotals> Totals { get; } = [];
    public List<string> Problems { get; } = [];
    public int BatchesSent { get; set; }
    public int BatchesFailed { get; set; }
    public int TooLarge { get; set; }
    public bool Cancelled { get; set; }
    public bool Succeeded => !Cancelled && BatchesFailed == 0;
}

/// <summary>
/// Runs a prepared import: local backup first (overwrite and replace), then the purge (replace),
/// then the batches. Stops before touching the server if the backup cannot be written.
/// </summary>
public sealed class ImportRunner(GarminApiClient api, string backupRoot, TimeProvider? clock = null)
{
    private readonly TimeProvider _clock = clock ?? TimeProvider.System;

    /// <summary>Delays between retries of a batch the server could not take right now.</summary>
    public IReadOnlyList<TimeSpan> RetryDelays { get; init; } =
        [TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(15), TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(60)];

    public async Task<ImportOutcome> RunAsync(
        PreparedImport prepared,
        ServerSnapshot snapshot,
        string? typedConfirmation,
        IProgress<ImportProgress>? progress = null,
        CancellationToken ct = default)
    {
        var outcome = new ImportOutcome();
        var mode = prepared.Options.Mode;
        var streams = prepared.Streams.Where(s => !s.Blocked).Select(s => s.Stream).ToList();
        if (prepared.Items.Count == 0 || prepared.From is null || prepared.To is null) return outcome;

        // Check the typed phrase before anything else, so a wrong phrase changes nothing anywhere.
        var phrase = GarminApiClient.PurgePhrase(prepared.From, prepared.To);
        if (mode == ImportMode.Replace && !string.Equals(typedConfirmation?.Trim(), phrase, StringComparison.Ordinal))
            throw new InvalidOperationException($"Cụm xác nhận chưa đúng. Cần gõ chính xác: {phrase}");

        if (mode != ImportMode.Fill)
        {
            if (string.CompareOrdinal(snapshot.From, prepared.From) > 0 || string.CompareOrdinal(snapshot.To, prepared.To) < 0)
                throw new InvalidOperationException("Dữ liệu máy chủ đã đọc không phủ hết khoảng ngày sẽ ghi đè. Hãy phân tích lại.");
            progress?.Report(new ImportProgress("Đang sao lưu dữ liệu trên máy chủ ra máy…", 0, 1));
            outcome.Backup = await BackupStore.WriteAsync(backupRoot, snapshot, streams,
                mode == ImportMode.Replace ? "replace" : "overwrite", api.BaseUri, _clock.GetUtcNow().UtcDateTime, ct).ConfigureAwait(false);
        }

        if (mode == ImportMode.Replace)
        {
            progress?.Report(new ImportProgress("Đang xoá dữ liệu cũ trong khoảng ngày đã chọn…", 0, 1));
            var names = streams.SelectMany(DataStreams.PurgeNames).ToList();
            var res = await api.PurgeAsync(names, prepared.From, prepared.To, dryRun: false, confirm: phrase, ct).ConfigureAwait(false);
            foreach (var (k, v) in res.Rows) outcome.Purged[k] = v;
        }

        var runId = _clock.GetUtcNow().UtcDateTime.ToString("yyyyMMddHHmmss", CultureInfo.InvariantCulture);
        // After a purge every key is free, so a plain fill loads the export.
        var wireMode = mode == ImportMode.Overwrite ? ImportMode.Overwrite : ImportMode.Fill;
        var (batches, tooLarge) = BatchBuilder.Build(prepared.Items, wireMode, runId);
        outcome.TooLarge = tooLarge.Count;
        foreach (var t in tooLarge.Take(5)) outcome.Problems.Add($"{DataStreams.Label(t.Stream)} {t.Key}: mục quá lớn để gửi.");

        var queue = new Queue<PlannedBatch>(batches);
        var total = batches.Count;
        var done = 0;
        while (queue.Count > 0)
        {
            if (ct.IsCancellationRequested)
            {
                outcome.Cancelled = true;
                break;
            }
            var b = queue.Dequeue();
            progress?.Report(new ImportProgress("Đang gửi dữ liệu…", done, total));
            try
            {
                var res = await SendWithRetry(b.Batch, ct).ConfigureAwait(false);
                Add(outcome, res);
                outcome.BatchesSent++;
                done++;
            }
            catch (GarminApiException ex) when (ex.Status == HttpStatusCode.RequestEntityTooLarge && BatchBuilder.Split(b) is var (x, y))
            {
                queue.Enqueue(x);
                queue.Enqueue(y);
                total++;
            }
            catch (GarminApiException ex)
            {
                outcome.BatchesFailed++;
                done++;
                if (outcome.Problems.Count < 50) outcome.Problems.Add($"Lô {b.Batch.BatchId}: {ex.Message}");
                if (ex.Status is HttpStatusCode.Unauthorized or HttpStatusCode.ServiceUnavailable)
                {
                    outcome.BatchesFailed += queue.Count;
                    break;
                }
            }
            catch (OperationCanceledException)
            {
                outcome.Cancelled = true;
                break;
            }
        }
        progress?.Report(new ImportProgress("Xong", done, total));
        return outcome;
    }

    private async Task<ImportResponse> SendWithRetry(ImportBatch batch, CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                return await api.ImportAsync(batch, ct).ConfigureAwait(false);
            }
            catch (GarminApiException ex) when (ex.Transient && ex.Status != HttpStatusCode.ServiceUnavailable && attempt < RetryDelays.Count)
            {
                await Task.Delay(RetryDelays[attempt], _clock, ct).ConfigureAwait(false);
            }
        }
    }

    private static void Add(ImportOutcome o, ImportResponse r)
    {
        void One(string name, ImportCounts c)
        {
            if (!o.Totals.TryGetValue(name, out var t)) o.Totals[name] = t = new StreamTotals();
            t.Inserted += c.Inserted;
            t.Replaced += c.Replaced;
            t.Existing += c.Existing;
            t.Rejected += c.Rejected;
        }
        One("activities", r.Activities);
        One("sleep", r.Sleep);
        One("hrv", r.Hrv);
        One("bodyBattery", r.BodyBattery);
        One("payloads", r.Payloads);
        foreach (var p in r.Problems)
            if (o.Problems.Count < 50) o.Problems.Add(p);
    }
}
