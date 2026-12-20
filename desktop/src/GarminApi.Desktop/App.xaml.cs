using System.Globalization;
using System.Windows;
using System.Windows.Markup;
using System.Windows.Threading;
using GarminApi.Desktop.Services;

namespace GarminApi.Desktop;

public partial class App : Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        // Vietnamese number and date formats in every binding.
        var vi = CultureInfo.GetCultureInfo("vi-VN");
        CultureInfo.DefaultThreadCurrentCulture = vi;
        CultureInfo.DefaultThreadCurrentUICulture = vi;
        FrameworkElement.LanguageProperty.OverrideMetadata(typeof(FrameworkElement),
            new FrameworkPropertyMetadata(XmlLanguage.GetLanguage(vi.IetfLanguageTag)));

        DispatcherUnhandledException += OnUnhandled;
        base.OnStartup(e);

        _smoke = e.Args.Contains("--smoke-test");
        var context = new ViewModels.AppContext();
        ThemeService.Apply(context.Settings.DarkTheme);
        var window = new MainWindow(context);
        MainWindow = window;
        window.Show();
        if (_smoke) _ = SmokeTestAsync(window);
    }

    private bool _smoke;

    /// <summary>
    /// CI check (--smoke-test): open every page in both themes and the confirmation window, then exit
    /// 0, or 1 if anything failed to load. Makes no network calls when no server is configured.
    /// </summary>
    private async Task SmokeTestAsync(MainWindow window)
    {
        try
        {
            async Task Idle() => await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.ApplicationIdle);
            var vm = (ViewModels.MainViewModel)window.DataContext;
            foreach (var dark in new[] { true, false })
            {
                ThemeService.Apply(dark);
                for (var i = 0; i < vm.Pages.Count; i++)
                {
                    vm.SelectedIndex = i;
                    await Idle();
                    window.UpdateLayout();
                }
            }
            var dlg = new Views.DangerConfirmWindow(new ViewModels.DangerRequest("Smoke", ["a", "b"], "XOA 2020-01-01 2020-12-31", AppPaths.Backups)) { Owner = window };
            dlg.Show();
            await Idle();
            dlg.Close();
            Shutdown(_failed ? 1 : 0);
        }
        catch (Exception ex)
        {
            Log(ex);
            Shutdown(1);
        }
    }

    private bool _failed;

    private static void Log(Exception ex)
    {
        try
        {
            System.IO.Directory.CreateDirectory(AppPaths.Logs);
            System.IO.File.AppendAllText(System.IO.Path.Combine(AppPaths.Logs, "errors.log"), $"{DateTime.Now:o} {ex}\n\n");
        }
        catch (System.IO.IOException)
        {
            // nowhere to log
        }
    }

    /// <summary>Show unexpected errors instead of closing; details go to a local log, never the token.</summary>
    private void OnUnhandled(object sender, DispatcherUnhandledExceptionEventArgs e)
    {
        Log(e.Exception);
        e.Handled = true;
        if (_smoke)
        {
            _failed = true;
            Shutdown(1);
            return;
        }
        MessageBox.Show(MainWindow, $"Có lỗi không mong muốn:\n{e.Exception.Message}\n\nChi tiết đã ghi vào {AppPaths.Logs}.",
            "Garmin API", MessageBoxButton.OK, MessageBoxImage.Warning);
    }
}
