using System.Windows;
using System.Windows.Controls;
using GarminApi.Desktop.ViewModels;

namespace GarminApi.Desktop.Views;

/// <summary>
/// The only way into an overwrite, replace or restore. Cancel is the default button, and the
/// confirm button stays disabled until the exact phrase is typed (case-sensitive, no paste helper).
/// </summary>
public partial class DangerConfirmWindow : Window
{
    private readonly DangerRequest _request;

    public DangerConfirmWindow(DangerRequest request)
    {
        InitializeComponent();
        _request = request;
        TitleText.Text = request.Title;
        LinesList.ItemsSource = request.Lines;
        PhraseText.Text = request.Phrase;
        BackupText.Text = $"Trước khi thay đổi, app lưu bản sao lưu dữ liệu đang có vào {request.BackupFolder}. Nếu không ghi được bản sao lưu, app dừng và không thay đổi gì. Có thể khôi phục ở trang Nạp dữ liệu.";
    }

    public string TypedPhrase { get; private set; } = "";

    private void OnPhraseChanged(object sender, TextChangedEventArgs e) =>
        ConfirmButton.IsEnabled = string.Equals(PhraseBox.Text.Trim(), _request.Phrase, StringComparison.Ordinal);

    private void OnConfirm(object sender, RoutedEventArgs e)
    {
        if (!string.Equals(PhraseBox.Text.Trim(), _request.Phrase, StringComparison.Ordinal)) return;
        TypedPhrase = PhraseBox.Text.Trim();
        DialogResult = true;
    }
}
