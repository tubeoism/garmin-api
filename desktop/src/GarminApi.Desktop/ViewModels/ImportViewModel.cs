using System.Collections.ObjectModel;
using System.Diagnostics;
using System.IO;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using GarminApi.Core.Api;
using GarminApi.Core.Export;
using GarminApi.Core.Import;
using GarminApi.Desktop.Services;

namespace GarminApi.Desktop.ViewModels;

/// <summary>One stream in the analysis table, with a checkbox to include it.</summary>
public sealed partial class StreamRow : ObservableObject
{
    public required DataStream Stream { get; init; }
    public required string Name { get; init; }
    public required int Items { get; init; }
    public required string Range { get; init; }
    public required int ServerRows { get; init; }
    public required int Overlap { get; init; }
    public required bool Blocked { get; init; }
    public required string Check { get; init; }
    public required CheckLevel Level { get; init; }

    [ObservableProperty] private bool _selected;
}

public enum CheckLevel { Good, Warning, Blocked, NotChecked }

public sealed record FieldRow(string Stream, string Field, string Status, CheckLevel Level, string Agreement, string Detail);

public enum ImportStage { PickFile, Reading, Review, Running, Done }

/// <summary>
/// Import flow: pick the export, read it, compare it with what the server holds, choose what to
/// send and how, confirm, then send. Nothing reaches the server before the last step.
/// </summary>
public sealed partial class ImportViewModel(AppContext app, Func<DangerRequest, string?> confirmDanger, Func<string?> pickBackup) : PageViewModel(app)
{
    public override string Title => "Nạp dữ liệu";

    [ObservableProperty] private ImportStage _stage = ImportStage.PickFile;
    [ObservableProperty] private string _exportPath = "";
    [ObservableProperty] private string _progressText = "";
    [ObservableProperty] private double _progressValue;
    [ObservableProperty] private bool _progressIndeterminate = true;
    [ObservableProperty] private string _readSummary = "";
    [ObservableProperty] private string _planSummary = "";
    [ObservableProperty] private string _resultSummary = "";
    [ObservableProperty] private bool _resultOk;
    [ObservableProperty] private string? _backupPath;

    [ObservableProperty] [NotifyPropertyChangedFor(nameof(IsDangerous))] private ImportMode _mode = ImportMode.Fill;
    [ObservableProperty] private bool _includeUnverified;

    public bool IsDangerous => Mode != ImportMode.Fill;

    public ObservableCollection<StreamRow> Streams { get; } = [];
    public ObservableCollection<FieldRow> FieldIssues { get; } = [];
    public ObservableCollection<string> Warnings { get; } = [];
    public ObservableCollection<string> Problems { get; } = [];

    private ExportContent? _content;
    private ServerSnapshot? _snapshot;
    private IReadOnlyList<StreamCheck> _checks = [];
    private CancellationTokenSource? _cts;

    // Nothing to load until a file is picked.
    protected override Task LoadAsync(GarminApiClient api) => Task.CompletedTask;

    partial void OnModeChanged(ImportMode value) => UpdatePlan();
    partial void OnIncludeUnverifiedChanged(bool value) => UpdatePlan();

    [RelayCommand]
    private void BrowseZip()
    {
        var dlg = new Microsoft.Win32.OpenFileDialog
        {
            Title = "Chọn file ZIP dữ liệu Garmin",
            Filter = "Gói dữ liệu Garmin (*.zip)|*.zip|Tất cả file (*.*)|*.*",
        };
        if (dlg.ShowDialog() == true) ExportPath = dlg.FileName;
    }

    [RelayCommand]
    private void BrowseFolder()
    {
        var dlg = new Microsoft.Win32.OpenFolderDialog { Title = "Chọn thư mục đã giải nén gói dữ liệu Garmin" };
        if (dlg.ShowDialog() == true) ExportPath = dlg.FolderName;
    }

    [RelayCommand]
    private async Task AnalyzeAsync()
    {
        var (api, problem) = App.Api();
        if (api is null)
        {
            Error = problem;
            return;
        }
        if (string.IsNullOrWhiteSpace(ExportPath) || !(File.Exists(ExportPath) || Directory.Exists(ExportPath)))
        {
            Error = "Hãy chọn file ZIP hoặc thư mục dữ liệu Garmin.";
            return;
        }

        Error = null;
        Stage = ImportStage.Reading;
        _cts = new CancellationTokenSource();
        var ct = _cts.Token;
        try
        {
            ProgressIndeterminate = false;
            var path = ExportPath;
            var zone = App.Settings.Zone;
            var readProgress = new Progress<ReadProgress>(p =>
            {
                ProgressText = p.CurrentFile.Length > 0 ? $"Đang đọc {p.CurrentFile}" : "Đã đọc xong các file";
                ProgressValue = p.FilesTotal == 0 ? 0 : 100.0 * p.FilesDone / p.FilesTotal;
            });
            _content = await Task.Run(() => ExportReader.Read(path, zone, readProgress, ct), ct);

            var dates = _content.Items.Select(i => i.Date).OfType<string>().ToList();
            if (dates.Count == 0)
            {
                Warnings.Clear();
                foreach (var w in _content.Warnings) Warnings.Add(w);
                Error = "Không tìm thấy dữ liệu nào dùng được trong gói này.";
                Stage = ImportStage.PickFile;
                return;
            }
            var from = dates.Min(StringComparer.Ordinal)!;
            var to = dates.Max(StringComparer.Ordinal)!;

            ProgressIndeterminate = true;
            var streams = _content.Items.Select(i => i.Stream).Distinct().ToList();
            _snapshot = await ServerSnapshot.FetchAsync(api, streams, from, to, new Progress<string>(s => ProgressText = s), ct);
            _checks = Reconciler.Check(_content, _snapshot);
            ShowAnalysis(from, to);
            Stage = ImportStage.Review;
        }
        catch (OperationCanceledException)
        {
            Stage = ImportStage.PickFile;
        }
        catch (Exception ex) when (ex is GarminApiException or IOException or InvalidDataException or UnauthorizedAccessException)
        {
            Error = ex.Message;
            Stage = ImportStage.PickFile;
        }
    }

    private void ShowAnalysis(string from, string to)
    {
        var c = _content!;
        Warnings.Clear();
        foreach (var w in c.Warnings) Warnings.Add(w);
        var skipped = c.Skipped.Values.Sum();
        ReadSummary = $"Đã đọc {c.Files.Count} file, {c.Items.Count:#,0} mục dùng được, từ {Fmt.LongDate(from)} đến {Fmt.LongDate(to)}." +
                      (skipped > 0 ? $" Bỏ qua {skipped:#,0} mục không có ngày hoặc mã (thường là bản ghi trống)." : "");

        foreach (var s in Streams) s.PropertyChanged -= StreamSelectionChanged;
        Streams.Clear();
        FieldIssues.Clear();
        foreach (var check in _checks)
        {
            var range = c.Range(check.Stream);
            var (text, level) = Summarize(check);
            var row = new StreamRow
            {
                Stream = check.Stream,
                Name = DataStreams.Label(check.Stream),
                Items = check.ExportItems,
                Range = range is { } r ? $"{Fmt.LongDate(r.From)} – {Fmt.LongDate(r.To)}" : "–",
                ServerRows = check.ServerItems,
                Overlap = check.Overlap,
                Blocked = check.Blocked,
                Check = text,
                Level = level,
                Selected = !check.Blocked,
            };
            row.PropertyChanged += StreamSelectionChanged;
            Streams.Add(row);

            foreach (var f in check.Fields.Where(f => f.Status != FieldStatus.Verified))
            {
                FieldIssues.Add(new FieldRow(
                    DataStreams.Label(check.Stream),
                    f.ApiPath,
                    f.Status == FieldStatus.Mismatch ? (f.Core ? "Lệch (trường chính)" : "Lệch, sẽ bỏ") : "Chưa kiểm chứng",
                    f.Status == FieldStatus.Mismatch ? (f.Core ? CheckLevel.Blocked : CheckLevel.Warning) : CheckLevel.NotChecked,
                    f.Compared == 0 ? "–" : $"{f.Agreed}/{f.Compared}",
                    f.Status == FieldStatus.Mismatch
                        ? $"{f.Example}{(f.MedianRatio is double m ? $" (gói/API ≈ ×{m:0.###})" : "")}"
                        : "Không có mục trùng nào có trường này trên cả hai phía"));
            }
        }
        UpdatePlan();
    }

    private static (string, CheckLevel) Summarize(StreamCheck c)
    {
        if (c.Stream == DataStream.Extra) return ("Chỉ có trong gói xuất, lưu nguyên dạng", CheckLevel.Good);
        if (c.Blocked) return ($"Không nạp: trường chính lệch với dữ liệu API ({string.Join(", ", c.Mismatched.Where(f => f.Core).Select(f => f.ApiPath))})", CheckLevel.Blocked);
        if (c.Overlap == 0) return ("Chưa đối chiếu được: không có ngày nào trùng với dữ liệu API", CheckLevel.NotChecked);
        var verified = c.Fields.Count(f => f.Status == FieldStatus.Verified);
        var mismatched = c.Mismatched.Count();
        return mismatched > 0
            ? ($"Khớp {verified} trường trên {c.Overlap} mục trùng; {mismatched} trường lệch sẽ bị bỏ", CheckLevel.Warning)
            : ($"Khớp {verified} trường trên {c.Overlap} mục trùng", CheckLevel.Good);
    }

    private void StreamSelectionChanged(object? sender, System.ComponentModel.PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(StreamRow.Selected)) UpdatePlan();
    }

    private PreparedImport? Prepare()
    {
        if (_content is null || _snapshot is null) return null;
        var selected = Streams.Where(s => s.Selected && !s.Blocked).Select(s => s.Stream).ToHashSet();
        return ImportPlanner.Prepare(_content, _checks, _snapshot,
            new ImportOptions { Mode = Mode, Streams = selected, IncludeUnverifiedFields = IncludeUnverified });
    }

    private void UpdatePlan()
    {
        var p = Prepare();
        if (p is null)
        {
            PlanSummary = "";
            return;
        }
        if (p.Items.Count == 0)
        {
            PlanSummary = "Chưa chọn mục nào để nạp.";
            return;
        }
        var newCount = p.Streams.Where(s => !s.Blocked).Sum(s => s.New);
        var existing = p.Streams.Where(s => !s.Blocked).Sum(s => s.Existing);
        PlanSummary = Mode switch
        {
            ImportMode.Fill => $"Sẽ thêm {newCount:#,0} mục máy chủ chưa có. {existing:#,0} mục đã có sẽ giữ nguyên.",
            ImportMode.Overwrite => $"Sẽ thêm {newCount:#,0} mục mới và GHI ĐÈ {existing:#,0} mục đang có trên máy chủ.",
            _ => $"Sẽ XOÁ toàn bộ dữ liệu của các mục đã chọn từ {Fmt.LongDate(p.From)} đến {Fmt.LongDate(p.To)}, rồi nạp {p.Items.Count:#,0} mục từ gói.",
        };
    }

    [RelayCommand]
    private async Task RunAsync()
    {
        var (api, problem) = App.Api();
        if (api is null)
        {
            Error = problem;
            return;
        }
        var prepared = Prepare();
        if (prepared is null || prepared.Items.Count == 0 || _snapshot is null)
        {
            Error = "Chưa có gì để nạp.";
            return;
        }

        string? typed = null;
        if (Mode != ImportMode.Fill)
        {
            var request = await BuildDangerRequestAsync(api, prepared);
            if (request is null) return;
            typed = confirmDanger(request);
            if (typed is null) return; // cancelled
        }
        await ExecuteAsync(api, prepared, _snapshot, typed);
    }

    private async Task<DangerRequest?> BuildDangerRequestAsync(GarminApiClient api, PreparedImport prepared)
    {
        var lines = new List<string>();
        var streams = prepared.Streams.Where(s => !s.Blocked).ToList();
        if (Mode == ImportMode.Overwrite)
        {
            foreach (var s in streams.Where(s => s.Existing > 0))
                lines.Add($"{DataStreams.Label(s.Stream)}: ghi đè {s.Existing:#,0} mục đang có");
            lines.Add("Dữ liệu từ API (đầy đủ hơn) ở các mục đó sẽ bị thay bằng dữ liệu của gói xuất.");
            return new DangerRequest(
                "Ghi đè dữ liệu trên máy chủ",
                lines,
                $"GHI DE {prepared.ExistingTotal}",
                AppPaths.Backups);
        }

        try
        {
            var names = streams.SelectMany(s => DataStreams.PurgeNames(s.Stream)).ToList();
            var dry = await api.PurgeAsync(names, prepared.From!, prepared.To!, dryRun: true, confirm: null);
            foreach (var (k, v) in dry.Rows.Where(kv => kv.Value > 0))
                lines.Add($"{SyncViewModel.StreamName(k)}: xoá {v:#,0} dòng");
            if (lines.Count == 0) lines.Add("Máy chủ chưa có dòng nào trong khoảng này.");
        }
        catch (GarminApiException ex)
        {
            Error = $"Không đếm được số dòng sẽ xoá: {ex.Message}";
            return null;
        }
        lines.Add($"Khoảng ngày: {Fmt.LongDate(prepared.From)} – {Fmt.LongDate(prepared.To)}.");
        lines.Add("Mọi dữ liệu API trong khoảng này mất đi; lần đồng bộ hằng giờ chỉ lấy lại vài ngày gần nhất.");
        return new DangerRequest(
            "Xoá và thay thế toàn bộ",
            lines,
            GarminApiClient.PurgePhrase(prepared.From!, prepared.To!),
            AppPaths.Backups);
    }

    private async Task ExecuteAsync(GarminApiClient api, PreparedImport prepared, ServerSnapshot snapshot, string? typed)
    {
        Error = null;
        Problems.Clear();
        Stage = ImportStage.Running;
        ProgressIndeterminate = true;
        _cts = new CancellationTokenSource();
        try
        {
            var runner = new ImportRunner(api, AppPaths.Backups);
            var progress = new Progress<ImportProgress>(p =>
            {
                ProgressText = p.Total > 1 ? $"{p.Stage} {p.Done}/{p.Total} lô" : p.Stage;
                ProgressIndeterminate = p.Total <= 1;
                ProgressValue = p.Total == 0 ? 0 : 100.0 * p.Done / p.Total;
            });
            // The phrase the runner checks: the user's own typed text for a replace.
            var phrase = prepared.Options.Mode == ImportMode.Replace ? typed : null;
            var outcome = await runner.RunAsync(prepared, snapshot, phrase, progress, _cts.Token);
            ShowOutcome(outcome);
        }
        catch (Exception ex) when (ex is GarminApiException or IOException or InvalidOperationException or UnauthorizedAccessException)
        {
            ResultOk = false;
            ResultSummary = $"Dừng lại, chưa nạp xong: {ex.Message}";
        }
        finally
        {
            Stage = ImportStage.Done;
            App.RaiseConnectionChanged();
        }
    }

    private void ShowOutcome(ImportOutcome o)
    {
        BackupPath = o.Backup?.Path;
        foreach (var p in o.Problems) Problems.Add(p);
        var parts = o.Totals
            .Where(kv => kv.Value.Inserted + kv.Value.Replaced + kv.Value.Existing + kv.Value.Rejected > 0)
            .Select(kv => $"{SyncViewModel.StreamName(kv.Key)}: thêm {kv.Value.Inserted:#,0}" +
                          (kv.Value.Replaced > 0 ? $", thay {kv.Value.Replaced:#,0}" : "") +
                          (kv.Value.Existing > 0 ? $", giữ {kv.Value.Existing:#,0}" : "") +
                          (kv.Value.Rejected > 0 ? $", từ chối {kv.Value.Rejected:#,0}" : ""));
        var purged = o.Purged.Count > 0 ? $"Đã xoá trước: {string.Join(", ", o.Purged.Select(kv => $"{SyncViewModel.StreamName(kv.Key)} {kv.Value:#,0}"))}. " : "";
        ResultOk = o.Succeeded;
        ResultSummary = (o.Cancelled ? "Đã dừng giữa chừng. " : o.Succeeded ? "Đã nạp xong. " : $"Có {o.BatchesFailed} lô gửi không được. ")
                        + purged + string.Join("; ", parts) + ".";
    }

    [RelayCommand]
    private void Cancel() => _cts?.Cancel();

    [RelayCommand]
    private void StartOver()
    {
        _content = null;
        _snapshot = null;
        _checks = [];
        Streams.Clear();
        FieldIssues.Clear();
        Warnings.Clear();
        Problems.Clear();
        ResultSummary = "";
        BackupPath = null;
        Mode = ImportMode.Fill;
        IncludeUnverified = false;
        Stage = ImportStage.PickFile;
    }

    [RelayCommand]
    private void OpenBackupFolder()
    {
        Directory.CreateDirectory(AppPaths.Backups);
        var target = BackupPath is not null && File.Exists(BackupPath) ? $"/select,\"{BackupPath}\"" : $"\"{AppPaths.Backups}\"";
        Process.Start(new ProcessStartInfo("explorer.exe", target) { UseShellExecute = true });
    }

    /// <summary>Send a backup back to the server (overwrite), after its own backup of the current rows.</summary>
    [RelayCommand]
    private async Task RestoreAsync()
    {
        var (api, problem) = App.Api();
        if (api is null)
        {
            Error = problem;
            return;
        }
        var file = pickBackup();
        if (file is null) return;
        try
        {
            var rows = await BackupStore.LoadAsync(file);
            var prepared = RestorePlanner.FromBackup(rows);
            if (prepared.From is null || prepared.To is null || rows.Count == 0)
            {
                Error = "File sao lưu không có dòng nào.";
                return;
            }
            var lines = prepared.Streams.Select(s => $"{DataStreams.Label(s.Stream)}: {s.Items:#,0} dòng").ToList();
            lines.Add($"Khoảng ngày: {Fmt.LongDate(prepared.From)} – {Fmt.LongDate(prepared.To)}. Dòng cùng mã trên máy chủ sẽ bị ghi đè.");
            var typed = confirmDanger(new DangerRequest("Khôi phục từ bản sao lưu", lines, $"KHOI PHUC {rows.Count}", AppPaths.Backups));
            if (typed is null) return;
            Stage = ImportStage.Running;
            ProgressText = "Đang đọc dữ liệu hiện tại để sao lưu trước khi khôi phục…";
            var snapshot = await ServerSnapshot.FetchAsync(api, prepared.Streams.Select(s => s.Stream), prepared.From, prepared.To);
            await ExecuteAsync(api, prepared, snapshot, null);
        }
        catch (Exception ex) when (ex is GarminApiException or IOException or InvalidDataException or System.Text.Json.JsonException)
        {
            Error = ex.Message;
            Stage = ImportStage.PickFile;
        }
    }
}

/// <summary>What the confirmation window shows: the risk, in numbers, and the phrase to type.</summary>
public sealed record DangerRequest(string Title, IReadOnlyList<string> Lines, string Phrase, string BackupFolder);
