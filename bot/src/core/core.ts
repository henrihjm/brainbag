import { DEFAULT_RECALL_TOP_N, type BotConfig } from '../config/config.js';
import { NoteNotFoundError, type NoteStore } from '../store/noteStore.js';
import type { SearchIndex } from '../search/searchIndex.js';
import { VaultError, type Note } from '../types/vault.js';
import { permalinkFor, type Attribution } from '../store/frontmatter.js';
import { inFolder, normalizeFolder } from './folder.js';
import { buildDigest, DEFAULT_DIGEST_WINDOW_DAYS } from './digest.js';
import { extractHashtags, titleFromText } from './remember.js';
import { Gate } from './gate.js';
import type {
  BotCommandContext,
  CommandReply,
  CommandRequest,
} from './types.js';

/**
 * Platform-agnostic command core — the shared brain both adapters serve.
 * `handle` is the entry point: gate first (allowlist, channel→folder map),
 * then dispatch on the command word. Handlers go through the same store and
 * search service layers the HTTP routes use — in-process calls, never
 * self-HTTP to the loopback server.
 */

export interface CommandCoreOptions {
  config: BotConfig;
  store: NoteStore;
  search: SearchIndex;
  /**
   * Structured one-line log sink; defaults to stdout. Gate decisions and
   * executed commands land here (recall queries included — the spec's
   * permission table logs queries locally).
   */
  log?: (line: string) => void;
  /** Clock for attribution timestamps and digest windows; tests fix it. */
  now?: () => Date;
}

const USAGE_HELP = [
  "I didn't catch that command. I understand:",
  "- `/remember <text>` — capture a note into this channel's folder",
  "- `/recall <query>` — keyword search of this channel's folder",
  '- `/digest [preview]` — show the digest schedule, or preview the post',
].join('\n');

const REMEMBER_USAGE =
  'Usage: `/remember <text>` — everything after the command becomes the note.';

const RECALL_USAGE =
  "Usage: `/recall <query>` — keyword search of this channel's folder.";

const DIGEST_USAGE =
  "Usage: `/digest` — show this channel's digest schedule; `/digest preview` — render the next digest without posting.";

/** Max slugs tried before refusing (title collisions: slug, slug-2, … slug-99). */
const MAX_SLUG_ATTEMPTS = 99;

export class CommandCore {
  private readonly gate: Gate;
  private readonly log: (line: string) => void;
  private readonly now: () => Date;

  constructor(private readonly options: CommandCoreOptions) {
    this.gate = new Gate(options.config, { log: options.log });
    this.log =
      options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
    this.now = options.now ?? (() => new Date());
  }

  /** Gate, dispatch, reply — the adapters' one and only entry point. */
  async handle(request: CommandRequest): Promise<CommandReply> {
    const decision = this.gate.check(request);
    if (!decision.allowed) return decision.reply;
    const name = normalizeCommandName(request.command);
    try {
      switch (name) {
        case 'remember':
          return await this.remember(decision.context, request.rawText);
        case 'recall':
          return await this.recall(decision.context, request.args);
        case 'digest':
          return await this.digest(decision.context, request.args);
        default:
          return { text: USAGE_HELP, visibility: 'ephemeral' };
      }
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      this.logLine({
        event: 'command_failed',
        command: name,
        platform: decision.context.platform,
        userId: decision.context.user.id,
        channelId: decision.context.channel.id,
        folder: decision.context.channel.folder,
        detail,
      });
      return {
        text: `Something went wrong on my side. Detail: ${detail}`,
        visibility: 'ephemeral',
      };
    }
  }

  private async remember(
    ctx: BotCommandContext,
    rawText: string,
  ): Promise<CommandReply> {
    const text = rawText.trim();
    if (text === '') {
      return { text: REMEMBER_USAGE, visibility: 'ephemeral' };
    }
    const title = titleFromText(text);
    const tags = extractHashtags(text);
    const attribution: Attribution = {
      platform: ctx.platform === 'discord' ? 'Discord' : 'Slack',
      displayName: ctx.user.displayName,
      channel: ctx.channel.name ?? ctx.channel.id,
      capturedAtUtc: this.now()
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z'),
    };
    let note: Note;
    try {
      // Path resolution probes the store too, so a traversal-rejected folder
      // must fail here with the honest-failure reply, not the generic one.
      const relativePath = await this.uniqueNotePath(
        ctx.channel.folder,
        permalinkFor(title),
      );
      note = await this.options.store.write(
        relativePath,
        { tags, body: text },
        { title, attribution },
      );
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      this.logLine({
        event: 'command_failed',
        command: 'remember',
        platform: ctx.platform,
        userId: ctx.user.id,
        channelId: ctx.channel.id,
        folder: ctx.channel.folder,
        detail,
      });
      return {
        text: `Couldn't save that note — nothing was written. The store said: ${detail}`,
        visibility: 'ephemeral',
      };
    }
    // Make the note searchable before the confirmation reply — an immediate
    // /recall must not race the file watcher.
    try {
      await this.options.search.reindex(note.path);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      this.logLine({
        event: 'index_failed',
        path: note.path,
        detail,
      });
      return {
        text: `Captured **${title}** to \`${note.path}\`, but search indexing failed — the note may not surface in /recall until restart. Detail: ${detail}`,
        visibility: 'in-channel',
      };
    }
    this.logLine({
      event: 'command',
      command: 'remember',
      platform: ctx.platform,
      userId: ctx.user.id,
      channelId: ctx.channel.id,
      folder: ctx.channel.folder,
      path: note.path,
    });
    return {
      text: `Captured **${title}** to \`${note.path}\` (permalink: ${permalinkFor(title)}).`,
      visibility: 'in-channel',
    };
  }

  private async recall(
    ctx: BotCommandContext,
    args: string[],
  ): Promise<CommandReply> {
    const query = args.join(' ').trim();
    if (query === '') {
      return { text: RECALL_USAGE, visibility: 'ephemeral' };
    }
    const crossChannel = this.options.config.cross_channel_recall === true;
    const topN = this.options.config.recall?.top_n ?? DEFAULT_RECALL_TOP_N;
    const filter =
      crossChannel || ctx.channel.folder === ''
        ? undefined
        : (notePath: string) => inFolder(notePath, ctx.channel.folder);
    // Fetch one extra hit so "more omitted" is exact rather than guessed.
    const hits = await this.options.search.search(query, {
      filter,
      limit: topN + 1,
    });
    const truncated = hits.length > topN;
    const shown = hits.slice(0, topN);
    this.logLine({
      event: 'command',
      command: 'recall',
      platform: ctx.platform,
      userId: ctx.user.id,
      channelId: ctx.channel.id,
      folder: ctx.channel.folder,
      query,
      hits: shown.length,
    });
    const scope = crossChannel
      ? 'the whole vault'
      : `this channel's folder (${ctx.channel.folder})`;
    if (shown.length === 0) {
      return {
        text: `No matches for "${query}" in ${scope}.`,
        visibility: 'ephemeral',
      };
    }
    const lines = shown.map((hit, index) => {
      const snippet =
        hit.snippet === undefined || hit.snippet === ''
          ? ''
          : `\n   ${hit.snippet}`;
      return `${index + 1}. **${hit.title}** — \`${hit.path}\` (score ${hit.score.toFixed(2)})${snippet}`;
    });
    const suffix = truncated
      ? '\n_More matches omitted — narrow the query._'
      : '';
    return {
      text: `Top hits for "${query}" in ${scope}:\n${lines.join('\n')}${suffix}`,
      visibility: 'ephemeral',
    };
  }

  private async digest(
    ctx: BotCommandContext,
    args: string[],
  ): Promise<CommandReply> {
    const sub = (args[0] ?? '').toLowerCase();
    if (sub === '') {
      return {
        text: describeSchedule(
          ctx.channel.digest,
          ctx.channel.name ?? ctx.channel.id,
        ),
        visibility: 'ephemeral',
      };
    }
    if (sub === 'preview') {
      const result = await buildDigest(this.options.store, {
        folder: ctx.channel.folder,
        windowDays: DEFAULT_DIGEST_WINDOW_DAYS,
        now: this.now(),
      });
      this.logLine({
        event: 'command',
        command: 'digest_preview',
        platform: ctx.platform,
        userId: ctx.user.id,
        channelId: ctx.channel.id,
        folder: ctx.channel.folder,
        included: result.included.length,
      });
      return { text: result.markdown, visibility: 'ephemeral' };
    }
    return { text: DIGEST_USAGE, visibility: 'ephemeral' };
  }

  /**
   * Collision-safe note path: slug.md, then slug-2.md, … — a repeated
   * /remember title never clobbers an earlier note. Uniqueness checks ride
   * the store's read (traversal-safe) rather than raw fs.
   */
  private async uniqueNotePath(folder: string, slug: string): Promise<string> {
    const normalized = normalizeFolder(folder);
    const prefix = normalized === '' ? '' : `${normalized}/`;
    let candidate = `${prefix}${slug}.md`;
    for (let attempt = 2; ; attempt++) {
      if (!(await this.noteExists(candidate))) return candidate;
      if (attempt > MAX_SLUG_ATTEMPTS) {
        throw new VaultError(
          'io',
          `Too many notes titled "${slug}" in ${folder} — rename or delete an older one to free the path.`,
        );
      }
      candidate = `${prefix}${slug}-${attempt}.md`;
    }
  }

  private async noteExists(relativePath: string): Promise<boolean> {
    try {
      await this.options.store.read(relativePath);
      return true;
    } catch (cause) {
      if (cause instanceof NoteNotFoundError) return false;
      throw cause;
    }
  }

  private logLine(fields: Record<string, unknown>): void {
    this.log(JSON.stringify(fields));
  }
}

function normalizeCommandName(command: string): string {
  return command.replace(/^\//, '').trim().toLowerCase();
}

function describeSchedule(
  digest: BotCommandContext['channel']['digest'],
  channelLabel: string,
): string {
  if (digest === undefined) {
    return `No digest scheduled for ${channelLabel} — the operator can add one under this channel's entry in config.`;
  }
  const time = `${String(digest.hour).padStart(2, '0')}:00`;
  const cadence =
    digest.cadence === 'weekly' ? `weekly on ${digest.day}` : 'daily';
  return `Digest schedule for ${channelLabel}: ${cadence} at ${time} (operator's local time).`;
}
