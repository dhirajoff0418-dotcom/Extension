import { rewriteRemote, rewriteEmailRemote, friendlyError, isAllowedOwnKeyUrl, normalizeBaseUrl, resolveRemoteProvider } from '../shared/ai.js';
import { validateText } from '../shared/prompts.js';
import {
  loadSettings,
  saveSettings,
  clearOpenRouterKey,
  savePkceSession,
  loadPkceSession,
  clearPkceSession,
  OPENROUTER_BASE_URL,
} from '../shared/storage.js';
import {
  createPkcePair,
  buildOpenRouterAuthUrl,
  parseAuthRedirect,
  buildExchangeRequest,
  parseExchangeResponse,
} from '../shared/auth.js';

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

function isExtensionSender(sender) {
  return sender?.id === chrome.runtime.id && (sender.url || '').startsWith(chrome.runtime.getURL(''));
}

async function publicStatus() {
  const settings = await loadSettings();
  return {
    ok: true,
    aiSource: settings.aiSource,
    style: settings.style,
    openRouterModel: settings.openRouterModel,
    signedIn: Boolean(settings.openRouterKey),
    hasOwnKey: Boolean(settings.ownKey.apiKey && settings.ownKey.baseUrl && settings.ownKey.model),
    ownKey: {
      baseUrl: settings.ownKey.baseUrl,
      model: settings.ownKey.model,
      hasKey: Boolean(settings.ownKey.apiKey),
    },
    emailType: settings.emailType,
    tone: settings.tone,
  };
}

async function handleRewrite(message) {
  const settings = await loadSettings();
  const check = validateText(message.text);
  if (!check.ok) return { ok: false, error: { code: check.code, message: check.message } };

  const provider = resolveRemoteProvider(settings);
  if (!provider) {
    return { ok: false, error: { code: 'sign-in-required', message: friendlyError({ code: 'sign-in-required' }) } };
  }

  const result = await rewriteRemote({ settings, action: message.action, text: check.text });
  if (!result.ok) return { ok: false, error: { ...result.error, message: friendlyError(result.error) } };
  return { ok: true, text: result.text, provider: result.provider };
}

async function handleSignIn() {
  const pair = await createPkcePair();
  await savePkceSession({ verifier: pair.verifier, state: pair.state });
  const callbackUrl = chrome.identity.getRedirectURL();
  const authUrl = buildOpenRouterAuthUrl({ callbackUrl, codeChallenge: pair.challenge, state: pair.state, keyLabel: 'ClearText' });

  let redirectUrl;
  try {
    redirectUrl = await chrome.identity.launchWebAuthFlow({ url: authUrl, interactive: true });
  } catch {
    await clearPkceSession();
    return { ok: false, error: { code: 'cancelled', message: 'Sign-in was cancelled.' } };
  }
  if (!redirectUrl) {
    await clearPkceSession();
    return { ok: false, error: { code: 'cancelled', message: 'Sign-in was cancelled.' } };
  }

  const parsed = parseAuthRedirect(redirectUrl);
  const session = await loadPkceSession();
  await clearPkceSession();
  if (!parsed.ok) return { ok: false, error: { code: parsed.code, message: parsed.message } };
  if (!session?.verifier || (parsed.state && session.state && parsed.state !== session.state)) {
    return { ok: false, error: { code: 'bad-state', message: 'Sign-in could not be verified. Please try again.' } };
  }

  const { url, options } = buildExchangeRequest({ code: parsed.code, verifier: session.verifier });
  let exchangeResponse;
  try {
    exchangeResponse = await fetch(url, options);
  } catch {
    return { ok: false, error: { code: 'network', message: 'Could not reach OpenRouter to finish sign-in.' } };
  }
  const payload = await exchangeResponse.json().catch(() => null);
  if (!exchangeResponse.ok) {
    return { ok: false, error: { code: 'exchange-failed', message: 'OpenRouter could not finish sign-in. Please try again.' } };
  }
  const exchanged = parseExchangeResponse(payload);
  if (!exchanged.ok) return { ok: false, error: { code: 'exchange-failed', message: exchanged.message } };

  await saveSettings({
    openRouterKey: exchanged.key,
    openRouterUserId: exchanged.userId,
    aiSource: 'openrouter',
  });
  return { ok: true, ...(await publicStatus()) };
}

async function handleTest(message) {
  const settings = await loadSettings();
  const draft = message.draft && typeof message.draft === 'object' ? message.draft : null;
  const effective = draft ? { ...settings, ownKey: { ...settings.ownKey, ...draft } } : settings;

  const result = await rewriteRemote({ settings: effective, action: 'grammar', text: 'This is a testt sentence.' });
  if (!result.ok) return { ok: false, error: { ...result.error, message: friendlyError(result.error) } };
  return { ok: true, provider: result.provider, text: result.text };
}

async function handleSaveOwnKey(message, sender) {
  if (!isExtensionSender(sender)) return { ok: false, error: { code: 'forbidden', message: 'Settings can only be saved from the ClearText settings page.' } };
  const own = message.ownKey || {};
  const baseUrl = normalizeBaseUrl(own.baseUrl || '');
  if (!isAllowedOwnKeyUrl(baseUrl)) {
    return { ok: false, error: { code: 'bad-url', message: 'Use an https:// base URL for your AI service (plain http only works on this computer). Example: https://api.openai.com/v1' } };
  }
  if (!own.model?.trim()) return { ok: false, error: { code: 'bad-model', message: 'Add the model name your service gave you.' } };
  await saveSettings({ aiSource: 'own-key', ownKey: { baseUrl, model: own.model.trim(), apiKey: (own.apiKey || '').trim() } });
  return { ok: true, ...(await publicStatus()) };
}

async function handleRewriteEmail(message) {
  const settings = await loadSettings();
  const text = typeof message.text === 'string' ? message.text : '';
  const hasText = text.trim().length > 0;
  if (!hasText && !message.quickReply) {
    return { ok: false, error: { code: 'no-selection', message: 'Write a few lines in your draft first, or pick a quick reply.' } };
  }
  if (text.length > 4000) {
    return { ok: false, error: { code: 'too-long', message: 'That draft is too long. Keep it under 4,000 characters, or select part of it.' } };
  }
  const result = await rewriteEmailRemote({
    settings,
    input: {
      emailType: message.emailType,
      tone: message.tone,
      style: message.style || settings.style,
      text,
      context: typeof message.context === 'string' ? message.context.slice(0, 2000) : '',
      quickReply: message.quickReply || null,
    },
  });
  if (!result.ok) return { ok: false, error: { ...result.error, message: friendlyError(result.error) } };
  return {
    ok: true,
    body: result.body,
    changes: result.changes,
    subjects: result.subjects,
    warning: result.warning,
    provider: result.provider,
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case 'GET_STATUS':
        return publicStatus();
      case 'REWRITE':
        return handleRewrite(message);
      case 'REWRITE_EMAIL':
        return handleRewriteEmail(message);
      case 'SIGN_IN':
        return handleSignIn();
      case 'SIGN_OUT':
        await clearOpenRouterKey();
        return { ok: true, ...(await publicStatus()) };
      case 'SAVE_OWN_KEY':
        return handleSaveOwnKey(message, sender);
      case 'CLEAR_OWN_KEY':
        if (!isExtensionSender(sender)) return { ok: false, error: { code: 'forbidden', message: 'Open ClearText settings to do that.' } };
        await saveSettings({ ownKey: { apiKey: '' } });
        return { ok: true, ...(await publicStatus()) };
      case 'TEST_CONNECTION':
        return handleTest(message);
      case 'SAVE_SETTINGS':
        if (!isExtensionSender(sender)) return { ok: false, error: { code: 'forbidden', message: 'Open ClearText settings to do that.' } };
        if (message.settings?.aiSource) await saveSettings({ aiSource: message.settings.aiSource });
        if (message.settings?.style) await saveSettings({ style: message.settings.style });
        if (message.settings?.emailType) await saveSettings({ emailType: message.settings.emailType });
        if (message.settings?.tone) await saveSettings({ tone: message.settings.tone });
        if (message.settings?.openRouterModel) await saveSettings({ openRouterModel: message.settings.openRouterModel });
        return { ok: true, ...(await publicStatus()) };
      case 'OPEN_OPTIONS':
        chrome.runtime.openOptionsPage();
        return { ok: true };
      default:
        return { ok: false, error: { code: 'unknown', message: 'Unknown request.' } };
    }
  })().then(sendResponse).catch(() => {
    sendResponse({ ok: false, error: { code: 'error', message: 'Something went wrong. Please try again.' } });
  });
  return true;
});

// Keep referenced so tree-shaken constants do not drift from the used base URL.
export const __openRouterBase = OPENROUTER_BASE_URL;
