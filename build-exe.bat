@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

set "MODE=win"
set "NO_PAUSE=0"
set "SHOW_HELP=0"

:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--dir" set "MODE=dir"
if /I "%~1"=="--no-pause" set "NO_PAUSE=1"
if /I "%~1"=="--help" set "SHOW_HELP=1"
if /I "%~1"=="-h" set "SHOW_HELP=1"
shift
goto parse_args

:args_done
if "%SHOW_HELP%"=="1" (
  echo Usage: build-exe.bat [--dir] [--no-pause]
  echo   default    : Build full .exe packages ^(npm run dist:win^)
  echo   --dir      : Build unpacked folder only ^(npm run pack^)
  echo   --no-pause : Exit without waiting for keypress
  exit /b 0
)
echo ============================================
echo   Rxmd Windows Packaging Script
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found in PATH. Please install Node.js first.
  goto fail
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm not found in PATH.
  goto fail
)

tasklist /FI "IMAGENAME eq Rxmd.exe" 2>nul | find /I "Rxmd.exe" >nul
if not errorlevel 1 (
  echo [WARN] Rxmd.exe is currently running.
  echo        Please close Rxmd.exe before packaging, otherwise files in release\ may be locked.
  goto fail
)

if not exist "node_modules" (
  echo [1/2] node_modules not found, running npm install...
  call npm install
  if errorlevel 1 goto fail
)

if /I "%MODE%"=="dir" (
  echo [Build] Running: npm run pack ^(tsc --noEmit ^&^& vite build ^&^& electron-builder --dir^)
  call npm run pack
  if errorlevel 1 goto fail
  echo.
  echo [OK] Unpacked build ready:
  echo   %~dp0release\win-unpacked\Rxmd.exe
) else (
  echo [Build] Running: npm run dist:win ^(tsc --noEmit ^&^& vite build ^&^& electron-builder --win^)
  call npm run dist:win
  if errorlevel 1 goto fail
  echo.
  echo [OK] .exe packages generated in release\:
  echo   %~dp0release\Rxmd-^<version^>-portable.exe ^(Portable^)
  echo   %~dp0release\Rxmd-Setup-^<version^>.exe    ^(Installer^)
  echo   %~dp0release\win-unpacked\Rxmd.exe          ^(Unpacked^)
)

echo.
if "%NO_PAUSE%"=="0" pause
exit /b 0

:fail
echo.
echo [FAILED] Packaging did not complete.
if "%NO_PAUSE%"=="0" pause
exit /b 1
