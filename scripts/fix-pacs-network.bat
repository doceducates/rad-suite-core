@echo off
:: Rad Suite - Universal PACS Network Configurator (Ethernet Cable & HMIS Wi-Fi)

NET SESSION >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [Rad Suite] Requesting Administrator Privileges...
    powershell -Command "Start-Process cmd -ArgumentList '/k \"\"%~f0\"\"' -Verb RunAs"
    exit /b
)

title Rad Suite - Universal PACS Network Routing
color 0b

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fix-pacs-network.ps1"

echo.
pause
