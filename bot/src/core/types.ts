import type { ChannelConfig, DigestConfig } from '../config/config.js';

/**
 * Normalized, platform-agnostic command input — the adapters' contract with
 * the command core. Slack and Discord adapters each translate their platform's
 * event into this shape; everything downstream (gate, handlers, replies) is
 * identical for both.
 */
export interface CommandRequest {
  platform: Platform;
  userId: string;
  /** Display name as the platform reports it; goes into note attribution. */
  displayName: string;
  channelId: string;
  /**
   * Channel name as the platform reports it. The channel→folder map matches
   * on id or name — operators may write either into config.
   */
  channelName?: string;
  /**
   * Discord only: role IDs held by the invoking member. The Discord allowlist
   * is role-based (config `discord_role_ids`), so the adapter resolves roles
   * and the gate checks them here.
   */
  roleIds?: string[];
  /** Command name, with or without the leading slash; case-insensitive. */
  command: string;
  /** Tokenized arguments (quote-aware — see parse.ts). */
  args: string[];
  /** Everything after the command word, untrimmed — /remember needs the full text. */
  rawText: string;
}

export type ReplyVisibility = 'ephemeral' | 'in-channel';

/**
 * What a handler wants the adapter to send back. `text` is Markdown; adapters
 * translate to their platform's message format (Slack blocks, Discord embeds).
 */
export interface CommandReply {
  text: string;
  visibility: ReplyVisibility;
}

/**
 * Post-gate context handed to command handlers — the spec's
 * `BotCommandContext`: platform identity plus the resolved channel→folder
 * mapping. Handlers never see config or raw requests, so a handler cannot
 * bypass the gate by construction.
 */
export interface BotCommandContext {
  platform: Platform;
  user: { id: string; displayName: string };
  channel: {
    id: string;
    name?: string;
    folder: string;
    digest?: DigestConfig;
  };
}

/** Platform identifiers, shared with the config's channel entries. */
export type Platform = ChannelConfig['platform'];
