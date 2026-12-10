#Requires -Version 5.1
param(
    [ValidateSet('start', 'status', 'stop', 'autostart', 'update')]
    [string]$Action = 'status',
    [switch]$Lan,
    [string]$LanAddress,
    [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$web = Join-Path $repo 'web'
$logs = Join-Path (Split-Path $repo -Parent) 'run_logs'
$statePath = Join-Path $logs 'nd_run_state.json'
$taskName = 'NiveshDristiLocalStack'
$store = if ($env:NDR_EXPLORE_DIR) { $env:NDR_EXPLORE_DIR } else {
    Join-Path $env:LOCALAPPDATA 'NiveshDristi\explore'
}
$fundBase = if ($env:NDR_FUND_BASE) { $env:NDR_FUND_BASE } else {
    Join-Path (Split-Path $repo -Parent) 'real_paper_funds'
}
$fundId = if ($env:NDR_FUND_ID) { $env:NDR_FUND_ID } else { 'real_nifty50_paper' }
$ports = @(8000, 8501, 3000)

function Get-Listener([int]$port) {
    @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
      Select-Object -First 1)
}

function Get-Owner([int]$processId) {
    try {
        $process = Get-Process -Id $processId -ErrorAction Stop
        return ('PID {0} ({1})' -f $processId, $process.ProcessName)
    } catch { return ('PID {0}' -f $processId) }
}

function Assert-FreePorts {
    foreach ($port in $ports) {
        $listener = @(Get-Listener $port)
        if ($listener.Count -gt 0) {
            throw ('port {0} is in use by {1}' -f $port, (Get-Owner $listener[0].OwningProcess))
        }
    }
}

function Get-LanIp {
    if ($LanAddress) { return $LanAddress }
    $candidate = Get-NetIPConfiguration |
        Where-Object { $_.IPv4DefaultGateway -and $_.IPv4Address } |
        Select-Object -First 1
    if (-not $candidate) { throw 'No active LAN IPv4 address found; pass -LanAddress explicitly.' }
    return $candidate.IPv4Address[0].IPAddress
}

function Get-SavedState {
    if (-not (Test-Path -LiteralPath $statePath)) { return $null }
    try { return Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json }
    catch { Write-Warning 'PID file is unreadable; checking ports directly.'; return $null }
}

function Save-State($entries, [string]$bindHost) {
    New-Item -ItemType Directory -Force -Path $logs | Out-Null
    @{ repo = $repo; host = $bindHost; entries = @($entries) } |
        ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $statePath -Encoding UTF8
}

function Is-OurProcess([int]$processId, [string]$name) {
    try {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId=$processId"
        if (-not $process) { return $false }
        $line = [string]$process.CommandLine
        if ($name -eq 'api') {
            return $line.Contains('niveshdristi.webapi') -and $line.Contains($fundBase)
        }
        if ($name -eq 'feed') {
            return $line.Contains('data live-refresh') -and $line.Contains($store)
        }
        if ($name -eq 'streamlit') {
            return $line.Contains('streamlit') -and $line.Contains((Join-Path $repo 'src\niveshdristi\ui\app.py'))
        }
        if ($name -eq 'next') {
            return $line.Contains((Join-Path $web 'node_modules\next\dist\bin\next'))
        }
    } catch { Write-Warning ('Cannot inspect PID {0}: {1}' -f $processId, $_.Exception.Message) }
    return $false
}

function Stop-Stack {
    $saved = Get-SavedState
    if ($saved -and $saved.repo -eq $repo) {
        foreach ($entry in $saved.entries) {
            $process = Get-Process -Id ([int]$entry.pid) -ErrorAction SilentlyContinue
            if (-not $process) { continue }
            $sameStart = $process.StartTime.ToUniversalTime().ToString('o') -eq $entry.started
            if ($sameStart) {
                & taskkill.exe /PID ([int]$entry.pid) /T /F | Out-Host
            }
        }
    }
    try {
        Get-CimInstance Win32_Process | Where-Object {
            $_.CommandLine -and $_.CommandLine.Contains('data live-refresh') -and
            $_.CommandLine.Contains($store)
        } | ForEach-Object {
            & taskkill.exe /PID ([int]$_.ProcessId) /T /F | Out-Host
        }
    } catch { Write-Warning 'Could not inspect untracked live-feed processes.' }
    foreach ($item in @(@{ port = 8000; name = 'api' },
                       @{ port = 8501; name = 'streamlit' },
                       @{ port = 3000; name = 'next' })) {
        $listener = @(Get-Listener $item.port)
        if ($listener.Count -eq 0) { continue }
        $processId = [int]$listener[0].OwningProcess
        if (Is-OurProcess $processId $item.name) {
            & taskkill.exe /PID $processId /T /F | Out-Host
        } else {
            Write-Warning ('Leaving port {0} owned by an unverified process: {1}' -f
                $item.port, (Get-Owner $processId))
        }
    }
    if (Test-Path -LiteralPath $statePath) { Remove-Item -LiteralPath $statePath }
    foreach ($port in $ports) {
        $listener = @(Get-Listener $port)
        if ($listener.Count -eq 0) { Write-Host "port $port free" }
        else { Write-Warning ('port {0} still held by {1}' -f
            $port, (Get-Owner ([int]$listener[0].OwningProcess))) }
    }
}

function Start-Worker([string]$name, [string]$file, [string]$arguments,
                      [string]$directory) {
    $output = Join-Path $logs "$name.log"
    $errorLog = Join-Path $logs "$name.error.log"
    $process = Start-Process -FilePath $file -ArgumentList $arguments `
        -WorkingDirectory $directory -RedirectStandardOutput $output `
        -RedirectStandardError $errorLog -WindowStyle Hidden -PassThru
    return @{ name = $name; pid = $process.Id;
              started = $process.StartTime.ToUniversalTime().ToString('o') }
}

function Wait-Health([string]$name, [string]$url) {
    $deadline = (Get-Date).AddSeconds(60)
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3
            if ([int]$response.StatusCode -eq 200) {
                Write-Host "PASS $name $url (HTTP 200)"
                return $true
            }
        } catch { Start-Sleep -Seconds 2 }
    }
    Write-Host "FAIL $name $url"
    foreach ($path in @((Join-Path $logs "$name.log"),
                       (Join-Path $logs "$name.error.log"))) {
        if (Test-Path -LiteralPath $path) {
            Write-Host "Last 20 lines of $path"
            Get-Content -LiteralPath $path -Tail 20 | Out-Host
        }
    }
    return $false
}

switch ($Action) {
    'status' {
        $saved = Get-SavedState
        $feed = @()
        try {
            $feed = @(Get-CimInstance Win32_Process | Where-Object {
                $_.CommandLine -and $_.CommandLine.Contains('data live-refresh') -and
                $_.CommandLine.Contains($store)
            })
        } catch { Write-Warning 'Could not inspect live-feed processes.' }
        if ($feed.Count -gt 0) { Write-Host "feed: RUNNING, $(Get-Owner $feed[0].ProcessId)" }
        else { Write-Host 'feed: STOPPED' }
        foreach ($item in @(@{ port = 8000; name = 'api' },
                           @{ port = 8501; name = 'streamlit' },
                           @{ port = 3000; name = 'next' })) {
            $listener = @(Get-Listener $item.port)
            if ($listener.Count -eq 0) { Write-Host "$($item.name): STOPPED (port $($item.port) free)" }
            else { Write-Host "$($item.name): LISTENING on $($item.port), $(Get-Owner $listener[0].OwningProcess)" }
        }
        if ($saved) { Write-Host "PID file: $statePath (may be stale; ports above are authoritative)" }
        else { Write-Host 'No PID file.' }
    }
    'stop' { Stop-Stack }
    'start' {
        $python = Get-Command python -CommandType Application -ErrorAction Stop
        $node = Get-Command node -CommandType Application -ErrorAction Stop
        $npm = Get-Command npm -ErrorAction Stop
        $nextScript = Join-Path $web 'node_modules\next\dist\bin\next'
        if (-not (Test-Path -LiteralPath $nextScript)) {
            throw "Next.js is not installed in web; run npm ci there first."
        }
        if (-not (Test-Path -LiteralPath $fundBase)) {
            throw "Fund base does not exist: $fundBase; fetch and build the paper fund first."
        }
        Write-Host ('Python: {0} ({1})' -f $python.Source, (& $python.Source --version 2>&1))
        Write-Host ('Node: {0} ({1})' -f $node.Source, (& $node.Source --version 2>&1))
        Write-Host ('npm: {0} ({1})' -f $npm.Source, (& $npm.Source --version 2>&1))
        Assert-FreePorts
        $hostAddress = if ($Lan) { Get-LanIp } else { '127.0.0.1' }
        if ($Lan) {
            Write-Warning 'LAN mode exposes a GET-only API with no login. Use only on a trusted home network.'
            Write-Host 'Firewall (administrator, manual): New-NetFirewallRule -DisplayName NiveshDristi-LAN -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8000,8501,3000 -Profile Private'
        }
        New-Item -ItemType Directory -Force -Path $logs | Out-Null
        $env:NDR_EXPLORE_DIR = $store
        $env:NDR_FUND_BASE = $fundBase
        $env:NDR_FUND_ID = $fundId
        $env:NDR_LAN_HOST = if ($Lan) { $hostAddress } else { '' }
        $env:NDR_WEB_API_TARGET = "http://${hostAddress}:8000"
        $entries = @()
        try {
            $entries += Start-Worker 'feed' $python.Source (
                '-m niveshdristi data live-refresh --universe nifty50 --limit 50 --out "{0}"' -f $store) $repo
            Save-State $entries $hostAddress
            $entries += Start-Worker 'api' $python.Source (
                '-m niveshdristi.webapi --fund-base "{0}" --port 8000 --host {1}' -f $fundBase, $hostAddress) $repo
            Save-State $entries $hostAddress
            $entries += Start-Worker 'streamlit' $python.Source (
                '-m streamlit run "{0}" --server.headless true --server.address {1} --server.port 8501' -f
                (Join-Path $repo 'src\niveshdristi\ui\app.py'), $hostAddress) $repo
            Save-State $entries $hostAddress
            $entries += Start-Worker 'next' $node.Source (
                '"{0}" dev --hostname {1} --port 3000' -f $nextScript, $hostAddress) $web
            Save-State $entries $hostAddress
            Start-Sleep -Seconds 3
            if (-not (Get-Process -Id ([int]$entries[0].pid) -ErrorAction SilentlyContinue)) {
                Write-Host 'FAIL feed: process exited during startup'
                foreach ($path in @((Join-Path $logs 'feed.log'), (Join-Path $logs 'feed.error.log'))) {
                    if (Test-Path -LiteralPath $path) { Get-Content -LiteralPath $path -Tail 20 | Out-Host }
                }
                Stop-Stack
                exit 1
            }
            Write-Host 'PASS feed: process running (market data may be delayed or unavailable)'
            $good = Wait-Health 'api' "http://${hostAddress}:8000/api/funds"
            $good = (Wait-Health 'streamlit' "http://${hostAddress}:8501") -and $good
            $good = (Wait-Health 'next' "http://${hostAddress}:3000") -and $good
            if (-not $good) { Stop-Stack; exit 1 }
            Write-Host "API: http://${hostAddress}:8000/api/funds"
            Write-Host "Streamlit: http://${hostAddress}:8501"
            Write-Host "Next.js: http://${hostAddress}:3000"
            Write-Host "Logs: $logs"
        } catch {
            Write-Warning ('Start failed: {0}' -f $_.Exception.Message)
            Stop-Stack
            exit 1
        }
    }
    'autostart' {
        $account = '{0}\{1}' -f $env:USERDOMAIN, $env:USERNAME
        if ($Remove) {
            Write-Host "Will remove per-user logon task $taskName for $account."
            if ((Read-Host 'Type YES to continue') -cne 'YES') { return }
            Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
        } else {
            $powershell = (Get-Command powershell.exe -CommandType Application).Source
            $arguments = '-NoProfile -ExecutionPolicy Bypass -File "{0}" start{1}' -f
                $PSCommandPath, $(if ($Lan) { ' -Lan' } else { '' })
            Write-Host "Will register per-user logon task $taskName for $account."
            Write-Host "Command: $powershell $arguments"
            if ((Read-Host 'Type YES to continue') -cne 'YES') { return }
            $taskAction = New-ScheduledTaskAction -Execute $powershell -Argument $arguments
            $trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
            $principal = New-ScheduledTaskPrincipal -UserId $account `
                -LogonType Interactive -RunLevel Limited
            Register-ScheduledTask -TaskName $taskName -Action $taskAction `
                -Trigger $trigger -Principal $principal -Force | Out-Host
        }
    }
    'update' {
        $dirty = @(git -C $repo status --porcelain)
        if ($LASTEXITCODE -ne 0) { throw 'git status failed; update stopped.' }
        if ($dirty.Count -gt 0) { throw 'Working tree is dirty; review it before update.' }
        Write-Host 'Will run pip install -e . and npm ci, then restart the local stack.'
        if ((Read-Host 'Type YES to install and restart') -cne 'YES') { return }
        $python = (Get-Command python -CommandType Application -ErrorAction Stop).Source
        $npm = (Get-Command npm -ErrorAction Stop).Source
        & $python -m pip install -e $repo
        if ($LASTEXITCODE -ne 0) { throw 'pip install failed; stack unchanged.' }
        Push-Location $web
        try { & $npm ci; if ($LASTEXITCODE -ne 0) { throw 'npm ci failed; stack unchanged.' } }
        finally { Pop-Location }
        Stop-Stack
        & $PSCommandPath start -Lan:$Lan -LanAddress $LanAddress
    }
}
