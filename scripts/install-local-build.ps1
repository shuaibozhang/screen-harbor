param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Version
)
$ErrorActionPreference = 'Stop'
$installerPath = (Get-Item -LiteralPath $Installer).FullName
$key = 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/ScreenHarbor'
$existing = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
$running = @()
if ($existing) {
    $exe = Join-Path ($existing.InstallLocation.Trim('"')) 'screenharbor.exe'
    $running = @(Get-CimInstance Win32_Process -Filter "Name='screenharbor.exe'" |
        Where-Object { $_.ExecutablePath -eq $exe })
    foreach ($app in $running) {
        if ($app.CommandLine -match '--(capture|media)-worker' -or
            (Get-CimInstance Win32_Process -Filter "ParentProcessId=$($app.ProcessId)" |
                Where-Object { $_.Name -ne 'msedgewebview2.exe' })) {
            throw 'ScreenHarbor is recording or processing media. The installer is ready; retry after the job finishes.'
        }
    }
    foreach ($app in $running) { Stop-Process -Id $app.ProcessId -ErrorAction Stop }
}

$setup = Start-Process -FilePath $installerPath -ArgumentList '/S', '/UPDATE' -WindowStyle Hidden -PassThru -Wait
if ($setup.ExitCode -ne 0) { throw "Installer exited with code $($setup.ExitCode)" }
$installed = Get-ItemProperty -LiteralPath $key
$exe = Join-Path ($installed.InstallLocation.Trim('"')) 'screenharbor.exe'
if ($installed.DisplayVersion -ne $Version -or (Get-Item -LiteralPath $exe).VersionInfo.FileVersion -ne $Version) {
    throw "Expected installed version $Version"
}
if ($running.Count -gt 0 -and !(Get-Process -Name screenharbor -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -eq $exe })) {
    Start-Process -FilePath $exe
}
Write-Host "Installed ScreenHarbor $Version"
