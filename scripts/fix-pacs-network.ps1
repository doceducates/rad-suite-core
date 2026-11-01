# Rad Suite - Universal PACS Network Configurator (Ethernet & HMIS Wi-Fi)
# Requires Run as Administrator

$targetSubnet = if ($env:PACS_SUBNET_CIDR) { $env:PACS_SUBNET_CIDR } else { "10.0.0.0/8" }
$pacsHost = if ($env:PACS_HOST) { $env:PACS_HOST } else { "127.0.0.1" }
$pacsPort = if ($env:PACS_PORT) { [int]$env:PACS_PORT } else { 8040 }

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "      RAD SUITE - UNIVERSAL PACS ROUTING CONFIGURATOR           " -ForegroundColor Cyan
Write-Host "   Supports: Ethernet Cable (Hospital LAN) & Wi-Fi Multi-Homing " -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

# Get all active network adapters with IPv4 addresses
$activeAdapters = Get-NetIPConfiguration | Where-Object { $_.IPv4Address -ne $null -and $_.NetAdapter.Status -eq "Up" }

Write-Host "Active Network Adapters Detected:" -ForegroundColor Yellow
$activeAdapters | ForEach-Object {
    $gw = if ($_.IPv4DefaultGateway) { ($_.IPv4DefaultGateway | Select-Object -First 1).NextHop } else { "None" }
    $ip = ($_.IPv4Address | Select-Object -First 1).IPAddress
    Write-Host " • $($_.InterfaceAlias) (Index: $($_.InterfaceIndex)) -> IP: $ip | Gateway: $gw"
}
Write-Host ""

# Check for active Ethernet PACS connection
$ethAdapter = $activeAdapters | Where-Object { 
    $_.InterfaceAlias -like "*Ethernet*" -and $_.IPv4DefaultGateway -ne $null 
}

# Check for active Wi-Fi or Bridge connection
$wifiAdapter = $activeAdapters | Where-Object { 
    ($_.InterfaceAlias -like "*Wi-Fi*" -or $_.InterfaceAlias -like "*Bridge*") -and $_.IPv4DefaultGateway -ne $null 
}

# Check for USB Tethering or secondary cellular connection
$tetherAdapter = $activeAdapters | Where-Object {
    ($_.InterfaceDescription -like "*Remote NDIS*" -or $_.InterfaceDescription -like "*Apple Mobile*" -or $_.InterfaceDescription -like "*Cellular*") -and $_.IPv4DefaultGateway -ne $null
}

# Determine Mode
if ($ethAdapter) {
    $currentEthGw = ($ethAdapter.IPv4DefaultGateway | Select-Object -First 1).NextHop
    Write-Host "[MODE DETECTED: Physical Ethernet Cable]" -ForegroundColor Green
    Write-Host "Configuring persistent route: $targetSubnet -> $currentEthGw via Ethernet (Index: $($ethAdapter.InterfaceIndex))"
    
    # Remove old route if bound to wrong interface
    $mask = if ($env:PACS_SUBNET_MASK) { $env:PACS_SUBNET_MASK } else { "255.0.0.0" }
    route delete 10.0.0.0 >$null 2>&1
    route -p add 10.0.0.0 mask $mask $currentEthGw
    Write-Host "[OK] Persistent route added to Ethernet gateway $currentEthGw." -ForegroundColor Green
}
elseif ($wifiAdapter) {
    $wifiGw = ($wifiAdapter.IPv4DefaultGateway | Select-Object -First 1).NextHop
    $wifiIndex = $wifiAdapter.InterfaceIndex
    
    Write-Host "[MODE DETECTED: Wireless Connection - Hospital Wi-Fi]" -ForegroundColor Green
    Write-Host "Wi-Fi Gateway: $wifiGw on Interface Index: $wifiIndex"
    
    # Remove old route
    $mask = if ($env:PACS_SUBNET_MASK) { $env:PACS_SUBNET_MASK } else { "255.0.0.0" }
    route delete 10.0.0.0 >$null 2>&1
    
    # Route subnet to Hospital Wi-Fi gateway
    route -p add 10.0.0.0 mask $mask $wifiGw
    Write-Host "[OK] Route added: $targetSubnet -> $wifiGw (via Wi-Fi)" -ForegroundColor Green

    # If user has USB Tethering / phone hotspot plugged in for internet:
    if ($tetherAdapter) {
        Write-Host "`n[INTERNET DETECTED: Mobile Phone USB Tethering]" -ForegroundColor Cyan
        Write-Host "Prioritizing mobile internet for web and AI APIs..."
        Set-NetIPInterface -InterfaceIndex $tetherAdapter.InterfaceIndex -InterfaceMetric 10
        Set-NetIPInterface -InterfaceIndex $wifiIndex -InterfaceMetric 40
        Write-Host "[OK] Mobile Internet prioritized (Metric 10). HMIS Wi-Fi intranet (Metric 40)." -ForegroundColor Green
    } else {
        Write-Host "`n[NOTE FOR DUAL ACCESS ON HMIS WI-FI]:" -ForegroundColor Yellow
        Write-Host "Because 'HMIS (SHC&ME)' Wi-Fi has NO internet access, to use Internet and PACS simultaneously:"
        Write-Host "1. Connect Wi-Fi to 'HMIS (SHC&ME)'"
        Write-Host "2. Connect your phone via USB cable and turn on 'USB Tethering' (Personal Hotspot over USB)."
        Write-Host "This script will then automatically direct Internet to your phone and PACS to HMIS!"
    }
} else {
    Write-Host "[!] No active Ethernet or Wi-Fi gateway found." -ForegroundColor Yellow
    Write-Host "Please ensure your Ethernet cable is plugged in or HMIS Wi-Fi is connected." -ForegroundColor Yellow
}

Write-Host "`nVerifying current routing to $pacsHost..." -ForegroundColor Cyan
$route = Find-NetRoute -RemoteIPAddress $pacsHost -ErrorAction SilentlyContinue
if ($route) {
    Write-Host "Active route for PACS: $($route.InterfaceAlias) (NextHop: $($route.NextHop))" -ForegroundColor Green
}

Write-Host "`nTesting TCP connection to PACS ($pacsHost`:$pacsPort)..." -ForegroundColor Cyan
$test = Test-NetConnection -ComputerName $pacsHost -Port $pacsPort -WarningAction SilentlyContinue
if ($test.TcpTestSucceeded) {
    Write-Host "[SUCCESS] Connected to PACS server online!" -ForegroundColor Green
} else {
    Write-Host "[INFO] Ping timed out. Ensure physical cable is connected or HMIS (SHC&ME) Wi-Fi is associated." -ForegroundColor Cyan
}

Write-Host "`n================================================================"
