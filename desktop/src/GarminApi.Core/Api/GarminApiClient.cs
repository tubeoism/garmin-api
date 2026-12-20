using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace GarminApi.Core.Api;

public sealed class GarminApiException(HttpStatusCode? status, string message, Exception? inner = null)
    : Exception(message, inner)
{
    public HttpStatusCode? Status { get; } = status;

    /// <summary>Worth trying again later: rate limits, server errors and network failures.</summary>
    public bool Transient => Status is null or HttpStatusCode.TooManyRequests or >= HttpStatusCode.InternalServerError;
}

public sealed record CoverageItem(int Rows, string? First, string? Last);

// The server returns these two from SQL rows, so their names are snake_case.
public sealed record SyncStateItem(
    string Stream,
    [property: JsonPropertyName("synced_through")] string? SyncedThrough,
    [property: JsonPropertyName("updated_at")] string UpdatedAt);

public sealed record SyncRunItem(
    long Id,
    string Trigger,
    [property: JsonPropertyName("started_at")] string StartedAt,
    [property: JsonPropertyName("finished_at")] string? FinishedAt,
    string Status,
    [property: JsonPropertyName("requests_made")] int RequestsMade,
    JsonNode? Details);

public sealed class ImportCounts
{
    public int Received { get; init; }
    public int Inserted { get; init; }
    public int Replaced { get; init; }
    public int Existing { get; init; }
    public int Rejected { get; init; }
}

public sealed class ImportResponse
{
    public string? BatchId { get; init; }
    public string Mode { get; init; } = "fill";
    public ImportCounts Activities { get; init; } = new();
    public ImportCounts Sleep { get; init; } = new();
    public ImportCounts Hrv { get; init; } = new();
    public ImportCounts BodyBattery { get; init; } = new();
    public ImportCounts Payloads { get; init; } = new();
    public List<string> Problems { get; init; } = [];
}

public sealed record PurgeResponse(bool DryRun, string From, string To, Dictionary<string, int> Rows);

/// <summary>A request body for POST /v1/import, built by <see cref="Import.BatchBuilder"/>.</summary>
public sealed class ImportBatch
{
    public required string BatchId { get; init; }
    public required string Mode { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public List<RawItem>? Activities { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public List<RawItem>? Sleep { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public List<RawItem>? Hrv { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public List<RawItem>? BodyBattery { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public List<PayloadItem>? Payloads { get; set; }

    [JsonIgnore]
    public int Count => (Activities?.Count ?? 0) + (Sleep?.Count ?? 0) + (Hrv?.Count ?? 0) + (BodyBattery?.Count ?? 0) + (Payloads?.Count ?? 0);
}

public sealed record RawItem(JsonObject Raw);

public sealed record PayloadItem(string Source, string Key, string? CalendarDate, JsonObject Raw);

/// <summary>
/// Client for the garmin-api Worker. Every call except /health sends the bearer token;
/// the token itself is read from <paramref name="token"/> each time and never logged.
/// </summary>
public sealed class GarminApiClient(HttpClient http, Uri baseUri, Func<string?> token)
{
    public Uri BaseUri { get; } = baseUri;

    private HttpRequestMessage Request(HttpMethod method, string path, bool auth = true)
    {
        var req = new HttpRequestMessage(method, new Uri(BaseUri, path));
        if (auth)
        {
            var t = token();
            if (string.IsNullOrWhiteSpace(t)) throw new GarminApiException(HttpStatusCode.Unauthorized, "Chưa có token. Hãy nhập token ở trang Cài đặt.");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", t);
        }
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return req;
    }

    private async Task<T> SendAsync<T>(HttpRequestMessage req, CancellationToken ct)
    {
        HttpResponseMessage res;
        try
        {
            res = await http.SendAsync(req, ct).ConfigureAwait(false);
        }
        catch (HttpRequestException ex)
        {
            throw new GarminApiException(null, $"Không kết nối được tới máy chủ: {ex.Message}", ex);
        }
        catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new GarminApiException(null, "Máy chủ không trả lời kịp.", ex);
        }
        using (res)
        {
            var text = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            if (!res.IsSuccessStatusCode)
            {
                string message = res.StatusCode switch
                {
                    HttpStatusCode.Unauthorized => "Token không đúng hoặc đã bị đổi.",
                    HttpStatusCode.ServiceUnavailable => "Máy chủ chưa đặt ADMIN_TOKEN.",
                    _ => $"Máy chủ trả lỗi {(int)res.StatusCode}",
                };
                try
                {
                    var err = JsonNode.Parse(text)?["error"]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(err) && res.StatusCode != HttpStatusCode.Unauthorized) message += $": {err}";
                }
                catch (JsonException)
                {
                    // not JSON; keep the generic message
                }
                throw new GarminApiException(res.StatusCode, message);
            }
            try
            {
                return JsonSerializer.Deserialize<T>(text, Export.Json.Options)
                       ?? throw new GarminApiException(res.StatusCode, "Máy chủ trả về dữ liệu rỗng.");
            }
            catch (JsonException ex)
            {
                throw new GarminApiException(res.StatusCode, "Máy chủ trả về dữ liệu không đọc được.", ex);
            }
        }
    }

    private static string Q(params (string key, string? value)[] pairs)
    {
        var parts = pairs.Where(p => p.value is not null)
            .Select(p => $"{Uri.EscapeDataString(p.key)}={Uri.EscapeDataString(p.value!)}");
        var s = string.Join("&", parts);
        return s.Length == 0 ? "" : "?" + s;
    }

    private sealed record Wrapper<T>(T Items);

    public async Task<bool> HealthAsync(CancellationToken ct = default)
    {
        var res = await SendAsync<JsonObject>(Request(HttpMethod.Get, "health", auth: false), ct).ConfigureAwait(false);
        return res["ok"]?.GetValue<bool>() == true;
    }

    public async Task<Dictionary<string, CoverageItem>> CoverageAsync(CancellationToken ct = default) =>
        (await SendAsync<Wrapper<Dictionary<string, CoverageItem>>>(Request(HttpMethod.Get, "v1/coverage"), ct).ConfigureAwait(false)).Items;

    public async Task<List<SyncStateItem>> SyncStateAsync(CancellationToken ct = default) =>
        (await SendAsync<Wrapper<List<SyncStateItem>>>(Request(HttpMethod.Get, "v1/sync/state"), ct).ConfigureAwait(false)).Items;

    public async Task<List<SyncRunItem>> SyncRunsAsync(CancellationToken ct = default) =>
        (await SendAsync<Wrapper<List<SyncRunItem>>>(Request(HttpMethod.Get, "v1/sync/runs"), ct).ConfigureAwait(false)).Items;

    /// <summary>Runs a sync on the server now (same as the hourly cron).</summary>
    public Task<JsonObject> SyncNowAsync(CancellationToken ct = default) =>
        SendAsync<JsonObject>(Request(HttpMethod.Post, "sync"), ct);

    /// <summary>Overview data (GET /v1/dashboard) or one page's data (activities, recovery, daily, body).</summary>
    public Task<JsonObject> DashboardAsync(int days, string? page = null, CancellationToken ct = default)
    {
        var path = page is null ? "v1/dashboard" : $"v1/dashboard/{Uri.EscapeDataString(page)}";
        return SendAsync<JsonObject>(Request(HttpMethod.Get, path + Q(("days", days.ToString(CultureInfo.InvariantCulture)))), ct);
    }

    /// <summary>Rows of activities, sleep, hrv or body-battery, newest first.</summary>
    public async Task<List<JsonObject>> RowsAsync(string table, string? from, string? to, int limit, bool includeRaw, CancellationToken ct = default)
    {
        if (table is not ("activities" or "sleep" or "hrv" or "body-battery")) throw new ArgumentOutOfRangeException(nameof(table));
        var q = Q(("from", from), ("to", to), ("limit", limit.ToString(CultureInfo.InvariantCulture)), ("include", includeRaw ? "raw" : null));
        return (await SendAsync<Wrapper<List<JsonObject>>>(Request(HttpMethod.Get, $"v1/{table}{q}"), ct).ConfigureAwait(false)).Items;
    }

    public async Task<List<JsonObject>> PayloadsAsync(string source, string? from, string? to, int limit, CancellationToken ct = default)
    {
        var q = Q(("source", source), ("from", from), ("to", to), ("limit", limit.ToString(CultureInfo.InvariantCulture)));
        return (await SendAsync<Wrapper<List<JsonObject>>>(Request(HttpMethod.Get, $"v1/payloads{q}"), ct).ConfigureAwait(false)).Items;
    }

    public Task<ImportResponse> ImportAsync(ImportBatch batch, CancellationToken ct = default)
    {
        var req = Request(HttpMethod.Post, "v1/import");
        req.Content = new StringContent(JsonSerializer.Serialize(batch, Export.Json.Options), Encoding.UTF8, "application/json");
        return SendAsync<ImportResponse>(req, ct);
    }

    public Task<PurgeResponse> PurgeAsync(IReadOnlyList<string> streams, string from, string to, bool dryRun, string? confirm, CancellationToken ct = default)
    {
        var req = Request(HttpMethod.Post, "v1/import/purge");
        req.Content = JsonContent.Create(new { streams, from, to, dryRun, confirm }, options: Export.Json.Options);
        return SendAsync<PurgeResponse>(req, ct);
    }

    /// <summary>The phrase the server requires before it deletes anything (see src/http/import.ts).</summary>
    public static string PurgePhrase(string from, string to) => $"XOA {from} {to}";
}
