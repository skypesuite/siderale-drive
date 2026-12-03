; Siderale Drive NSIS customisations.
; The installer is intentionally per-user (no admin required) and asks whether
; to keep local data (index, cache, logs, staged uploads) during uninstall.

!macro customUnInstall
  MessageBox MB_YESNO|MB_ICONQUESTION "Vuoi conservare i dati locali di Siderale Drive (indice, cache, registro e caricamenti in sospeso)?$\r$\n$\r$\nDo you want to keep Siderale Drive local data (index, cache, logs and pending uploads)?" /SD IDYES IDYES +2
  RMDir /r "$APPDATA\Siderale Drive"
!macroend
