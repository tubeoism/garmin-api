using System.Windows;
using GarminApi.Desktop.Services;
using GarminApi.Desktop.ViewModels;
using GarminApi.Desktop.Views;

namespace GarminApi.Desktop;

public partial class MainWindow : Window
{
    private readonly MainViewModel _vm;

    public MainWindow(ViewModels.AppContext context)
    {
        InitializeComponent();
        _vm = new MainViewModel(context, ConfirmDanger, PickBackup);
        DataContext = _vm;
        Loaded += async (_, _) => await _vm.StartAsync();
    }

    /// <summary>Shows the red confirmation window; returns the typed phrase, or null when cancelled.</summary>
    private string? ConfirmDanger(DangerRequest request)
    {
        var dlg = new DangerConfirmWindow(request) { Owner = this };
        return dlg.ShowDialog() == true ? dlg.TypedPhrase : null;
    }

    private string? PickBackup()
    {
        System.IO.Directory.CreateDirectory(AppPaths.Backups);
        var dlg = new Microsoft.Win32.OpenFileDialog
        {
            Title = "Chọn file sao lưu để khôi phục",
            Filter = "Bản sao lưu garmin-api (garmin-backup-*.json)|garmin-backup-*.json",
            InitialDirectory = AppPaths.Backups,
        };
        return dlg.ShowDialog(this) == true ? dlg.FileName : null;
    }
}
