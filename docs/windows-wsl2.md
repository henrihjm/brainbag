# WSL2 fallback guide

WSL2 is the **fallback**, not the default. Native Windows is the supported path
for this kit — see the [README](../README.md). Use WSL2 only when one of the
two cases below applies to you.

## Who should prefer WSL2

1. **Codex CLI users, first.** OpenAI's own guidance for the Codex CLI
   (developers.openai.com/codex/cli.md, September 2026):

   > The Codex CLI is available on macOS and Linux. Windows support is
   > experimental. For the best Windows experience, use Codex in a WSL
   > workspace.

   Codex's config format is covered in [`configs/codex.md`](../configs/codex.md);
   inside WSL the paths there are POSIX-form, exactly as documented.

2. **Bash-habit users, second.** If you carry POSIX scripts and `export`-style
   env-var habits, the existing `install.sh` runs unmodified inside a WSL
   distro — no PowerShell translation needed.

Everyone else: use the native Windows installer (`install.ps1`). A WSL-side
store is invisible to native Windows GUI clients — see
[the cross-boundary caveat](#the-cross-boundary-caveat-why-wsl2-is-not-the-default).

## Enable WSL2

Requires Windows 10 version 2004+ (build 19041+) or Windows 11. In an
**administrator** PowerShell:

```powershell
wsl --install
```

This enables the WSL features and installs the default Ubuntu distribution.
Restart the machine when prompted. To pick a different distro instead:

```powershell
wsl --list --online        # see what's available
wsl --install -d <Distro>  # install a specific one
```

On first launch, the distro opens a console window and asks you to create a
Linux user account and password. Verify WSL 2 is in use:

```powershell
wsl -l -v
```

The `VERSION` column should read `2` — new installs default to WSL 2.

## Run the installer inside the distro

Inside WSL the POSIX installer **is** the path — `install.ps1` is not used
there. From your Linux shell in the distro:

```bash
git clone https://github.com/henrihjm/brainbag.git
cd brainbag
./install.sh
```

Then the same seed-note ritual as on macOS/Linux:

```bash
mkdir -p ~/basic-memory
${EDITOR:-nano} ~/basic-memory/about-me.md   # introduces you; recall starts here
```

Everything the installer wires — including `claude mcp add` — must run inside
the distro, and the AI client you use must run there too (see the caveat
below).

## The cross-boundary caveat: why WSL2 is not the default

A WSL-side store lives in `~/basic-memory` **inside the WSL filesystem** (an
ext4 virtual disk), not on the Windows drive. Native Windows GUI clients —
Claude Desktop, Cursor, VS Code — can reach it only through the
`\\wsl.localhost\<Distro>\` UNC path (or `\\wsl$\`, which resolves only while
the distro is running). Microsoft's own guidance is to recommend against
working across operating systems with your files
([learn.microsoft.com/en-us/windows/wsl/filesystems](https://learn.microsoft.com/en-us/windows/wsl/filesystems));
many Windows tools handle UNC paths into a VM-backed filesystem poorly, and
the failure is silent — a client with no wired server shows no tools and no
error.

The reverse direction has the same problem: a native Windows store at
`%USERPROFILE%\basic-memory` is reachable from WSL as
`/mnt/c/Users/<name>/basic-memory`, but that path crosses the 9P filesystem
boundary Microsoft's docs warn about for exactly this kind of file work.

So if you choose WSL2, keep the store, the client, and the wiring all inside
the distro. If you need native Windows GUI clients to see your notes, that is
what the native path is for — not cross-boundary paths.

## Syncing notes across machines (macOS ↔ Windows)

If you put `~/basic-memory` under git and sync it between a Mac and a Windows
machine, CRLF churn and BOM differences can produce noisy note diffs. Add a
`.gitattributes` to the store repo:

```gitattributes
* text=auto eol=lf
```

or set the store repo to `git config core.autocrlf input`. Keep notes UTF-8
without a BOM.

## Quick decision table

| Situation | Path |
|---|---|
| Claude Code, Claude Desktop, Cursor, or VS Code on Windows | Native (`install.ps1`) |
| Codex CLI on Windows | WSL2 (OpenAI's guidance above) |
| POSIX scripts / bash habits you don't want to translate | WSL2 |
| Notes must be visible to native Windows GUI clients | Native — not WSL2 |
