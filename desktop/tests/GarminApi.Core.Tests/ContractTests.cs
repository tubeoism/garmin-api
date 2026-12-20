using System.Text.Json;
using System.Text.Json.Nodes;
using GarminApi.Core.Export;
using GarminApi.Core.Import;

namespace GarminApi.Core.Tests;

/// <summary>
/// The request the client sends is checked on both sides: this test writes it from the sample
/// export to test/fixtures/desktop-import-batch.json, and test/desktop-contract.test.ts in the
/// Worker posts that same file to the real import route. Run with UPDATE_CONTRACT=1 to refresh it.
/// </summary>
public class ContractTests
{
    private static string RepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "wrangler.jsonc"))) dir = dir.Parent;
        return dir?.FullName ?? throw new InvalidOperationException("repo root not found");
    }

    [Fact]
    public void Import_request_matches_the_fixture_the_Worker_tests_use()
    {
        var content = ExportReader.Read(SampleExport.WriteZip(SampleExport.TempDir()), SampleExport.Zone);
        var (batches, tooLarge) = BatchBuilder.Build(content.Items, ImportMode.Fill, "contract");
        Assert.Empty(tooLarge);
        var batch = Assert.Single(batches);
        var json = JsonNode.Parse(BatchBuilder.Serialize(batch.Batch))!.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }) + "\n";

        var path = Path.Combine(RepoRoot(), "test", "fixtures", "desktop-import-batch.json");
        if (Environment.GetEnvironmentVariable("UPDATE_CONTRACT") == "1") File.WriteAllText(path, json);
        Assert.True(File.Exists(path), "Run the tests once with UPDATE_CONTRACT=1 to create the fixture.");
        Assert.Equal(File.ReadAllText(path).ReplaceLineEndings("\n"), json.ReplaceLineEndings("\n"));
    }
}
