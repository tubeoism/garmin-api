using System.IO.Compression;
using System.Text.Json.Nodes;

namespace GarminApi.Core.Tests;

/// <summary>
/// A small, synthetic Garmin export laid out like a real one (DI_CONNECT folders, Garmin's file
/// names, units as public descriptions give them). All values are made up.
/// </summary>
internal static class SampleExport
{
    public static readonly TimeZoneInfo Zone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Ho_Chi_Minh");

    // 2026-12-01 05:30:00 in Hanoi = 2026-11-30 22:30:00 UTC
    public const long RunStartUtcMs = 1796077800000;
    public const long RunStartLocalMs = RunStartUtcMs + 7 * 3600_000;

    public static JsonObject Activity(long id, long startUtcMs, double km = 8, double minutes = 45) => new()
    {
        ["activityId"] = id,
        ["name"] = "Hà Nội Running",
        ["activityType"] = "running",
        ["sportType"] = "RUNNING",
        ["startTimeGmt"] = (double)startUtcMs,
        ["startTimeLocal"] = (double)(startUtcMs + 7 * 3600_000),
        ["beginTimestamp"] = startUtcMs,
        ["duration"] = minutes * 60_000,           // ms
        ["movingDuration"] = minutes * 60_000 - 30_000,
        ["elapsedDuration"] = minutes * 60_000 + 60_000,
        ["distance"] = km * 100_000,               // cm
        ["elevationGain"] = 4200,                  // cm
        ["elevationLoss"] = 4100,
        ["avgSpeed"] = km * 1000 / (minutes * 60 - 30) / 10, // export unit: m/s divided by 10
        ["maxSpeed"] = 0.45,
        ["avgHr"] = 148,
        ["maxHr"] = 171,
        ["calories"] = 2510.4,                     // kJ (= 600 kcal)
        ["steps"] = 7400,
        ["aerobicTrainingEffect"] = 3.1,
        ["anaerobicTrainingEffect"] = 0.4,
        ["trainingEffectLabel"] = "AEROBIC_BASE",
        ["vO2MaxValue"] = 51,
        ["hrTimeInZone_2"] = 1_200_000,            // ms
        ["hrTimeInZone_3"] = 900_000,
        ["avgGroundContactTime"] = 248,
        ["timeZoneId"] = 124,
        ["userProfileId"] = 12345,
    };

    public static JsonArray Activities() =>
    [
        new JsonObject
        {
            ["summarizedActivitiesExport"] = new JsonArray(
                Activity(20001, RunStartUtcMs),
                Activity(10001, 1588449600000, 5, 30), // 2020-05-02 20:00 UTC
                new JsonObject { ["name"] = "no id" }),
        },
    ];

    public static JsonArray Sleep() =>
    [
        new JsonObject
        {
            ["calendarDate"] = "2026-12-01",
            ["sleepStartTimestampGMT"] = "2026-11-30T15:40:00.0",
            ["sleepEndTimestampGMT"] = "2026-11-30T22:10:00.0",
            ["deepSleepSeconds"] = 5400,
            ["lightSleepSeconds"] = 13200,
            ["remSleepSeconds"] = 4800,
            ["awakeSleepSeconds"] = 600,
            ["unmeasurableSeconds"] = 0,
            ["averageRespiration"] = 14.2,
            ["avgSleepStress"] = 18.5,
            ["awakeCount"] = 2,
            ["sleepScores"] = new JsonObject { ["overallScore"] = 82, ["qualityScore"] = 80 },
        },
        new JsonObject
        {
            ["calendarDate"] = "2020-05-02",
            ["sleepStartTimestampGMT"] = "2020-05-01T16:00:00.0",
            ["sleepEndTimestampGMT"] = "2020-05-01T23:00:00.0",
            ["deepSleepSeconds"] = 6000,
            ["lightSleepSeconds"] = 15000,
            ["awakeSleepSeconds"] = 1200,
        },
        new JsonObject { ["retro"] = false },
    ];

    public static JsonObject Uds(string date, int steps, int rhr, int hi, int lo) => new()
    {
        ["calendarDate"] = date,
        ["totalSteps"] = steps,
        ["dailyStepGoal"] = 8000,
        ["totalDistanceMeters"] = steps * 0.75,
        ["totalKilocalories"] = 2400,
        ["activeKilocalories"] = 600,
        ["bmrKilocalories"] = 1800,
        ["restingHeartRate"] = rhr,
        ["minHeartRate"] = rhr - 3,
        ["maxHeartRate"] = 165,
        ["moderateIntensityMinutes"] = 20,
        ["vigorousIntensityMinutes"] = 30,
        ["allDayStress"] = new JsonObject
        {
            ["aggregatorList"] = new JsonArray(
                new JsonObject
                {
                    ["type"] = "TOTAL", ["averageStressLevel"] = 27, ["maxStressLevel"] = 90,
                    ["totalDuration"] = 86000, ["restDuration"] = 30000, ["lowDuration"] = 20000,
                    ["mediumDuration"] = 8000, ["highDuration"] = 2000,
                },
                new JsonObject { ["type"] = "AWAKE", ["averageStressLevel"] = 33 }),
        },
        ["bodyBattery"] = new JsonObject
        {
            ["chargedValue"] = 70,
            ["drainedValue"] = 64,
            ["bodyBatteryStatList"] = new JsonArray(
                new JsonObject { ["bodyBatteryStatType"] = "HIGHEST", ["statsValue"] = hi },
                new JsonObject { ["bodyBatteryStatType"] = "LOWEST", ["statsValue"] = lo }),
        },
        ["respiration"] = new JsonObject { ["avgWakingRespirationValue"] = 15.0 },
    };

    public static JsonArray Daily() => [Uds("2026-12-01", 12000, 52, 95, 21), Uds("2020-05-02", 9000, 55, 88, 30), new JsonObject { ["retro"] = false }];

    public static JsonArray HealthStatus() =>
    [
        new JsonObject
        {
            ["calendarDate"] = "2026-12-01",
            ["metrics"] = new JsonArray(
                new JsonObject { ["type"] = "HRV", ["value"] = 48, ["status"] = "IN_RANGE", ["baselineLowerLimit"] = 42, ["baselineUpperLimit"] = 60 },
                new JsonObject { ["type"] = "HR", ["value"] = 52 }),
        },
        new JsonObject
        {
            ["calendarDate"] = "2020-05-02",
            ["metrics"] = new JsonArray(new JsonObject { ["type"] = "HRV", ["value"] = 55 }),
        },
    ];

    public static JsonArray Readiness() =>
    [
        new JsonObject { ["calendarDate"] = "2026-12-01", ["timestamp"] = "2026-12-01T00:10:00.0", ["score"] = 70, ["hrvWeeklyAverage"] = 50 },
        new JsonObject { ["calendarDate"] = "2026-11-29", ["timestamp"] = "2026-11-29T00:10:00.0", ["score"] = 65, ["hrvWeeklyAverage"] = 49 },
    ];

    public static JsonArray BioMetrics() =>
    [
        new JsonObject { ["metaData"] = new JsonObject { ["calendarDate"] = "2026-12-01" }, ["weight"] = 68.4, ["timestamp"] = 1796083200000 },
        new JsonObject { ["metaData"] = new JsonObject { ["calendarDate"] = "2026-12-01" }, ["weight"] = 68.1, ["timestamp"] = 1796090400000 },
        new JsonObject { ["metaData"] = new JsonObject { ["calendarDate"] = "2020-05-02" }, ["weight"] = 71.0 },
    ];

    public static JsonArray RacePredictions() =>
    [
        new JsonObject { ["calendarDate"] = "2026-12-01", ["raceTime5K"] = 1380, ["raceTime10K"] = 2900, ["timestamp"] = 1796083200000 },
    ];

    public static Dictionary<string, JsonNode> Files() => new()
    {
        ["DI_CONNECT/DI-Connect-Fitness/someone@example.com_0_summarizedActivities.json"] = Activities(),
        ["DI_CONNECT/DI-Connect-Wellness/2020-04-01_2026-12-31_12345_sleepData.json"] = Sleep(),
        ["DI_CONNECT/DI-Connect-Aggregator/UDSFile_2020-04-01_2026-12-31_12345.json"] = Daily(),
        ["DI_CONNECT/DI-Connect-Wellness/12345_healthStatusData.json"] = HealthStatus(),
        ["DI_CONNECT/DI-Connect-Metrics/TrainingReadinessDTO_2020-04-01_2026-12-31_12345.json"] = Readiness(),
        ["DI_CONNECT/DI-Connect-Wellness/12345_userBioMetrics.json"] = BioMetrics(),
        ["DI_CONNECT/DI-Connect-Metrics/RunRacePredictions_2020-04-01_2026-12-31_12345.json"] = RacePredictions(),
        ["customer.json"] = new JsonObject { ["email"] = "someone@example.com" },
    };

    /// <summary>Write the export as a ZIP (with a nested FIT archive, as Garmin does) and return its path.</summary>
    public static string WriteZip(string dir)
    {
        Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, "garmin-export.zip");
        using var zip = ZipFile.Open(path, ZipArchiveMode.Create);
        foreach (var (name, node) in Files())
        {
            var e = zip.CreateEntry(name);
            using var w = new StreamWriter(e.Open());
            w.Write(node.ToJsonString());
        }
        var fit = zip.CreateEntry("DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip");
        using (var s = fit.Open()) s.Write([0x50, 0x4B, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        return path;
    }

    public static string TempDir()
    {
        var d = Path.Combine(Path.GetTempPath(), "garmin-api-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(d);
        return d;
    }
}
