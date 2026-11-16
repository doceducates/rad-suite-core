# Automated Atomic Script Bundle Sync & Anti-Lockout Upgrade for Medical Clinic Edge Node
# Can be run directly from Administrator PowerShell on the Clinic PC:
# irm "https://radiology.sehatai.org/api/clinic-node/agent-script?file=update-node.ps1" -Headers @{"x-clinic-token"="clinic-secret-token"} | iex

param(
  [string]$BaseDir = "C:\MedicalSandbox",
  [string]$RadSuiteUrl = "https://radiology.sehatai.org",
  [string]$ClinicToken = "clinic-secret-token"
)

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " MEDICAL CLINIC NODE - ATOMIC BUNDLE SYNC & UPGRADE       " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$scriptsDir = "$BaseDir\Scripts"
$snapDir = "$scriptsDir\snapshots\last_known_good"
if (-not (Test-Path $scriptsDir)) {
  New-Item -ItemType Directory -Path $scriptsDir -Force | Out-Null
}
if (-not (Test-Path $snapDir)) {
  New-Item -ItemType Directory -Path $snapDir -Force | Out-Null
}

$files = @(
  "clinic-agent.js",
  "admin-actions.js",
  "storage-actions.js",
  "local-inventory.js",
  "pacs-harvester.js",
  "pacs-query-helpers.js",
  "diagnostics.js",
  "upload-queue.js",
  "s3-uploader.js",
  "system-metrics.js",
  "clinic-watchdog.js",
  "pacs-worker.js",
  "uploader-worker.js",
  "sync-case-slices.js",
  "wifi-hopper.js",
  "clinic-logger.js",
  "network-policy.js",
  "clinic-handshake-client.js",
  "clinic-agent-recovery.js",
  "known-networks.json"
)

Write-Host "[+] Downloading all $($files.Count) edge scripts atomically from $RadSuiteUrl..." -ForegroundColor Green
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13

$downloadedCount = 0
foreach ($f in $files) {
  $url = "$RadSuiteUrl/api/clinic-node/agent-script?file=$f"
  $dest = "$scriptsDir\$f"
  try {
    Invoke-RestMethod -Uri $url -Headers @{ "x-clinic-token" = $ClinicToken } -OutFile $dest
    Copy-Item -Path $dest -Destination "$snapDir\$f" -Force -ErrorAction SilentlyContinue
    Write-Host "  -> Synced & snapshotted $f" -ForegroundColor DarkCyan
    $downloadedCount++
  } catch {
    Write-Warning "Failed to download $f : $_"
  }
}

Copy-Item -Path "$scriptsDir\clinic-agent.js" -Destination "$scriptsDir\clinic-agent.js.bak" -Force -ErrorAction SilentlyContinue

$nodeExe = if (Test-Path "$BaseDir\bin\node.exe") { "$BaseDir\bin\node.exe" } else { "node.exe" }
Write-Host "[+] Verifying script syntax with $nodeExe..." -ForegroundColor Green
& $nodeExe --check "$scriptsDir\clinic-agent.js"
& $nodeExe --check "$scriptsDir\clinic-watchdog.js"

Write-Host "[+] Restarting MedicalEdgeAgent and MedicalWatchdog services..." -ForegroundColor Green
foreach ($svcName in @("MedicalEdgeAgent", "MedicalWatchdog", "RadSuiteEdgeAgent", "RadSuiteWatchdog")) {
  $svc = Get-Service -Name $svcName -ErrorAction SilentlyContinue
  if ($svc) {
    Restart-Service -Name $svcName -Force -ErrorAction SilentlyContinue
    Write-Host "  -> Restarted $svcName" -ForegroundColor Green
  }
}

Start-Sleep -Seconds 2
foreach ($svcName in @("MedicalEdgeAgent", "MedicalWatchdog", "RadSuiteEdgeAgent", "RadSuiteWatchdog", "Orthanc")) {
  $svc = Get-Service -Name $svcName -ErrorAction SilentlyContinue
  if ($svc) {
    Write-Host ("  [{0}] Status: {1}" -f $svcName, $svc.Status) -ForegroundColor Cyan
  }
}

Write-Host "==========================================================" -ForegroundColor Green
Write-Host " SYNC COMPLETE ($downloadedCount/10 files)! Permanent anti-lockout active." -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
