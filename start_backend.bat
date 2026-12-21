@echo off
setlocal
cd /d "%~dp0"

where py >nul 2>nul
if not errorlevel 1 (
  py -3 --version >nul 2>nul
  if not errorlevel 1 (
    py -3 backend\server.py
    goto finished
  )
)

where python >nul 2>nul
if not errorlevel 1 (
  python -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
  if not errorlevel 1 (
    python backend\server.py
    goto finished
  )
)

echo Python 3.10 or newer was not found.
echo Install Python from https://www.python.org/downloads/ and enable "Add python.exe to PATH".
echo Then close and reopen Antigravity and run this file again.
pause

:finished
endlocal
