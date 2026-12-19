param(
  [string]$BinaryPath = (Join-Path (Resolve-Path (Join-Path $PSScriptRoot "..\..")) "dist\cfdrop.exe"),
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

$KeyPaths = @(
  "HKCU:\Software\Classes\*\shell\cfdrop",
  "HKCU:\Software\Classes\Directory\shell\cfdrop"
)

if ($Uninstall) {
  foreach ($KeyPath in $KeyPaths) {
    if (Test-Path $KeyPath) {
      Remove-Item -Path $KeyPath -Recurse -Force
      Write-Host "Removed Explorer context menu entry: $KeyPath"
    }
  }
  exit 0
}

$ResolvedBinary = (Resolve-Path $BinaryPath).Path
$IconPath = Join-Path $PSScriptRoot "cfdrop.ico"
$IconValue = if (Test-Path $IconPath) { "`"$IconPath`"" } else { "`"$ResolvedBinary`",0" }

foreach ($KeyPath in $KeyPaths) {
  New-Item -Path $KeyPath -Force | Out-Null
  Set-ItemProperty -Path $KeyPath -Name "(Default)" -Value "Upload with CF Drop"
  Set-ItemProperty -Path $KeyPath -Name "Icon" -Value $IconValue

  $CommandPath = Join-Path $KeyPath "command"
  New-Item -Path $CommandPath -Force | Out-Null
  Set-ItemProperty -Path $CommandPath -Name "(Default)" -Value "`"$ResolvedBinary`" `"%1`""
  Write-Host "Registered Explorer context menu entry: $KeyPath -> $ResolvedBinary"
}
