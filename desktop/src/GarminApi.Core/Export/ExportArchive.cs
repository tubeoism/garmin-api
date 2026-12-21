using System.IO.Compression;

namespace GarminApi.Core.Export;

/// <summary>One file inside a Garmin data export, read on demand.</summary>
public sealed record ExportEntry(string Path, long Length, Func<Stream> Open)
{
    public string FileName => System.IO.Path.GetFileName(Path);
}

/// <summary>
/// A Garmin account data export, either the ZIP Garmin sends or a folder it was unzipped into.
/// Only entries are listed; nothing is read until a caller opens one.
/// </summary>
public interface IExportArchive : IDisposable
{
    string Location { get; }
    IReadOnlyList<ExportEntry> Entries { get; }
}

public static class ExportArchive
{
    public static IExportArchive Open(string path)
    {
        if (Directory.Exists(path)) return new FolderArchive(path);
        if (File.Exists(path)) return new ZipArchiveSource(path);
        throw new FileNotFoundException("Không tìm thấy file hoặc thư mục dữ liệu Garmin.", path);
    }

    private sealed class FolderArchive : IExportArchive
    {
        public FolderArchive(string root)
        {
            Location = root;
            Entries = Directory
                .EnumerateFiles(root, "*", SearchOption.AllDirectories)
                .Select(f => new ExportEntry(
                    System.IO.Path.GetRelativePath(root, f).Replace('\\', '/'),
                    new FileInfo(f).Length,
                    () => File.OpenRead(f)))
                .ToList();
        }

        public string Location { get; }
        public IReadOnlyList<ExportEntry> Entries { get; }
        public void Dispose() { }
    }

    private sealed class ZipArchiveSource : IExportArchive
    {
        private readonly ZipArchive _zip;
        private readonly Lock _gate = new();

        public ZipArchiveSource(string file)
        {
            Location = file;
            _zip = ZipFile.OpenRead(file);
            Entries = _zip.Entries
                .Where(e => !string.IsNullOrEmpty(e.Name))
                .Select(e => new ExportEntry(e.FullName.Replace('\\', '/'), e.Length, () => OpenEntry(e)))
                .ToList();
        }

        public string Location { get; }
        public IReadOnlyList<ExportEntry> Entries { get; }

        // ZipArchive is not thread-safe: copy each entry to memory under a lock.
        private Stream OpenEntry(ZipArchiveEntry entry)
        {
            lock (_gate)
            {
                using var s = entry.Open();
                var ms = new MemoryStream(entry.Length is > 0 and < int.MaxValue ? (int)entry.Length : 0);
                s.CopyTo(ms);
                ms.Position = 0;
                return ms;
            }
        }

        public void Dispose() => _zip.Dispose();
    }
}
