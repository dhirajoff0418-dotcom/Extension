const SETTINGS_KEY = 'settings';

export const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-4o-mini';
export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

export const DEFAULT_SETTINGS = {
  aiSource: 'auto', // auto | builtin | openrouter | own-key
  style: 'Indian',
  emailType: 'general',
  tone: 'polite',
  openRouterModel: DEFAULT_OPENROUTER_MODEL,
  openRouterKey: '',
  openRouterUserId: '',
  ownKey: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKey: '',
  },
};

export function normalizeSettings(stored) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const own = s.ownKey && typeof s.ownKey === 'object' ? s.ownKey : {};
  return {
    aiSource: ['auto', 'builtin', 'openrouter', 'own-key'].includes(s.aiSource) ? s.aiSource : 'auto',
    style: ['Indian', 'British', 'American'].includes(s.style) ? s.style : 'Indian',
    emailType: ['leave', 'followup', 'apology', 'complaint', 'reschedule', 'thankyou', 'reply', 'general'].includes(s.emailType) ? s.emailType : 'general',
    tone: ['polite', 'firm', 'friendly'].includes(s.tone) ? s.tone : 'polite',
    openRouterModel: typeof s.openRouterModel === 'string' && s.openRouterModel.trim() ? s.openRouterModel.trim() : DEFAULT_OPENROUTER_MODEL,
    openRouterKey: typeof s.openRouterKey === 'string' ? s.openRouterKey : '',
    openRouterUserId: typeof s.openRouterUserId === 'string' ? s.openRouterUserId : '',
    ownKey: {
      baseUrl: typeof own.baseUrl === 'string' ? own.baseUrl : DEFAULT_SETTINGS.ownKey.baseUrl,
      model: typeof own.model === 'string' ? own.model : DEFAULT_SETTINGS.ownKey.model,
      apiKey: typeof own.apiKey === 'string' ? own.apiKey : '',
    },
  };
}

export async function loadSettings() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return normalizeSettings(null);
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(stored[SETTINGS_KEY]);
}

export async function saveSettings(patch) {
  const current = await loadSettings();
  const next = normalizeSettings({ ...current, ...patch, ownKey: { ...current.ownKey, ...(patch?.ownKey || {}) } });
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  }
  return next;
}

export async function clearOpenRouterKey() {
  return saveSettings({ openRouterKey: '', openRouterUserId: '' });
}

export async function savePkceSession(session) {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ pkceSession: session });
  }
}

export async function loadPkceSession() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
  const stored = await chrome.storage.local.get('pkceSession');
  return stored.pkceSession || null;
}

export async function clearPkceSession() {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.remove('pkceSession');
  }
}
