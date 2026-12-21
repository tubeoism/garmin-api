using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace GarminApi.Core.Export;

/// <summary>Small, forgiving readers for Garmin JSON, which varies by device, firmware and year.</summary>
public static class Json
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = false,
        // Vietnamese names stay readable and requests smaller; the body is JSON sent over HTTPS, never HTML.
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    /// <summary>Read a dotted path such as "sleepScores.overallScore".</summary>
    public static JsonNode? At(JsonNode? node, string path)
    {
        var cur = node;
        foreach (var part in path.Split('.'))
        {
            if (cur is not JsonObject o || !o.TryGetPropertyValue(part, out cur)) return null;
        }
        return cur;
    }

    /// <summary>First finite number found at any of the paths (numbers given as strings count too).</summary>
    public static double? Num(JsonNode? node, params string[] paths)
    {
        foreach (var p in paths)
        {
            if (At(node, p) is JsonValue v && NumOf(v) is double d) return d;
        }
        return null;
    }

    /// <summary>
    /// A number from a JSON value, whether it was parsed from text or built in code (int, long, double),
    /// or written as a numeric string.
    /// </summary>
    public static double? NumOf(JsonValue v)
    {
        switch (v.GetValueKind())
        {
            case JsonValueKind.Number:
                if (double.TryParse(v.ToJsonString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) && double.IsFinite(d))
                    return d;
                break;
            case JsonValueKind.String:
                if (double.TryParse(v.GetValue<string>(), NumberStyles.Float, CultureInfo.InvariantCulture, out var ds) && double.IsFinite(ds))
                    return ds;
                break;
        }
        return null;
    }

    public static string? Str(JsonNode? node, params string[] paths)
    {
        foreach (var p in paths)
        {
            if (At(node, p) is JsonValue v && v.TryGetValue<string>(out var s) && !string.IsNullOrEmpty(s)) return s;
        }
        return null;
    }

    /// <summary>Set a dotted path, creating objects on the way. A null value is not written.</summary>
    public static void Set(JsonObject target, string path, JsonNode? value)
    {
        if (value is null) return;
        var parts = path.Split('.');
        var cur = target;
        for (var i = 0; i < parts.Length - 1; i++)
        {
            if (cur[parts[i]] is not JsonObject next)
            {
                next = new JsonObject();
                cur[parts[i]] = next;
            }
            cur = next;
        }
        cur[parts[^1]] = value;
    }

    public static void SetNum(JsonObject target, string path, double? value, int? digits = null)
    {
        if (value is not double d || !double.IsFinite(d)) return;
        if (digits is int n) d = Math.Round(d, n);
        // Whole numbers are written as integers, as Garmin does.
        JsonNode node = d == Math.Floor(d) && Math.Abs(d) < 9e15 ? JsonValue.Create((long)d) : JsonValue.Create(d);
        Set(target, path, node);
    }

    /// <summary>Remove a dotted path, and parent objects left empty.</summary>
    public static void Remove(JsonObject target, string path)
    {
        var parts = path.Split('.');
        var chain = new List<JsonObject> { target };
        var cur = target;
        for (var i = 0; i < parts.Length - 1; i++)
        {
            if (cur[parts[i]] is not JsonObject next) return;
            chain.Add(next);
            cur = next;
        }
        cur.Remove(parts[^1]);
        for (var i = chain.Count - 1; i > 0; i--)
        {
            if (chain[i].Count > 0) break;
            chain[i - 1].Remove(parts[i - 1]);
        }
    }

    /// <summary>
    /// Garmin writes dates and times in several ways: "2024-03-01", "2018-02-25T21:43:00.0",
    /// "2024-03-01 06:12:00", or epoch milliseconds. Returns UTC when the value is a GMT time.
    /// </summary>
    public static DateTime? Time(JsonNode? node, params string[] paths)
    {
        foreach (var p in paths)
        {
            var v = At(node, p);
            if (v is not JsonValue jv) continue;
            if (jv.TryGetValue<string>(out var s))
            {
                if (DateTime.TryParse(s, CultureInfo.InvariantCulture,
                        DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var t))
                    return DateTime.SpecifyKind(t, DateTimeKind.Utc);
                continue;
            }
            var n = NumOf(jv);
            if (n is double ms && ms > 1e11 && ms < 1e14)
                return DateTime.UnixEpoch.AddMilliseconds(ms);
        }
        return null;
    }

    /// <summary>A YYYY-MM-DD date from a date string, a date-time string, or epoch milliseconds (in the given zone).</summary>
    public static string? Date(JsonNode? node, TimeZoneInfo zone, params string[] paths)
    {
        foreach (var p in paths)
        {
            var v = At(node, p);
            if (v is not JsonValue jv) continue;
            if (jv.TryGetValue<string>(out var s))
            {
                if (s.Length >= 10 && DateOnly.TryParseExact(s[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture,
                        DateTimeStyles.None, out var d))
                    return d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                continue;
            }
            var n = NumOf(jv);
            if (n is double ms && ms > 1e11 && ms < 1e14)
                return TimeZoneInfo.ConvertTimeFromUtc(DateTime.UnixEpoch.AddMilliseconds(ms), zone)
                    .ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }
        return null;
    }

    public static long ToEpochMs(DateTime utc) => (long)(utc - DateTime.UnixEpoch).TotalMilliseconds;

    /// <summary>
    /// Garmin's "local" epoch values are local wall-clock time written as if it were UTC.
    /// </summary>
    public static long ToLocalEpochMs(DateTime utc, TimeZoneInfo zone)
    {
        var local = TimeZoneInfo.ConvertTimeFromUtc(utc, zone);
        return ToEpochMs(DateTime.SpecifyKind(local, DateTimeKind.Utc));
    }

    public static string Clock(DateTime t) => t.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);

    /// <summary>
    /// The items of an export file. Files are JSON arrays of items; some wrap the list
    /// one level down, e.g. [{"summarizedActivitiesExport": [...]}]. Placeholders such as
    /// {"retro": false} pass through and are dropped later for lack of a date or id.
    /// </summary>
    public static IEnumerable<JsonObject> Items(JsonNode? root)
    {
        switch (root)
        {
            case JsonArray arr:
                foreach (var el in arr)
                {
                    if (el is not JsonObject o) continue;
                    if (Wrapped(o) is JsonArray inner)
                    {
                        foreach (var x in inner.OfType<JsonObject>()) yield return x;
                    }
                    else
                    {
                        yield return o;
                    }
                }
                break;
            case JsonObject obj:
                if (Wrapped(obj) is JsonArray list)
                {
                    foreach (var x in list.OfType<JsonObject>()) yield return x;
                }
                else
                {
                    yield return obj;
                }
                break;
        }
    }

    /// <summary>An object whose only array property holds the items, and which has no data of its own.</summary>
    private static JsonArray? Wrapped(JsonObject o)
    {
        JsonArray? found = null;
        foreach (var (_, v) in o)
        {
            if (v is JsonArray a && a.Count > 0 && a.All(x => x is JsonObject))
            {
                if (found is not null) return null;
                found = a;
            }
            else if (v is JsonValue)
            {
                return null;
            }
        }
        return found;
    }
}
