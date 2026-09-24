/**
 * Settings the capture flow needs, held in `chrome.storage.local` (the
 * `storage` permission). Defaults match the server's documented defaults
 * (spec D6): loopback, port 7741; the token starts empty so a missing token
 * is surfaced as a loud 401-style failure, never a silent no-op.
 */
import { DEFAULT_API_BASE_URL } from './manifest-locks';

export interface ExtensionSettings {
  apiBaseUrl: string;
  /** Bearer token; contents of `~/.brainbag/local-api-token`. */
  token: string;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  apiBaseUrl: DEFAULT_API_BASE_URL,
  token: '',
};

const STORAGE_KEY = 'settings';

/**
 * Thin seam over `browser.storage.local` so tests can stub the storage area
 * without a browser. Matches the subset of the WXT storage API we use.
 */
export interface SettingsStorage {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

function defaultStorage(): SettingsStorage {
  return {
    get: async (keys) => browser.storage.local.get(keys),
    set: async (items) => {
      await browser.storage.local.set(items);
    },
  };
}

export async function loadSettings(
  storage: SettingsStorage = defaultStorage(),
): Promise<ExtensionSettings> {
  const stored = await storage.get([STORAGE_KEY]);
  const raw = stored[STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
  return {
    apiBaseUrl:
      typeof raw?.apiBaseUrl === 'string' && raw.apiBaseUrl
        ? raw.apiBaseUrl
        : DEFAULT_SETTINGS.apiBaseUrl,
    token: typeof raw?.token === 'string' ? raw.token : DEFAULT_SETTINGS.token,
  };
}

export async function saveSettings(
  patch: Partial<ExtensionSettings>,
  storage: SettingsStorage = defaultStorage(),
): Promise<ExtensionSettings> {
  const current = await loadSettings(storage);
  const next: ExtensionSettings = { ...current, ...patch };
  await storage.set({ [STORAGE_KEY]: next });
  return next;
}
