; Installer for the Windows app (Inno Setup 6). Run by src/native/scripts/build-windows.mjs, which
; passes Version, Arch, SourceDir, and OutputDir.

[Setup]
AppId={{7E0C6C5B-2C0B-4C7E-9B0A-3B6B8C2B9F11}
AppName=CF Drop
AppVersion={#Version}
AppPublisher=Synapair
AppPublisherURL=https://synapair.com
AppSupportURL=https://github.com/synapair/cfdrop
DefaultDirName={autopf}\CF Drop
DisableProgramGroupPage=yes
; Per user, so no administrator rights are needed.
PrivilegesRequired=lowest
MinVersion=10.0.17763
#if Arch == "arm64"
ArchitecturesAllowed=arm64
ArchitecturesInstallIn64BitMode=arm64
#else
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#endif
SetupIconFile=..\..\..\app\build\icon.ico
UninstallDisplayIcon={app}\cfdrop-app.exe
UninstallDisplayName=CF Drop
OutputDir={#OutputDir}
OutputBaseFilename=cfdrop-app-windows-{#Arch}-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "ja"; MessagesFile: "compiler:Languages\Japanese.isl"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\CF Drop"; Filename: "{app}\cfdrop-app.exe"

[Run]
Filename: "{app}\cfdrop-app.exe"; Description: "{cm:LaunchProgram,CF Drop}"; Flags: nowait postinstall skipifsilent

; The app adds its Explorer menu entries on first launch (see host/shell-integration.ts).
[Registry]
Root: HKCU; Subkey: "Software\Classes\*\shell\CFDrop.Share"; Flags: dontcreatekey uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\*\shell\CFDrop.Open"; Flags: dontcreatekey uninsdeletekey
