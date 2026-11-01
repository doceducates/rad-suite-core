param(
    [string]$VpsHost = $(if ($env:VPS_HOST) { $env:VPS_HOST } else { "your-vps-ip" }),
    [int]$VpsPort = $(if ($env:VPS_PORT) { [int]$env:VPS_PORT } else { 22 }),
    [string]$VpsUser = $(if ($env:VPS_USER) { $env:VPS_USER } else { "root" }),
    [string]$KeyPath = $env:VPS_SSH_KEY,
    [string]$RemoteDir = $(if ($env:VPS_RELEASE_DIR) { $env:VPS_RELEASE_DIR } else { "/var/www/releases" })
)

$ErrorActionPreference = "Stop"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   RAD SUITE VPS RELEASE DEPLOYMENT TOOL                  " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$releasesDir = Join-Path $projectRoot "public\releases"

if (-not (Test-Path $releasesDir)) {
    Write-Error "No releases directory found at $releasesDir. Run 'npm run release:desktop' first."
}

$latestJson = Join-Path $releasesDir "latest.json"
if (-not (Test-Path $latestJson)) {
    Write-Error "Missing latest.json in $releasesDir."
}

$exeFiles = Get-ChildItem -Path $releasesDir -Filter "*.exe" | Sort-Object LastWriteTime -Descending
if (-not $exeFiles -or $exeFiles.Count -eq 0) {
    Write-Error "No .exe installer found in $releasesDir."
}

$latestExe = $exeFiles[0]
$exeMb = [Math]::Round($latestExe.Length / 1MB, 2)

Write-Host ""
Write-Host "[1/3] Preparing deployment payload..." -ForegroundColor Yellow
Write-Host "  * Manifest:   $($latestJson)" -ForegroundColor Gray
Write-Host "  * Installer:  $($latestExe.Name) ($exeMb MB)" -ForegroundColor Gray
Write-Host "  * Target VPS: ${VpsUser}@${VpsHost}:${VpsPort} -> $RemoteDir" -ForegroundColor Gray

# Verify SSH key
$sshArgs = @("-P", "$VpsPort", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=no")
if ($KeyPath -and (Test-Path $KeyPath)) {
    $sshArgs += @("-i", $KeyPath)
}

Write-Host ""
Write-Host "[2/3] Uploading release manifest to VPS..." -ForegroundColor Yellow
$manifestTarget = "${VpsUser}@${VpsHost}:${RemoteDir}/latest.json"
scp @sshArgs $latestJson $manifestTarget
Write-Host "  * Manifest uploaded successfully." -ForegroundColor Green

Write-Host ""
Write-Host "[3/3] Uploading installer binary ($exeMb MB) to VPS..." -ForegroundColor Yellow
$exeTarget = "${VpsUser}@${VpsHost}:${RemoteDir}/$($latestExe.Name)"
scp @sshArgs $latestExe.FullName $exeTarget
Write-Host "  * Installer binary uploaded successfully." -ForegroundColor Green

# Prune older installer versions on VPS: keep ONLY the latest build
Write-Host ""
Write-Host "Pruning superseded installer versions on VPS..." -ForegroundColor Yellow
$sshCmdArgs = @("-n", "-p", "$VpsPort", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=no")
if ($KeyPath -and (Test-Path $KeyPath)) {
    $sshCmdArgs += @("-i", $KeyPath)
}
$pruneCmd = "cd $RemoteDir && ls -1 *.exe 2>/dev/null | grep -v '$($latestExe.Name)' | xargs -r rm -f"
ssh @sshCmdArgs "${VpsUser}@${VpsHost}" $pruneCmd
Write-Host "  * Only latest installer ($($latestExe.Name)) retained on VPS." -ForegroundColor Green

# Set ownership and permissions on VPS
Write-Host ""
Write-Host "Setting file permissions on VPS..." -ForegroundColor Yellow
ssh @sshCmdArgs "${VpsUser}@${VpsHost}" "chown -R www:www $RemoteDir && chmod 644 $RemoteDir/*"

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  DEPLOYMENT COMPLETE!" -ForegroundColor Green
Write-Host "  Website Hub:     https://radiology.sehatai.org/download" -ForegroundColor Cyan
Write-Host "  Direct Download: https://radiology.sehatai.org/api/download/desktop" -ForegroundColor Cyan
Write-Host "  Updater Spec:    https://radiology.sehatai.org/api/releases/latest.json" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Green
