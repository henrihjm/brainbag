import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import {
  ConfigError,
  expandHome,
  interpolateEnv,
  loadConfig,
  resolveConfigPath,
  validateConfig,
  type ReadFileText,
} from './config.js';

const HOME = '/home/operator';

const FULL_YAML = `
store_path: ~/basic-memory
api:
  bind: 127.0.0.1
  port: 8422
  token_file: ~/.config/brainbag-bot/api-token
slack:
  app_token: \${SLACK_APP_TOKEN}
  bot_token: \${SLACK_BOT_TOKEN}
discord:
  bot_token: \${DISCORD_BOT_TOKEN}
allowlist:
  slack_user_ids: [U0ABC123]
  discord_role_ids: ['1234567890']
channels:
  - platform: slack
    id: C0ABC123
    folder: team/incidents
    digest: { cadence: weekly, day: monday, hour: 9 }
  - platform: discord
    id: '9876543210'
    folder: team/decisions
    digest: { cadence: daily, hour: 14 }
`;

function fakeReadFile(contents: string): ReadFileText {
  return async () => contents;
}

describe('interpolateEnv', () => {
  it('resolves set variables', () => {
    expect(
      interpolateEnv('${SLACK_APP_TOKEN}', { SLACK_APP_TOKEN: 'xoxp-1' }),
    ).toBe('xoxp-1');
    expect(interpolateEnv('prefix-${NAME}-suffix', { NAME: 'v' })).toBe(
      'prefix-v-suffix',
    );
  });

  it('resolves unset variables to empty so a dead platform never blocks boot', () => {
    expect(interpolateEnv('${MISSING_VAR}', {})).toBe('');
  });

  it('leaves text without references alone', () => {
    expect(interpolateEnv('plain token', {})).toBe('plain token');
  });
});

describe('expandHome', () => {
  it('expands ~ and ~/ forms', () => {
    expect(expandHome('~', HOME)).toBe(HOME);
    expect(expandHome('~/basic-memory', HOME)).toBe(`${HOME}/basic-memory`);
    expect(expandHome('/absolute/path', HOME)).toBe('/absolute/path');
  });
});

describe('resolveConfigPath', () => {
  it('prefers the CLI flag over env over the default', () => {
    expect(
      resolveConfigPath('/cli.yaml', { BRAINBAG_BOT_CONFIG: '/env.yaml' }),
    ).toBe('/cli.yaml');
    expect(
      resolveConfigPath(undefined, { BRAINBAG_BOT_CONFIG: '/env.yaml' }),
    ).toBe('/env.yaml');
    expect(resolveConfigPath(undefined, {})).toBe(
      '~/.config/brainbag-bot/config.yaml',
    );
  });
});

describe('validateConfig', () => {
  const parsedYaml = (text: string): unknown => parseYaml(text);

  it('accepts the spec sample config with tilde and env expansion', () => {
    const config = validateConfig(parsedYaml(FULL_YAML), {
      home: HOME,
      env: {
        SLACK_APP_TOKEN: 'xapp-1',
        SLACK_BOT_TOKEN: 'xoxb-1',
        DISCORD_BOT_TOKEN: 'bot-1',
      },
    });
    expect(config.store_path).toBe(`${HOME}/basic-memory`);
    expect(config.api).toEqual({
      bind: '127.0.0.1',
      port: 8422,
      token_file: `${HOME}/.config/brainbag-bot/api-token`,
    });
    expect(config.slack).toEqual({ app_token: 'xapp-1', bot_token: 'xoxb-1' });
    expect(config.discord).toEqual({ bot_token: 'bot-1' });
    expect(config.allowlist).toEqual({
      slack_user_ids: ['U0ABC123'],
      discord_role_ids: ['1234567890'],
    });
    expect(config.channels).toEqual([
      {
        platform: 'slack',
        id: 'C0ABC123',
        folder: 'team/incidents',
        digest: { cadence: 'weekly', day: 'monday', hour: 9 },
      },
      {
        platform: 'discord',
        id: '9876543210',
        folder: 'team/decisions',
        digest: { cadence: 'daily', hour: 14 },
      },
    ]);
  });

  it('fills api defaults when the section is absent', () => {
    const config = validateConfig(
      { store_path: '/store' },
      { home: HOME, env: {} },
    );
    expect(config.api).toEqual({
      bind: '127.0.0.1',
      port: 8422,
      token_file: `${HOME}/.config/brainbag-bot/api-token`,
    });
  });

  it('rejects a missing or empty store_path in plain language', () => {
    expect(() => validateConfig({}, { home: HOME, env: {} })).toThrow(
      ConfigError,
    );
    expect(() => validateConfig({}, { home: HOME, env: {} })).toThrow(
      /store_path/,
    );
    expect(() =>
      validateConfig({ store_path: '  ' }, { home: HOME, env: {} }),
    ).toThrow(/store_path/);
  });

  it('rejects a store_path whose env var is unset', () => {
    expect(() =>
      validateConfig({ store_path: '${STORE_DIR}' }, { home: HOME, env: {} }),
    ).toThrow(/environment variable/);
  });

  it('rejects non-loopback bind addresses', () => {
    expect(() =>
      validateConfig(
        { store_path: '/store', api: { bind: '0.0.0.0', port: 8422 } },
        { home: HOME, env: {} },
      ),
    ).toThrow(/loopback/);
  });

  it('rejects out-of-range ports', () => {
    expect(() =>
      validateConfig(
        { store_path: '/store', api: { port: 70000 } },
        { home: HOME, env: {} },
      ),
    ).toThrow(/api\.port/);
    expect(() =>
      validateConfig(
        { store_path: '/store', api: { port: 'http' } },
        { home: HOME, env: {} },
      ),
    ).toThrow(/api\.port/);
  });

  it('rejects unknown keys naming the section and known keys', () => {
    expect(() =>
      validateConfig(
        { store_path: '/store', alllowlist: {} },
        { home: HOME, env: {} },
      ),
    ).toThrow(/alllowlist/);
  });

  it('rejects malformed channel and digest entries', () => {
    expect(() =>
      validateConfig(
        {
          store_path: '/store',
          channels: [{ platform: 'irc', id: 'x', folder: 'f' }],
        },
        { home: HOME, env: {} },
      ),
    ).toThrow(/platform/);
    expect(() =>
      validateConfig(
        {
          store_path: '/store',
          channels: [
            {
              platform: 'slack',
              id: 'C1',
              folder: 'f',
              digest: { cadence: 'weekly', hour: 9 },
            },
          ],
        },
        { home: HOME, env: {} },
      ),
    ).toThrow(/day/);
    expect(() =>
      validateConfig(
        {
          store_path: '/store',
          channels: [
            {
              platform: 'slack',
              id: 'C1',
              folder: 'f',
              digest: { cadence: 'daily', hour: 25 },
            },
          ],
        },
        { home: HOME, env: {} },
      ),
    ).toThrow(/hour/);
  });
});

describe('loadConfig', () => {
  it('reads, validates, and expands a file', async () => {
    const config = await loadConfig('/cfg/config.yaml', {
      readFile: fakeReadFile(FULL_YAML),
      home: HOME,
      env: { SLACK_BOT_TOKEN: 'xoxb-1' },
    });
    expect(config.store_path).toBe(`${HOME}/basic-memory`);
    expect(config.slack?.bot_token).toBe('xoxb-1');
    expect(config.slack?.app_token).toBe('');
  });

  it('fails with a plain-language error when the file is missing', async () => {
    await expect(
      loadConfig('/nope/config.yaml', {
        readFile: (async () => {
          throw Object.assign(new Error('ENOENT: no such file'), {
            code: 'ENOENT',
          });
        }) as never,
        home: HOME,
        env: {},
      }),
    ).rejects.toThrow(/Could not read the config file/);
  });

  it('fails with a plain-language error on malformed YAML', async () => {
    await expect(
      loadConfig('/cfg/config.yaml', {
        readFile: fakeReadFile('store_path: [unclosed'),
        home: HOME,
        env: {},
      }),
    ).rejects.toThrow(/not valid YAML/);
  });
});
