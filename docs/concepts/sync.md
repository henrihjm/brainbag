# Sync

> **Layer: kit principle** — nothing in this kit implements sync for the local store; that is
> the design, not a gap. The store is a folder (see [The store](the-store.md)), so **file sync
> is store sync**. Upstream's hosted cloud — [basic-memory](https://github.com/basicmachines-co/basic-memory)
> at pinned version **0.23.2** here — is the one sync service that exists, and it is optional.
> Where upstream and this page disagree, upstream wins.

## Folder in, folder out

The store is plain Markdown at `~/basic-memory`, so anything that syncs a folder syncs your
knowledge base: git, Syncthing, iCloud, Dropbox. No server holds state; each machine's clients
read the same files. The one-liner version lives in the
[README](../../README.md#syncing-the-store-across-machines); here is the whole "sync strategy"
headless, on the store folder itself:

```bash exec
git -C ~/basic-memory init -q
git -C ~/basic-memory add -A
git -C ~/basic-memory -c user.name="docs" -c user.email="docs@example.com" commit -q -m "Snapshot the store"
git -C ~/basic-memory log --oneline
```

```expect
exit: 0
contains: Snapshot the store
```

Push that folder wherever a notes repo would go.

## What you sync (and what you don't)

Sync the **Markdown folder** — that is the store. The engine's index and configuration live
under `~/.basic-memory/` (the SQLite `memory.db`, `config.json`, the log) and are per-machine:
on a new machine, the first client connection rebuilds the index from the files (basic-memory
0.23.2 behavior — see [The store](the-store.md)). Nothing else to migrate.

## The optional cloud

Upstream offers [Basic Memory Cloud](https://basicmemory.com) — a paid hosted service adding
cloud sync and mobile access. **Nothing in this kit requires it**; the local folder works
standalone forever.

## The ChatGPT caveat

ChatGPT is the one client that cannot join the stdio wiring — it connects over HTTPS, through
the Basic Memory Cloud connector ([configs/chatgpt.md](../../configs/chatgpt.md)). Two things
follow:

- **ChatGPT sees only what is synced to the cloud**, not the raw `~/basic-memory` folder on
  your disk. If a note never reached the cloud, ChatGPT never saw it.
- **ChatGPT's built-in "Memory" is a third thing entirely** — vendor-native, separate from
  both your local store and the cloud store, with no wholesale import path (see
  [Limitations](../../README.md#limitations)). The import tooling that does exist is covered
  in [Migration](../tutorials/migration.md).

One vault shared by a team, per-client configs, and the conventions contract:
[team setup](../tutorials/team-setup.md).
