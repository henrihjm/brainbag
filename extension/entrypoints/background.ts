/**
 * Background service worker — owns the three capture entry points (spec):
 * context menu on a selection, the `capture-selection` keyboard shortcut, and
 * the toolbar action for a full-page capture. All three funnel into the same
 * captureTab flow; there is no standing page access — every path is
 * user-invoked, which is what makes `activeTab` sufficient.
 */
import { browser } from 'wxt/browser';
import { captureTab } from '@/lib/capture';

const SELECTION_MENU_ID = 'brainbag-save-selection';

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.create({
      id: SELECTION_MENU_ID,
      title: 'Save selection to brainbag',
      contexts: ['selection'],
    });
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== SELECTION_MENU_ID || tab?.id === undefined) return;
    void captureTab(tab.id, 'selection');
  });

  // Toolbar click = full-page capture (selection context menus cover excerpts).
  browser.action.onClicked.addListener((tab) => {
    if (tab.id === undefined) return;
    void captureTab(tab.id, 'page');
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command !== 'capture-selection') return;
    const tabId = tab?.id;
    if (tabId !== undefined) {
      void captureTab(tabId, 'selection');
      return;
    }
    // Some browsers do not pass the tab to command callbacks; resolve the
    // active tab instead (activeTab is granted by the command gesture, so the
    // URL is visible without the `tabs` permission).
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(([active]) => {
        if (active?.id !== undefined) return captureTab(active.id, 'selection');
      })
      .catch((error: unknown) => {
        console.warn('[brainbag] shortcut capture failed:', error);
      });
  });
});
