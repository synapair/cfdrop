# Uses the fixed app like a person would and records every screen, swallowed errors and exits.
param([string]$Exe, [string]$Out)
$ErrorActionPreference = "Continue"
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
Add-Type -AssemblyName System.Drawing, System.Windows.Forms, UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$Down = [System.Windows.Automation.TreeScope]::Descendants
$Any = [System.Windows.Automation.Condition]::TrueCondition
$script:log = @()

function Say($text) { $script:log += $text; Write-Host $text }

function Shot($name) {
  $size = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bitmap = New-Object System.Drawing.Bitmap $size.Width, $size.Height
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try { $graphics.CopyFromScreen($size.Location, [System.Drawing.Point]::Empty, $size.Size); $bitmap.Save("$Out\$name.png") }
  catch { Say "screenshot failed: $_" }
}

Add-Type -ReferencedAssemblies System.Drawing @"
using System; using System.Drawing; using System.Runtime.InteropServices;
public static class Window {
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
  public static void Save(IntPtr window, int width, int height, string file) {
    using (var bitmap = new Bitmap(width, height)) {
      using (var g = Graphics.FromImage(bitmap)) { var dc = g.GetHdc(); PrintWindow(window, dc, 2); g.ReleaseHdc(dc); }
      bitmap.Save(file);
    }
  }
}
"@
# Only the app's window, also when something else covers it.
function Shot-Window($name) {
  $box = (Root).Current.BoundingRectangle
  try { [Window]::Save($script:app.MainWindowHandle, [int]$box.Width, [int]$box.Height, "$Out\$name.png") } catch { Say "  FAIL window picture: $_" }
}
function Enter-Text($pattern, $value) {
  $field = (Root).FindAll($Down, $Any) | Where-Object { $_.Current.Name -like $pattern -and $_.Current.ControlType.ProgrammaticName -match 'Edit$' } | Select-Object -First 1
  if (-not $field) { Say "  FAIL enter ${pattern}: not found"; return }
  try { $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($value) } catch { Say "  FAIL enter ${pattern}: $_" }
  Start-Sleep -Milliseconds 600
}
function Maximize { (Root).GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).SetWindowVisualState([System.Windows.Automation.WindowVisualState]::Maximized); Start-Sleep 1 }

function Start-Case($name, [string[]]$Arguments = @(), [switch]$SignedIn, [string]$Lang = "en", [string]$HostPath = "") {
  $script:case = $name
  Say "== $name"
  $settings = Join-Path $env:RUNNER_TEMP "cfg-$name"
  New-Item -ItemType Directory -Force "$settings\cfdrop" | Out-Null
  $env:XDG_CONFIG_HOME = $settings
  $env:CFDROP_LANG = $Lang
  $env:CFDROP_TRACE = "$Out\$name.trace.txt"
  $env:CFDROP_HOST = $(if ($HostPath) { $HostPath } else { $null })
  $env:CFDROP_ACCOUNT_ID = $(if ($SignedIn) { "0" * 32 } else { $null })
  $env:CFDROP_API_TOKEN = $(if ($SignedIn) { "not-a-real-token" } else { $null })
  if ($SignedIn) {
    '[{"id":"1","slug":"hello","publicUrl":"https://cfdrop.example.workers.dev/hello","workerName":"cfdrop","fileName":"index.html","contentType":"text/html","size":2095,"storageBackend":"r2","cacheControl":"public, max-age=3600","effectiveCacheControl":"public, max-age=3600","passwordProtected":true,"trackingEnabled":true,"uploadedAt":"2026-12-22T00:00:00.000Z"}]' |
      Set-Content -Encoding ascii "$settings\cfdrop\history.json"
  }
  $options = @{ FilePath = $Exe; PassThru = $true; WorkingDirectory = $env:USERPROFILE }
  if ($Arguments.Count) { $options.ArgumentList = $Arguments }
  $script:app = Start-Process @options
  $null = $script:app.Handle
  Start-Sleep -Seconds 4
}

function Root {
  $script:app.Refresh()
  if ($script:app.HasExited -or $script:app.MainWindowHandle -eq 0) { return $null }
  $A::FromHandle($script:app.MainWindowHandle)
}

function Check($step) {
  $script:app.Refresh()
  if ($script:app.HasExited) { Say "  FAIL ${step}: app exited, code $($script:app.ExitCode)"; return }
  $root = Root
  if (-not $root) { Say "  FAIL ${step}: no window"; Shot "$script:case-$step"; return }
  $names = @($root.FindAll($Down, $Any) | ForEach-Object { $_.Current.Name } | Where-Object { $_ -and $_ -match '\w' } | Select-Object -Unique)
  $box = $root.Current.BoundingRectangle
  Say "  ok ${step}: responding=$($script:app.Responding) window=$([int]$box.X),$([int]$box.Y) $([int]$box.Width)x$([int]$box.Height) names=$($names.Count): $(($names | Select-Object -First 40) -join ' | ')"
  Shot-Window "$script:case-$step"
}

function Press($pattern) {
  $root = Root
  if (-not $root) { Say "  FAIL press ${pattern}: no window"; return }
  $target = $root.FindAll($Down, $Any) |
    Where-Object { $_.Current.Name -like $pattern -and $_.Current.ControlType.ProgrammaticName -match 'Button$' -and $_.Current.IsEnabled } |
    Select-Object -First 1
  if (-not $target) { Say "  FAIL press ${pattern}: not found"; return }
  $p = $null
  try {
    if ($target.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) { $p.Select() }
    elseif ($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke() }
    else { Say "  FAIL press ${pattern}: cannot be pressed" }
  } catch { Say "  FAIL press ${pattern}: $_" }
  Start-Sleep -Milliseconds 1200
}

function Stop-Case {
  $script:app.Refresh()
  if (-not $script:app.HasExited) { Stop-Process -Id $script:app.Id -Force }
  Start-Sleep -Milliseconds 400
  Get-Process cfdrop-host -ErrorAction SilentlyContinue | Stop-Process -Force
  $trace = "$Out\$script:case.trace.txt"
  if (Test-Path $trace) {
    Select-String -Path $trace -Pattern '^\[[^\]]+\] (first chance|UNHANDLED|unobserved task): (.*)' |
      ForEach-Object { "  error: $($_.Matches[0].Groups[1].Value): $($_.Matches[0].Groups[2].Value)" } |
      Group-Object | ForEach-Object { Say "$($_.Name) x$($_.Count)" }
  }
}

$file = "$env:RUNNER_TEMP\hello file.txt"
"hello" | Set-Content $file

Start-Case "small-screen"; Check "start"; Stop-Case

try { Set-DisplayResolution -Width 1920 -Height 1080 -Force -ErrorAction Stop | Out-Null; Start-Sleep 2 }
catch { Say "resolution unchanged: $_" }

Start-Case "signed-out"
Check "upload"
Press "History & Files"; Check "history"
Press "Account & Settings"; Check "settings"
Press "Theme:*"; Press "Theme:*"; Check "settings-dark"
Press "Upload"; Check "upload-dark"
Press "Theme:*"
Press "Account & Settings"; Maximize
Enter-Text "Account ID" "test account"; Enter-Text "API Token*" "test-token"; Enter-Text "Custom Domain*" "https://files.example.com"
Check "settings-filled"
Press "History & Files"; Enter-Text "Search*" "hello"; Check "history-search"
Stop-Case

Start-Case "signed-in" -SignedIn
Check "upload"
Press "History & Files"; Check "history"
Press "Delete: index.html"; Check "delete-dialog"
Press "Cancel"; Check "delete-cancelled"
Press "Account & Settings"; Check "settings"
Stop-Case

Start-Case "open-file" -SignedIn -Arguments @("`"$file`"")
Check "queue"
Press "Clear All"; Check "cleared"
Stop-Case

Start-Case "quick-share" -Arguments @("--share", "`"$file`""); Check "not-signed-in"; Stop-Case
Start-Case "japanese" -Lang ja; Check "start"; Stop-Case
Start-Case "helper-missing" -HostPath "C:\missing\cfdrop-host.exe"; Check "start"; Stop-Case

$bad = "$env:RUNNER_TEMP\bad-host.cmd"
"@echo {`"id`":1,`"ok`":true,`"data`":{`"version`":5}}`r`n@ping -n 20 127.0.0.1 >nul" | Set-Content -Encoding ascii $bad
Start-Case "bad-reply" -HostPath $bad; Check "start"; Stop-Case

# Every button of the top bar must be inside the window, in each language and at each width.
function Check-TopBar($width) {
  $root = Root
  $root.GetCurrentPattern([System.Windows.Automation.TransformPattern]::Pattern).Resize($width, 700)
  Start-Sleep -Milliseconds 700
  $box = $root.Current.BoundingRectangle; $end = 0; $previous = $null; $bad = @(); $count = 0
  $bar = $root.FindAll($Down, $Any) | Where-Object { $_.Current.ControlType.ProgrammaticName -match '(Button|ComboBox)$' -and $_.Current.BoundingRectangle.Top -lt $box.Top + 45 } | Sort-Object { $_.Current.BoundingRectangle.Left }
  foreach ($item in $bar) {
    $r = $item.Current.BoundingRectangle; $count++
    if ($r.Right -gt $box.Right + 1 -or $item.Current.IsOffscreen) { $bad += "outside: $($item.Current.Name)" }
    if ($r.Left -lt $end - 1) { $bad += "overlap: $previous / $($item.Current.Name)" }
    $end = $r.Right; $previous = $item.Current.Name
  }
  $state = $(if ($bad.Count -or $count -ne 9) { "FAIL" } else { "ok" })
  Say "  $state top bar at ${width}: window=$([int]$box.Width) buttons=$count last ends $([int]($box.Right - $end)) px before the edge $($bad -join '; ')"
  if ($width -in 780, 1024, 1140) { Shot-Window "$script:case-$width" }
}
foreach ($language in "en", "de", "es", "fr", "ja", "ko", "zh") {
  Start-Case "bar-$language" -Lang $language
  foreach ($width in 1140, 1100, 1024, 900, 780, 1140) { Check-TopBar $width }
  Stop-Case
}
Start-Case "bar-signed-in" -Lang de -SignedIn
foreach ($width in 1140, 1024, 780) { Check-TopBar $width }
Stop-Case

$script:log | Set-Content -Encoding utf8 "$Out\report.txt"
