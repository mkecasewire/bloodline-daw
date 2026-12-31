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

; Do not use the builder's default forced shutdown. Ask only the installed window to
; close, and leave the installation untouched if the person cancels or saving takes time.
!macro customCheckAppRunning
  ReadRegStr $R8 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ; The uninstaller owns the whole application directory. Never adopt a song
  ; directory or another nonempty folder as a fresh installation.
  !ifndef BUILD_UNINSTALLER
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
  System::Call 'kernel32::SetEnvironmentVariableW(w "BLOODLINE_SETUP_EXE", w "$R8\Bloodline.exe")'
  nsExec::ExecToLog /TIMEOUT=45000 `"$PowerShellPath" -NoProfile -NonInteractive -Command "$$ErrorActionPreference='Stop'; try { $$apps = Get-Process -Name Bloodline -ErrorAction SilentlyContinue | Where-Object { $$_.Path -eq $$env:BLOODLINE_SETUP_EXE }; foreach ($$p in $$apps) { if ($$p.MainWindowHandle) { [void]$$p.CloseMainWindow() } }; foreach ($$p in $$apps) { if (-not $$p.WaitForExit(30000)) { exit 1 } }; exit 0 } catch { exit 1 }"`
  Pop $R8
  ${If} $R8 != "0"
    SetErrorLevel 1
    Abort "Close Bloodline after saving your song, then try again."
  ${EndIf}
!macroend

; Other programs keep their defaults. No changes to Explorer's UserChoice.
!macro offer ext
  WriteRegNone HKCU "Software\Classes\.${ext}\OpenWithProgids" "Bloodline.Project"
!macroend
!macro forget ext
  DeleteRegValue HKCU "Software\Classes\.${ext}\OpenWithProgids" "Bloodline.Project"
  DeleteRegKey /ifempty HKCU "Software\Classes\.${ext}\OpenWithProgids"
  DeleteRegKey /ifempty HKCU "Software\Classes\.${ext}"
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
  !insertmacro formats offer
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro removeDefault ext
  ReadRegStr $R8 HKCU "Software\Classes\.${ext}" ""
  ${If} $R8 == "Bloodline.Project"
    DeleteRegValue HKCU "Software\Classes\.${ext}" ""
    DeleteRegKey /ifempty HKCU "Software\Classes\.${ext}"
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
  ${AndIfNot} ${Silent}
  ${AndIf} ${FileExists} "$LOCALAPPDATA\Bloodline\data\*.*"
    MessageBox MB_YESNO|MB_ICONQUESTION "Keep your songs and settings on this computer? Choose No to permanently delete the app's local data. Copies in Documents will stay." /SD IDYES IDYES keepSongs
    RMDir /r "$LOCALAPPDATA\Bloodline\data"
    keepSongs:
  ${EndIf}
!macroend
