@echo off
rem Double-click on Windows: choose Herdr mods, install them and switch the layout.
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "PYTHONUTF8=1"

set "PY="
where py >nul 2>nul
if not errorlevel 1 set "PY=py -3"
if defined PY goto run
python -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>nul
if not errorlevel 1 set "PY=python"
if defined PY goto run

echo Python 3.9 or newer is required.
echo Install it from https://www.python.org/downloads/ with "Add python.exe to PATH" checked,
echo then run this file again.
echo.
pause
exit /b 1

:run
%PY% install.py --menu --activate
set "CODE=%ERRORLEVEL%"
echo.
pause
exit /b %CODE%
