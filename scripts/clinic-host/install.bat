@echo off
setlocal EnableDelayedExpansion

:: 1. Strip trailing backslash from directory
set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"
cd /d "%SCRIPT_DIR%"

:: 2. Check for administrative privileges
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo ==============================================================
    echo   RAD SUITE CLINIC NODE - ELEVATION REQUIRED
    echo ==============================================================
    echo   Requesting Administrator privileges...
    echo   Please click "YES" on the Windows UAC confirmation prompt.
    echo.
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell.exe -ArgumentList '-NoProfile -ExecutionPolicy Bypass -NoExit -File """"%SCRIPT_DIR%\install-sandbox.ps1""""' -Verb RunAs"
    exit /b
)

:: 3. Already Admin: run PowerShell installer directly
echo ==============================================================
echo   RAD SUITE CLINIC NODE - AUTOMATED EDGE DEPLOYMENT
echo ==============================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%\install-sandbox.ps1"

if %errorlevel% neq 0 (
    echo.
    echo ==============================================================
    echo   [!] INSTALLATION FAILED with exit code %errorlevel%
    echo ==============================================================
    pause
    exit /b %errorlevel%
)

echo.
pause
