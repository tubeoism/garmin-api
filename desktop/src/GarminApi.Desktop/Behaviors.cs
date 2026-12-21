using System.Windows;
using System.Windows.Input;

namespace GarminApi.Desktop;

public static class Behaviors
{
    /// <summary>
    /// A DataGrid inside a page's ScrollViewer swallows the mouse wheel even when it has nothing to
    /// scroll. With this set, the wheel goes on to the page so it keeps scrolling.
    /// </summary>
    public static readonly DependencyProperty BubbleWheelProperty = DependencyProperty.RegisterAttached(
        "BubbleWheel", typeof(bool), typeof(Behaviors), new PropertyMetadata(false, OnBubbleWheelChanged));

    public static bool GetBubbleWheel(DependencyObject o) => (bool)o.GetValue(BubbleWheelProperty);
    public static void SetBubbleWheel(DependencyObject o, bool v) => o.SetValue(BubbleWheelProperty, v);

    private static void OnBubbleWheelChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
    {
        if (d is not UIElement el) return;
        el.PreviewMouseWheel -= Bubble;
        if (e.NewValue is true) el.PreviewMouseWheel += Bubble;
    }

    private static void Bubble(object sender, MouseWheelEventArgs e)
    {
        if (e.Handled || sender is not FrameworkElement el || el.Parent is not UIElement parent) return;
        e.Handled = true;
        parent.RaiseEvent(new MouseWheelEventArgs(e.MouseDevice, e.Timestamp, e.Delta)
        {
            RoutedEvent = UIElement.MouseWheelEvent,
            Source = sender,
        });
    }
}
