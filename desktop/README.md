# garmin-api desktop client (Windows)

A Windows app for the garmin-api Worker:

- **Shows the data without the web login**: overview tiles and charts (running, sleep, HRV,
  Body Battery), the activity list, and sync status (what the server holds, the last 20 runs,
  "sync now", past imports).
- **Imports a Garmin account export** to fill the periods the Personal API sync does not reach.

Built with .NET 10 (LTS), WPF, [Material Design in XAML](https://github.com/MaterialDesignInXAML/MaterialDesignInXamlToolkit)
5.4 with its Material Design 3 styles, and LiveCharts2. Dark theme first; a light theme is one click away.

## Get it

- **Download**: every push to `main` and every pull request that touches `desktop/` builds
  `GarminApiDesktop.exe` (self-contained, no .NET install needed) in the *Desktop client* workflow;
  open the run in GitHub Actions and download the `GarminApiDesktop-win-x64` artifact. The file is not
  code-signed, so Windows SmartScreen asks before the first start ("More info" > "Run anyway").
- **Build it yourself** (needs the .NET 10 SDK, see [prerequisites](../prerequisites.md)):

  ```powershell
  cd desktop
  dotnet test --project tests/GarminApi.Core.Tests
  dotnet run --project src/GarminApi.Desktop
  # or a single exe:
  dotnet publish src/GarminApi.Desktop -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -p:DebugType=none -o publish
  ```

## First start

1. **Cài đặt** opens by itself. Enter the Worker's address (`https://…workers.dev`).
2. Paste a token and press **Lưu token**. Use a separate `CLIENT_TOKEN`
   (`npx wrangler secret put CLIENT_TOKEN`) so you can change it without touching the browser's
   token; `ADMIN_TOKEN` works too. The token is encrypted with Windows DPAPI for your Windows user
   (`%LOCALAPPDATA%\GarminApiDesktop\token.bin`); it is never written in plain text or logged.
3. **Kiểm tra kết nối** checks the address and the token.

Keyboard: `F5` reloads the page, `Ctrl+1` … `Ctrl+5` switch pages.

## Importing a Garmin export

Ask Garmin for the export (Garmin Connect > Account > Data Management > Export Your Data). The email
with the ZIP can take a while. Then, on **Nạp dữ liệu**:

1. **Pick** the ZIP (or the folder you unzipped it into) and press **Phân tích và đối chiếu**.
   The app reads only these files and ignores the rest (profile, contacts, FIT archives):

   | Export file | Becomes |
   |---|---|
   | `DI-Connect-Fitness/*summarizedActivities*.json` | activities |
   | `DI-Connect-Wellness/*sleepData*.json` | sleep |
   | `DI-Connect-Aggregator/UDSFile_*.json` | daily summary (steps, heart rate, stress, calories) and Body Battery |
   | `DI-Connect-Wellness/*healthStatusData*.json` + `DI-Connect-Metrics/TrainingReadiness*.json` | HRV (nightly value, 7-day average, baseline) |
   | `DI-Connect-Wellness/*userBioMetrics*.json` | weight |
   | `TrainingReadiness*`, `RunRacePredictions*`, `TrainingHistory*`, `healthStatusData*`, `*MaxMet*`/`*Vo2Max*` | kept raw as export-only data |

2. **Review** the comparison. Garmin publishes no data dictionary for the export, so the field names
   and units the app assumes (durations in milliseconds, distances in centimetres, calories that look
   like kilojoules, sleep times as text) come from public descriptions of real exports. Before anything
   is sent, the app compares every mapped field with the rows the server already synced from the API,
   on the activities and days both hold:
   - a **core** field that disagrees (activity distance, duration or start time; total sleep; nightly
     HRV; highest Body Battery; steps; weight) blocks the whole stream;
   - any other field that disagrees is left out of the upload;
   - a field that could not be checked (no overlapping item has it on both sides) is left out unless
     you tick "Gửi cả các trường phụ chưa kiểm chứng được".
3. **Choose how to import**:
   - **Chỉ điền chỗ trống** (default, safe): only activities and days the server does not have yet.
     Data from the API always wins.
   - **Ghi đè** (dangerous): export items replace rows with the same activity or day.
   - **Thay thế toàn bộ** (very dangerous): deletes every row of the chosen streams in the export's
     date range, then loads the export.

   For both dangerous modes the app shows, in red, how many rows will be overwritten or deleted, and
   continues only after you type the exact phrase it shows (for a replace, the server checks the same
   phrase again). Cancel is the default button.
4. Before an overwrite or replace, the app writes a **backup** of the affected server rows to
   `%LOCALAPPDATA%\GarminApiDesktop\backups\garmin-backup-<time>.json` (with a `.sha256`), reads it
   back, and stops without changing anything if that fails. **Khôi phục từ bản sao lưu** sends a backup
   back as an overwrite (after taking a fresh backup first).

Imported activities have no original FIT file yet; the Worker's hourly sync downloads it and the full
activity record through the API, a few per run. The FIT files inside the export are not used, because
their names carry no activity id.

## Layout

| Folder | What |
|---|---|
| `src/GarminApi.Core` | Platform-neutral: export reader and mapping, API client, reconciliation, backup, import runner |
| `src/GarminApi.Desktop` | The WPF app (Windows only; builds on any OS with `EnableWindowsTargeting`) |
| `tests/GarminApi.Core.Tests` | xUnit tests; a synthetic export shaped like a real one, and an in-memory stand-in for the Worker |

`tests/…/ContractTests.cs` writes the request the client sends for the sample export to
`test/fixtures/desktop-import-batch.json`; the Worker's `test/desktop-contract.test.ts` posts that same
file to the real import route, so both sides agree on the format. Refresh it with
`UPDATE_CONTRACT=1 dotnet test --project tests/GarminApi.Core.Tests`.

`GarminApiDesktop.exe --smoke-test` opens every page in both themes and exits with 0, or 1 if anything
failed to load; CI runs it on Windows.
