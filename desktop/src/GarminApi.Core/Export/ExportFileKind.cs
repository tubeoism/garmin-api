namespace GarminApi.Core.Export;

/// <summary>The kinds of JSON file in a Garmin export that the client reads. Everything else is skipped.</summary>
public enum ExportFileKind
{
    Unknown,
    /// <summary>DI-Connect-Fitness/*summarizedActivities*.json: one summary per activity.</summary>
    Activities,
    /// <summary>DI-Connect-Wellness/*_sleepData.json: one item per night.</summary>
    Sleep,
    /// <summary>DI-Connect-Aggregator/UDSFile_*.json: one daily summary per day (steps, heart rate, stress, Body Battery).</summary>
    DailySummary,
    /// <summary>DI-Connect-Wellness/*healthStatusData*.json: nightly HRV and other health-status metrics.</summary>
    HealthStatus,
    /// <summary>DI-Connect-Metrics/TrainingReadiness*.json: Training Readiness, including the 7-day HRV average.</summary>
    TrainingReadiness,
    /// <summary>DI-Connect-Wellness/*userBioMetrics*.json: weigh-ins and body composition.</summary>
    BioMetrics,
    /// <summary>DI-Connect-Metrics/RunRacePredictions*.json.</summary>
    RacePredictions,
    /// <summary>DI-Connect-Metrics/TrainingHistory*.json (training status).</summary>
    TrainingHistory,
    /// <summary>DI-Connect-Metrics/*MaxMet* or *Vo2Max*.json.</summary>
    Vo2Max,
}

public static class ExportFileClassifier
{
    /// <summary>Decide what a file holds from its name. Only .json files are considered.</summary>
    public static ExportFileKind Classify(string path)
    {
        var name = Path.GetFileName(path);
        if (!name.EndsWith(".json", StringComparison.OrdinalIgnoreCase)) return ExportFileKind.Unknown;
        bool Has(string token) => name.Contains(token, StringComparison.OrdinalIgnoreCase);

        if (Has("summarizedActivities")) return ExportFileKind.Activities;
        if (Has("sleepData")) return ExportFileKind.Sleep;
        if (name.StartsWith("UDSFile", StringComparison.OrdinalIgnoreCase)) return ExportFileKind.DailySummary;
        if (Has("healthStatusData")) return ExportFileKind.HealthStatus;
        if (Has("TrainingReadiness")) return ExportFileKind.TrainingReadiness;
        if (Has("userBioMetrics")) return ExportFileKind.BioMetrics;
        if (Has("RunRacePredictions")) return ExportFileKind.RacePredictions;
        if (Has("TrainingHistory")) return ExportFileKind.TrainingHistory;
        if (Has("MaxMet") || Has("Vo2Max")) return ExportFileKind.Vo2Max;
        return ExportFileKind.Unknown;
    }
}
