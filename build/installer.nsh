; Extra steps for the Crew NSIS installer (included by electron-builder.yml, nsis.include).

!macro customUnInstall
  ; the crew:// link handler is removed only when it points at this install (it may belong to
  ; another copy)
  SetShellVarContext current
  ReadRegStr $R9 HKCU "Software\Classes\crew\shell\open\command" ""
  StrCmp $R9 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"' 0 +2
  DeleteRegKey HKCU "Software\Classes\crew"
  ; electron-builder's uninstaller leaves the desktop shortcut alone when createDesktopShortcut is
  ; false
  ${ifNot} ${isUpdated}
    Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  ${endIf}
  ${ifNot} ${isUpdated}
    IfSilent crewKeepData
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your Crew data (agents, chat history, settings and logs)?$\r$\n$\r$\nChoose No to keep it, for example if you plan to install Crew again." IDNO crewKeepData
    SetShellVarContext current
    RMDir /r "$APPDATA\${APP_FILENAME}"
    RMDir /r "$APPDATA\crew"
    crewKeepData:
  ${endIf}
!macroend

; The last page of the installer
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function crewDesktopShortcut
    SetShellVarContext current
    CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Create a desktop shortcut"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION crewDesktopShortcut
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
  !insertmacro MUI_PAGE_FINISH
!macroend

; crew:// invite links
!macro customInstall
  WriteRegStr HKCU "Software\Classes\crew" "" "URL:Crew invite"
  WriteRegStr HKCU "Software\Classes\crew" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\crew\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\crew\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend
