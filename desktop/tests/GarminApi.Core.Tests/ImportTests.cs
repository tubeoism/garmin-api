using System.Net;
using System.Text.Json.Nodes;
using GarminApi.Core.Api;
using GarminApi.Core.Export;
using GarminApi.Core.Import;

namespace GarminApi.Core.Tests;

public class ImportTests
{
    private static readonly DataStream[] AllStreams = Enum.GetValues<DataStream>();

    private static ExportContent Content() => ExportReader.Read(SampleExport.WriteZip(SampleExport.TempDir()), SampleExport.Zone);

    /// <summary>The server already synced 2026-12-01 from the Personal API, with values matching the export.</summary>
    private static FakeServer ServerWithApiData(Action<JsonObject>? tweakActivity = null)
    {
        var s = new FakeServer();
        var act = new JsonObject
        {
            ["activityId"] = 20001,
            ["activityName"] = "Hà Nội Running",
            ["activityType"] = new JsonObject { ["typeKey"] = "running" },
            ["startTimeGMT"] = "2026-11-30 22:30:00",
            ["startTimeLocal"] = "2026-12-01 05:30:00",
            ["distance"] = 8000.4,
            ["duration"] = 2700.2,
            ["movingDuration"] = 2670.0,
            ["elevationGain"] = 42.0,
            ["averageHR"] = 148.0,
            ["maxHR"] = 171.0,
            ["calories"] = 600.0,
            ["hrTimeInZone_2"] = 1200.4,
            ["avgGroundContactTime"] = 248.3,
            ["averageSpeed"] = 2.996,
            ["maxSpeed"] = 4.5,
            ["steps"] = 7400,
        };
        tweakActivity?.Invoke(act);
        s.Seed("activities", "20001", "2026-12-01", act);
        s.Seed("sleep", "2026-12-01", "2026-12-01", new JsonObject
        {
            ["calendarDate"] = "2026-12-01",
            ["sleepTimeSeconds"] = 23400,
            ["deepSleepSeconds"] = 5400,
            ["lightSleepSeconds"] = 13200,
            ["remSleepSeconds"] = 4800,
            ["sleepStartTimestampGMT"] = 1796053200000,
            ["sleepScores"] = new JsonObject { ["overall"] = new JsonObject { ["value"] = 82 } },
        });
        s.Seed("hrv", "2026-12-01", "2026-12-01", new JsonObject { ["calendarDate"] = "2026-12-01", ["lastNightAvg"] = 48, ["weeklyAvg"] = 50 });
        s.Seed("body_battery", "2026-12-01", "2026-12-01", new JsonObject { ["date"] = "2026-12-01", ["charged"] = 70 },
            new JsonObject { ["charged"] = 70, ["drained"] = 64, ["highest"] = 95, ["lowest"] = 21 });
        s.Seed("payloads:daily_summary", "2026-12-01", "2026-12-01", new JsonObject
        {
            ["calendarDate"] = "2026-12-01",
            ["movement"] = new JsonObject { ["steps"] = new JsonObject { ["value"] = 12000, ["goal"] = 8000 } },
            ["heartRate"] = new JsonObject { ["restingValue"] = 52 },
            ["stress"] = new JsonObject { ["avgLevel"] = 27, ["lowStressDurationInMillis"] = 20_000_000 },
        });
        s.Seed("payloads:weight", "2026-12-01", "2026-12-01", new JsonObject
        {
            ["latestWeight"] = new JsonObject { ["weight"] = 68100.0 },
        });
        return s;
    }

    private static async Task<(ExportContent content, ServerSnapshot snap, IReadOnlyList<StreamCheck> checks)> Analyse(FakeServer s)
    {
        var content = Content();
        var snap = await ServerSnapshot.FetchAsync(s.Client(), AllStreams, "2020-05-01", "2026-12-31");
        return (content, snap, Reconciler.Check(content, snap));
    }

    [Fact]
    public async Task Reconciliation_verifies_fields_that_match_the_API()
    {
        var (_, _, checks) = await Analyse(ServerWithApiData());
        var acts = checks.Single(c => c.Stream == DataStream.Activities);
        Assert.Equal(1, acts.Overlap);
        Assert.False(acts.Blocked);
        FieldStatus StatusOf(StreamCheck c, string p) => c.Fields.Single(f => f.ApiPath == p).Status;
        Assert.Equal(FieldStatus.Verified, StatusOf(acts, "distance"));
        Assert.Equal(FieldStatus.Verified, StatusOf(acts, "duration"));
        Assert.Equal(FieldStatus.Verified, StatusOf(acts, "startTimeGMT"));
        Assert.Equal(FieldStatus.Verified, StatusOf(acts, "calories"));
        Assert.Equal(FieldStatus.Verified, StatusOf(acts, "maxSpeed"));
        Assert.Equal(FieldStatus.Unverified, StatusOf(acts, "vO2MaxValue")); // API row has no VO2 max
        var sleep = checks.Single(c => c.Stream == DataStream.Sleep);
        Assert.Equal(FieldStatus.Verified, StatusOf(sleep, "sleepTimeSeconds"));
        Assert.Equal(FieldStatus.Verified, StatusOf(sleep, "sleepStartTimestampGMT"));
        Assert.Equal(FieldStatus.Verified, StatusOf(checks.Single(c => c.Stream == DataStream.BodyBattery), "highest"));
        Assert.Equal(FieldStatus.Verified, StatusOf(checks.Single(c => c.Stream == DataStream.DailySummary), "stress.lowStressDurationInMillis"));
        Assert.Equal(FieldStatus.Verified, StatusOf(checks.Single(c => c.Stream == DataStream.Weight), "latestWeight.weight"));
    }

    [Fact]
    public async Task A_wrong_unit_in_a_core_field_blocks_the_stream()
    {
        // As if the export's distance were in metres and not centimetres: the client would store 100x too little.
        var (content, snap, checks) = await Analyse(ServerWithApiData(a => a["distance"] = 800_000.0));
        var acts = checks.Single(c => c.Stream == DataStream.Activities);
        Assert.True(acts.Blocked);
        var f = acts.Fields.Single(x => x.ApiPath == "distance");
        Assert.Equal(FieldStatus.Mismatch, f.Status);
        Assert.Equal(0.01, f.MedianRatio!.Value, 4);
        Assert.Contains("20001", f.Example);

        var prepared = ImportPlanner.Prepare(content, checks, snap, new ImportOptions { Streams = AllStreams.ToHashSet() });
        Assert.DoesNotContain(prepared.Items, i => i.Stream == DataStream.Activities);
        Assert.True(prepared.Streams.Single(p => p.Stream == DataStream.Activities).Blocked);
    }

    [Fact]
    public async Task A_wrong_non_core_field_is_left_out_and_unverified_ones_too_by_default()
    {
        var (content, snap, checks) = await Analyse(ServerWithApiData(a => a["avgGroundContactTime"] = 2.48));
        var acts = checks.Single(c => c.Stream == DataStream.Activities);
        Assert.False(acts.Blocked);
        Assert.Contains(acts.Mismatched, f => f.ApiPath == "avgGroundContactTime");

        var safe = ImportPlanner.Prepare(content, checks, snap, new ImportOptions { Streams = new HashSet<DataStream> { DataStream.Activities } });
        var old = safe.Items.Single(i => i.Key == "10001").Raw;
        Assert.Null(old["avgGroundContactTime"]);            // mismatched: dropped
        Assert.Null(old["vO2MaxValue"]);                     // unverified: dropped by default
        Assert.Equal(5000, Json.Num(old, "distance"));       // verified core field stays
        Assert.NotNull(old["_export"]);                      // the original is always kept
        var plan = safe.Streams.Single();
        Assert.Equal((2, 1, 1), (plan.Items, plan.New, plan.Existing));

        var loose = ImportPlanner.Prepare(content, checks, snap,
            new ImportOptions { Streams = new HashSet<DataStream> { DataStream.Activities }, IncludeUnverifiedFields = true });
        var oldLoose = loose.Items.Single(i => i.Key == "10001").Raw;
        Assert.Equal(51, Json.Num(oldLoose, "vO2MaxValue"));
        Assert.Null(oldLoose["avgGroundContactTime"]);       // a mismatch is never sent
    }

    [Fact]
    public async Task Fill_import_adds_only_what_the_server_lacks()
    {
        var server = ServerWithApiData();
        var (content, snap, checks) = await Analyse(server);
        var prepared = ImportPlanner.Prepare(content, checks, snap, new ImportOptions { Streams = AllStreams.ToHashSet() });
        var backups = SampleExport.TempDir();
        var outcome = await new ImportRunner(server.Client(), backups).RunAsync(prepared, snap, null);

        Assert.True(outcome.Succeeded);
        Assert.Null(outcome.Backup);
        Assert.Empty(Directory.GetFiles(backups));
        Assert.Equal(1, outcome.Totals["activities"].Inserted);
        Assert.Equal(1, outcome.Totals["activities"].Existing);
        Assert.Equal(8000.4, Json.Num(server.Table("activities")["20001"].Raw, "distance")); // API row untouched
        Assert.Equal("garmin-export", Json.Str(server.Table("activities")["10001"].Raw, "_source"));
        Assert.True(server.Table("payloads:export_race_predictions").ContainsKey("2026-12-01"));
        Assert.All(server.ImportBodies, b => Assert.Equal("fill", b["mode"]!.GetValue<string>()));
        Assert.DoesNotContain(server.Calls, c => c.Path == "/v1/import/purge");
    }

    [Fact]
    public async Task Overwrite_writes_a_verified_backup_first_and_the_backup_restores_the_server()
    {
        var server = ServerWithApiData();
        var (content, snap, checks) = await Analyse(server);
        var options = new ImportOptions { Mode = ImportMode.Overwrite, Streams = new HashSet<DataStream> { DataStream.Activities, DataStream.Sleep } };
        var prepared = ImportPlanner.Prepare(content, checks, snap, options);
        var backups = SampleExport.TempDir();
        var outcome = await new ImportRunner(server.Client(), backups).RunAsync(prepared, snap, null);

        Assert.True(outcome.Succeeded);
        Assert.NotNull(outcome.Backup);
        Assert.Equal(2, outcome.Backup!.Rows); // the API activity and the API night
        Assert.True(File.Exists(outcome.Backup.Path + ".sha256"));
        Assert.Equal(1, outcome.Totals["activities"].Replaced);
        Assert.Equal("garmin-export", Json.Str(server.Table("activities")["20001"].Raw, "_source"));

        // Undo: send the backup back as an overwrite.
        var rows = await BackupStore.LoadAsync(outcome.Backup.Path);
        var restore = await new ImportRunner(server.Client(), backups).RunAsync(RestorePlanner.FromBackup(rows),
            await ServerSnapshot.FetchAsync(server.Client(), [DataStream.Activities, DataStream.Sleep], "2026-12-01", "2026-12-01"), null);
        Assert.True(restore.Succeeded);
        Assert.Equal(8000.4, Json.Num(server.Table("activities")["20001"].Raw, "distance"));
        Assert.Null(Json.Str(server.Table("activities")["20001"].Raw, "_source"));
    }

    [Fact]
    public async Task Replace_needs_the_exact_phrase_before_anything_changes()
    {
        var server = ServerWithApiData();
        var (content, snap, checks) = await Analyse(server);
        var options = new ImportOptions { Mode = ImportMode.Replace, Streams = new HashSet<DataStream> { DataStream.Sleep } };
        var prepared = ImportPlanner.Prepare(content, checks, snap, options);
        Assert.Equal(("2020-05-02", "2026-12-01"), (prepared.From, prepared.To));
        var runner = new ImportRunner(server.Client(), SampleExport.TempDir());

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() => runner.RunAsync(prepared, snap, "XOA"));
        Assert.Contains("XOA 2020-05-02 2026-12-01", ex.Message);
        Assert.DoesNotContain(server.Calls, c => c.Method == "POST");
        Assert.Equal(23400, Json.Num(server.Table("sleep")["2026-12-01"].Raw, "sleepTimeSeconds"));

        var outcome = await runner.RunAsync(prepared, snap, " XOA 2020-05-02 2026-12-01 ");
        Assert.True(outcome.Succeeded);
        Assert.Equal(1, outcome.Purged["sleep"]);
        Assert.Equal(2, outcome.Totals["sleep"].Inserted);
        Assert.Equal("garmin-export", Json.Str(server.Table("sleep")["2026-12-01"].Raw, "_source"));
        Assert.NotNull(outcome.Backup);
        var purgeIndex = server.Calls.FindIndex(c => c.Path == "/v1/import/purge");
        var firstImport = server.Calls.FindIndex(c => c.Path == "/v1/import");
        Assert.True(purgeIndex >= 0 && purgeIndex < firstImport);
    }

    [Fact]
    public async Task Retries_when_the_server_is_busy_and_splits_a_batch_it_finds_too_large()
    {
        var server = ServerWithApiData();
        server.ImportFailures.Enqueue(HttpStatusCode.TooManyRequests);
        server.ImportFailures.Enqueue(HttpStatusCode.BadGateway);
        var (content, snap, checks) = await Analyse(server);
        var prepared = ImportPlanner.Prepare(content, checks, snap, new ImportOptions { Streams = AllStreams.ToHashSet() });
        server.MaxImportItems = 3;
        var runner = new ImportRunner(server.Client(), SampleExport.TempDir()) { RetryDelays = [TimeSpan.Zero, TimeSpan.Zero, TimeSpan.Zero] };
        var outcome = await runner.RunAsync(prepared, snap, null);
        Assert.True(outcome.Succeeded);
        Assert.True(outcome.BatchesSent > 1);
        Assert.Contains(server.ImportBodies, b => b["batchId"]!.GetValue<string>().EndsWith('a'));
        var expected = prepared.Items.Count;
        var landed = outcome.Totals.Values.Sum(t => t.Inserted + t.Existing);
        Assert.Equal(expected, landed);
    }

    [Fact]
    public async Task A_wrong_token_stops_the_run()
    {
        var server = ServerWithApiData();
        var (content, snap, checks) = await Analyse(server);
        var prepared = ImportPlanner.Prepare(content, checks, snap, new ImportOptions { Streams = AllStreams.ToHashSet() });
        var badClient = new GarminApiClient(new HttpClient(server), new Uri("https://garmin-api.example.workers.dev/"), () => "wrong");
        var outcome = await new ImportRunner(badClient, SampleExport.TempDir()).RunAsync(prepared, snap, null);
        Assert.False(outcome.Succeeded);
        Assert.Equal(1, server.Calls.Count(c => c.Path == "/v1/import"));
        Assert.Contains(outcome.Problems, p => p.Contains("Token"));
    }

    [Fact]
    public void Batches_stay_under_the_item_and_size_limits()
    {
        var big = new string('x', 300 * 1024);
        var items = Enumerable.Range(1, 400).Select(i => new NormalizedItem(DataStream.Hrv, $"d{i}", "2020-01-01",
            new JsonObject { ["calendarDate"] = "2020-01-01", ["pad"] = i % 100 == 0 ? big : "" })).ToList();
        items.Add(new NormalizedItem(DataStream.Hrv, "huge", "2020-01-01", new JsonObject { ["pad"] = new string('y', 2 * 1024 * 1024) }));
        var (batches, tooLarge) = BatchBuilder.Build(items, ImportMode.Fill, "t");
        Assert.Single(tooLarge);
        Assert.All(batches, b =>
        {
            Assert.True(b.Batch.Count <= BatchBuilder.MaxItems);
            Assert.True(BatchBuilder.Serialize(b.Batch).Length <= BatchBuilder.MaxBytes + 4096);
        });
        Assert.Equal(400, batches.Sum(b => b.Batch.Count));
    }

    [Fact]
    public async Task Snapshot_splits_a_window_that_hits_the_row_limit()
    {
        var calls = new List<(string, string)>();
        var rows = await ServerSnapshot.Windowed("2020-01-01", "2020-01-10", 10, (f, t) =>
        {
            calls.Add((f, t));
            var n = f == "2020-01-01" && t == "2020-01-10" ? 1000 : 3;
            return Task.FromResult(Enumerable.Range(0, n).Select(i => new ServerRow(DataStream.Sleep, $"{f}{i}", f, new(), new())).ToList());
        }, CancellationToken.None);
        Assert.Equal(3, calls.Count);
        Assert.Equal(6, rows.Count);
    }
}
