import * as vscode from 'vscode';

import {
  CAPTURE_PROMPT,
  OPEN_NOTE_PROMPT,
  buildCaptureAnnouncement,
  buildCaptureUnavailableDigest,
  buildOpenDigest,
  buildOpenMissDigest,
  buildOpenNoHitDigest,
  buildUsageDigest,
  describeStoreError,
  findReadableNotePath,
  parseRecallRequest,
  recentRecall,
  searchRecall,
  type RecallDeps,
  type RecallDigest,
} from './recall';
import { getSharedMcpClient } from './store/shared';
import { StorePaths } from './store/storePaths';

export const PARTICIPANT_ID = 'brainbag.recall';
export const CAPTURE_COMMAND_ID = 'brainbag.captureSelection';

/** Reads the raw `brainbag.storePath` setting (manifest default applies). */
function storePathSetting(): string {
  return vscode.workspace.getConfiguration('brainbag').get<string>('storePath', '');
}

/** Production deps: the per-window shared client + the configured store path. */
export function defaultRecallDeps(): RecallDeps {
  return {
    client: () => getSharedMcpClient(),
    storePaths: () => new StorePaths({ settingValue: storePathSetting() }),
  };
}

/**
 * The recall handler + followup provider, sharing one closure of state: the
 * latest search digest feeds "open note". Building them together keeps that
 * state per-participant and unit-testable without a live chat host.
 */
export function createRecallHandler(deps: RecallDeps): {
  handler: vscode.ChatRequestHandler;
  followupProvider: vscode.ChatFollowupProvider;
} {
  let lastDigest: RecallDigest | undefined;

  const handler: vscode.ChatRequestHandler = async (request, _context, response) => {
    try {
      const parsed = parseRecallRequest(request.prompt, request.command);
      switch (parsed.kind) {
        case 'usage':
          streamDigest(response, buildUsageDigest());
          return {};
        case 'recent':
          streamDigest(response, await recentRecall(deps));
          return {};
        case 'search': {
          const digest = await searchRecall(deps, parsed.query);
          lastDigest = digest;
          streamDigest(response, digest);
          return {};
        }
        case 'open':
          return openTopHit(response);
        case 'capture':
          return startCapture(response);
      }
    } catch (err) {
      // Typed store errors become one calm inline chat error — the handler
      // resolves normally (no throw, no stack trace) and the copy carries
      // the wiring hint.
      return { errorDetails: { message: describeStoreError(err) } };
    }
    return {};
  };

  const followupProvider: vscode.ChatFollowupProvider = {
    provideFollowups(): vscode.ChatFollowup[] {
      return [
        { prompt: OPEN_NOTE_PROMPT, label: 'Open the top note' },
        { prompt: CAPTURE_PROMPT, label: 'Capture current selection' },
      ];
    },
  };

  // The capture surface lands in its own PR; until then the scaffold command
  // answers calmly, and a missing registration degrades to a note instead of
  // an error.
  async function startCapture(response: vscode.ChatResponseStream): Promise<vscode.ChatResult> {
    streamDigest(response, buildCaptureAnnouncement());
    try {
      await vscode.commands.executeCommand(CAPTURE_COMMAND_ID);
    } catch {
      streamDigest(response, buildCaptureUnavailableDigest());
    }
    return {};
  }

  async function openTopHit(response: vscode.ChatResponseStream): Promise<vscode.ChatResult> {
    const hit = lastDigest?.hits[0];
    if (!hit) {
      streamDigest(response, buildOpenNoHitDigest());
      return {};
    }
    const notePath = await findReadableNotePath(deps, hit);
    if (!notePath) {
      streamDigest(response, buildOpenMissDigest(hit.permalink));
      return {};
    }
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(notePath)));
    streamDigest(response, buildOpenDigest(hit, notePath));
    return {};
  }

  return { handler, followupProvider };
}

/** Streams markdown chunks, then one clickable reference per resolved hit. */
function streamDigest(response: vscode.ChatResponseStream, digest: RecallDigest): void {
  for (const chunk of digest.markdown) response.markdown(chunk);
  digest.hits.forEach((_hit, index) => {
    const notePath = digest.hitPaths[index];
    if (notePath) response.reference(vscode.Uri.file(notePath));
  });
}

/**
 * Registration seam for the recall chat participant (`@brainbag`): the
 * manifest declares the id and the slash commands; this creates the
 * participant and wires the shared followup provider.
 */
export function registerParticipant(context: vscode.ExtensionContext, deps: RecallDeps = defaultRecallDeps()): void {
  const { handler, followupProvider } = createRecallHandler(deps);
  const participant = vscode.chat.createChatParticipant(PARTICIPANT_ID, handler);
  participant.followupProvider = followupProvider;
  context.subscriptions.push(participant);
}
