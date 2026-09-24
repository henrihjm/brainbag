import type { BotConfig, ChannelConfig } from '../config/config.js';
import type {
  BotCommandContext,
  CommandReply,
  CommandRequest,
} from './types.js';

/**
 * Permission gate — every command request passes through here BEFORE any
 * vault access (spec "Permission model": the channel→folder map is the access
 * control; allowlisted users act only through mapped channels).
 *
 * Two checks, in order:
 *  1. the user is on the platform allowlist — an empty or absent allowlist
 *     denies everyone, so the bot stays quiet until the operator names people;
 *  2. the channel is mapped to a folder (channel id or name from config).
 *
 * Denials reply in plain language, never touch the store, and every decision
 * is logged to stdout as a structured one-line JSON log.
 */

export type GateDenialReason =
  'allowlist_empty' | 'not_allowlisted' | 'channel_unmapped';

export interface GateOptions {
  /**
   * Structured one-line log sink. Defaults to stdout (one JSON object per
   * line); tests inject a sink to assert on decisions without touching the
   * real console.
   */
  log?: (line: string) => void;
}

export interface GateDecision {
  platform: string;
  userId: string;
  channelId: string;
  outcome: 'allow' | 'deny';
  reason?: GateDenialReason;
  /** Store folder on allow; absent on deny (nothing was resolved). */
  folder?: string;
}

export type GateResult =
  | { allowed: true; context: BotCommandContext }
  | { allowed: false; reason: GateDenialReason; reply: CommandReply };

const DENIAL_MESSAGES: Record<GateDenialReason, string> = {
  allowlist_empty:
    'No one is on the allowlist for this bot yet — ask the operator to add Slack user IDs or Discord role IDs to the config.',
  not_allowlisted:
    "You're not on the allowlist for this bot. Ask the operator to add you in the bot config (allowlist section).",
  channel_unmapped:
    "This channel isn't mapped to a vault folder — ask the operator to add it in config (channels section).",
};

function defaultLog(line: string): void {
  process.stdout.write(`${line}\n`);
}

export class Gate {
  private readonly log: (line: string) => void;

  constructor(
    private readonly config: BotConfig,
    options: GateOptions = {},
  ) {
    this.log = options.log ?? defaultLog;
  }

  /**
   * Allowlist + channel-map check. Returns the resolved context on success;
   * on denial, a plain-language reply. Every decision is logged exactly once.
   */
  check(request: CommandRequest): GateResult {
    const allowlistDecision = this.checkAllowlist(request);
    if (allowlistDecision !== null) {
      this.emit(request, allowlistDecision);
      return {
        allowed: false,
        reason: allowlistDecision,
        reply: {
          text: DENIAL_MESSAGES[allowlistDecision],
          visibility: 'ephemeral',
        },
      };
    }
    const channelEntry = findChannelEntry(this.config, request);
    if (channelEntry === null) {
      this.emit(request, 'channel_unmapped');
      return {
        allowed: false,
        reason: 'channel_unmapped',
        reply: {
          text: DENIAL_MESSAGES.channel_unmapped,
          visibility: 'ephemeral',
        },
      };
    }
    this.emit(request, 'allow', channelEntry.folder);
    return {
      allowed: true,
      context: {
        platform: request.platform,
        user: { id: request.userId, displayName: request.displayName },
        channel: {
          id: channelEntry.id,
          name: request.channelName,
          folder: channelEntry.folder,
          digest: channelEntry.digest,
        },
      },
    };
  }

  /**
   * Returns the denial reason when the allowlist rejects the request, null
   * when it passes. Slack allowlists user IDs; Discord allowlists role IDs
   * (config `discord_role_ids`), so the adapter resolves the member's roles
   * into the request — user IDs are never matched against the role list.
   */
  private checkAllowlist(request: CommandRequest): GateDenialReason | null {
    const allowlist = this.config.allowlist;
    const ids =
      request.platform === 'slack'
        ? (allowlist?.slack_user_ids ?? [])
        : (allowlist?.discord_role_ids ?? []);
    if (ids.length === 0) return 'allowlist_empty';
    const candidates =
      request.platform === 'slack' ? [request.userId] : (request.roleIds ?? []);
    const allowed = candidates.some((candidate) => ids.includes(candidate));
    return allowed ? null : 'not_allowlisted';
  }

  private emit(
    request: CommandRequest,
    outcome: GateDenialReason | 'allow',
    folder?: string,
  ): void {
    const entry: GateDecision = {
      platform: request.platform,
      userId: request.userId,
      channelId: request.channelId,
      outcome: outcome === 'allow' ? 'allow' : 'deny',
      ...(outcome === 'allow' ? { folder } : { reason: outcome }),
    };
    this.log(JSON.stringify(entry));
  }
}

/**
 * Channel→folder lookup. Matches the config entry's `id` against the
 * platform channel id first, then the channel name (case-insensitive) —
 * operators may write either into config. Entries for the other platform are
 * never matched, even on id-string coincidence.
 */
function findChannelEntry(
  config: BotConfig,
  request: CommandRequest,
): ChannelConfig | null {
  const channels = config.channels ?? [];
  const samePlatform = channels.filter(
    (entry) => entry.platform === request.platform,
  );
  const byId = samePlatform.find((entry) => entry.id === request.channelId);
  if (byId !== undefined) return byId;
  const name = request.channelName?.trim().toLowerCase();
  if (name === undefined || name === '') return null;
  return samePlatform.find((entry) => entry.id.toLowerCase() === name) ?? null;
}
