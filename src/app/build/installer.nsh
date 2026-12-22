; Extra steps for the Windows installer (NSIS), included by electron-builder.
; The app registers its Explorer context menu itself on first launch (per user, in its own
; language; see src/native/host/shell-integration.ts). The uninstaller removes those entries.

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\*\shell\CFDrop.Share"
  DeleteRegKey HKCU "Software\Classes\*\shell\CFDrop.Open"
  DeleteRegKey HKCU "Software\Classes\*\shell\cfdrop"
!macroend
