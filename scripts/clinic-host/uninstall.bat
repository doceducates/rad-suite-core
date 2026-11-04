@echo off
:: Rad Suite Clinic Node - 1-Click Clean Removal & Teardown
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [!] Requesting Administrative privileges...
    powershell -NoProfile -Command "Start-Process cmd -ArgumentList '/c \"\"%~dp0uninstall.bat\"\"' -Verb runAs"
    exit /b
)

echo ==============================================================
echo   STOPPING AND REMOVING RAD SUITE SERVICES & SCHEDULED TASKS...
echo ==============================================================

:: 1. Remove immortal scheduled task lifeline
schtasks /Delete /TN "RadSuite_Immortal_Lifeline" /F >nul 2>&1

:: 2. Stop and remove NSSM-managed services if present
set "BASE_DIR=%~dp0.."
set "NSSM_EXE=%BASE_DIR%\bin\nssm.exe"
if exist "%~dp0nssm.exe" set "NSSM_EXE=%~dp0nssm.exe"

if exist "%NSSM_EXE%" (
    "%NSSM_EXE%" stop RadSuiteWatchdog >nul 2>&1
    "%NSSM_EXE%" remove RadSuiteWatchdog confirm >nul 2>&1
    "%NSSM_EXE%" stop RadSuiteEdgeAgent >nul 2>&1
    "%NSSM_EXE%" remove RadSuiteEdgeAgent confirm >nul 2>&1
    "%NSSM_EXE%" stop Orthanc >nul 2>&1
    "%NSSM_EXE%" remove Orthanc confirm >nul 2>&1
)

:: 3. Stop and delete via native Windows sc.exe
sc stop RadSuiteWatchdog >nul 2>&1
sc delete RadSuiteWatchdog >nul 2>&1
sc stop RadSuiteEdgeAgent >nul 2>&1
sc delete RadSuiteEdgeAgent >nul 2>&1
sc stop Orthanc >nul 2>&1
sc delete Orthanc >nul 2>&1

:: 4. Remove Windows Firewall rule for Port 11115
netsh advfirewall firewall delete rule name="RadSuite DICOM Edge (11115)" >nul 2>&1

echo.
echo [*] All Rad Suite Edge Agent services and tasks removed cleanly.
echo.
pause
