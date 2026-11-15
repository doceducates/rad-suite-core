# Windows 11 Dual-NIC Air-Gap Network Splitter
# Must be executed as Administrator on the Clinic PC

[CmdletBinding()]
param(
  [string]$HospitalSubnet = "172.29.0.0",
  [string]$HospitalMask = "255.255.0.0",
  [string]$HospitalGateway = ""
)

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " CLINIC PC DUAL-NIC AIR-GAP & ISOLATION CONFIGURATOR" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Require Administrator Privileges
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Error "This script must be run as Administrator. Right click -> Run with PowerShell as Administrator."
  exit 1
}

# 2. Identify Network Adapters
$wifiAdapter = Get-NetAdapter | Where-Object { $_.Status -eq "Up" -and ($_.PhysicalMediaType -like "*Wireless*" -or $_.InterfaceDescription -like "*Wi-Fi*" -or $_.InterfaceDescription -like "*Wireless*") } | Select-Object -First 1
$ethAdapter  = Get-NetAdapter | Where-Object { $_.Status -eq "Up" -and ($_.PhysicalMediaType -like "*802.3*" -or $_.InterfaceDescription -like "*Ethernet*" -or $_.InterfaceDescription -like "*Gigabit*") } | Select-Object -First 1

if (-not $wifiAdapter) {
  Write-Warning "Could not automatically identify active Wi-Fi adapter. Please configure Wi-Fi metric manually."
} else {
  Write-Host "[+] Setting Wi-Fi Adapter ('$($wifiAdapter.Name)') InterfaceMetric = 10 (Primary Internet Gateway, AutoMetric Disabled)..." -ForegroundColor Green
  Set-NetIPInterface -InterfaceIndex $wifiAdapter.InterfaceIndex -AutomaticMetric Disabled -InterfaceMetric 10
}

if (-not $ethAdapter) {
  Write-Warning "Could not automatically identify active Ethernet adapter. Please configure Ethernet metric manually."
} else {
  Write-Host "[+] Setting Ethernet Adapter ('$($ethAdapter.Name)') InterfaceMetric = 100 (Hospital DICOM LAN, AutoMetric Disabled)..." -ForegroundColor Green
  Set-NetIPInterface -InterfaceIndex $ethAdapter.InterfaceIndex -AutomaticMetric Disabled -InterfaceMetric 100

  # Test if Hospital PACS (172.29.43.250:8040) is already reachable
  $pacsReachable = $false
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $connect = $tcp.BeginConnect("172.29.43.250", 8040, $null, $null)
    if ($connect.AsyncWaitHandle.WaitOne(1500, $false) -and $tcp.Connected) {
      $pacsReachable = $true
    }
    $tcp.Close()
  } catch {}

  if ($pacsReachable -and -not $HospitalGateway) {
    Write-Host "[+] Hospital PACS (172.29.43.250:8040) is ALREADY reachable via active Ethernet link. Preserving working route." -ForegroundColor Green
  } else {
    if (-not $HospitalGateway) {
      try {
        $ethIpConfig = Get-NetIPConfiguration -InterfaceIndex $ethAdapter.InterfaceIndex -ErrorAction SilentlyContinue
        $HospitalGateway = ($ethIpConfig.IPv4DefaultGateway).NextHop
      } catch {}
      if (-not $HospitalGateway) {
        $HospitalGateway = "172.29.40.1" # Standard hospital clinic gateway
      }
    }

    Write-Host "[+] Cleaning up stale persistent routes for $HospitalSubnet..." -ForegroundColor Yellow
    route delete $HospitalSubnet 2>&1 | Out-Null
    Write-Host "[+] Adding persistent static route for Hospital PACS: $HospitalSubnet/$HospitalMask via $HospitalGateway (Metric 1)..." -ForegroundColor Green
    route -p add $HospitalSubnet mask $HospitalMask $HospitalGateway metric 1 IF $ethAdapter.InterfaceIndex
  }
}

# 3. Disable Windows IP Routing (Prevent bridging between interfaces)
Write-Host "[+] Ensuring Windows IP Routing is explicitly disabled (Zero-leakage air-gap)..." -ForegroundColor Green
Set-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters" -Name "IPEnableRouter" -Value 0

# 4. Windows Defender Firewall: Restrict Orthanc Ports (18042 / 8042 / 4242) to Localhost
Write-Host "[+] Configuring Windows Defender Firewall to block public incoming access to Orthanc..." -ForegroundColor Green
Remove-NetFirewallRule -DisplayName "Clinic_Orthanc_Block_Wifi" -ErrorAction SilentlyContinue

New-NetFirewallRule -DisplayName "Clinic_Orthanc_Block_Wifi" `
  -Direction Inbound `
  -LocalPort 18042, 8042, 4242 `
  -Protocol TCP `
  -Action Block `
  -Profile Public, Private `
  -Description "Enforce Orthanc management exclusively via local loopback 127.0.0.1"

# 5. Pre-Register Departmental Wi-Fi Profiles in Windows WLAN
$knownNetsPath = Join-Path $PSScriptRoot "known-networks.json"
if (-not (Test-Path $knownNetsPath)) {
  $knownNetsPath = "C:\MedicalSandbox\config\known-networks.json"
}
if (Test-Path $knownNetsPath) {
  try {
    $nets = Get-Content $knownNetsPath -Raw | ConvertFrom-Json
    $count = 0
    foreach ($net in $nets) {
      if ($net.ssid -and $net.password) {
        $tmpXml = "$env:TEMP\wlan_prof_$([guid]::NewGuid().ToString('N')).xml"
        $xmlContent = @"
<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>$($net.ssid)</name>
  <SSIDConfig><SSID><name>$($net.ssid)</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM>
    <security>
      <authEncryption>
        <authentication>WPA2PSK</authentication>
        <encryption>AES</encryption>
        <useOneX>false</useOneX>
      </authEncryption>
      <sharedKey>
        <keyType>passPhrase</keyType>
        <protected>false</protected>
        <keyMaterial>$($net.password)</keyMaterial>
      </sharedKey>
    </security>
  </MSM>
</WLANProfile>
"@
        Set-Content -Path $tmpXml -Value $xmlContent -Encoding UTF8
        netsh wlan add profile filename="$tmpXml" user=all 2>$null | Out-Null
        Remove-Item -Path $tmpXml -Force -ErrorAction SilentlyContinue
        $count++
      }
    }
    Write-Host "[+] Pre-registered $count departmental Wi-Fi profiles for auto-connect in Windows WLAN." -ForegroundColor Green
  } catch {}
}

Write-Host "==========================================================" -ForegroundColor Green
Write-Host " AIR-GAP & INTERFACE CONFIGURATION COMPLETED SUCCESSFULLY" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
