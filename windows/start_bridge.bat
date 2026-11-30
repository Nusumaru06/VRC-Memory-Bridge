@echo off
cd /d "%~dp0"
where pyw >nul 2>nul
if %errorlevel%==0 (
  start "" pyw -3 "bridge_gui.pyw"
) else (
  start "" pythonw "bridge_gui.pyw"
)
