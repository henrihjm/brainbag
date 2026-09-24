# brainbag-bot

The `bot/` toolchain hosts the brainbag Slack/Discord bot: a single binary that
provides the local vault API (loopback-only, token-authed), the shared command
core behind `/remember` and `/recall`, the Slack and Discord platform adapters
(outbound-only connections), and the scheduled digest poster. Standalone toolchain
(npm, Node 20, vitest — mirroring `server/`), compiled into one self-contained
binary in a later PR. Design, permission model, and acceptance criteria live in
the spec: **"Brainbag bots spec — /remember, /recall, scheduled digests"**
(`art_y58G4cei` in the Obvious project).
