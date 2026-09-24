<#
.SYNOPSIS
    PT -- portable knowledge layer installer (Windows).

.DESCRIPTION
    Windows twin of install.sh. Sets up the basic-memory knowledge store
    (plain Markdown in %USERPROFILE%\basic-memory), wires it into Claude Code
    over MCP, and prints copy-paste pointers for the remaining clients.
    Full templates live in configs\; conventions in AGENTS.md; operating
    manual in README.md.

    Idempotent: every step checks before acting, so re-running is a no-op.
    Scope: Windows 10 1809+ (Windows PowerShell 5.1+) and pwsh 7+. No
    elevation needed: uv installs per-user.

.NOTES
    ASCII-only by design: Windows PowerShell 5.1 reads a .ps1 saved without a
    BOM using the legacy ANSI code page, so non-ASCII text would mojibake on
    some locales.
#>

# Requires PowerShell 5.1+; runs unchanged under pwsh 7. PS7-only syntax
# (ternary, null-coalescing, pipeline chain operators) is avoided on purpose.
#Requires -Version 5.1

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Where the official uv installer puts binaries on Windows (uv, uvx,
# basic-memory). GUI clients spawn uvx from Explorer's PATH, so this
# directory is what the PATH-visibility guard (step [4/5]) reasons about.
$UvBin = Join-Path $env:USERPROFILE '.local\bin'

# --prerelease=allow is required on EVERY uv/uvx command that touches
# basic-memory: it depends on a FastMCP 4 pre-release, and without the flag
# dependency resolution fails. Mirrors install.sh's MCP_SERVER_CMD.
$McpServerCmd = @('uvx', '--prerelease=allow', 'basic-memory', 'mcp')

function Write-Step {
    param([string]$Text)
    Write-Host ''
    Write-Host ("==> " + $Text)
}

function Write-Say {
    param([string]$Text)
    Write-Host ("    " + $Text)
}

function Write-Fail {
    param([string]$Text)
    # stderr + a following exit 1: Write-Error would double-format under
    # $ErrorActionPreference='Stop' before the exit lands.
    [Console]::Error.WriteLine('error: ' + $Text)
}

# --- [1/5] uv -----------------------------------------------------------------

Write-Step '[1/5] Checking for uv'
$UvCommand = Get-Command uv -ErrorAction SilentlyContinue
if ($UvCommand) {
    # Any channel counts: winget, scoop, choco, or a previous run of this
    # script all provide uv, and all are preferred over re-bootstrapping.
    Write-Say ('Found: ' + $UvCommand.Source)
}
else {
    Write-Say 'Not found - running the official installer (https://astral.sh/uv)'
    # TLS 1.2 pin for Windows PowerShell 5.1 hosts where .NET has not picked a
    # modern default; a no-op under pwsh 7.
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    # Official uv bootstrap for Windows: installs per-user to
    # %USERPROFILE%\.local\bin and updates the USER PATH (new shells only).
    Invoke-RestMethod 'https://astral.sh/uv/install.ps1' | Invoke-Expression
    # Make a fresh install visible to THIS run (a new shell gets the path from
    # the registry the installer edits) - mirrors install.sh's export PATH.
    $env:Path = "$UvBin;$env:Path"
    $UvCommand = Get-Command uv -ErrorAction SilentlyContinue
    if (-not $UvCommand) {
        Write-Fail "the uv installer finished but 'uv' is not on PATH"
        exit 1
    }
    Write-Say ('Installed: ' + $UvCommand.Source)
}

# --- [2/5] basic-memory ---------------------------------------------------------

Write-Step '[2/5] Installing basic-memory (uv tool)'
# The probe redirects native stderr, so it runs under relaxed error handling:
# PowerShell 5.1 turns redirected native stderr into error records, which a
# script-wide 'Stop' would turn into a terminating error. pwsh 7 is unaffected.
$PrevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$ToolList = @(& uv tool list 2>$null)
$ErrorActionPreference = $PrevEap
if (($ToolList -join "`n") -match '(?m)^basic-memory') {
    Write-Say 'Already installed - skipping'
}
else {
    & uv tool install basic-memory --prerelease=allow
    if ($LASTEXITCODE -ne 0) {
        Write-Fail 'uv tool install basic-memory failed'
        exit 1
    }
    Write-Say ('Installed. Binary: ' + (Join-Path $UvBin 'basic-memory.exe'))
}

# --- [3/5] Claude Code ----------------------------------------------------------

Write-Step '[3/5] Wiring Claude Code (MCP stdio)'
$ClaudeCommand = Get-Command claude -ErrorAction SilentlyContinue
if ($ClaudeCommand) {
    # Idempotence check, same probe as install.sh: 'claude mcp get <name>'
    # exits non-zero when the server is not registered yet. Same relaxed-EAP
    # dance as step [2/5] - the probe redirects stderr.
    $PrevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $null = & claude mcp get basic-memory 2>$null
    $ProbeExit = $LASTEXITCODE
    $ErrorActionPreference = $PrevEap
    if ($ProbeExit -eq 0) {
        Write-Say 'basic-memory already registered - skipping'
    }
    else {
        & claude mcp add basic-memory -- $McpServerCmd
        if ($LASTEXITCODE -ne 0) {
            Write-Fail 'claude mcp add basic-memory failed'
            exit 1
        }
        Write-Say 'Registered. Check with: claude mcp list'
    }
}
else {
    Write-Say 'claude CLI not found - after installing Claude Code, paste:'
    Write-Say ('  claude mcp add basic-memory -- ' + ($McpServerCmd -join ' '))
}

# --- [4/5] PATH visibility for GUI clients --------------------------------------

Write-Step '[4/5] Checking PATH visibility for GUI clients'
# The #1 silent failure on Windows: every client spawns 'uvx' by bare command
# name. GUI apps (Claude Desktop, Cursor, VS Code) inherit Explorer's PATH,
# which does NOT refresh after this installer or the uv installer writes the
# user PATH - until sign-out/sign-in the client shows no memory tools and no
# error (precedent: anthropics/claude-code#42337). Check what this session can
# resolve and what the registry user PATH holds, and warn loudly about gaps.
$UvxCommand = Get-Command uvx -ErrorAction SilentlyContinue
$UserPathValue = [Environment]::GetEnvironmentVariable('Path', 'User')
$UserPathParts = @()
if ($UserPathValue) { $UserPathParts = @($UserPathValue -split ';') }
$UvBinOnUserPath = $UserPathParts -contains $UvBin

if ($UvxCommand) {
    Write-Say ('uvx resolves in this session: ' + $UvxCommand.Source)
}
else {
    $UvxFullPath = Join-Path $UvBin 'uvx.exe'
    if (Test-Path $UvxFullPath) {
        Write-Say "WARNING: uvx is not on THIS session's PATH, but it exists at:"
        Write-Say ('  ' + $UvxFullPath)
        Write-Say 'GUI clients will not find it by name until PATH refreshes (sign out, then sign back in).'
    }
    else {
        Write-Say 'WARNING: uvx was not found on PATH or on disk. Re-run this script once the uv install finishes, or install uv from https://docs.astral.sh/uv/.'
    }
}

if ($UvBinOnUserPath) {
    Write-Say ('%USERPROFILE%\.local\bin is on your user PATH: ' + $UvBin)
}
else {
    Write-Say 'NOTE: %USERPROFILE%\.local\bin is not on your user PATH. If uv came from winget/scoop/choco that is expected; otherwise re-run the uv installer.'
}

# --- [5/5] Epilogue: remaining clients + seed your first note --------------------

Write-Step '[5/5] Remaining clients + seed your first note'

# $EDITOR is not set by default on Windows - fall back to notepad.
$EditorName = 'notepad'
if ($env:EDITOR) { $EditorName = $env:EDITOR }

$ClientPointers = @'
    Ready-to-paste templates live in configs\ in this repo (each file's header
    says where it lands on disk):

      Claude Desktop  ->  %APPDATA%\Claude\claude_desktop_config.json
      Cursor          ->  .cursor\mcp.json (project) or %USERPROFILE%\.cursor\mcp.json (global)
      Codex CLI       ->  %USERPROFILE%\.codex\config.toml (experimental on Windows)
      VS Code         ->  %APPDATA%\Code\User\mcp.json via "MCP: Open User Configuration"
      ChatGPT         ->  Custom GPT action - cloud path recommended; fully
                          local needs a publicly reachable endpoint (tunnel)

    Every template starts the same server:
      uvx --prerelease=allow basic-memory mcp
'@
Write-Host $ClientPointers
Write-Host ''

$SeedNote = @'
    The store is plain Markdown in %USERPROFILE%\basic-memory - read, edit, and
    git-sync it like any notes folder. Seed it so your tools have something to recall:

      mkdir -Force "$env:USERPROFILE\basic-memory"
      {{EDITOR}} "$env:USERPROFILE\basic-memory\about-me.md"

    A few lines is enough: who you are, current projects, preferences.
    Then open Claude Code and ask: "what do you know about me?"

Setup complete. Newly installed commands live in %USERPROFILE%\.local\bin -
make sure it is on your PATH (re-open your shell if unsure). If this run
installed uv, sign out and back in (or restart Explorer) before launching GUI
clients: they spawn uvx from Explorer's PATH, which does not refresh
mid-session.
'@
Write-Host $SeedNote.Replace('{{EDITOR}}', $EditorName)

exit 0
