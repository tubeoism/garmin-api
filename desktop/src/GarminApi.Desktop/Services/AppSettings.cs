using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace GarminApi.Desktop.Services;

/// <summary>Where the app keeps its files: %LOCALAPPDATA%\GarminApiDesktop.</summary>
public static class AppPaths
{
    public static string Root { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GarminApiDesktop");

    public static string Settings => Path.Combine(Root, "settings.json");
    public static string Token => Path.Combine(Root, "token.bin");
    public static string Backups => Path.Combine(Root, "backups");
    public static string Logs => Path.Combine(Root, "logs");
}

public sealed class AppSettings
{
    /// <summary>The Worker's address, e.g. https://garmin-api.example.workers.dev/</summary>
    public string ServerUrl { get; set; } = "";
    public bool DarkTheme { get; set; } = true;
    /// <summary>IANA zone used where the export gives only UTC times.</summary>
    public string TimeZone { get; set; } = "Asia/Ho_Chi_Minh";
    public int OverviewDays { get; set; } = 90;

    private static readonly JsonSerializerOptions Options = new() { WriteIndented = true };

    public static AppSettings Load()
    {
        try
        {
            if (File.Exists(AppPaths.Settings))
                return JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(AppPaths.Settings), Options) ?? new AppSettings();
        }
        catch (Exception ex) when (ex is JsonException or IOException)
        {
            // A damaged settings file falls back to defaults; the token is stored separately.
        }
        return new AppSettings();
    }

    public void Save()
    {
        Directory.CreateDirectory(AppPaths.Root);
        var tmp = AppPaths.Settings + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(this, Options));
        File.Move(tmp, AppPaths.Settings, overwrite: true);
    }

    public Uri? ServerUri =>
        Uri.TryCreate(ServerUrl.Trim().TrimEnd('/') + "/", UriKind.Absolute, out var u) && u.Scheme == Uri.UriSchemeHttps ? u : null;

    public TimeZoneInfo Zone
    {
        get
        {
            try { return TimeZoneInfo.FindSystemTimeZoneById(TimeZone); }
            catch (TimeZoneNotFoundException) { return TimeZoneInfo.Local; }
        }
    }
}

/// <summary>
/// Keeps the Worker token encrypted with Windows DPAPI for the current Windows user. Only that
/// user, on this machine, can decrypt it. The token is never written in plain text or logged.
/// </summary>
public static class TokenStore
{
    // Extra entropy ties the encrypted blob to this app.
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("garmin-api-desktop/token/v1");

    public static bool HasToken => File.Exists(AppPaths.Token);

    public static string? Read()
    {
        try
        {
            if (!File.Exists(AppPaths.Token)) return null;
            var plain = ProtectedData.Unprotect(File.ReadAllBytes(AppPaths.Token), Entropy, DataProtectionScope.CurrentUser);
            try { return Encoding.UTF8.GetString(plain); }
            finally { CryptographicOperations.ZeroMemory(plain); }
        }
        catch (CryptographicException)
        {
            return null; // copied from another user or machine
        }
    }

    public static void Save(string token)
    {
        Directory.CreateDirectory(AppPaths.Root);
        var plain = Encoding.UTF8.GetBytes(token.Trim());
        try
        {
            var blob = ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser);
            var tmp = AppPaths.Token + ".tmp";
            File.WriteAllBytes(tmp, blob);
            File.Move(tmp, AppPaths.Token, overwrite: true);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plain);
        }
    }

    public static void Delete()
    {
        if (File.Exists(AppPaths.Token)) File.Delete(AppPaths.Token);
    }
}
