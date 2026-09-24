import { describe, expect, it } from 'vitest';
import type { BotConfig } from '../config/config.js';
import { Gate } from './gate.js';
import type { CommandRequest } from './types.js';

function baseConfig(overrides: Partial<BotConfig> = {}): BotConfig {
  return {
    store_path: '/tmp/unused-store',
    api: { bind: '127.0.0.1', port: 0, token_file: '/tmp/unused-token' },
    allowlist: { slack_user_ids: ['U123'], discord_role_ids: ['R456'] },
    channels: [
      { platform: 'slack', id: 'C123', folder: 'team/incidents' },
      { platform: 'slack', id: 'incidents', folder: 'team/incidents' },
      {
        platform: 'discord',
        id: 'D123',
        folder: 'discord/notes',
        digest: { cadence: 'weekly', day: 'monday', hour: 9 },
      },
    ],
    ...overrides,
  };
}

function slackRequest(overrides: Partial<CommandRequest> = {}): CommandRequest {
  return {
    platform: 'slack',
    userId: 'U123',
    displayName: 'hana',
    channelId: 'C123',
    command: 'remember',
    args: [],
    rawText: 'hello',
    ...overrides,
  };
}

function discordRequest(
  overrides: Partial<CommandRequest> = {},
): CommandRequest {
  return {
    platform: 'discord',
    userId: 'mem-1',
    displayName: 'hana',
    channelId: 'D123',
    roleIds: ['R456'],
    command: 'remember',
    args: [],
    rawText: 'hello',
    ...overrides,
  };
}

describe('Gate — allowlist matrix', () => {
  it('allows an allowlisted user on a mapped channel', () => {
    const gate = new Gate(baseConfig(), { log: () => {} });
    const result = gate.check(slackRequest());
    expect(result.allowed).toBe(true);
    if (result.allowed) {
      expect(result.context.channel.folder).toBe('team/incidents');
      expect(result.context.user.displayName).toBe('hana');
      expect(result.context.platform).toBe('slack');
    }
  });

  it('denies an unknown user with a plain-language reply', () => {
    const gate = new Gate(baseConfig(), { log: () => {} });
    const result = gate.check(slackRequest({ userId: 'U999' }));
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reason).toBe('not_allowlisted');
      expect(result.reply.text).toMatch(/not on the allowlist/i);
      expect(result.reply.visibility).toBe('ephemeral');
    }
  });

  it('denies everyone when the platform allowlist is empty', () => {
    const config = baseConfig({
      allowlist: { slack_user_ids: [], discord_role_ids: [] },
    });
    const gate = new Gate(config, { log: () => {} });
    const result = gate.check(slackRequest());
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reason).toBe('allowlist_empty');
      expect(result.reply.text).toMatch(/no one is on the allowlist/i);
    }
  });

  it('denies everyone when the allowlist section is absent', () => {
    const config = baseConfig();
    delete config.allowlist;
    const gate = new Gate(config, { log: () => {} });
    expect(gate.check(slackRequest()).allowed).toBe(false);
    expect(gate.check(discordRequest()).allowed).toBe(false);
  });

  it('allows a Discord member holding an allowlisted role', () => {
    const gate = new Gate(baseConfig(), { log: () => {} });
    const result = gate.check(discordRequest());
    expect(result.allowed).toBe(true);
    if (result.allowed) {
      expect(result.context.channel.folder).toBe('discord/notes');
      expect(result.context.channel.digest).toEqual({
        cadence: 'weekly',
        day: 'monday',
        hour: 9,
      });
    }
  });

  it('denies a Discord member without any allowlisted role', () => {
    const gate = new Gate(baseConfig(), { log: () => {} });
    const result = gate.check(discordRequest({ roleIds: ['R-other'] }));
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe('not_allowlisted');
  });

  it('never matches a user id against the Discord role list', () => {
    const config = baseConfig({
      allowlist: { slack_user_ids: [], discord_role_ids: ['U123'] },
    });
    const gate = new Gate(config, { log: () => {} });
    const result = gate.check(discordRequest({ userId: 'U123', roleIds: [] }));
    expect(result.allowed).toBe(false);
  });

  it('never matches a Slack entry for a Discord request (platform-scoped lookups)', () => {
    const config = baseConfig({
      channels: [{ platform: 'slack', id: 'C123', folder: 'slack-only' }],
      allowlist: { slack_user_ids: ['U123'], discord_role_ids: ['R456'] },
    });
    const gate = new Gate(config, { log: () => {} });
    const result = gate.check(
      discordRequest({ channelId: 'C123', roleIds: ['R456'] }),
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe('channel_unmapped');
  });
});

describe('Gate — channel→folder map', () => {
  it('denies an unmapped channel with a pointer reply', () => {
    const gate = new Gate(baseConfig(), { log: () => {} });
    const result = gate.check(slackRequest({ channelId: 'C999' }));
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reason).toBe('channel_unmapped');
      expect(result.reply.text).toMatch(/isn't mapped to a vault folder/i);
      expect(result.reply.text).toMatch(/add it in config/i);
    }
  });

  it('maps by channel name as well as id', () => {
    const gate = new Gate(baseConfig(), { log: () => {} });
    const result = gate.check(
      slackRequest({ channelId: 'C-unknown', channelName: 'Incidents' }),
    );
    expect(result.allowed).toBe(true);
    if (result.allowed) {
      expect(result.context.channel.folder).toBe('team/incidents');
      expect(result.context.channel.name).toBe('Incidents');
    }
  });

  it('prefers the id match over a name match', () => {
    const config = baseConfig({
      channels: [
        { platform: 'slack', id: 'C123', folder: 'by-id' },
        { platform: 'slack', id: 'general', folder: 'by-name' },
      ],
    });
    const gate = new Gate(config, { log: () => {} });
    const result = gate.check(
      slackRequest({ channelId: 'C123', channelName: 'general' }),
    );
    expect(result.allowed).toBe(true);
    if (result.allowed) expect(result.context.channel.folder).toBe('by-id');
  });

  it('denies when only the channel name matches but for another platform', () => {
    const config = baseConfig({
      channels: [{ platform: 'discord', id: 'incidents', folder: 'x' }],
    });
    const gate = new Gate(config, { log: () => {} });
    const result = gate.check(
      slackRequest({ channelId: 'C-none', channelName: 'incidents' }),
    );
    expect(result.allowed).toBe(false);
  });
});

describe('Gate — structured one-line logs', () => {
  it('logs an allow decision as one JSON line', () => {
    const lines: string[] = [];
    const gate = new Gate(baseConfig(), { log: (line) => lines.push(line) });
    gate.check(slackRequest());
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(parsed).toMatchObject({
      platform: 'slack',
      userId: 'U123',
      channelId: 'C123',
      outcome: 'allow',
      folder: 'team/incidents',
    });
    expect(parsed['reason']).toBeUndefined();
  });

  it('logs a deny decision with its reason', () => {
    const lines: string[] = [];
    const gate = new Gate(baseConfig(), { log: (line) => lines.push(line) });
    gate.check(slackRequest({ userId: 'U999' }));
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(parsed).toMatchObject({
      outcome: 'deny',
      reason: 'not_allowlisted',
      userId: 'U999',
    });
    expect(parsed['folder']).toBeUndefined();
  });

  it('logs exactly one line per check, allow or deny', () => {
    const lines: string[] = [];
    const gate = new Gate(baseConfig(), { log: (line) => lines.push(line) });
    gate.check(slackRequest());
    gate.check(slackRequest({ channelId: 'C-unmapped' }));
    gate.check(slackRequest({ userId: 'U-nope' }));
    expect(lines).toHaveLength(3);
    expect(lines.every((line) => !line.includes('\n'))).toBe(true);
  });
});
