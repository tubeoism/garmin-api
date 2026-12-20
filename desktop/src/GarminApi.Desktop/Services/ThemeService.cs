using System.Windows.Media;
using LiveChartsCore.SkiaSharpView.Painting;
using MaterialDesignThemes.Wpf;
using SkiaSharp;

namespace GarminApi.Desktop.Services;

/// <summary>
/// One restrained palette (sage teal with a muted sand accent), tuned per base theme so text and
/// lines keep good contrast: light tones on the dark surface, deeper tones on the light one.
/// </summary>
public static class ThemeService
{
    public static event Action? Changed;

    public static bool IsDark { get; private set; } = true;

    private static readonly Color DarkPrimary = (Color)ColorConverter.ConvertFromString("#8CC7BC");
    private static readonly Color DarkSecondary = (Color)ColorConverter.ConvertFromString("#D7C08A");
    private static readonly Color LightPrimary = (Color)ColorConverter.ConvertFromString("#2F6B63");
    private static readonly Color LightSecondary = (Color)ColorConverter.ConvertFromString("#7C6634");

    public static void Apply(bool dark)
    {
        IsDark = dark;
        var helper = new PaletteHelper();
        var theme = helper.GetTheme();
        theme.SetBaseTheme(dark ? BaseTheme.Dark : BaseTheme.Light);
        theme.SetPrimaryColor(dark ? DarkPrimary : LightPrimary);
        theme.SetSecondaryColor(dark ? DarkSecondary : LightSecondary);
        helper.SetTheme(theme);
        Changed?.Invoke();
    }

    // ------------------------------------------------------------ chart colours

    /// <summary>Series colours, in order. Distinct in hue and lightness, readable on either surface.</summary>
    public static SKColor Series(int i) => (IsDark ? DarkSeries : LightSeries)[i % DarkSeries.Length];

    private static readonly SKColor[] DarkSeries =
    [
        SKColor.Parse("#7FC8B8"), // teal
        SKColor.Parse("#E0C27A"), // sand
        SKColor.Parse("#A9A6E8"), // lavender
        SKColor.Parse("#E59A86"), // coral
        SKColor.Parse("#9AB3C9"), // slate
    ];

    private static readonly SKColor[] LightSeries =
    [
        SKColor.Parse("#2F7D70"),
        SKColor.Parse("#A0782A"),
        SKColor.Parse("#5B57B5"),
        SKColor.Parse("#B85A45"),
        SKColor.Parse("#4D6A85"),
    ];

    public static SKColor Text => IsDark ? SKColor.Parse("#DDE4E2") : SKColor.Parse("#1B2422");
    public static SKColor MutedText => IsDark ? SKColor.Parse("#A3B0AD") : SKColor.Parse("#56625F");
    public static SKColor Grid => IsDark ? SKColor.Parse("#2C3533") : SKColor.Parse("#DCE3E1");
    public static SKColor TooltipBackground => IsDark ? SKColor.Parse("#26302E") : SKColor.Parse("#FFFFFF");

    public static SolidColorPaint Paint(SKColor c, float stroke = 0) => new(c) { StrokeThickness = stroke };
}
