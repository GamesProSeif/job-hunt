; Included in the installer by electron-builder (nsis.include in electron-builder.yml).

; Before an update, the installer moves the old version's files out of the install folder. Versions up to 0.1.1 let
; Next write its page cache there (resources\server\.next\server\route-cache), with paths too long to move, so the
; update failed with "Failed to uninstall old application files". The cache is only a cache: delete it first, with
; cmd's rd on a \?\ path, which has no length limit. Runs in .onInit, before the old version is uninstalled.
!macro customInit
  Push $0
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${if} $0 == ""
    ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${endif}
  ${if} $0 != ""
  ${andIf} ${FileExists} "$0\resources\server\.next\server\route-cache\*.*"
    nsExec::Exec '"$SYSDIR\cmd.exe" /c rd /s /q "\?\$0\resources\server\.next\server\route-cache"'
    Pop $0
  ${endif}
  Pop $0
!macroend
