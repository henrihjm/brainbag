# Connectors

Import parsers that turn AI-tool export files into `LearningEvent`s. This is
the only layer that knows a specific tool's export format; everything
downstream (repositories, aggregations, the dashboard) speaks `LearningEvent`.

## Contract

Every connector implements `SourceConnector` (see `source-connector.ts`):

- `canImport(file)` answers cheaply from the file name and top-level shape —
  no side effects, never throws.
- `parse(file)` fails loudly with `UnsupportedImportError` when the file's
  **top-level shape** doesn't match — it never returns a partial guess.
  Row-level problems are skipped and counted in `ParseResult.skipped`,
  never thrown.
- Events leave the connector fully valid: UTC ISO timestamps (`…Z`),
  dedupe ids built as `learningEventId(sourceTool, nativeId)`
  (`${sourceTool}:${nativeId}`), `sourceTool` set to the tool, and the
  connector's own id in `importedVia`.

## Registered connectors

`default-connectors.ts` registers, in priority order (first claim wins):

| Order | Connector | Reads | `sourceTool` |
|---|---|---|---|
| 1 | `chatgpt-export` | ChatGPT data export, `conversations.json` — array of conversations with epoch-seconds `create_time` and a `mapping` message tree | `ChatGPT` |
| 2 | `claude-export` | Claude data export, `conversations.json` — array of conversations with ISO `created_at` and a linear `chat_messages` array | `Claude` |
| 3 | `generic-json` | Any JSON matching the generic schema below | per row |

Both ChatGPT and Claude name their export file `conversations.json`, so
ownership is decided by shape sniffing (a `mapping` object vs a
`chat_messages` array), never by file name.

Per-conversation mapping decisions (both chat connectors):

- One `LearningEvent` per conversation — the interaction unit the dashboard
  ranks. Human/user turns pool into `promptChars`, assistant turns into
  `responseChars`.
- `activityType` is `conversation`; `activeMs` is 0 — chat exports carry no
  active-time estimate.

## Generic JSON schema

For AI tools without a dedicated connector. A JSON **array** of interaction
records, or an object holding them under `events` (with an optional
wrapper-level `sourceTool` that rows may inherit):

```json
{
  "sourceTool": "Gemini",
  "events": [
    {
      "sourceTool": "Gemini",
      "occurredAt": "2026-01-15T10:30:00Z",
      "activityType": "conversation",
      "prompt": "asked about …",
      "response": "answered with …",
      "activeMs": 180000,
      "nativeId": "gem-001"
    }
  ]
}
```

| Field | Required | Notes |
|---|---|---|
| `sourceTool` | yes¹ | Which AI tool the interaction came from. ¹ Falls back to the wrapper's `sourceTool`. |
| `occurredAt` | yes | ISO string or epoch-seconds number. Aliases: `timestamp`, `createdAt`, `date`. |
| `activityType` | no | One of the model's activity types; defaults to `conversation`. |
| `prompt` / `response` | no | Strings → `promptChars` / `responseChars`. Without a split, `text` (aliases: `content`, `message`, `body`) counts as prompt volume. |
| `activeMs` | no | Non-negative integer; default 0. A negative value skips the row. |
| `nativeId` | no | Stable dedupe id; when absent, a deterministic content hash is used so re-imports still dedupe. |

Rows failing a required field are skipped and counted; invalid JSON or a
wrong top-level shape throws `UnsupportedImportError`.

## Tests

`tests/unit/connectors/` — one suite per connector plus registry wiring.
Fixtures live in `tests/unit/connectors/fixtures/` and are modeled on the
real export shapes: happy paths and malformed inputs that must skip rows
without failing the import.
