# Starts the built Windows app with an empty configuration and opens its three pages, the way a
# screen reader would. Fails if a page does not appear, for example when the window stays blank.
#
#   ./src/native/windows/tests/smoke.ps1 -Exe src/native/windows/bin/publish/x64/cfdrop-app.exe
param([Parameter(Mandatory)][string]$Exe)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$Descendants = [System.Windows.Automation.TreeScope]::Descendants
$Everything = [System.Windows.Automation.Condition]::TrueCondition

$settings = Join-Path ([System.IO.Path]::GetTempPath()) "cfdrop-smoke-$PID"
New-Item -ItemType Directory -Force $settings | Out-Null
$env:XDG_CONFIG_HOME = $settings
$env:CFDROP_LANG = "en"

function Get-Elements {
  $app.Refresh()
  if ($app.MainWindowHandle -eq 0) { return @() }
  $window = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
  return @($window.FindAll($Descendants, $Everything))
}

function Wait-Text([string]$Text) {
  $names = @()
  for ($i = 0; $i -lt 60; $i++) {
    if ($app.HasExited) { throw "The app exited with code $($app.ExitCode)." }
    try { $names = @(Get-Elements | ForEach-Object { $_.Current.Name } | Where-Object { $_ }) }
    # Elements can disappear while the page is being replaced.
    catch { $names = @() }
    if ($names -contains $Text) { Write-Host "ok: $Text"; return }
    Start-Sleep -Milliseconds 500
  }
  throw "'$Text' did not appear. The window shows: $($names -join ' | ')"
}

function Open-Tab([string]$Name) {
  $tab = Get-Elements | Where-Object {
    $_.Current.Name -eq $Name -and $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::RadioButton
  } | Select-Object -First 1
  if (-not $tab) { throw "The tab '$Name' was not found." }
  $tab.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
}

$app = Start-Process -FilePath (Resolve-Path $Exe).Path -PassThru
try {
  $null = $app.Handle # Keeps the exit code readable.
  Wait-Text "Upload & Share"
  Open-Tab "History & Files"
  Wait-Text "History & Hosted Files"
  Open-Tab "Account & Settings"
  Wait-Text "Account ID"
}
catch {
  if ($env:GITHUB_ACTIONS) { Write-Host "::error::Windows app: $_" }
  throw
}
finally {
  if (-not $app.HasExited) { Stop-Process -Id $app.Id -Force }
}
