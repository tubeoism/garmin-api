using LiveChartsCore;
using LiveChartsCore.SkiaSharpView;
using LiveChartsCore.SkiaSharpView.Painting;

namespace GarminApi.Desktop.Services;

/// <summary>Builds LiveCharts series and axes in the app's palette, rebuilt when the theme changes.</summary>
public static class Charts
{
    /// <summary>WPF listens to this for bindings to the static paints below, so they follow theme changes.</summary>
    public static event EventHandler<System.ComponentModel.PropertyChangedEventArgs>? StaticPropertyChanged;

    static Charts()
    {
        ThemeService.Changed += () =>
        {
            foreach (var name in new[] { nameof(LegendText), nameof(TooltipText), nameof(TooltipBackground) })
                StaticPropertyChanged?.Invoke(null, new System.ComponentModel.PropertyChangedEventArgs(name));
        };
    }

    public static Axis[] DateAxis(IReadOnlyList<string> labels) =>
    [
        new Axis
        {
            Labels = labels.ToArray(),
            LabelsPaint = ThemeService.Paint(ThemeService.MutedText),
            TextSize = 11,
            SeparatorsPaint = null,
            LabelsRotation = 0,
            MinStep = Math.Max(1, labels.Count / 8),
        },
    ];

    public static Axis[] ValueAxis(string? name = null, double? min = null, double? max = null, Func<double, string>? labeler = null) =>
    [
        new Axis
        {
            Name = name,
            NamePaint = name is null ? null : ThemeService.Paint(ThemeService.MutedText),
            NameTextSize = 11,
            LabelsPaint = ThemeService.Paint(ThemeService.MutedText),
            SeparatorsPaint = ThemeService.Paint(ThemeService.Grid, 1),
            TextSize = 11,
            MinLimit = min,
            MaxLimit = max,
            Labeler = labeler ?? (v => v.ToString("0.#")),
        },
    ];

    public static ColumnSeries<double?> Columns(string name, IEnumerable<double?> values, int colour) => new()
    {
        Name = name,
        Values = values.ToArray(),
        Fill = ThemeService.Paint(ThemeService.Series(colour)),
        Stroke = null,
        MaxBarWidth = 22,
        Padding = 2,
        Rx = 3,
        Ry = 3,
    };

    public static LineSeries<double?> Line(string name, IEnumerable<double?> values, int colour, bool dashed = false) => new()
    {
        Name = name,
        Values = values.ToArray(),
        Stroke = dashed
            ? new SolidColorPaint(ThemeService.Series(colour)) { StrokeThickness = 2, PathEffect = new LiveChartsCore.SkiaSharpView.Painting.Effects.DashEffect([6, 4]) }
            : ThemeService.Paint(ThemeService.Series(colour), 2.5f),
        Fill = null,
        GeometrySize = 0,
        LineSmoothness = 0.3,
    };

    public static SolidColorPaint LegendText => ThemeService.Paint(ThemeService.Text);
    public static SolidColorPaint TooltipText => ThemeService.Paint(ThemeService.Text);
    public static SolidColorPaint TooltipBackground => ThemeService.Paint(ThemeService.TooltipBackground);
}
