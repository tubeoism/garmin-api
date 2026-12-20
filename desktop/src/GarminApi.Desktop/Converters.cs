using System.Globalization;
using System.Windows;
using System.Windows.Data;
using System.Windows.Media;
using GarminApi.Desktop.ViewModels;
using MaterialDesignThemes.Wpf;

namespace GarminApi.Desktop;

/// <summary>true → Collapsed, false → Visible.</summary>
public sealed class InverseBoolToVisibilityConverter : IValueConverter
{
    public object Convert(object value, Type targetType, object parameter, CultureInfo culture) =>
        value is true ? Visibility.Collapsed : Visibility.Visible;

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) =>
        value is Visibility.Collapsed;
}

/// <summary>Visible when the value is a non-empty string (or any non-null object).</summary>
public sealed class NotEmptyToVisibilityConverter : IValueConverter
{
    public object Convert(object value, Type targetType, object parameter, CultureInfo culture) =>
        value switch
        {
            null => Visibility.Collapsed,
            string s => string.IsNullOrWhiteSpace(s) ? Visibility.Collapsed : Visibility.Visible,
            System.Collections.ICollection c => c.Count == 0 ? Visibility.Collapsed : Visibility.Visible,
            _ => Visibility.Visible,
        };

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => Binding.DoNothing;
}

/// <summary>Visible when an enum value's name is one of the comma-separated names in the parameter.</summary>
public sealed class EnumToVisibilityConverter : IValueConverter
{
    public object Convert(object value, Type targetType, object parameter, CultureInfo culture) =>
        value is not null && parameter is string names &&
        names.Split(',', StringSplitOptions.TrimEntries).Contains(value.ToString())
            ? Visibility.Visible
            : Visibility.Collapsed;

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => Binding.DoNothing;
}

/// <summary>Two-way binding of a RadioButton to one enum value (parameter = the value's name).</summary>
public sealed class EnumEqualsConverter : IValueConverter
{
    public object Convert(object value, Type targetType, object parameter, CultureInfo culture) =>
        value?.ToString() == parameter as string;

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) =>
        value is true && parameter is string name ? Enum.Parse(targetType, name) : Binding.DoNothing;
}

/// <summary>Check level → icon.</summary>
public sealed class LevelToIconConverter : IValueConverter
{
    public object Convert(object value, Type targetType, object parameter, CultureInfo culture) => value switch
    {
        CheckLevel.Good => PackIconKind.CheckCircleOutline,
        CheckLevel.Warning => PackIconKind.AlertOutline,
        CheckLevel.Blocked => PackIconKind.CloseOctagonOutline,
        _ => PackIconKind.HelpCircleOutline,
    };

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => Binding.DoNothing;
}

/// <summary>
/// Check level → colour. Status is never shown by colour alone: each level also has its own icon and words.
/// </summary>
public sealed class LevelToBrushConverter : IValueConverter
{
    public object Convert(object value, Type targetType, object parameter, CultureInfo culture)
    {
        var app = Application.Current;
        Brush Res(string key, string fallback) =>
            app?.TryFindResource(key) as Brush ?? new SolidColorBrush((Color)ColorConverter.ConvertFromString(fallback));
        return value switch
        {
            CheckLevel.Good => Res("MaterialDesign.Brush.Primary", "#8CC7BC"),
            CheckLevel.Warning => Res("MaterialDesign.Brush.Secondary", "#D7C08A"),
            CheckLevel.Blocked => Res("MaterialDesign.Brush.ValidationError", "#F2B8B5"),
            _ => Res("MaterialDesign.Brush.ForegroundLight", "#A3B0AD"),
        };
    }

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => Binding.DoNothing;
}

public sealed class InverseBoolConverter : IValueConverter
{
    public object Convert(object value, Type targetType, object parameter, CultureInfo culture) => value is not true;
    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => value is not true;
}
