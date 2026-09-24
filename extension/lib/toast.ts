/**
 * Result toast — injected into the invoked tab next to the extractor, so it is
 * bound by the same constraint: fully self-contained (no imports, no module
 * references), serialized into the page via `chrome.scripting.executeScript`.
 * A capture fails loudly on the page it was invoked from; nothing is stored
 * silently.
 */

export type ToastTone = 'ok' | 'error';

export function showToastInPage(message: string, tone: ToastTone): void {
  const id = 'brainbag-capture-toast';
  document.getElementById(id)?.remove();

  const toast = document.createElement('div');
  toast.id = id;
  toast.setAttribute('role', 'status');
  toast.style.cssText = [
    'position:fixed',
    'bottom:24px',
    'right:24px',
    'z-index:2147483647',
    'max-width:380px',
    'padding:10px 14px',
    'border-radius:10px',
    'font:13px/1.45 system-ui, sans-serif',
    'color:#fff',
    'box-shadow:0 4px 16px rgba(0,0,0,0.25)',
    tone === 'ok' ? 'background:#1e7d43' : 'background:#b3372c',
  ].join(';');
  toast.textContent = message;
  document.documentElement.appendChild(toast);

  setTimeout(() => toast.remove(), 5000);
}
