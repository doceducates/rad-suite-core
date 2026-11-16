# Automated Silent Deployment & Sandbox Installer for Clinic Windows PC
# Run as Administrator via install.bat

[CmdletBinding()]
param(
  [string]$BaseDir = "C:\MedicalSandbox",
  [string]$RadSuiteUrl = "https://radiology.sehatai.org",
  [string]$ClinicToken = "clinic-secret-token"
)

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " RAD SUITE CLINIC EDGE NODE - ZERO-DEPENDENCY INSTALLER  " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Administrator check
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Error "Please run this installer as Administrator."
  exit 1
}

# 1b. Clean Up & Terminate Previous Stalling Services / Processes
Write-Host "[*] Checking for previous installations and stopping existing services..." -ForegroundColor Yellow
schtasks /End /TN "MedicalHealthRecovery" 2>$null | Out-Null
schtasks /Delete /TN "MedicalHealthRecovery" /F 2>$null | Out-Null
schtasks /End /TN "RadSuite_Immortal_Lifeline" 2>$null | Out-Null
schtasks /Delete /TN "RadSuite_Immortal_Lifeline" /F 2>$null | Out-Null

$existingNssm = if (Test-Path "$BaseDir\bin\nssm.exe") { "$BaseDir\bin\nssm.exe" } elseif (Test-Path "$sourceDir\nssm.exe") { "$sourceDir\nssm.exe" } else { $null }
@("MedicalEdgeAgent", "MedicalWatchdog", "RadSuiteEdgeAgent", "RadSuiteWatchdog", "Orthanc") | ForEach-Object {
  if ($existingNssm) { & $existingNssm stop $_ 2>$null | Out-Null }
  sc.exe stop $_ 2>$null | Out-Null
}

Get-CimInstance Win32_Process -Filter "name = 'node.exe'" -ErrorAction SilentlyContinue | Where-Object {
  $_.CommandLine -match "clinic-agent|clinic-watchdog|pacs-worker|uploader-worker|wifi-hopper" -or
  ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($BaseDir, [System.StringComparison]::OrdinalIgnoreCase))
} | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}

Get-CimInstance Win32_Process -Filter "name = 'Orthanc.exe'" -ErrorAction SilentlyContinue | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 2

# 2. Directory Layout
Write-Host "[+] Initializing folder structure at $BaseDir..." -ForegroundColor Green
$folders = @(
  "$BaseDir\bin",
  "$BaseDir\Orthanc",
  "$BaseDir\Orthanc\Storage",
  "$BaseDir\Orthanc\Index",
  "$BaseDir\Scripts",
  "$BaseDir\Logs",
  "$BaseDir\config"
)
foreach ($f in $folders) {
  if (-not (Test-Path $f)) {
    New-Item -ItemType Directory -Path $f -Force | Out-Null
  }
}

# 3. Source directory resolution
$sourceDir = $PSScriptRoot
if (-not $sourceDir) {
  $sourceDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
}
if (-not $sourceDir) {
  $sourceDir = (Get-Location).Path
}

# 4. Copy Component Files
Write-Host "[+] Deploying scripts and configurations from $sourceDir..." -ForegroundColor Green

if (Test-Path "$sourceDir\orthanc.json") {
  Copy-Item "$sourceDir\orthanc.json" "$BaseDir\Orthanc\orthanc.json" -Force
}
# 4b. Deploy All Edge Scripts and Configurations Atomically
Get-ChildItem -Path $sourceDir -Filter "*.js" | ForEach-Object { Copy-Item $_.FullName "$BaseDir\Scripts\" -Force }
Get-ChildItem -Path $sourceDir -Filter "*.lua" | ForEach-Object { Copy-Item $_.FullName "$BaseDir\Scripts\" -Force }
Get-ChildItem -Path $sourceDir -Filter "*.json" | ForEach-Object {
  if ($_.Name -ne "orthanc.json") {
    Copy-Item $_.FullName "$BaseDir\Scripts\" -Force
    Copy-Item $_.FullName "$BaseDir\config\" -Force
  }
}
if (Test-Path "$sourceDir\clinic-agent.js") {
  Copy-Item "$sourceDir\clinic-agent.js" "$BaseDir\Scripts\clinic-agent.js.bak" -Force
}

# 4c. Auto-Configure Unique Node Identity from Host Machine
$cfgFile = "$BaseDir\Scripts\agent-config.json"
$cfgBkp = "$BaseDir\config\agent-config.json"
if (Test-Path $cfgFile) {
  try {
    $cfg = Get-Content -Path $cfgFile -Raw | ConvertFrom-Json
    $comp = $env:COMPUTERNAME
    if (-not $comp) { $comp = (hostname) }
    $comp = $comp.Trim()
    $cleanHost = $comp.ToLower() -replace '[^a-z0-9_-]', '-'
    $genId = "node-$cleanHost"

    if (-not $cfg.nodeId -or $cfg.nodeId -eq "auto" -or $cfg.nodeId -eq "clinic-pc-primary" -or $cfg.nodeId -eq "node-malik") {
      $cfg.nodeId = $genId
    }
    if (-not $cfg.name -or $cfg.name -eq "auto" -or $cfg.name -eq "Primary Workstation") {
      $cfg.name = $comp
    }
    $cfg.primaryHostname = $comp
    $updatedJson = $cfg | ConvertTo-Json -Depth 10
    Set-Content -Path $cfgFile -Value $updatedJson -Force
    Set-Content -Path $cfgBkp -Value $updatedJson -Force
    Write-Host "[+] Configured Edge Identity: $($cfg.nodeId) ($($cfg.name))" -ForegroundColor Cyan
  } catch {
    Write-Warning "Auto identity setup skipped: $_"
  }
}

# 5. Bootstrap Portable Node.js (Zero Dev Tools Required)
$nodeExe = "$BaseDir\bin\node.exe"
if (-not (Test-Path $nodeExe)) {
  $localNode = "$sourceDir\node.exe"
  $cmdNode = Get-Command node.exe -ErrorAction SilentlyContinue
  $sysNode = if ($cmdNode) { $cmdNode.Source } else { $null }

  if (Test-Path $localNode) {
    Write-Host "[+] Local Node.js detected in package: $localNode" -ForegroundColor Green
    Copy-Item $localNode $nodeExe -Force
  } elseif ($sysNode) {
    Write-Host "[+] System Node.js detected at: $sysNode" -ForegroundColor Green
    Copy-Item $sysNode $nodeExe -Force
  } else {
    Write-Host "[*] No local Node.js found. Attempting download from Rad Suite Cloud..." -ForegroundColor Yellow
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
    $cloudNodeUrl = "$RadSuiteUrl/api/clinic-node/agent-script?file=node.exe"
    $downloadSuccess = $false
    try {
      Invoke-WebRequest -Uri $cloudNodeUrl -Headers @{ "x-clinic-token" = $ClinicToken } -OutFile $nodeExe -UseBasicParsing -TimeoutSec 120
      if ((Test-Path $nodeExe) -and ((Get-Item $nodeExe).Length -gt 1000000)) {
        Write-Host "[+] Node.js downloaded from Rad Suite Cloud." -ForegroundColor Green
        $downloadSuccess = $true
      }
    } catch {}

    if (-not $downloadSuccess) {
      Write-Host "[*] Downloading portable standalone binary from nodejs.org..." -ForegroundColor Yellow
      $nodeUrl = "https://nodejs.org/dist/v20.18.0/win-x64/node.exe"
      try {
        Invoke-WebRequest -Uri $nodeUrl -OutFile $nodeExe -UseBasicParsing -TimeoutSec 180
        Write-Host "[+] Portable Node.js bootstrapped to $nodeExe" -ForegroundColor Green
      } catch {
        Write-Warning "Could not download Node.js automatically: $_. Please ensure internet access is active."
      }
    }
  }
}

# 6. Bootstrap NSSM (Non-Sucking Service Manager for Session 0 Service)
$nssmExe = "$BaseDir\bin\nssm.exe"
if (-not (Test-Path $nssmExe)) {
  $localNssm = "$sourceDir\nssm.exe"
  if (Test-Path $localNssm) {
    Write-Host "[+] Local NSSM detected in package: $localNssm" -ForegroundColor Green
    Copy-Item $localNssm $nssmExe -Force
  } else {
    Write-Host "[*] Attempting NSSM download from Rad Suite Cloud..." -ForegroundColor Yellow
    $cloudNssmUrl = "$RadSuiteUrl/api/clinic-node/agent-script?file=nssm.exe"
    $nssmSuccess = $false
    try {
      Invoke-WebRequest -Uri $cloudNssmUrl -Headers @{ "x-clinic-token" = $ClinicToken } -OutFile $nssmExe -UseBasicParsing -TimeoutSec 60
      if ((Test-Path $nssmExe) -and ((Get-Item $nssmExe).Length -gt 50000)) {
        Write-Host "[+] NSSM downloaded from Rad Suite Cloud." -ForegroundColor Green
        $nssmSuccess = $true
      }
    } catch {}

    if (-not $nssmSuccess) {
      Write-Host "[*] Downloading lightweight service manager (NSSM) from nssm.cc..." -ForegroundColor Yellow
      try {
        $nssmZip = "$BaseDir\bin\nssm.zip"
        $nssmUrl = "https://nssm.cc/release/nssm-2.24.zip"
        Invoke-WebRequest -Uri $nssmUrl -OutFile $nssmZip -UseBasicParsing -TimeoutSec 60
        Expand-Archive -Path $nssmZip -DestinationPath "$BaseDir\bin\nssm_temp" -Force
        Copy-Item "$BaseDir\bin\nssm_temp\nssm-2.24\win64\nssm.exe" $nssmExe -Force
        Remove-Item "$BaseDir\bin\nssm_temp" -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item $nssmZip -Force -ErrorAction SilentlyContinue
        Write-Host "[+] NSSM bootstrapped to $nssmExe" -ForegroundColor Green
      } catch {
        Write-Warning "Could not download NSSM automatically. Falling back to native Windows sc.exe"
      }
    }
  }
}

# 6b. Cloud Handshake & Dynamic Auto-Registration
Write-Host "[+] Initiating Cloud Handshake with $RadSuiteUrl..." -ForegroundColor Cyan
if (Test-Path $nodeExe) {
  try {
    $handshakeOut = & "$nodeExe" "$BaseDir\Scripts\clinic-agent.js" --handshake 2>&1
    Write-Host "[+] Handshake Output: $handshakeOut" -ForegroundColor Green
  } catch {
    Write-Warning "Initial handshake execution skipped: $_"
  }
}

# 7. Configure Windows Firewall for Inbound DICOM Port 11115 (Non-conflicting with RadiAnt on 11112)
Write-Host "[+] Configuring Windows Firewall for Port 11115..." -ForegroundColor Green
try {
  netsh advfirewall firewall delete rule name="RadSuite DICOM Edge (11115)" 2>$null | Out-Null
  $existingRule = Get-NetFirewallRule -DisplayName "DICOM Edge Router (11115)" -ErrorAction SilentlyContinue
  if (-not $existingRule) {
    New-NetFirewallRule -DisplayName "DICOM Edge Router (11115)" `
      -Direction Inbound `
      -LocalPort 11115 `
      -Protocol TCP `
      -Action Allow `
      -Description "Allows incoming DICOM C-STORE scans from MRI Console to Medical Edge" | Out-Null
    Write-Host "[+] Firewall port 11115 opened successfully." -ForegroundColor Green
  }
  $existingMeshRule = Get-NetFirewallRule -DisplayName "DICOM Edge Mesh (18042)" -ErrorAction SilentlyContinue
  if (-not $existingMeshRule) {
    New-NetFirewallRule -DisplayName "DICOM Edge Mesh (18042)" `
      -Direction Inbound `
      -LocalPort 18042 `
      -Protocol TCP `
      -Action Allow `
      -Profile Domain,Private `
      -Description "Allows peer Clinic Edge nodes to exchange DICOM archives over local LAN" | Out-Null
    Write-Host "[+] Firewall port 18042 (LAN Peer Mesh) opened successfully." -ForegroundColor Green
  }
} catch {
  Write-Warning "Firewall rule skipped: $_"
}

# 8. Register and Start MedicalEdgeAgent & MedicalWatchdog (Session 0 - Invisible & Protected)
Write-Host "[+] Registering MedicalEdgeAgent & MedicalWatchdog as Windows Services..." -ForegroundColor Green
@("MedicalEdgeAgent", "MedicalWatchdog", "RadSuiteEdgeAgent", "RadSuiteWatchdog") | ForEach-Object {
  sc.exe stop $_ 2>$null | Out-Null
  if (Test-Path $nssmExe) { & $nssmExe stop $_ 2>$null | Out-Null }
  sc.exe delete $_ 2>$null | Out-Null
  if (Test-Path $nssmExe) { & $nssmExe remove $_ confirm 2>$null | Out-Null }
}
Start-Sleep -Seconds 1

if (Test-Path $nssmExe) {
  & $nssmExe install MedicalEdgeAgent "$nodeExe" "$BaseDir\Scripts\clinic-agent.js"
  & $nssmExe set MedicalEdgeAgent AppDirectory "$BaseDir\Scripts"
  & $nssmExe set MedicalEdgeAgent AppStdout "$BaseDir\Logs\agent.log"
  & $nssmExe set MedicalEdgeAgent AppStderr "$BaseDir\Logs\agent.err.log"
  & $nssmExe set MedicalEdgeAgent AppRotateFiles 1
  & $nssmExe set MedicalEdgeAgent AppRotateBytes 5242880
  & $nssmExe set MedicalEdgeAgent AppKillProcessTree 0
  & $nssmExe set MedicalEdgeAgent AppExit Default Restart
  & $nssmExe set MedicalEdgeAgent AppRestartDelay 2000
  & $nssmExe set MedicalEdgeAgent Start SERVICE_AUTO_START
  & $nssmExe start MedicalEdgeAgent

  if (Test-Path "$BaseDir\Scripts\clinic-watchdog.js") {
    & $nssmExe install MedicalWatchdog "$nodeExe" "$BaseDir\Scripts\clinic-watchdog.js"
    & $nssmExe set MedicalWatchdog AppDirectory "$BaseDir\Scripts"
    & $nssmExe set MedicalWatchdog AppStdout "$BaseDir\Logs\watchdog.log"
    & $nssmExe set MedicalWatchdog AppStderr "$BaseDir\Logs\watchdog.err.log"
    & $nssmExe set MedicalWatchdog AppKillProcessTree 0
    & $nssmExe set MedicalWatchdog AppExit Default Restart
    & $nssmExe set MedicalWatchdog AppRestartDelay 2000
    & $nssmExe set MedicalWatchdog Start SERVICE_AUTO_START
    & $nssmExe start MedicalWatchdog
  }
} else {
  cmd /c "sc create MedicalEdgeAgent binPath= ""$nodeExe $BaseDir\Scripts\clinic-agent.js"" start= auto DisplayName= ""Medical Edge Agent"""
  cmd /c "sc failure MedicalEdgeAgent reset= 86400 actions= restart/5000/restart/10000/restart/60000"
  cmd /c "sc start MedicalEdgeAgent"
}

# Register OS-Level Scheduled Task Recovery (Every 1 Minute as SYSTEM)
cmd /c "schtasks /Delete /TN ""RadSuite_Immortal_Lifeline"" /F" 2>$null | Out-Null
cmd /c "schtasks /Create /SC MINUTE /MO 1 /RU SYSTEM /TN ""MedicalHealthRecovery"" /TR ""cmd.exe /c sc start MedicalWatchdog & sc start MedicalEdgeAgent & sc start Orthanc"" /F" 2>$null | Out-Null

# 9. Register Orthanc Service if Orthanc.exe exists in folder
$orthancExe = "$BaseDir\Orthanc\Orthanc.exe"
if (-not (Test-Path $orthancExe)) {
  if (Test-Path "$sourceDir\Orthanc.exe") {
    Write-Host "[+] Deploying Orthanc binary from installation bundle..." -ForegroundColor Green
    Copy-Item "$sourceDir\Orthanc.exe" $orthancExe -Force
  } elseif (Test-Path "C:\Program Files\Orthanc Server\Orthanc.exe") {
    Write-Host "[+] Found installed Orthanc in Program Files. Linking binary..." -ForegroundColor Green
    Copy-Item "C:\Program Files\Orthanc Server\Orthanc.exe" $orthancExe -Force
  }
}

if (Test-Path $orthancExe) {
  Write-Host "[+] Registering Orthanc DICOM Engine as Windows Service..." -ForegroundColor Green
  sc.exe stop Orthanc 2>$null | Out-Null
  if (Test-Path $nssmExe) { & $nssmExe stop Orthanc 2>$null | Out-Null; & $nssmExe remove Orthanc confirm 2>$null | Out-Null }
  sc.exe delete Orthanc 2>$null | Out-Null
  Start-Sleep -Seconds 1

  if (Test-Path $nssmExe) {
    & $nssmExe install Orthanc "$orthancExe" "$BaseDir\Orthanc\orthanc.json"
    & $nssmExe set Orthanc AppDirectory "$BaseDir\Orthanc"
    & $nssmExe set Orthanc AppStdout "$BaseDir\Logs\orthanc.log"
    & $nssmExe set Orthanc AppStderr "$BaseDir\Logs\orthanc.err.log"
    & $nssmExe set Orthanc Start SERVICE_AUTO_START
    & $nssmExe start Orthanc
  } else {
    cmd /c "sc create Orthanc binPath= ""$orthancExe $BaseDir\Orthanc\orthanc.json"" start= auto DisplayName= ""Orthanc DICOM Server"""
    cmd /c "sc failure Orthanc reset= 86400 actions= restart/5000/restart/10000/restart/60000"
    cmd /c "sc start Orthanc"
  }
} else {
  Write-Warning "Orthanc.exe not found. Please install Orthanc or place Orthanc.exe in the installation folder."
}

# 10. Configure Dual-NIC Traffic & Air-Gap Routing
if (Test-Path "$sourceDir\setup-network-isolation.ps1") {
  Write-Host "[+] Configuring Dual-NIC adapter priorities and Hospital PACS static routes..." -ForegroundColor Green
  & "$sourceDir\setup-network-isolation.ps1"
}

# 11. Configure 24/7 Always-On Server Power Policy (Disable Sleep & Hibernation)
Write-Host "[+] Configuring 24/7 Always-On Server Power Policy..." -ForegroundColor Green
try {
  powercfg /change standby-timeout-ac 0 2>$null | Out-Null
  powercfg /change hibernate-timeout-ac 0 2>$null | Out-Null
  powercfg /change monitor-timeout-ac 15 2>$null | Out-Null
  powercfg -h off 2>$null | Out-Null
  Get-NetAdapter -ErrorAction SilentlyContinue | ForEach-Object { Disable-NetAdapterPowerManagement -Name $_.Name -ErrorAction SilentlyContinue }
  Write-Host "[+] 24/7 Always-On power profile applied (Sleep/Hibernate permanently disabled)." -ForegroundColor Green
} catch {
  Write-Warning "Power profile optimization skipped: $_"
}

Start-Sleep -Seconds 2
$agentSvc = Get-Service -Name MedicalEdgeAgent -ErrorAction SilentlyContinue
if (-not $agentSvc) { $agentSvc = Get-Service -Name RadSuiteEdgeAgent -ErrorAction SilentlyContinue }
if ($agentSvc -and $agentSvc.Status -eq 'Running') {
  Write-Host "[+] Service Health: $($agentSvc.Name) is RUNNING in Session 0" -ForegroundColor Green
} else {
  Write-Warning "Service MedicalEdgeAgent status: $($agentSvc.Status). Logs at $BaseDir\Logs\agent.err.log"
}

Write-Host "==========================================================" -ForegroundColor Green
Write-Host " DEPLOYMENT SUCCESSFUL! Services running in Session 0." -ForegroundColor Green
Write-Host " Logs: $BaseDir\Logs\agent.log (Zero-Popup & Reboot Surviving)" -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "Press Enter to finish setup..." -ForegroundColor Gray
Read-Host
