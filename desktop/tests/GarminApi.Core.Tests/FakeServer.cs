using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using GarminApi.Core.Api;
using GarminApi.Core.Export;

namespace GarminApi.Core.Tests;

/// <summary>
/// An in-memory stand-in for the garmin-api Worker, following the rules of src/http/import.ts:
/// fill never overwrites, overwrite replaces by key, purge needs the exact phrase.
/// </summary>
internal sealed class FakeServer : HttpMessageHandler
{
    public const string Token = "test-token";

    public sealed record Row(string Key, string? Date, JsonObject Raw, JsonObject Columns);

    // table -> key -> row. Payload tables are "payloads:<source>".
    public readonly Dictionary<string, SortedDictionary<string, Row>> Tables = new();
    public readonly List<(string Method, string Path)> Calls = [];
    public readonly List<JsonObject> ImportBodies = [];
    /// <summary>Status codes to return for the next import calls, before behaving normally.</summary>
    public readonly Queue<HttpStatusCode> ImportFailures = new();
    public int MaxImportItems { get; set; } = 500;

    public GarminApiClient Client() =>
        new(new HttpClient(this), new Uri("https://garmin-api.example.workers.dev/"), () => Token);

    public SortedDictionary<string, Row> Table(string name)
    {
        if (!Tables.TryGetValue(name, out var t)) Tables[name] = t = new SortedDictionary<string, Row>(StringComparer.Ordinal);
        return t;
    }

    public void Seed(string table, string key, string? date, JsonObject raw, JsonObject? columns = null) =>
        Table(table)[key] = new Row(key, date, raw, columns ?? new JsonObject());

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var path = request.RequestUri!.AbsolutePath.TrimEnd('/');
        Calls.Add((request.Method.Method, path));
        if (path == "/health") return Ok(new JsonObject { ["ok"] = true });
        if (request.Headers.Authorization?.Parameter != Token) return Error(HttpStatusCode.Unauthorized, "unauthorized");
        var q = System.Web.HttpUtility.ParseQueryString(request.RequestUri.Query);
        var body = request.Content is null ? null : JsonNode.Parse(await request.Content.ReadAsStringAsync(ct)) as JsonObject;

        switch (path)
        {
            case "/v1/activities":
            case "/v1/sleep":
            case "/v1/hrv":
            case "/v1/body-battery":
                return Rows(path[4..], q["from"], q["to"], int.Parse(q["limit"] ?? "100"), q["include"] == "raw");
            case "/v1/payloads":
                return Payloads(q["source"]!, q["from"], q["to"], int.Parse(q["limit"] ?? "100"));
            case "/v1/import":
                ImportBodies.Add((JsonObject)body!.DeepClone());
                if (ImportFailures.TryDequeue(out var fail)) return Error(fail, "simulated");
                return Import(body!);
            case "/v1/import/purge":
                return Purge(body!);
            case "/v1/coverage":
                return Ok(new JsonObject { ["items"] = new JsonObject() });
            default:
                return Error(HttpStatusCode.NotFound, "not found");
        }
    }

    private static string TableFor(string api) => api switch { "body-battery" => "body_battery", _ => api };

    private HttpResponseMessage Rows(string api, string? from, string? to, int limit, bool raw)
    {
        var items = new JsonArray();
        foreach (var r in Table(TableFor(api)).Values.Where(r => InRange(r.Date, from, to)).OrderByDescending(r => r.Date).Take(limit))
        {
            var o = (JsonObject)r.Columns.DeepClone();
            if (api == "activities") o["activity_id"] ??= long.Parse(r.Key);
            else o["calendar_date"] ??= r.Key;
            if (api == "activities") o["start_time_local"] ??= r.Date + " 06:00:00";
            if (raw) o["raw"] = r.Raw.DeepClone();
            items.Add(o);
        }
        return Ok(new JsonObject { ["items"] = items });
    }

    private HttpResponseMessage Payloads(string source, string? from, string? to, int limit)
    {
        var items = new JsonArray();
        foreach (var r in Table("payloads:" + source).Values.Where(r => InRange(r.Date, from, to)).Take(limit))
            items.Add(new JsonObject { ["key"] = r.Key, ["calendar_date"] = r.Date, ["raw"] = r.Raw.DeepClone(), ["fetched_at"] = "x" });
        return Ok(new JsonObject { ["items"] = items });
    }

    private static bool InRange(string? d, string? from, string? to) =>
        d is not null && (from is null || string.CompareOrdinal(d, from) >= 0) && (to is null || string.CompareOrdinal(d, to) <= 0);

    private HttpResponseMessage Import(JsonObject body)
    {
        var overwrite = body["mode"]?.GetValue<string>() == "overwrite";
        var total = new[] { "activities", "sleep", "hrv", "bodyBattery", "payloads" }.Sum(k => (body[k] as JsonArray)?.Count ?? 0);
        if (total > MaxImportItems) return Error(HttpStatusCode.RequestEntityTooLarge, "too many");
        var report = new JsonObject { ["batchId"] = body["batchId"]?.DeepClone(), ["mode"] = overwrite ? "overwrite" : "fill", ["problems"] = new JsonArray() };

        void Stream(string field, string table, Func<JsonObject, (string? key, string? date)> keyOf)
        {
            var c = new JsonObject { ["received"] = 0, ["inserted"] = 0, ["replaced"] = 0, ["existing"] = 0, ["rejected"] = 0 };
            report[field] = c;
            foreach (var item in (body[field] as JsonArray ?? []).OfType<JsonObject>())
            {
                c["received"] = c["received"]!.GetValue<int>() + 1;
                var raw = item["raw"] as JsonObject;
                var (key, date) = raw is null ? (null, null) : keyOf(raw);
                if (key is null) { Inc(c, "rejected"); continue; }
                var t = Table(table);
                if (t.ContainsKey(key) && !overwrite) { Inc(c, "existing"); continue; }
                Inc(c, t.ContainsKey(key) ? "replaced" : "inserted");
                t[key] = new Row(key, date, (JsonObject)raw!.DeepClone(), new JsonObject());
            }
        }
        Stream("activities", "activities", r =>
        {
            var id = Json.Num(r, "activityId");
            var start = Json.Str(r, "startTimeLocal");
            return (id is double d ? ((long)d).ToString() : null, start?[..10]);
        });
        Stream("sleep", "sleep", r => (Json.Str(r, "calendarDate"), Json.Str(r, "calendarDate")));
        Stream("hrv", "hrv", r => (Json.Str(r, "calendarDate"), Json.Str(r, "calendarDate")));
        Stream("bodyBattery", "body_battery", r => (Json.Str(r, "date"), Json.Str(r, "date")));

        var pc = new JsonObject { ["received"] = 0, ["inserted"] = 0, ["replaced"] = 0, ["existing"] = 0, ["rejected"] = 0 };
        report["payloads"] = pc;
        foreach (var p in (body["payloads"] as JsonArray ?? []).OfType<JsonObject>())
        {
            pc["received"] = pc["received"]!.GetValue<int>() + 1;
            var t = Table("payloads:" + Json.Str(p, "source"));
            var key = Json.Str(p, "key")!;
            if (t.ContainsKey(key) && !overwrite) { Inc(pc, "existing"); continue; }
            Inc(pc, t.ContainsKey(key) ? "replaced" : "inserted");
            t[key] = new Row(key, Json.Str(p, "calendarDate"), (JsonObject)p["raw"]!.DeepClone(), new JsonObject());
        }
        return Ok(report);
    }

    private static void Inc(JsonObject c, string k) => c[k] = c[k]!.GetValue<int>() + 1;

    private HttpResponseMessage Purge(JsonObject body)
    {
        var from = Json.Str(body, "from")!;
        var to = Json.Str(body, "to")!;
        var dry = body["dryRun"]?.GetValue<bool>() == true;
        if (!dry && Json.Str(body, "confirm") != $"XOA {from} {to}") return Error(HttpStatusCode.Conflict, "confirm");
        var rows = new JsonObject();
        foreach (var s in (body["streams"] as JsonArray ?? []).Select(n => n!.GetValue<string>()))
        {
            var table = s.StartsWith("payloads:") ? s : s;
            var t = Table(table);
            var hit = t.Values.Where(r => InRange(r.Date, from, to)).Select(r => r.Key).ToList();
            if (!dry) foreach (var k in hit) t.Remove(k);
            rows[s] = hit.Count;
        }
        return Ok(new JsonObject { ["dryRun"] = dry, ["from"] = from, ["to"] = to, ["rows"] = rows });
    }

    private static HttpResponseMessage Ok(JsonNode body) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
    };

    private static HttpResponseMessage Error(HttpStatusCode status, string message) => new(status)
    {
        Content = new StringContent(new JsonObject { ["error"] = message }.ToJsonString(), Encoding.UTF8, "application/json"),
    };
}
