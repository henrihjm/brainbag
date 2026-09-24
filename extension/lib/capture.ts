/**
 * Capture orchestration — the one flow behind all three entry points (context
 * menu, keyboard shortcut, toolbar). Runs in the background service worker:
 * extracts in the invoked tab, composes the request, POSTs to the local API,
 * and reports the outcome as a toast on the page. A capture that cannot be
 * saved fails loudly; nothing is stored silently.
 */
import { browser } from 'wxt/browser';
import { buildCaptureRequest } from './capture-request';
import { failureMessage } from './failure-copy';
import { createNote } from './api-client';
import { extractFromPage, type PageExtract } from './extractor';
import { loadSettings } from './settings';
import { showToastInPage } from './toast';

export type CaptureKind = 'selection' | 'page';

export type CaptureOutcome =
  | { ok: true; action: 'created' | 'existing'; permalink: string }
  | { ok: false; message: string };

/** Pages executeScript cannot enter; captures abort before extraction. */
export function isCapturableUrl(url: string | undefined): boolean {
  return typeof url === 'string' && /^https?:/i.test(url);
}

async function extractInTab(tabId: number): Promise<PageExtract | null> {
  try {
    const [injection] = await browser.scripting.executeScript({
      target: { tabId },
      func: extractFromPage,
    });
    return (injection?.result as PageExtract | undefined) ?? null;
  } catch (error) {
    console.warn('[brainbag] extraction failed:', error);
    return null;
  }
}

async function showToast(tabId: number, message: string, tone: 'ok' | 'error'): Promise<void> {
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      func: showToastInPage,
      args: [message, tone],
    });
  } catch (error) {
    // Restricted pages (chrome://, PDF viewer) refuse injection entirely —
    // there is no page surface to toast on. The failure still surfaces here.
    console.warn('[brainbag] could not show toast:', error);
  }
}

export async function captureTab(tabId: number, kind: CaptureKind): Promise<CaptureOutcome> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const target = tab?.id === tabId ? tab.url : (await browser.tabs.get(tabId)).url;
  if (!isCapturableUrl(target)) {
    return { ok: false, message: 'This page type cannot be captured.' };
  }

  const extract = await extractInTab(tabId);
  if (extract === null) {
    return { ok: false, message: 'Could not read this page — try reloading it.' };
  }
  if (kind === 'selection' && !extract.selection.trim()) {
    return { ok: false, message: 'Nothing selected — select some text and try again.' };
  }

  const settings = await loadSettings();
  const request = buildCaptureRequest(kind, extract);
  if (!settings.token) {
    const message = failureMessage({ kind: 'unauthorized' });
    await showToast(tabId, message, 'error');
    return { ok: false, message };
  }

  const result = await createNote(
    { baseUrl: settings.apiBaseUrl, token: settings.token },
    request,
  );

  if (!result.ok) {
    const message = failureMessage(result.failure);
    await showToast(tabId, message, 'error');
    return { ok: false, message };
  }

  const message =
    result.data.action === 'existing'
      ? `Already saved — no duplicate created (${result.data.permalink}).`
      : `Saved to ${result.data.permalink}.`;
  await showToast(tabId, message, 'ok');
  return { ok: true, action: result.data.action, permalink: result.data.permalink };
}
