# brainbag-setup launcher: runs the kit installer from the kit root, wherever the
# kit lives (Scoop's extracted app dir, a repo checkout, or the release zip).
# install.ps1 is always invoked relative to this script's parent directory,
# never the caller's working directory.
$ErrorActionPreference = 'Stop'

$kitRoot = Split-Path -Parent $PSScriptRoot
$installer = Join-Path $kitRoot 'install.ps1'

if (-not (Test-Path $installer)) {
    Write-Host "brainbag-setup: install.ps1 not found at $installer" -ForegroundColor Red
    Write-Host 'This launcher must sit in <kit-root>\bin\, next to install.ps1.'
    exit 1
}

& $installer @args
if ($null -eq $LASTEXITCODE) { exit 0 } else { exit $LASTEXITCODE }
