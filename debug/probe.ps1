# Starts the app, then records what is on screen, whether the UI thread answers, and swallowed errors.
param([string]$Exe, [string]$Out, [string]$Name, [string]$Lang = "", [switch]$SignedIn, [int[]]$At = @(4, 10))
$ErrorActionPreference = "Continue"
New-Item -ItemType Directory -Force $Out | Out-Null
$prefix = Join-Path (Resolve-Path $Out) $Name
$configHome = Join-Path $env:RUNNER_TEMP "cfg-$Name"
New-Item -ItemType Directory -Force "$configHome\cfdrop" | Out-Null
$env:XDG_CONFIG_HOME = $configHome
$env:CFDROP_TRACE = "$prefix.trace.txt"
$env:CFDROP_LANG = $(if ($Lang) { $Lang } else { $null })
$env:CFDROP_ACCOUNT_ID = $(if ($SignedIn) { "0" * 32 } else { $null })
$env:CFDROP_API_TOKEN = $(if ($SignedIn) { "not-a-real-token" } else { $null })
if ($SignedIn) {
  '[{"id":"1","slug":"hello","publicUrl":"https://cfdrop.example.workers.dev/hello","workerName":"cfdrop","fileName":"index.html","contentType":"text/html","size":2095,"storageBackend":"r2","cacheControl":"public, max-age=3600","effectiveCacheControl":"public, max-age=3600","passwordProtected":true,"trackingEnabled":true,"uploadedAt":"2026-12-22T00:00:00.000Z"}]' | Set-Content -Encoding ascii "$configHome\cfdrop\history.json"
}
Add-Type -AssemblyName System.Drawing, System.Windows.Forms, UIAutomationClient, UIAutomationTypes
$report = @("== $Name  $Exe")
$app = Start-Process -FilePath $Exe -PassThru -WorkingDirectory $env:USERPROFILE
$start = Get-Date
foreach ($second in $At) {
  $wait = $second - ((Get-Date) - $start).TotalSeconds
  if ($wait -gt 0) { Start-Sleep -Milliseconds ([int]($wait * 1000)) }
  $app.Refresh()
  if ($app.HasExited) { $report += "t=${second}s: app exited, code $($app.ExitCode)"; break }
  $helper = @(Get-Process cfdrop-host -ErrorAction SilentlyContinue)
  $report += "t=${second}s: responding=$($app.Responding) cpu=$([math]::Round($app.TotalProcessorTime.TotalSeconds, 2))s helpers=$($helper.Count) helperCpu=$([math]::Round(($helper | Measure-Object CPU -Sum).Sum, 2))s window=$($app.MainWindowHandle)"
  $size = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $shot = New-Object System.Drawing.Bitmap $size.Width, $size.Height
  $graphics = [System.Drawing.Graphics]::FromImage($shot)
  try { $graphics.CopyFromScreen($size.Location, [System.Drawing.Point]::Empty, $size.Size); $shot.Save("$prefix-$second.png") } catch { $report += "screenshot failed: $_" }
  if ($app.Responding -and $app.MainWindowHandle -ne 0) {
    try {
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
      $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
      $names = @($all | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName.Replace('ControlType.', '')):$($_.Current.Name)" })
      $report += "  elements=$($names.Count): " + (($names | Select-Object -First 45) -join " | ")
    } catch { $report += "  automation failed: $_" }
  }
}
if (-not $app.HasExited) { Stop-Process -Id $app.Id -Force }
Start-Sleep -Milliseconds 500
Get-Process cfdrop-host -ErrorAction SilentlyContinue | Stop-Process -Force
if (Test-Path "$prefix.trace.txt") { $report += "-- errors"; $report += Get-Content "$prefix.trace.txt" -TotalCount 120 }
$report | Set-Content -Encoding utf8 "$prefix.report.txt"
$report
