using System.Text.Json.Nodes;
using GarminApi.Core.Export;

namespace GarminApi.Core.Tests;

public class ExportTests
{
    private static readonly ExportNormalizer N = new(SampleExport.Zone);

    [Theory]
    [InlineData("DI_CONNECT/DI-Connect-Fitness/a@b.com_0_summarizedActivities.json", ExportFileKind.Activities)]
    [InlineData("DI_CONNECT/DI-Connect-Wellness/2020-01-01_2020-04-01_1_sleepData.json", ExportFileKind.Sleep)]
    [InlineData("DI_CONNECT/DI-Connect-Aggregator/UDSFile_2020-01-01_2020-04-01_1.json", ExportFileKind.DailySummary)]
    [InlineData("DI_CONNECT/DI-Connect-Metrics/TrainingReadinessDTO_2020.json", ExportFileKind.TrainingReadiness)]
    [InlineData("DI_CONNECT/DI-Connect-Wellness/1_userBioMetrics.json", ExportFileKind.BioMetrics)]
    [InlineData("DI_CONNECT/DI-Connect-Metrics/MetricsMaxMetData_2020.json", ExportFileKind.Vo2Max)]
    [InlineData("DI_CONNECT/DI-Connect-Aggregator/HydrationLogFile_2020.json", ExportFileKind.Unknown)]
    [InlineData("DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip", ExportFileKind.Unknown)]
    [InlineData("customer.json", ExportFileKind.Unknown)]
    public void Classifies_files_by_name(string path, ExportFileKind kind) =>
        Assert.Equal(kind, ExportFileClassifier.Classify(path));

    [Fact]
    public void Unwraps_the_summarized_activities_list()
    {
        var items = Json.Items(SampleExport.Activities()).ToList();
        Assert.Equal(3, items.Count);
        Assert.Equal(20001, Json.Num(items[0], "activityId"));
    }

    [Fact]
    public void Does_not_unwrap_an_item_that_has_its_own_values()
    {
        var items = Json.Items(SampleExport.HealthStatus()).ToList();
        Assert.Equal(2, items.Count);
        Assert.Equal("2026-12-01", Json.Str(items[0], "calendarDate"));
    }

    [Fact]
    public void Activity_converts_units_to_the_API_shape()
    {
        var item = N.Activity(SampleExport.Activity(20001, SampleExport.RunStartUtcMs))!;
        var r = item.Raw;
        Assert.Equal("20001", item.Key);
        Assert.Equal("2026-12-01", item.Date);
        Assert.Equal(20001, Json.Num(r, "activityId"));
        Assert.Equal("running", Json.Str(r, "activityType.typeKey"));
        Assert.Equal("2026-11-30 22:30:00", Json.Str(r, "startTimeGMT"));
        Assert.Equal("2026-12-01 05:30:00", Json.Str(r, "startTimeLocal"));
        Assert.Equal(8000, Json.Num(r, "distance"));          // cm -> m
        Assert.Equal(2700, Json.Num(r, "duration"));          // ms -> s
        Assert.Equal(2670, Json.Num(r, "movingDuration"));
        Assert.Equal(42, Json.Num(r, "elevationGain"));       // cm -> m
        Assert.Equal(600, Json.Num(r, "calories")!.Value, 1); // kJ -> kcal
        Assert.Equal(148, Json.Num(r, "averageHR"));
        Assert.Equal(1200, Json.Num(r, "hrTimeInZone_2"));    // ms -> s
        Assert.Equal(8000.0 / 2670, Json.Num(r, "averageSpeed")!.Value, 3);
        // Export speeds are m/s / 10 here: the factor is found from the average and applied to max speed.
        Assert.Equal(4.5, Json.Num(r, "maxSpeed")!.Value, 3);
        Assert.Equal("garmin-export", Json.Str(r, "_source"));
        Assert.Equal(800_000, Json.Num(r, "_export.distance"));
    }

    [Fact]
    public void Activity_without_id_or_start_is_skipped()
    {
        Assert.Null(N.Activity(new JsonObject { ["name"] = "x" }));
        Assert.Null(N.Activity(new JsonObject { ["activityId"] = 5 }));
    }

    [Fact]
    public void Activity_without_local_time_uses_the_configured_zone()
    {
        var e = SampleExport.Activity(1, SampleExport.RunStartUtcMs);
        e.Remove("startTimeLocal");
        Assert.Equal("2026-12-01 05:30:00", Json.Str(N.Activity(e)!.Raw, "startTimeLocal"));
    }

    [Fact]
    public void Sleep_turns_text_times_into_epoch_milliseconds()
    {
        var items = SampleExport.Sleep().OfType<JsonObject>().Select(N.Sleep).ToList();
        Assert.Null(items[2]); // {"retro": false}
        var r = items[0]!.Raw;
        Assert.Equal(23400, Json.Num(r, "sleepTimeSeconds")); // deep + light + rem
        Assert.Equal(1796053200000, Json.Num(r, "sleepStartTimestampGMT"));
        Assert.Equal(1796053200000 + 7 * 3600_000, Json.Num(r, "sleepStartTimestampLocal"));
        Assert.Equal(82, Json.Num(r, "sleepScores.overall.value"));
        Assert.Equal(14.2, Json.Num(r, "averageRespirationValue"));
        Assert.Equal(21000, Json.Num(items[1]!.Raw, "sleepTimeSeconds")); // no REM on older nights
    }

    [Fact]
    public void Daily_summary_maps_to_the_API_daily_summary_and_body_battery()
    {
        var items = N.Daily(SampleExport.Uds("2026-12-01", 12000, 52, 95, 21)).ToList();
        Assert.Equal(2, items.Count);
        var d = items.Single(i => i.Stream == DataStream.DailySummary);
        Assert.Equal("daily_summary", d.PayloadSource);
        Assert.Equal(12000, Json.Num(d.Raw, "movement.steps.value"));
        Assert.Equal(8000, Json.Num(d.Raw, "movement.steps.goal"));
        Assert.Equal(52, Json.Num(d.Raw, "heartRate.restingValue"));
        Assert.Equal(2400, Json.Num(d.Raw, "calories.burnedTotal"));
        Assert.Equal(27, Json.Num(d.Raw, "stress.avgLevel"));               // the TOTAL aggregate, not AWAKE
        Assert.Equal(20_000_000, Json.Num(d.Raw, "stress.lowStressDurationInMillis"));
        Assert.Equal(95, Json.Num(d.Raw, "bodyBattery.maxValue"));
        Assert.Equal(15.0, Json.Num(d.Raw, "respiration.avgValue"));
        var bb = items.Single(i => i.Stream == DataStream.BodyBattery);
        Assert.Equal("2026-12-01", Json.Str(bb.Raw, "date"));
        Assert.Equal(95, Json.Num(bb.Raw, "highest"));
        Assert.Equal(21, Json.Num(bb.Raw, "lowest"));
        Assert.Equal(70, Json.Num(bb.Raw, "charged"));
    }

    [Fact]
    public void Hrv_comes_from_health_status_with_weekly_average_from_readiness()
    {
        var items = N.Hrv(SampleExport.HealthStatus().OfType<JsonObject>(), SampleExport.Readiness().OfType<JsonObject>()).ToList();
        Assert.Equal(["2026-12-01", "2020-05-02", "2026-11-29"], items.Select(i => i.Key));
        Assert.Equal(48, Json.Num(items[0].Raw, "lastNightAvg"));
        Assert.Equal(50, Json.Num(items[0].Raw, "weeklyAvg"));
        Assert.Equal(42, Json.Num(items[0].Raw, "baseline.balancedLow"));
        Assert.Equal("IN_RANGE", Json.Str(items[0].Raw, "status"));
        Assert.Null(Json.Num(items[2].Raw, "lastNightAvg"));
        Assert.Equal(49, Json.Num(items[2].Raw, "weeklyAvg"));
    }

    [Fact]
    public void Weight_is_grouped_per_day_in_grams_with_the_latest_last()
    {
        var items = N.Weight(SampleExport.BioMetrics().OfType<JsonObject>()).ToList();
        Assert.Equal(["2020-05-02", "2026-12-01"], items.Select(i => i.Key));
        var day = items[1].Raw;
        Assert.Equal(2, Json.Num(day, "numOfWeightEntries"));
        Assert.Equal(68100, Json.Num(day, "latestWeight.weight"));
        Assert.Equal(68400, Json.Num((JsonObject)((JsonArray)day["allWeightMetrics"]!)[0]!, "weight"));
    }

    [Fact]
    public void Reads_a_whole_export_zip()
    {
        var zip = SampleExport.WriteZip(SampleExport.TempDir());
        var content = ExportReader.Read(zip, SampleExport.Zone);

        Assert.Equal(7, content.Files.Count); // customer.json and the FIT archive are not read
        Assert.Equal(2, content.Of(DataStream.Activities).Count());
        Assert.Equal(2, content.Of(DataStream.Sleep).Count());
        Assert.Equal(2, content.Of(DataStream.DailySummary).Count());
        Assert.Equal(2, content.Of(DataStream.BodyBattery).Count());
        Assert.Equal(3, content.Of(DataStream.Hrv).Count());
        Assert.Equal(2, content.Of(DataStream.Weight).Count());
        Assert.Equal(
            ["export_health_status", "export_race_predictions", "export_training_readiness"],
            content.Of(DataStream.Extra).Select(i => i.PayloadSource!).Distinct().Order());
        Assert.Equal(1, content.Skipped[ExportFileKind.Activities]);
        Assert.Equal(1, content.Skipped[ExportFileKind.Sleep]);
        Assert.Equal(1, content.Skipped[ExportFileKind.DailySummary]);
        Assert.Equal(("2020-05-03", "2026-12-01"), content.Range(DataStream.Activities)); // 20:00 UTC is 03:00 next day in Hanoi
        Assert.Contains(content.Warnings, w => w.Contains("FIT"));
    }

    [Fact]
    public void Reads_an_unzipped_folder_too()
    {
        var dir = SampleExport.TempDir();
        foreach (var (name, node) in SampleExport.Files())
        {
            var p = Path.Combine(dir, name);
            Directory.CreateDirectory(Path.GetDirectoryName(p)!);
            File.WriteAllText(p, node.ToJsonString());
        }
        var content = ExportReader.Read(dir, SampleExport.Zone);
        Assert.Equal(2, content.Of(DataStream.Activities).Count());
    }

    [Fact]
    public void Warns_when_no_Garmin_files_are_found()
    {
        var dir = SampleExport.TempDir();
        File.WriteAllText(Path.Combine(dir, "notes.txt"), "x");
        var content = ExportReader.Read(dir, SampleExport.Zone);
        Assert.Empty(content.Items);
        Assert.Contains(content.Warnings, w => w.Contains("DI_CONNECT"));
    }

    [Fact]
    public void Duplicate_nights_keep_the_longest_sleep()
    {
        var a = new NormalizedItem(DataStream.Sleep, "2026-12-01", "2026-12-01", new JsonObject { ["sleepTimeSeconds"] = 100 });
        var b = a with { Raw = new JsonObject { ["sleepTimeSeconds"] = 900 } };
        var c = a with { Raw = new JsonObject { ["sleepTimeSeconds"] = 300 } };
        var kept = ExportReader.Deduplicate([a, b, c]);
        Assert.Single(kept);
        Assert.Equal(900, Json.Num(kept[0].Raw, "sleepTimeSeconds"));
    }

    [Fact]
    public void Json_remove_drops_empty_parents()
    {
        var o = new JsonObject();
        Json.SetNum(o, "sleepScores.overall.value", 80);
        Json.Remove(o, "sleepScores.overall.value");
        Assert.Empty(o);
    }
}
