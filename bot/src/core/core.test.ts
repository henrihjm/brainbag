import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BotConfig } from '../config/config.js';
import { NoteStore } from '../store/noteStore.js';
import { SearchIndex } from '../search/searchIndex.js';
import { CommandCore } from './core.js';
import type { CommandRequest } from './types.js';

// Watcher tests run chokidar in polling mode with a short interval so they
// stay fast and deterministic on filesystems without inotify.
const POLL = { usePolling: true, interval: 50 } as const;
const NOW = new Date('2026-09-24T15:04:05Z');

let storeDir = '';
let store: NoteStore;
const indexes: SearchIndex[] = [];

beforeEach(async () => {
  storeDir = await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-core'));
  store = await NoteStore.create(storeDir);
});

afterEach(async () => {
  for (const index of indexes) await index.close();
  indexes.length = 0;
  await fs.rm(storeDir, { recursive: true, force: true });
});

function testConfig(overrides: Partial<BotConfig> = {}): BotConfig {
  return {
    store_path: storeDir,
    api: { bind: '127.0.0.1', port: 0, token_file: '/tmp/unused-token' },
    allowlist: { slack_user_ids: ['U1'], discord_role_ids: ['R1'] },
    channels: [
      { platform: 'slack', id: 'C1', folder: 'team/incidents' },
      { platform: 'slack', id: 'C2', folder: 'people' },
      {
        platform: 'discord',
        id: 'D1',
        folder: 'discord-notes',
        digest: { cadence: 'weekly', day: 'monday', hour: 9 },
      },
    ],
    ...overrides,
  };
}

async function makeCore(
  overrides: Partial<BotConfig> = {},
): Promise<{ core: CommandCore; logLines: string[] }> {
  const index = await SearchIndex.create(store, { watchOptions: POLL });
  indexes.push(index);
  const logLines: string[] = [];
  const core = new CommandCore({
    config: testConfig(overrides),
    store,
    search: index,
    log: (line) => logLines.push(line),
    now: () => NOW,
  });
  return { core, logLines };
}

/** Seed a note file directly (bypasses the core) with a controlled mtime. */
async function seedNote(
  relativePath: string,
  content: string,
  mtime: Date = new Date('2026-09-24T10:00:00Z'),
): Promise<void> {
  const absolute = path.join(storeDir, relativePath);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, content, 'utf8');
  await fs.utimes(absolute, mtime, mtime);
}

async function allEntries(): Promise<string[]> {
  const entries: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name);
      entries.push(path.relative(storeDir, absolute));
      if (entry.isDirectory()) await walk(absolute);
    }
  };
  await walk(storeDir);
  return entries.sort();
}

function slackRequest(overrides: Partial<CommandRequest> = {}): CommandRequest {
  return {
    platform: 'slack',
    userId: 'U1',
    displayName: 'hana',
    channelId: 'C1',
    command: 'remember',
    args: [],
    rawText: '',
    ...overrides,
  };
}

describe('gate denial paths (via core.handle)', () => {
  const commands: Array<Partial<CommandRequest>> = [
    { command: 'remember', rawText: 'a note' },
    { command: 'recall', args: ['roll'] },
    { command: 'digest' },
  ];

  it('denies an unknown user for every command, ephemeral', async () => {
    const { core } = await makeCore();
    for (const command of commands) {
      const reply = await core.handle(
        slackRequest({ userId: 'U999', ...command }),
      );
      expect(reply.visibility).toBe('ephemeral');
      expect(reply.text).toMatch(/not on the allowlist/i);
    }
  });

  it('denies an unmapped channel for every command, ephemeral', async () => {
    const { core } = await makeCore();
    for (const command of commands) {
      const reply = await core.handle(
        slackRequest({ channelId: 'C999', ...command }),
      );
      expect(reply.visibility).toBe('ephemeral');
      expect(reply.text).toMatch(/isn't mapped to a vault folder/i);
    }
  });

  it('denies with the empty-allowlist message when nobody is allowlisted', async () => {
    const { core } = await makeCore({
      allowlist: { slack_user_ids: [], discord_role_ids: [] },
    });
    const reply = await core.handle(slackRequest());
    expect(reply.text).toMatch(/no one is on the allowlist/i);
  });

  it('a denial never touches the store', async () => {
    await seedNote(
      'team/incidents/seed.md',
      '# Seed\n\n- [decision] pre-existing note',
    );
    const { core } = await makeCore();
    const before = await allEntries();
    await core.handle(
      slackRequest({ userId: 'U999', command: 'remember', rawText: 'sneaky' }),
    );
    await core.handle(
      slackRequest({
        channelId: 'C999',
        command: 'remember',
        rawText: 'sneaky',
      }),
    );
    await core.handle(slackRequest({ userId: 'U999', command: 'digest' }));
    expect(await allEntries()).toEqual(before);
  });
});

describe('/remember', () => {
  it('writes the note into the channel folder, attributed and tagged', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({
        rawText:
          'Roll back by redeploying the previous tag, never git revert on prod #ops #deploy',
      }),
    );
    expect(reply.visibility).toBe('in-channel');
    const notePath =
      'team/incidents/roll-back-by-redeploying-the-previous-tag-never-git-revert-on-prod.md';
    expect(reply.text).toContain(notePath);
    const note = await store.read(notePath);
    expect(note.tags).toEqual(['ops', 'deploy']);
    expect(note.title).toBe(
      'Roll back by redeploying the previous tag, never git revert on prod',
    );
    // Attribution footer: platform, display name, channel, UTC timestamp.
    expect(note.body).toContain(
      '- [context] Captured from Slack channel C1 via /remember — author: hana, 2026-09-24T15:04:05Z',
    );
    // Front matter carries the permalink (basic-memory convention).
    const raw = await fs.readFile(path.join(storeDir, notePath), 'utf8');
    expect(raw).toContain(
      'permalink: roll-back-by-redeploying-the-previous-tag-never-git-revert-on-prod',
    );
    expect(raw).toContain('title: Roll back by redeploying the previous tag');
  });

  it('uses the channel name in attribution when the platform reports one', async () => {
    const { core } = await makeCore();
    await core.handle(
      slackRequest({ channelName: 'incidents', rawText: 'attribution check' }),
    );
    const note = await store.read('team/incidents/attribution-check.md');
    expect(note.body).toContain('Captured from Slack channel incidents');
  });

  it('is searchable immediately after the write (no watcher race)', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({
        rawText: 'The quantum-lagrophe incident postmortem #ops',
      }),
    );
    expect(reply.visibility).toBe('in-channel');
    const hits = await indexes[0]?.search('quantum-lagrophe');
    expect(hits?.map((hit) => hit.path)).toContain(
      'team/incidents/the-quantum-lagrophe-incident-postmortem.md',
    );
  });

  it('titles from the first line only', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({
        rawText: 'Deploy freeze window\nbody about staging #ops',
      }),
    );
    expect(reply.text).toContain('**Deploy freeze window**');
    const note = await store.read('team/incidents/deploy-freeze-window.md');
    expect(note.title).toBe('Deploy freeze window');
    expect(note.body).toContain('body about staging #ops');
  });

  it('never clobbers an existing note with the same title', async () => {
    const { core } = await makeCore();
    await core.handle(slackRequest({ rawText: 'War room protocol' }));
    // Same slug as the first note ('War room protocol!' slugifies to the same
    // path), so the core must suffix rather than overwrite.
    const second = await core.handle(
      slackRequest({ rawText: 'War room protocol!' }),
    );
    expect(second.text).toContain('war-room-protocol-2.md');
    expect(
      await store.read('team/incidents/war-room-protocol.md'),
    ).toBeDefined();
    expect(
      await store.read('team/incidents/war-room-protocol-2.md'),
    ).toBeDefined();
  });

  it('replies with a usage hint for empty text and writes nothing', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(slackRequest({ rawText: '   ' }));
    expect(reply.visibility).toBe('ephemeral');
    expect(reply.text).toMatch(/usage/i);
    expect(await store.list()).toEqual([]);
  });

  it('reports an honest failure when the store rejects the note', async () => {
    const { core } = await makeCore({
      channels: [{ platform: 'slack', id: 'C1', folder: '../outside' }],
    });
    const reply = await core.handle(
      slackRequest({ rawText: 'escape attempt' }),
    );
    expect(reply.visibility).toBe('ephemeral');
    expect(reply.text).toMatch(/nothing was written/i);
    expect(await store.list()).toEqual([]);
  });
});

describe('/recall', () => {
  beforeEach(async () => {
    await seedNote(
      'team/incidents/incident-a.md',
      '# Incident A\n\nThe quantum-lagrophe struck the ingest pipeline again.',
      new Date('2026-09-24T10:00:00Z'),
    );
    await seedNote(
      'ops/ops-note.md',
      '# Ops note\n\nThe quantum-lagrophe also appears here for the scoping check.',
      new Date('2026-09-24T11:00:00Z'),
    );
  });

  it('finds notes in the channel folder', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'recall', args: ['quantum-lagrophe'] }),
    );
    expect(reply.visibility).toBe('ephemeral');
    expect(reply.text).toContain('team/incidents/incident-a.md');
    expect(reply.text).toMatch(/score \d/);
    expect(reply.text).toMatch(/Incident A/);
  });

  it('never leaks notes from other folders into scoped results', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'recall', args: ['quantum-lagrophe'] }),
    );
    expect(reply.text).not.toContain('ops/ops-note.md');
  });

  it('searches the whole vault only when cross_channel_recall is configured', async () => {
    const { core } = await makeCore({ cross_channel_recall: true });
    const reply = await core.handle(
      slackRequest({ command: 'recall', args: ['quantum-lagrophe'] }),
    );
    expect(reply.text).toContain('team/incidents/incident-a.md');
    expect(reply.text).toContain('ops/ops-note.md');
  });

  it('respects recall.top_n and reports omitted hits', async () => {
    await seedNote(
      'team/incidents/incident-b.md',
      '# Incident B\n\nAnother quantum-lagrophe sighting for the cap check.',
      new Date('2026-09-24T12:00:00Z'),
    );
    const { core } = await makeCore({ recall: { top_n: 1 } });
    const reply = await core.handle(
      slackRequest({ command: 'recall', args: ['quantum-lagrophe'] }),
    );
    expect(reply.text).toMatch(/More matches omitted/);
    const numbered = reply.text.match(/^\d+\./gm) ?? [];
    expect(numbered).toHaveLength(1);
  });

  it('replies with the empty-result message for unmatched queries', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'recall', args: ['zzzunmatchable'] }),
    );
    expect(reply.visibility).toBe('ephemeral');
    expect(reply.text).toBe(
      'No matches for "zzzunmatchable" in this channel\'s folder (team/incidents).',
    );
  });

  it('replies with a usage hint when the query is empty', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'recall', args: [] }),
    );
    expect(reply.visibility).toBe('ephemeral');
    expect(reply.text).toMatch(/usage/i);
  });
});

describe('/digest', () => {
  it('shows the configured schedule', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({
        command: 'digest',
        args: [],
        channelId: 'D1',
        platform: 'discord',
        // Discord membership is allowlisted by role, not user id.
        roleIds: ['R1'],
      }),
    );
    expect(reply.visibility).toBe('ephemeral');
    expect(reply.text).toBe(
      "Digest schedule for D1: weekly on monday at 09:00 (operator's local time).",
    );
  });

  it('says when no digest is scheduled for the channel', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'digest', args: [] }),
    );
    expect(reply.text).toMatch(/no digest scheduled for C1/i);
  });

  it('previews recent notes newest-first from the channel folder only', async () => {
    await seedNote(
      'team/incidents/incident-a.md',
      '# Incident A\n\n- [decision] first note',
      new Date('2026-09-24T10:00:00Z'),
    );
    await seedNote(
      'team/incidents/incident-b.md',
      '# Incident B\n\n- [decision] second note',
      new Date('2026-09-23T09:00:00Z'),
    );
    await seedNote(
      'people/onboarding.md',
      '# Onboarding\n\n- [decision] other folder',
      new Date('2026-09-24T12:00:00Z'),
    );
    await seedNote(
      'team/incidents/ancient.md',
      '# Ancient\n\n- [decision] outside the window',
      new Date('2026-08-01T00:00:00Z'),
    );
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'digest', args: ['preview'] }),
    );
    expect(reply.visibility).toBe('ephemeral');
    const aAt = reply.text.indexOf('Incident A');
    const bAt = reply.text.indexOf('Incident B');
    expect(aAt).toBeGreaterThan(-1);
    expect(bAt).toBeGreaterThan(aAt);
    expect(reply.text).toContain('team/incidents/incident-a.md');
    expect(reply.text).not.toContain('people/onboarding.md');
    expect(reply.text).not.toContain('Ancient');
  });

  it('previews the alive-schedule line when the window is empty', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'digest', args: ['preview'] }),
    );
    expect(reply.text).toBe(
      'Nothing new in team/incidents in the last 7 days.',
    );
  });

  it('replies with usage for unknown digest arguments', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'digest', args: ['tomorrow'] }),
    );
    expect(reply.text).toMatch(/usage/i);
  });
});

describe('command dispatch', () => {
  it('replies with usage help for an unknown command', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: 'flurb', args: ['stuff'] }),
    );
    expect(reply.visibility).toBe('ephemeral');
    expect(reply.text).toMatch(/didn't catch that command/i);
    expect(reply.text).toContain('/remember');
    expect(reply.text).toContain('/recall');
    expect(reply.text).toContain('/digest');
  });

  it('normalizes the command word: leading slash and casing', async () => {
    const { core } = await makeCore();
    const reply = await core.handle(
      slackRequest({ command: '/DIGEST', args: [] }),
    );
    expect(reply.text).toMatch(/no digest scheduled/i);
  });

  it('logs executed commands and gate decisions as structured one-line JSON', async () => {
    const { core, logLines } = await makeCore();
    await core.handle(slackRequest({ rawText: 'log shape check #ops' }));
    await core.handle(slackRequest({ userId: 'U999' }));
    const parsed = logLines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    expect(parsed[0]).toMatchObject({
      outcome: 'allow',
      folder: 'team/incidents',
    });
    expect(parsed[1]).toMatchObject({ event: 'command', command: 'remember' });
    expect(parsed[2]).toMatchObject({
      outcome: 'deny',
      reason: 'not_allowlisted',
    });
    expect(logLines.every((line) => !line.includes('\n'))).toBe(true);
  });
});
