using System.Net;
using System.Text;
using GarminApi.Core.Api;

namespace GarminApi.Core.Tests;

/// <summary>Response bodies as src/http/routes.ts writes them.</summary>
public class ApiClientTests
{
    private sealed class Stub(Func<HttpRequestMessage, (HttpStatusCode, string)> answer) : HttpMessageHandler
    {
        public HttpRequestMessage? Last { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Last = request;
            var (status, body) = answer(request);
            return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") });
        }
    }

    private static (GarminApiClient, Stub) Client(string body, HttpStatusCode status = HttpStatusCode.OK, string? token = "t0k3n")
    {
        var stub = new Stub(_ => (status, body));
        return (new GarminApiClient(new HttpClient(stub), new Uri("https://w.example.dev/"), () => token), stub);
    }

    [Fact]
    public async Task Reads_sync_runs_with_snake_case_columns()
    {
        var (api, stub) = Client("""{"items":[{"id":7,"trigger":"cron","started_at":"2026-12-20T18:17:00.000Z","finished_at":"2026-12-20T18:17:09.000Z","status":"ok","requests_made":12,"details":{"status":"ok"}}]}""");
        var runs = await api.SyncRunsAsync();
        var r = Assert.Single(runs);
        Assert.Equal("2026-12-20T18:17:00.000Z", r.StartedAt);
        Assert.Equal(12, r.RequestsMade);
        Assert.Equal("cron", r.Trigger);
        Assert.Equal("Bearer", stub.Last!.Headers.Authorization!.Scheme);
        Assert.Equal("t0k3n", stub.Last.Headers.Authorization.Parameter);
        Assert.Equal("/v1/sync/runs", stub.Last.RequestUri!.AbsolutePath);
    }

    [Fact]
    public async Task Reads_sync_state_and_coverage()
    {
        var (api, _) = Client("""{"items":[{"stream":"sleep","synced_through":"2026-12-20","updated_at":"x"}]}""");
        Assert.Equal("2026-12-20", (await api.SyncStateAsync())[0].SyncedThrough);
        var (api2, _) = Client("""{"items":{"activities":{"rows":44,"first":"2026-09-22","last":"2026-12-20"},"payloads:weight":{"rows":6,"first":null,"last":null}}}""");
        var cov = await api2.CoverageAsync();
        Assert.Equal(44, cov["activities"].Rows);
        Assert.Null(cov["payloads:weight"].First);
    }

    [Fact]
    public async Task Builds_query_strings_safely()
    {
        var (api, stub) = Client("""{"items":[]}""");
        await api.PayloadsAsync("daily_summary", "2026-01-01", null, 1000);
        Assert.Equal("?source=daily_summary&from=2026-01-01&limit=1000", stub.Last!.RequestUri!.Query);
        await api.RowsAsync("body-battery", null, "2026-12-31", 5, includeRaw: true);
        Assert.Equal("/v1/body-battery", stub.Last.RequestUri!.AbsolutePath);
        Assert.Equal("?to=2026-12-31&limit=5&include=raw", stub.Last.RequestUri.Query);
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => api.RowsAsync("sync_runs", null, null, 1, false));
    }

    [Fact]
    public async Task Explains_errors_without_echoing_the_token()
    {
        var (api, _) = Client("""{"error":"unauthorized"}""", HttpStatusCode.Unauthorized);
        var ex = await Assert.ThrowsAsync<GarminApiException>(() => api.CoverageAsync());
        Assert.Equal(HttpStatusCode.Unauthorized, ex.Status);
        Assert.DoesNotContain("t0k3n", ex.Message);
        Assert.False(ex.Transient);

        var (busy, _) = Client("""{"error":"slow down"}""", HttpStatusCode.TooManyRequests);
        var ex2 = await Assert.ThrowsAsync<GarminApiException>(() => busy.CoverageAsync());
        Assert.True(ex2.Transient);
        Assert.Contains("slow down", ex2.Message);
    }

    [Fact]
    public async Task Refuses_to_call_without_a_token()
    {
        var (api, stub) = Client("{}", token: null);
        await Assert.ThrowsAsync<GarminApiException>(() => api.CoverageAsync());
        Assert.Null(stub.Last);
        Assert.True(await Client("""{"ok":true}""", token: null).Item1.HealthAsync()); // /health needs none
    }

    [Fact]
    public async Task Sends_purge_with_the_phrase()
    {
        var (api, stub) = Client("""{"dryRun":false,"from":"2020-01-01","to":"2020-12-31","rows":{"sleep":3}}""");
        var res = await api.PurgeAsync(["sleep"], "2020-01-01", "2020-12-31", false, GarminApiClient.PurgePhrase("2020-01-01", "2020-12-31"));
        Assert.Equal(3, res.Rows["sleep"]);
        var body = await stub.Last!.Content!.ReadAsStringAsync();
        Assert.Contains("\"confirm\":\"XOA 2020-01-01 2020-12-31\"", body);
        Assert.Contains("\"dryRun\":false", body);
        Assert.StartsWith("application/json", stub.Last.Content.Headers.ContentType!.ToString());
    }
}
