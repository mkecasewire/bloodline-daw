; electron-builder includes this file before its assisted installer and uninstaller.
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
  !define MUI_FINISHPAGE_RUN_TEXT "Start Bloodline"
!macroend

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customInit
  ${If} ${isForAllUsers}
    Abort "Bloodline installs for the current user only."
  ${EndIf}
  StrCpy $hasPerMachineInstallation "0"
!macroend

; An update runs the previously installed uninstaller. Its /ifempty can
; discard other programs' values unless there is a subkey during that run.
!macro protectKey path
  ClearErrors
  WriteRegStr HKCU "${path}\Bloodline.Setup" "Updating" "1"
  ${If} ${Errors}
    SetErrorLevel 1
    Abort "Cannot preserve file associations. Installation stopped."
  ${EndIf}
!macroend

!macro guardOldUninstaller ext
  !insertmacro protectKey "Software\Classes\.${ext}\OpenWithProgids"
!macroend

; Ask the installed window to close. Do not force an exit if saving takes time.
!macro customCheckAppRunning
  ReadRegStr $R8 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ; The uninstaller owns the whole application directory. Never adopt a song
  ; directory or another nonempty folder as a fresh installation.
  !ifndef BUILD_UNINSTALLER
    ; Match electron-builder's fallback when the previous install lacks InstallLocation.
    ${If} $R8 == ""
      ReadRegStr $R7 HKCU "${UNINSTALL_REGISTRY_KEY}" "UninstallString"
      ${If} $R7 != ""
        !insertmacro GetInQuotes $R6 "$R7"
        ${If} $R6 == ""
          SetErrorLevel 1
          Abort "Cannot locate the previous installation of Bloodline."
        ${EndIf}
        Push $R6
        Call GetFileParent
        Pop $R8
      ${EndIf}
    ${EndIf}
    ${If} $INSTDIR == "$DOCUMENTS\Bloodline"
    ${OrIf} $INSTDIR == "$LOCALAPPDATA\Bloodline"
    ${OrIf} $INSTDIR == "$LOCALAPPDATA\Bloodline\data"
      SetErrorLevel 1
      Abort "Choose an application folder separate from your songs."
    ${EndIf}
    ${If} $INSTDIR != $R8
      FindFirst $R6 $R7 "$INSTDIR\*.*"
      ${While} $R7 != ""
        ${If} $R7 != "."
        ${AndIf} $R7 != ".."
          FindClose $R6
          SetErrorLevel 1
          Abort "Choose an empty folder for Bloodline."
        ${EndIf}
        FindNext $R6 $R7
      ${EndWhile}
      FindClose $R6
      ClearErrors
    ${EndIf}
  !endif
  ${If} $R8 == ""
    StrCpy $R8 "$INSTDIR"
  ${EndIf}
  StrCpy $R6 "$R8"
  ; A 32-bit PowerShell cannot see the path of the 64-bit application.
  StrCpy $R7 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  ${IfNot} ${FileExists} "$R7"
    StrCpy $R7 "$PowerShellPath"
  ${EndIf}
  Push $0
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLOODLINE_SETUP_EXE", w "$R8\Bloodline.exe") i.r0'
  ${If} $0 != 0
    ; Enumerate first. No matches is fine, but an unreadable path is not.
    nsExec::ExecToLog /TIMEOUT=45000 `"$R7" -NoProfile -NonInteractive -Command "$$ErrorActionPreference='Stop'; try { $$apps = Get-Process | Where-Object { $$_.ProcessName -eq 'Bloodline' } | Where-Object { if ($$_.HasExited) { return $$false }; $$path = $$_.Path; if (-not $$path) { exit 1 }; $$path -eq $$env:BLOODLINE_SETUP_EXE }; foreach ($$p in $$apps) { if (-not $$p.HasExited -and $$p.MainWindowHandle -ne [IntPtr]::Zero) { [void]$$p.CloseMainWindow() } }; foreach ($$p in $$apps) { if (-not $$p.HasExited -and -not $$p.WaitForExit(30000)) { exit 1 } }; exit 0 } catch { exit 1 }"`
    Pop $R8
  ${Else}
    StrCpy $R8 "error"
  ${EndIf}
  Pop $0
  ${If} $R8 != "0"
    SetErrorLevel 1
    Abort "Close Bloodline after saving your song, then try again."
  ${EndIf}
  !ifndef BUILD_UNINSTALLER
    ${If} ${FileExists} "$R6\Uninstall Bloodline.exe"
      !insertmacro formats guardOldUninstaller
      !insertmacro protectKey "Software\Classes\.bloodline"
      !insertmacro protectKey "Software\Classes\.bloodbackup"
    ${EndIf}
  !endif
!macroend

; Other programs keep their defaults. No changes to Explorer's UserChoice.
!macro unprotectKey path
  DeleteRegValue HKCU "${path}\Bloodline.Setup" "Updating"
  !insertmacro removeEmptyKey "${path}\Bloodline.Setup"
!macroend
!macro offer ext
  !insertmacro unprotectKey "Software\Classes\.${ext}\OpenWithProgids"
  WriteRegNone HKCU "Software\Classes\.${ext}\OpenWithProgids" "Bloodline.Project"
!macroend
; /ifempty checks subkeys only. A successful enumeration can return the
; empty name of a default value, so test the error flag, never the name.
!macro removeEmptyKey path
  ClearErrors
  EnumRegValue $R8 HKCU "${path}" 0
  ${If} ${Errors}
    ; Enumeration can also fail on an unreadable or overlong name.
    ; Require a successful count before deleting anything.
    Push $0
    Push $1
    Push $2
    System::Call 'advapi32::RegOpenKeyExW(p 0x80000001, w "${path}", i 0, i 0x20019, *p .r1) i.r0'
    ${If} $0 == 0
      System::Call 'advapi32::RegQueryInfoKeyW(p r1, p 0, p 0, p 0, p 0, p 0, p 0, *i .r2, p 0, p 0, p 0, p 0) i.r0'
      System::Call 'advapi32::RegCloseKey(p r1)'
      ${If} $0 == 0
      ${AndIf} $2 == 0
        DeleteRegKey /ifempty HKCU "${path}"
      ${EndIf}
    ${EndIf}
    Pop $2
    Pop $1
    Pop $0
  ${EndIf}
  ClearErrors
!macroend

!macro forget ext
  DeleteRegValue HKCU "Software\Classes\.${ext}\OpenWithProgids" "Bloodline.Project"
  !insertmacro removeEmptyKey "Software\Classes\.${ext}\OpenWithProgids"
  !insertmacro removeEmptyKey "Software\Classes\.${ext}"
!macroend
!macro formats action
  !insertmacro ${action} als
  !insertmacro ${action} rpp
  !insertmacro ${action} dawproject
  !insertmacro ${action} mid
  !insertmacro ${action} midi
  !insertmacro ${action} flp
  !insertmacro ${action} wav
  !insertmacro ${action} flac
  !insertmacro ${action} mp3
  !insertmacro ${action} aif
  !insertmacro ${action} aiff
!macroend

!macro customInstall
  WriteRegStr HKCU "Software\Classes\Bloodline.Project" "" "Bloodline"
  WriteRegStr HKCU "Software\Classes\Bloodline.Project\DefaultIcon" "" '"$appExe",0'
  WriteRegStr HKCU "Software\Classes\Bloodline.Project\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr HKCU "Software\Classes\.bloodline" "" "Bloodline.Project"
  WriteRegStr HKCU "Software\Classes\.bloodbackup" "" "Bloodline.Project"
  !insertmacro unprotectKey "Software\Classes\.bloodline"
  !insertmacro unprotectKey "Software\Classes\.bloodbackup"
  !insertmacro formats offer
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro removeDefault ext
  ReadRegStr $R8 HKCU "Software\Classes\.${ext}" ""
  ${If} $R8 == "Bloodline.Project"
    DeleteRegValue HKCU "Software\Classes\.${ext}" ""
    !insertmacro removeEmptyKey "Software\Classes\.${ext}"
  ${EndIf}
!macroend

!macro customUnInstall
  !insertmacro removeDefault bloodline
  !insertmacro removeDefault bloodbackup
  !insertmacro formats forget
  DeleteRegKey HKCU "Software\Classes\Bloodline.Project"
  ReadRegStr $R8 HKCU "Software\Classes\bloodline-companion\shell\open\command" ""
  ${If} $R8 == '"$INSTDIR\resources\companion\BloodlineCompanion.exe" "%1"'
    DeleteRegKey HKCU "Software\Classes\bloodline-companion"
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${IfNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\bloodline-updater"
  ${EndIf}
  ${IfNot} ${isUpdated}
  ${AndIfNot} ${Silent}
  ${AndIf} ${FileExists} "$LOCALAPPDATA\Bloodline\data\*.*"
    MessageBox MB_YESNO|MB_ICONQUESTION "Keep your songs and settings on this computer? Choose No to permanently delete the app's local data. Copies in Documents will stay." /SD IDYES IDYES keepSongs
    RMDir /r "$LOCALAPPDATA\Bloodline\data"
    keepSongs:
  ${EndIf}
!macroend
