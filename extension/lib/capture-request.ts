/**
 * Composer — maps an in-tab extraction onto the `/v1` `CaptureRequest` contract.
 * Pure; the capture flow calls this after the extractor runs in the tab.
 */
import type { CaptureKind, CaptureRequest } from './contract';
import type { PageExtract } from './extractor';
import { summarize } from './summarizer';

/** Hostname of a URL, or '' when the URL does not parse. */
export function sourceDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * Build the capture request:
 * - selection captures quote the selection verbatim and carry no summary —
 *   summarizing a quote the user chose is noise;
 * - page captures carry the extracted main content plus its deterministic
 *   extractive summary (spec D2).
 * Tags include `web` and the source domain; the server adds more per AGENTS.md.
 */
export function buildCaptureRequest(kind: CaptureKind, extract: PageExtract): CaptureRequest {
  const request: CaptureRequest = {
    kind,
    sourceUrl: extract.url,
    sourceTitle: extract.title,
  };

  const domain = sourceDomain(extract.url);
  const tags = ['web'];
  if (domain) tags.push(domain);
  request.tags = tags;

  if (kind === 'selection') {
    request.selectionText = extract.selection;
  } else {
    request.pageText = extract.pageText;
    request.summary = summarize(extract.pageText);
    request.summaryEngine = 'extractive';
  }
  return request;
}
