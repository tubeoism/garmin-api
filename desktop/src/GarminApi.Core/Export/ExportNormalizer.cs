using System.Globalization;
using System.Text.Json.Nodes;

namespace GarminApi.Core.Export;

/// <summary>
/// Turns Garmin export items into the Personal API's JSON shape.
/// <para>
/// Garmin publishes no data dictionary for the account export. The field names and units used here
/// come from public descriptions of real exports (activity durations in milliseconds, distances and
/// elevations in centimetres, calories that look like kilojoules, sleep times as text). They are
/// treated as claims: <see cref="Import.Reconciler"/> compares every mapped field with data the server
/// already synced from the API before anything is uploaded, and fields that disagree are left out.
/// </para>
/// </summary>
public sealed class ExportNormalizer(TimeZoneInfo zone)
{
    public const string SourceTag = "garmin-export";

    public TimeZoneInfo Zone { get; } = zone;

    // ------------------------------------------------------------------ field specs

    /// <summary>The fields each stream fills and how they are compared with the server.</summary>
    public static readonly IReadOnlyDictionary<DataStream, IReadOnlyList<FieldSpec>> Specs = new Dictionary<DataStream, IReadOnlyList<FieldSpec>>
    {
        [DataStream.Activities] =
        [
            new("startTimeGMT", true, 90, 0, "time"),
            new("distance", true, 10, 0.01, "m"),
            new("duration", true, 3, 0.01, "s"),
            new("startTimeLocal", false, 90, 0, "time"),
            new("movingDuration", false, 5, 0.02, "s"),
            new("elapsedDuration", false, 5, 0.02, "s"),
            new("elevationGain", false, 3, 0.05, "m"),
            new("elevationLoss", false, 3, 0.05, "m"),
            new("averageSpeed", false, 0.05, 0.02, "m/s"),
            new("maxSpeed", false, 0.1, 0.03, "m/s"),
            new("avgGradeAdjustedSpeed", false, 0.05, 0.03, "m/s"),
            new("averageHR", false, 1, 0.01, "bpm"),
            new("maxHR", false, 1, 0.01, "bpm"),
            new("calories", false, 3, 0.03, "kcal"),
            new("bmrCalories", false, 3, 0.03, "kcal"),
            new("steps", false, 5, 0.01),
            new("aerobicTrainingEffect", false, 0.1, 0),
            new("anaerobicTrainingEffect", false, 0.1, 0),
            new("vO2MaxValue", false, 0.5, 0),
            new("avgPower", false, 2, 0.02, "W"),
            new("maxPower", false, 2, 0.02, "W"),
            new("normPower", false, 2, 0.02, "W"),
            new("moderateIntensityMinutes", false, 1, 0),
            new("vigorousIntensityMinutes", false, 1, 0),
            new("differenceBodyBattery", false, 1, 0),
            new("minTemperature", false, 1, 0, "°C"),
            new("maxTemperature", false, 1, 0, "°C"),
            new("avgGroundContactTime", false, 3, 0.02, "ms"),
            new("avgVerticalOscillation", false, 0.3, 0.03, "cm"),
            new("avgVerticalRatio", false, 0.2, 0.03, "%"),
            new("avgStrideLength", false, 2, 0.02, "cm"),
            new("hrTimeInZone_1", false, 5, 0.02, "s"),
            new("hrTimeInZone_2", false, 5, 0.02, "s"),
            new("hrTimeInZone_3", false, 5, 0.02, "s"),
            new("hrTimeInZone_4", false, 5, 0.02, "s"),
            new("hrTimeInZone_5", false, 5, 0.02, "s"),
            new("fastestSplit_1000", false, 2, 0.01, "s"),
            new("fastestSplit_1609", false, 2, 0.01, "s"),
            new("fastestSplit_5000", false, 3, 0.01, "s"),
            new("fastestSplit_10000", false, 5, 0.01, "s"),
        ],
        [DataStream.Sleep] =
        [
            new("sleepTimeSeconds", true, 60, 0.01, "s"),
            new("deepSleepSeconds", false, 60, 0.02, "s"),
            new("lightSleepSeconds", false, 60, 0.02, "s"),
            new("remSleepSeconds", false, 60, 0.02, "s"),
            new("awakeSleepSeconds", false, 60, 0.05, "s"),
            new("unmeasurableSleepSeconds", false, 60, 0.05, "s"),
            new("sleepStartTimestampGMT", false, 120_000, 0, "time"),
            new("sleepEndTimestampGMT", false, 120_000, 0, "time"),
            new("sleepStartTimestampLocal", false, 120_000, 0, "time"),
            new("sleepEndTimestampLocal", false, 120_000, 0, "time"),
            new("sleepScores.overall.value", false, 1, 0),
            new("averageRespirationValue", false, 0.5, 0.03, "brpm"),
            new("lowestRespirationValue", false, 0.5, 0.03, "brpm"),
            new("highestRespirationValue", false, 0.5, 0.03, "brpm"),
            new("avgSleepStress", false, 1, 0.03),
            new("avgHeartRate", false, 1, 0.02, "bpm"),
            new("awakeCount", false, 0, 0),
        ],
        [DataStream.Hrv] =
        [
            new("lastNightAvg", true, 2, 0.02, "ms"),
            new("weeklyAvg", false, 2, 0.02, "ms"),
            new("lastNight5MinHigh", false, 3, 0.03, "ms"),
            new("baseline.balancedLow", false, 2, 0.03, "ms"),
            new("baseline.balancedUpper", false, 2, 0.03, "ms"),
        ],
        [DataStream.BodyBattery] =
        [
            new("highest", true, 2, 0),
            new("lowest", false, 2, 0),
            new("charged", false, 2, 0),
            new("drained", false, 2, 0),
        ],
        [DataStream.DailySummary] =
        [
            new("movement.steps.value", true, 10, 0.01),
            new("movement.steps.goal", false, 0, 0),
            new("movement.steps.distanceInMeters", false, 20, 0.02, "m"),
            new("movement.floorsAscended.value", false, 1, 0.05),
            new("calories.burnedTotal", false, 10, 0.02, "kcal"),
            new("calories.burnedActive", false, 10, 0.03, "kcal"),
            new("calories.burnedResting", false, 10, 0.02, "kcal"),
            new("heartRate.restingValue", false, 1, 0),
            new("heartRate.minValue", false, 1, 0),
            new("heartRate.maxValue", false, 1, 0),
            new("intensityMinutes.moderate", false, 1, 0),
            new("intensityMinutes.vigorous", false, 1, 0),
            new("intensityMinutes.goal", false, 0, 0),
            new("stress.avgLevel", false, 1, 0.02),
            new("stress.maxLevel", false, 1, 0.02),
            new("stress.totalDurationInMillis", false, 120_000, 0.02, "ms"),
            new("stress.restDurationInMillis", false, 120_000, 0.03, "ms"),
            new("stress.lowStressDurationInMillis", false, 120_000, 0.03, "ms"),
            new("stress.mediumStressDurationInMillis", false, 120_000, 0.03, "ms"),
            new("stress.highStressDurationInMillis", false, 120_000, 0.03, "ms"),
            new("bodyBattery.maxValue", false, 2, 0),
            new("bodyBattery.minValue", false, 2, 0),
            new("bodyBattery.chargedValue", false, 2, 0),
            new("bodyBattery.drainedValue", false, 2, 0),
            new("respiration.avgValue", false, 0.5, 0.03, "brpm"),
            new("respiration.maxValue", false, 0.5, 0.03, "brpm"),
            new("respiration.minValue", false, 0.5, 0.03, "brpm"),
        ],
        [DataStream.Weight] =
        [
            new("latestWeight.weight", true, 100, 0.005, "g"),
            new("latestWeight.bmi", false, 0.2, 0.01),
            new("latestWeight.bodyFat", false, 0.3, 0.02, "%"),
            new("latestWeight.bodyWater", false, 0.3, 0.02, "%"),
            new("latestWeight.muscleMass", false, 200, 0.02, "g"),
            new("latestWeight.boneMass", false, 100, 0.02, "g"),
        ],
        [DataStream.Extra] = [],
    };

    public static FieldSpec? Spec(DataStream s, string apiPath) =>
        Specs.TryGetValue(s, out var list) ? list.FirstOrDefault(f => f.ApiPath == apiPath) : null;

    // ------------------------------------------------------------------ helpers

    private static JsonObject Envelope(JsonObject original)
    {
        return new JsonObject { ["_source"] = SourceTag, ["_export"] = original.DeepClone() };
    }

    private static double? Scaled(double? v, double scale) => v is double d ? d * scale : null;

    private string Clock(DateTime utc, bool local) =>
        Json.Clock(local ? TimeZoneInfo.ConvertTimeFromUtc(utc, Zone) : utc);

    // ------------------------------------------------------------------ activities

    public NormalizedItem? Activity(JsonObject e)
    {
        var id = Json.Num(e, "activityId");
        if (id is not double idD || idD <= 0 || idD != Math.Floor(idD) || idD > 9_007_199_254_740_991) return null;
        var activityId = (long)idD;

        // Start time: "startTimeGmt" / "beginTimestamp" are epoch milliseconds in UTC;
        // "startTimeLocal" is epoch milliseconds of the local wall clock.
        var startUtc = Json.Time(e, "startTimeGmt", "startTimeGMT", "beginTimestamp");
        if (startUtc is not DateTime start) return null;
        var startLocal = Json.Num(e, "startTimeLocal") is double lms && lms > 1e11
            ? DateTime.UnixEpoch.AddMilliseconds(lms)
            : TimeZoneInfo.ConvertTimeFromUtc(start, Zone);

        var raw = Envelope(e);
        raw["activityId"] = activityId;
        Json.Set(raw, "activityName", Json.Str(e, "name", "activityName"));
        var type = Json.Str(e, "activityType", "activityType.typeKey");
        if (type is not null) raw["activityType"] = new JsonObject { ["typeKey"] = type };
        var sport = Json.Str(e, "sportType");
        if (sport is not null) raw["sportType"] = sport;
        raw["startTimeGMT"] = Json.Clock(start);
        raw["startTimeLocal"] = Json.Clock(startLocal);
        Json.SetNum(raw, "beginTimestamp", Json.ToEpochMs(start));

        // Durations: milliseconds -> seconds. Distances and elevations: centimetres -> metres.
        var duration = Scaled(Json.Num(e, "duration"), 0.001);
        var moving = Scaled(Json.Num(e, "movingDuration"), 0.001);
        var distance = Scaled(Json.Num(e, "distance"), 0.01);
        Json.SetNum(raw, "duration", duration, 3);
        Json.SetNum(raw, "movingDuration", moving, 3);
        Json.SetNum(raw, "elapsedDuration", Scaled(Json.Num(e, "elapsedDuration"), 0.001), 3);
        Json.SetNum(raw, "distance", distance, 2);
        Json.SetNum(raw, "elevationGain", Scaled(Json.Num(e, "elevationGain"), 0.01), 2);
        Json.SetNum(raw, "elevationLoss", Scaled(Json.Num(e, "elevationLoss"), 0.01), 2);
        Json.SetNum(raw, "minElevation", Scaled(Json.Num(e, "minElevation"), 0.01), 2);
        Json.SetNum(raw, "maxElevation", Scaled(Json.Num(e, "maxElevation"), 0.01), 2);

        // Speeds: the export's speed unit is undocumented, so the average comes from distance
        // over time, and the other speeds use the power of ten that turns the export's average into it.
        var time = moving ?? duration;
        double? avgSpeed = distance is > 0 && time is > 0 ? distance / time : null;
        Json.SetNum(raw, "averageSpeed", avgSpeed, 4);
        if (avgSpeed is double avg && Json.Num(e, "avgSpeed", "averageSpeed") is double exportAvg && exportAvg > 0)
        {
            var exponent = Math.Round(Math.Log10(avg / exportAvg));
            var factor = Math.Pow(10, exponent);
            if (Math.Abs(exportAvg * factor / avg - 1) < 0.05)
            {
                Json.SetNum(raw, "maxSpeed", Scaled(Json.Num(e, "maxSpeed"), factor), 4);
                Json.SetNum(raw, "avgGradeAdjustedSpeed", Scaled(Json.Num(e, "avgGradeAdjustedSpeed"), factor), 4);
            }
        }

        Json.SetNum(raw, "averageHR", Json.Num(e, "avgHr", "averageHR"), 0);
        Json.SetNum(raw, "maxHR", Json.Num(e, "maxHr", "maxHR"), 0);
        // Calories in the export look like kilojoules; the API gives kilocalories.
        Json.SetNum(raw, "calories", Scaled(Json.Num(e, "calories"), 1 / 4.184), 1);
        Json.SetNum(raw, "bmrCalories", Scaled(Json.Num(e, "bmrCalories"), 1 / 4.184), 1);
        Json.SetNum(raw, "steps", Json.Num(e, "steps"));
        foreach (var f in new[]
                 {
                     "aerobicTrainingEffect", "anaerobicTrainingEffect", "vO2MaxValue", "avgPower", "maxPower", "normPower",
                     "moderateIntensityMinutes", "vigorousIntensityMinutes", "differenceBodyBattery", "minTemperature",
                     "maxTemperature", "avgGroundContactTime", "avgVerticalOscillation", "avgVerticalRatio", "avgStrideLength",
                 })
        {
            Json.SetNum(raw, f, Json.Num(e, f), 2);
        }
        Json.Set(raw, "trainingEffectLabel", Json.Str(e, "trainingEffectLabel"));
        for (var z = 1; z <= 5; z++)
            Json.SetNum(raw, $"hrTimeInZone_{z}", Scaled(Json.Num(e, $"hrTimeInZone_{z}"), 0.001), 1);
        foreach (var d in new[] { 1000, 1609, 5000, 10000 })
            Json.SetNum(raw, $"fastestSplit_{d}", Scaled(Json.Num(e, $"fastestSplit_{d}"), 0.001), 2);

        var date = Json.Clock(startLocal)[..10];
        return new NormalizedItem(DataStream.Activities, activityId.ToString(CultureInfo.InvariantCulture), date, raw);
    }

    // ------------------------------------------------------------------ sleep

    public NormalizedItem? Sleep(JsonObject e)
    {
        var date = Json.Date(e, Zone, "calendarDate");
        if (date is null) return null;
        var deep = Json.Num(e, "deepSleepSeconds");
        var light = Json.Num(e, "lightSleepSeconds");
        var rem = Json.Num(e, "remSleepSeconds");
        var total = Json.Num(e, "sleepTimeSeconds") ??
                    (deep is null && light is null && rem is null ? null : (deep ?? 0) + (light ?? 0) + (rem ?? 0));
        if (total is null) return null; // placeholder or off-wrist night

        var raw = Envelope(e);
        raw["calendarDate"] = date;
        Json.SetNum(raw, "sleepTimeSeconds", total);
        Json.SetNum(raw, "deepSleepSeconds", deep);
        Json.SetNum(raw, "lightSleepSeconds", light);
        Json.SetNum(raw, "remSleepSeconds", rem);
        Json.SetNum(raw, "awakeSleepSeconds", Json.Num(e, "awakeSleepSeconds"));
        Json.SetNum(raw, "unmeasurableSleepSeconds", Json.Num(e, "unmeasurableSeconds", "unmeasurableSleepSeconds"));

        // Sleep times are text such as "2018-02-25T21:43:00.0" in GMT; the API uses epoch milliseconds,
        // plus "local" milliseconds of the wall clock.
        if (Json.Time(e, "sleepStartTimestampGMT") is DateTime s)
        {
            Json.SetNum(raw, "sleepStartTimestampGMT", Json.ToEpochMs(s));
            Json.SetNum(raw, "sleepStartTimestampLocal", Json.ToLocalEpochMs(s, Zone));
        }
        if (Json.Time(e, "sleepEndTimestampGMT") is DateTime en)
        {
            Json.SetNum(raw, "sleepEndTimestampGMT", Json.ToEpochMs(en));
            Json.SetNum(raw, "sleepEndTimestampLocal", Json.ToLocalEpochMs(en, Zone));
        }
        Json.SetNum(raw, "sleepScores.overall.value", Json.Num(e, "sleepScores.overallScore", "sleepScores.overall.value"));
        Json.Set(raw, "sleepScores.overall.qualifierKey", Json.Str(e, "sleepScores.qualifierKey", "sleepScores.overall.qualifierKey"));
        Json.SetNum(raw, "averageRespirationValue", Json.Num(e, "averageRespiration", "averageRespirationValue"), 1);
        Json.SetNum(raw, "lowestRespirationValue", Json.Num(e, "lowestRespiration", "lowestRespirationValue"), 1);
        Json.SetNum(raw, "highestRespirationValue", Json.Num(e, "highestRespiration", "highestRespirationValue"), 1);
        Json.SetNum(raw, "avgSleepStress", Json.Num(e, "avgSleepStress"), 1);
        Json.SetNum(raw, "avgHeartRate", Json.Num(e, "avgHeartRate", "averageHeartRate", "spo2SleepSummary.averageHR"), 1);
        Json.SetNum(raw, "awakeCount", Json.Num(e, "awakeCount"));
        return new NormalizedItem(DataStream.Sleep, date, date, raw);
    }

    // ------------------------------------------------------------------ HRV

    /// <summary>
    /// Nightly HRV from healthStatusData (a metrics list with type "HRV"), with the 7-day average
    /// taken from Training Readiness when present.
    /// </summary>
    public IEnumerable<NormalizedItem> Hrv(IEnumerable<JsonObject> healthStatus, IEnumerable<JsonObject> readiness)
    {
        var weekly = new Dictionary<string, double>();
        foreach (var r in readiness)
        {
            var d = Json.Date(r, Zone, "calendarDate", "timestampLocal", "timestamp");
            if (d is not null && Json.Num(r, "hrvWeeklyAverage") is double w) weekly[d] = w;
        }

        var seen = new HashSet<string>();
        foreach (var h in healthStatus)
        {
            var d = Json.Date(h, Zone, "calendarDate", "date");
            if (d is null) continue;
            var metric = HrvMetric(h);
            var last = Json.Num(metric, "value", "lastNightAvg") ?? Json.Num(h, "lastNightAvg", "hrvValue");
            if (last is null) continue;
            var raw = Envelope(h);
            raw["calendarDate"] = d;
            Json.SetNum(raw, "lastNightAvg", last, 1);
            Json.SetNum(raw, "weeklyAvg", weekly.TryGetValue(d, out var wa) ? wa : Json.Num(h, "weeklyAvg"), 1);
            Json.SetNum(raw, "lastNight5MinHigh", Json.Num(metric, "lastNight5MinHigh") ?? Json.Num(h, "lastNight5MinHigh"), 1);
            Json.SetNum(raw, "baseline.balancedLow", Json.Num(metric, "baselineLowerLimit", "baseline.balancedLow"), 1);
            Json.SetNum(raw, "baseline.balancedUpper", Json.Num(metric, "baselineUpperLimit", "baseline.balancedUpper"), 1);
            Json.Set(raw, "status", Json.Str(metric, "status") ?? Json.Str(h, "status"));
            seen.Add(d);
            yield return new NormalizedItem(DataStream.Hrv, d, d, raw);
        }

        // Days with only a Training Readiness record still carry the 7-day average.
        foreach (var r in readiness)
        {
            var d = Json.Date(r, Zone, "calendarDate", "timestampLocal", "timestamp");
            if (d is null || seen.Contains(d) || Json.Num(r, "hrvWeeklyAverage") is not double w) continue;
            seen.Add(d);
            var raw = Envelope(r);
            raw["calendarDate"] = d;
            Json.SetNum(raw, "weeklyAvg", w, 1);
            yield return new NormalizedItem(DataStream.Hrv, d, d, raw);
        }
    }

    private static JsonObject? HrvMetric(JsonObject h)
    {
        foreach (var listName in new[] { "metrics", "healthStatusMetrics", "metricsList" })
        {
            if (h[listName] is not JsonArray arr) continue;
            foreach (var m in arr.OfType<JsonObject>())
            {
                var t = Json.Str(m, "type", "metricType", "name");
                if (string.Equals(t, "HRV", StringComparison.OrdinalIgnoreCase)) return m;
            }
        }
        return h["hrv"] as JsonObject;
    }

    // ------------------------------------------------------------------ daily summary + Body Battery

    /// <summary>A UDSFile day gives the "daily_summary" payload and the Body Battery day.</summary>
    public IEnumerable<NormalizedItem> Daily(JsonObject e)
    {
        var date = Json.Date(e, Zone, "calendarDate");
        if (date is null) yield break;
        if (Json.Num(e, "totalSteps", "totalKilocalories", "restingHeartRate") is null &&
            BodyBattery(e) is { highest: null, charged: null }) yield break;

        var raw = Envelope(e);
        raw["calendarDate"] = date;
        Json.SetNum(raw, "movement.steps.value", Json.Num(e, "totalSteps"));
        Json.SetNum(raw, "movement.steps.goal", Json.Num(e, "dailyStepGoal", "stepGoal"));
        Json.SetNum(raw, "movement.steps.distanceInMeters", Json.Num(e, "totalDistanceMeters"), 1);
        Json.SetNum(raw, "movement.floorsAscended.value", Json.Num(e, "floorsAscended"), 1);
        Json.SetNum(raw, "calories.burnedTotal", Json.Num(e, "totalKilocalories"), 0);
        Json.SetNum(raw, "calories.burnedActive", Json.Num(e, "activeKilocalories"), 0);
        Json.SetNum(raw, "calories.burnedResting", Json.Num(e, "bmrKilocalories"), 0);
        Json.SetNum(raw, "heartRate.restingValue", Json.Num(e, "restingHeartRate", "currentDayRestingHeartRate"));
        Json.SetNum(raw, "heartRate.minValue", Json.Num(e, "minHeartRate"));
        Json.SetNum(raw, "heartRate.maxValue", Json.Num(e, "maxHeartRate"));
        Json.SetNum(raw, "intensityMinutes.moderate", Json.Num(e, "moderateIntensityMinutes"));
        Json.SetNum(raw, "intensityMinutes.vigorous", Json.Num(e, "vigorousIntensityMinutes"));
        Json.SetNum(raw, "intensityMinutes.goal", Json.Num(e, "userIntensityMinutesGoal", "intensityMinutesGoal"));

        // Stress: the export lists aggregates (TOTAL, AWAKE, ASLEEP) with durations in seconds.
        var total = StressAggregate(e, "TOTAL");
        Json.SetNum(raw, "stress.avgLevel", Json.Num(total, "averageStressLevel") ?? Json.Num(e, "averageStressLevel"));
        Json.SetNum(raw, "stress.maxLevel", Json.Num(total, "maxStressLevel") ?? Json.Num(e, "maxStressLevel"));
        Json.SetNum(raw, "stress.totalDurationInMillis", Scaled(Json.Num(total, "totalDuration"), 1000));
        Json.SetNum(raw, "stress.restDurationInMillis", Scaled(Json.Num(total, "restDuration"), 1000));
        Json.SetNum(raw, "stress.lowStressDurationInMillis", Scaled(Json.Num(total, "lowDuration"), 1000));
        Json.SetNum(raw, "stress.mediumStressDurationInMillis", Scaled(Json.Num(total, "mediumDuration"), 1000));
        Json.SetNum(raw, "stress.highStressDurationInMillis", Scaled(Json.Num(total, "highDuration"), 1000));

        var bb = BodyBattery(e);
        Json.SetNum(raw, "bodyBattery.maxValue", bb.highest);
        Json.SetNum(raw, "bodyBattery.minValue", bb.lowest);
        Json.SetNum(raw, "bodyBattery.chargedValue", bb.charged);
        Json.SetNum(raw, "bodyBattery.drainedValue", bb.drained);

        Json.SetNum(raw, "respiration.avgValue", Json.Num(e, "respiration.avgWakingRespirationValue", "respiration.avgValue"), 1);
        Json.SetNum(raw, "respiration.maxValue", Json.Num(e, "respiration.highestRespirationValue", "respiration.maxValue"), 1);
        Json.SetNum(raw, "respiration.minValue", Json.Num(e, "respiration.lowestRespirationValue", "respiration.minValue"), 1);

        yield return new NormalizedItem(DataStream.DailySummary, date, date, raw, "daily_summary");

        if (bb.highest is not null || bb.charged is not null)
        {
            var b = Envelope(new JsonObject { ["bodyBattery"] = e["bodyBattery"]?.DeepClone() });
            b["date"] = date;
            Json.SetNum(b, "charged", bb.charged);
            Json.SetNum(b, "drained", bb.drained);
            Json.SetNum(b, "highest", bb.highest);
            Json.SetNum(b, "lowest", bb.lowest);
            yield return new NormalizedItem(DataStream.BodyBattery, date, date, b);
        }
    }

    private static JsonObject? StressAggregate(JsonObject e, string type)
    {
        if (Json.At(e, "allDayStress.aggregatorList") is not JsonArray arr) return Json.At(e, "allDayStress") as JsonObject;
        return arr.OfType<JsonObject>().FirstOrDefault(a =>
            string.Equals(Json.Str(a, "type"), type, StringComparison.OrdinalIgnoreCase));
    }

    private static (double? highest, double? lowest, double? charged, double? drained) BodyBattery(JsonObject e)
    {
        double? hi = null, lo = null;
        if (Json.At(e, "bodyBattery.bodyBatteryStatList") is JsonArray stats)
        {
            foreach (var s in stats.OfType<JsonObject>())
            {
                var t = Json.Str(s, "bodyBatteryStatType");
                var v = Json.Num(s, "statsValue", "value");
                if (string.Equals(t, "HIGHEST", StringComparison.OrdinalIgnoreCase)) hi = v;
                else if (string.Equals(t, "LOWEST", StringComparison.OrdinalIgnoreCase)) lo = v;
            }
        }
        hi ??= Json.Num(e, "bodyBattery.maxValue", "bodyBatteryHighestValue", "bodyBatteryChargedValueAndDrainedValue.HIGHEST");
        lo ??= Json.Num(e, "bodyBattery.minValue", "bodyBatteryLowestValue", "bodyBatteryChargedValueAndDrainedValue.LOWEST");
        var charged = Json.Num(e, "bodyBattery.chargedValue", "bodyBatteryChargedValue", "bodyBatteryChargedValueAndDrainedValue.chargedValue");
        var drained = Json.Num(e, "bodyBattery.drainedValue", "bodyBatteryDrainedValue", "bodyBatteryChargedValueAndDrainedValue.drainedValue");
        return (hi, lo, charged, drained);
    }

    // ------------------------------------------------------------------ weight

    /// <summary>Weigh-ins grouped per day into the API's weight payload (grams, newest last).</summary>
    public IEnumerable<NormalizedItem> Weight(IEnumerable<JsonObject> items)
    {
        var byDay = new SortedDictionary<string, List<(DateTime? at, JsonObject metric, JsonObject original)>>(StringComparer.Ordinal);
        foreach (var e in items)
        {
            var date = Json.Date(e, Zone, "calendarDate", "metaData.calendarDate", "sampleDate", "metaData.sampleDate",
                "timestampGMT", "timestamp");
            var w = Json.Num(e, "weight", "weightInGrams");
            if (date is null || w is not double weight || weight <= 0) continue;
            // A human weight below 500 is in kilograms; the API uses grams.
            if (weight < 500) weight *= 1000;
            var metric = new JsonObject { ["calendarDate"] = date };
            Json.SetNum(metric, "weight", weight, 0);
            Json.SetNum(metric, "bmi", Json.Num(e, "bmi"), 1);
            Json.SetNum(metric, "bodyFat", Json.Num(e, "bodyFat", "percentFat"), 1);
            Json.SetNum(metric, "bodyWater", Json.Num(e, "bodyWater", "percentHydration"), 1);
            Json.SetNum(metric, "muscleMass", Grams(Json.Num(e, "muscleMass", "muscleMassInGrams")), 0);
            Json.SetNum(metric, "boneMass", Grams(Json.Num(e, "boneMass", "boneMassInGrams")), 0);
            var at = Json.Time(e, "timestampGMT", "timestamp", "metaData.timestamp");
            if (at is DateTime t) Json.SetNum(metric, "timestampGMT", Json.ToEpochMs(t));
            if (!byDay.TryGetValue(date, out var list)) byDay[date] = list = [];
            list.Add((at, metric, e));
        }

        foreach (var (date, list) in byDay)
        {
            var ordered = list.OrderBy(x => x.at ?? DateTime.MinValue).ToList();
            var raw = new JsonObject
            {
                ["_source"] = SourceTag,
                ["_export"] = new JsonArray(ordered.Select(x => (JsonNode)x.original.DeepClone()).ToArray()),
                ["summaryDate"] = date,
                ["numOfWeightEntries"] = ordered.Count,
                ["allWeightMetrics"] = new JsonArray(ordered.Select(x => (JsonNode)x.metric.DeepClone()).ToArray()),
                ["latestWeight"] = ordered[^1].metric.DeepClone(),
            };
            yield return new NormalizedItem(DataStream.Weight, date, date, raw, "weight");
        }
    }

    private static double? Grams(double? v) => v is double d && d > 0 && d < 500 ? d * 1000 : v;

    // ------------------------------------------------------------------ export-only extras

    /// <summary>Export-only records, kept raw, one per day (the last record of a day wins).</summary>
    public IEnumerable<NormalizedItem> Extras(IEnumerable<JsonObject> items, string payloadSource)
    {
        var byDay = new SortedDictionary<string, (DateTime? at, JsonObject item)>(StringComparer.Ordinal);
        foreach (var e in items)
        {
            var date = Json.Date(e, Zone, "calendarDate", "timestampLocal", "timestamp", "date");
            if (date is null) continue;
            var at = Json.Time(e, "timestamp", "timestampLocal", "updateTimestamp");
            if (!byDay.TryGetValue(date, out var cur) || (at ?? DateTime.MinValue) >= (cur.at ?? DateTime.MinValue))
                byDay[date] = (at, e);
        }
        foreach (var (date, (_, item)) in byDay)
        {
            var raw = (JsonObject)item.DeepClone();
            raw["_source"] = SourceTag;
            yield return new NormalizedItem(DataStream.Extra, date, date, raw, payloadSource);
        }
    }
}
