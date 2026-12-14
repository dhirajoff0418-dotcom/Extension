import { buildChatMessages, buildPrompt, cleanOutput, validateText } from './prompts.js';
import { buildEmailPrompt, parseStructuredEmailOutput } from './email-prompts.js';
import { OPENROUTER_BASE_URL, DEFAULT_OPENROUTER_MODEL } from './storage.js';

export function normalizeBaseUrl(baseUrl) {
  let value = (typeof baseUrl === 'string' ? baseUrl : '').trim();
  value = value.replace(/\/+$/, '').replace(/\/chat\/completions$/, '').replace(/\/+$/, '');
  return value;
}

export function isAllowedOwnKeyUrl(baseUrl) {
  try {
    const url = new URL(normalizeBaseUrl(baseUrl));
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  } catch { return false; }
}

export function originPatternForUrl(baseUrl) {
  try {
    const url = new URL(typeof baseUrl === 'string' && baseUrl.startsWith('http') ? baseUrl : `https://${baseUrl}`);
    return `${url.origin}/*`;
  } catch { return null; }
}

export function friendlyHttpMessage(status) {
  if (status === 401) return 'Your sign-in has expired or the key is wrong. Open ClearText settings to sign in again.';
  if (status === 402) return 'You are out of AI credits. Add credits, or try another setup in ClearText settings.';
  if (status === 403) return 'The AI service refused this request. Check your key and settings.';
  if (status === 404) return 'That AI model was not found. Check the model name in ClearText settings.';
  if (status === 429) return 'The AI service is busy right now. Wait a moment and try again.';
  if (status >= 500) return 'The AI service had a problem. Please try again.';
  return 'Something went wrong talking to the AI service. Please try again.';
}

export function friendlyError(error) {
  if (!error) return 'Something went wrong. Please try again.';
  const code = error.code || '';
  if (code === 'sign-in-required') return 'Sign in first. Open ClearText settings, then sign in or add your own key.';
  if (code === 'permission-needed') return 'ClearText needs permission to talk to the AI service. Open settings and try again.';
  if (code === 'too-long' || code === 'no-selection') return error.message || 'Select some shorter text.';
  if (code === 'network') return 'Could not reach the AI service. Check your connection and try again.';
  if (code === 'cancelled') return 'Sign-in was cancelled.';
  if (code === 'builtin-unavailable') return 'Built-in AI is not available in this browser yet. Sign in or add your own key in settings.';
  if (error.status) return friendlyHttpMessage(error.status);
  return error.message || 'Something went wrong. Please try again.';
}

export function fail(code, message, extra = {}) {
  return { ok: false, error: { code, message, ...extra } };
}

/** Decide which remote provider the service worker should use. */
export function resolveRemoteProvider(settings = {}) {
  const source = settings.aiSource || 'auto';
  const hasOpenRouter = Boolean(settings.openRouterKey);
  const own = settings.ownKey || {};
  const hasOwn = Boolean(own.apiKey && own.baseUrl && own.model);

  if (source === 'openrouter') return hasOpenRouter ? 'openrouter' : null;
  if (source === 'own-key') return hasOwn ? 'own-key' : null;
  if (source === 'builtin') return null; // handled window-side / no remote fallback
  // auto: prefer OpenRouter sign-in, then own key
  if (hasOpenRouter) return 'openrouter';
  if (hasOwn) return 'own-key';
  return null;
}

export function buildChatBody({ action, text, style, model }) {
  return {
    model,
    temperature: 0.3,
    messages: buildChatMessages(action, text, { style }),
  };
}

export function parseChatResponse(payload) {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') return '';
  return cleanOutput(content);
}

export function buildResponsesBody({ action, text, style, model }) {
  const { system, user } = buildPrompt(action, text, { style });
  return { model, instructions: system, input: user };
}

export function parseResponsesResponse(payload) {
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) return cleanOutput(payload.output_text);
  const parts = [];
  for (const item of payload?.output || []) {
    for (const part of item?.content || []) {
      if (typeof part?.text === 'string') parts.push(part.text);
    }
  }
  if (parts.length) return cleanOutput(parts.join(''));
  const chatText = parseChatResponse(payload);
  return chatText;
}

async function readJson(response) {
  try { return await response.json(); } catch { return null; }
}

export async function callChatCompletions({ baseUrl, apiKey, model, action, text, style, fetchImpl = fetch }) {
  const base = normalizeBaseUrl(baseUrl);
  if (!base || !apiKey || !model) return fail('sign-in-required', 'Add your key, base URL and model in ClearText settings first.');
  let response;
  try {
    response = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(buildChatBody({ action, text, style, model })),
    });
  } catch { return fail('network', 'Could not reach the AI service.'); }
  const payload = await readJson(response);
  if (!response.ok) return fail('http', friendlyHttpMessage(response.status), { status: response.status });
  const result = parseChatResponse(payload);
  if (!result) return fail('empty-response', 'The AI service sent an empty answer. Please try again.');
  return { ok: true, text: result, provider: 'own-key' };
}

export async function callOpenRouter({ apiKey, model, action, text, style, fetchImpl = fetch }) {
  if (!apiKey) return fail('sign-in-required', 'Sign in first. Open ClearText settings to sign in with OpenRouter.');
  let response;
  try {
    response = await fetchImpl(`${OPENROUTER_BASE_URL}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'X-Title': 'ClearText',
      },
      body: JSON.stringify(buildResponsesBody({ action, text, style, model: model || DEFAULT_OPENROUTER_MODEL })),
    });
  } catch { return fail('network', 'Could not reach OpenRouter.'); }
  const payload = await readJson(response);
  if (!response.ok) return fail('http', friendlyHttpMessage(response.status), { status: response.status });
  const result = parseResponsesResponse(payload);
  if (!result) return fail('empty-response', 'OpenRouter sent an empty answer. Please try again.');
  return { ok: true, text: result, provider: 'openrouter' };
}

export async function rewriteRemote({ settings, action, text, fetchImpl = fetch }) {
  const check = validateText(text);
  if (!check.ok) return fail(check.code, check.message);
  const provider = resolveRemoteProvider(settings);
  if (!provider) return fail('sign-in-required', 'Sign in first. Open ClearText settings to sign in or add your own key.');

  if (provider === 'openrouter') {
    return callOpenRouter({ apiKey: settings.openRouterKey, model: settings.openRouterModel, action, text: check.text, style: settings.style, fetchImpl });
  }
  return callChatCompletions({
    baseUrl: settings.ownKey.baseUrl,
    apiKey: settings.ownKey.apiKey,
    model: settings.ownKey.model,
    action, text: check.text, style: settings.style, fetchImpl,
  });
}

/* ------------------------------------------------------------------ */
/* Email rewrite: structured output { body, changes, subjects, warning } */
/* ------------------------------------------------------------------ */

function structuredResult(rawText, provider) {
  const parsed = parseStructuredEmailOutput(rawText);
  if (!parsed.body) return fail('empty-response', 'The AI sent an empty answer. Please try again.');
  return { ok: true, ...parsed, provider };
}

export async function callOpenRouterStructured({ apiKey, model, system, user, fetchImpl = fetch }) {
  if (!apiKey) return fail('sign-in-required', 'Sign in first. Open ClearText settings to sign in with OpenRouter.');
  let response;
  try {
    response = await fetchImpl(`${OPENROUTER_BASE_URL}/responses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'X-Title': 'ClearText Mail' },
      body: JSON.stringify({ model: model || DEFAULT_OPENROUTER_MODEL, instructions: system, input: user }),
    });
  } catch { return fail('network', 'Could not reach OpenRouter.'); }
  const payload = await readJson(response);
  if (!response.ok) return fail('http', friendlyHttpMessage(response.status), { status: response.status });
  return structuredResult(parseResponsesResponse(payload), 'openrouter');
}

export async function callChatStructured({ baseUrl, apiKey, model, system, user, fetchImpl = fetch }) {
  const base = normalizeBaseUrl(baseUrl);
  if (!base || !apiKey || !model) return fail('sign-in-required', 'Add your key, base URL and model in ClearText settings first.');
  let response;
  try {
    response = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, temperature: 0.3, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
  } catch { return fail('network', 'Could not reach the AI service.'); }
  const payload = await readJson(response);
  if (!response.ok) return fail('http', friendlyHttpMessage(response.status), { status: response.status });
  return structuredResult(parseChatResponse(payload), 'own-key');
}

/**
 * Remote email rewrite. `input.text` is only the new draft text;
 * `input.context` (previous message) is sent for understanding only.
 */
export async function rewriteEmailRemote({ settings, input, fetchImpl = fetch }) {
  const { system, user } = buildEmailPrompt(input);
  const provider = resolveRemoteProvider(settings);
  if (!provider) return fail('sign-in-required', 'Sign in first. Open ClearText settings to sign in or add your own key.');
  if (provider === 'openrouter') {
    return callOpenRouterStructured({ apiKey: settings.openRouterKey, model: settings.openRouterModel, system, user, fetchImpl });
  }
  return callChatStructured({
    baseUrl: settings.ownKey.baseUrl, apiKey: settings.ownKey.apiKey, model: settings.ownKey.model, system, user, fetchImpl,
  });
}

/** Built-in (window-side) email rewrite with the same structured output. */
export async function rewriteEmailWithBuiltIn({ input, scope = globalThis }) {
  const detected = detectBuiltIn(scope);
  if (!detected.available) return fail('builtin-unavailable', 'Built-in AI is not available in this browser yet.');
  const { system, user } = buildEmailPrompt(input);
  try {
    if (detected.hasLanguageModel) {
      await assertAvailable(scope.LanguageModel, scope);
      const session = await scope.LanguageModel.create();
      try {
        const out = await session.prompt(`${system}\n\n${user}`);
        const result = structuredResult(out, 'builtin');
        if (!result.ok) throw new Error('empty');
        return result;
      } finally { session?.destroy?.(); }
    }
    if (detected.hasRewriter) {
      await assertAvailable(scope.Rewriter, scope);
      const rewriter = await scope.Rewriter.create({ tone: 'more-formal', format: 'plain-text', length: 'as-is', sharedContext: system });
      try {
        const out = await rewriter.rewrite(input.text || user);
        const result = structuredResult(out, 'builtin');
        if (!result.ok) throw new Error('empty');
        return result;
      } finally { rewriter?.destroy?.(); }
    }
    return fail('builtin-unavailable', 'Built-in AI is not available in this browser yet.');
  } catch (error) {
    if (error?.code === 'builtin-unavailable') return fail('builtin-unavailable', 'Built-in AI is not available on this device yet.');
    return fail('builtin-failed', 'Built-in AI could not do this. Please try again.');
  }
}

/* ------------------------------------------------------------------ */
/* Chrome built-in AI (window contexts only; unavailable in workers)  */
/* ------------------------------------------------------------------ */

export function detectBuiltIn(scope = globalThis) {
  const hasRewriter = typeof scope?.Rewriter?.create === 'function';
  const hasLanguageModel = typeof scope?.LanguageModel?.create === 'function';
  const hasProofreader = typeof scope?.Proofreader?.create === 'function';
  return { available: hasRewriter || hasLanguageModel || hasProofreader, hasRewriter, hasLanguageModel, hasProofreader };
}

const REWRITER_OPTIONS = {
  grammar: { tone: 'as-is', format: 'plain-text', length: 'as-is' },
  professional: { tone: 'more-formal', format: 'plain-text', length: 'as-is' },
  friendly: { tone: 'more-casual', format: 'plain-text', length: 'as-is' },
  shorten: { tone: 'as-is', format: 'plain-text', length: 'shorter' },
  hinglish: { tone: 'as-is', format: 'plain-text', length: 'as-is' },
};

async function assertAvailable(api, scope) {
  if (typeof api?.availability !== 'function') return;
  const availability = await api.availability();
  if (availability === 'unavailable') {
    const err = new Error('Built-in AI is unavailable.');
    err.code = 'builtin-unavailable';
    throw err;
  }
}

export async function rewriteWithBuiltIn({ action, text, style, scope = globalThis }) {
  const check = validateText(text);
  if (!check.ok) return fail(check.code, check.message);
  const detected = detectBuiltIn(scope);
  if (!detected.available) return fail('builtin-unavailable', 'Built-in AI is not available in this browser yet.');

  try {
    // Hinglish conversion needs instruction following: prefer the Prompt API.
    if (action === 'hinglish' && detected.hasLanguageModel) {
      await assertAvailable(scope.LanguageModel, scope);
      const session = await scope.LanguageModel.create();
      try {
        const { system, user } = buildPrompt(action, check.text, { style });
        const out = await session.prompt(`${system}\n\nText:\n${user}`);
        const cleaned = cleanOutput(out);
        if (!cleaned) throw new Error('Empty built-in result.');
        return { ok: true, text: cleaned, provider: 'builtin' };
      } finally { session?.destroy?.(); }
    }

    if (detected.hasRewriter) {
      await assertAvailable(scope.Rewriter, scope);
      const options = { ...(REWRITER_OPTIONS[action] || REWRITER_OPTIONS.grammar) };
      if (action === 'hinglish') options.sharedContext = 'Convert Hinglish (Hindi in English letters mixed with English) into clear natural English. Output only the converted text.';
      const rewriter = await scope.Rewriter.create(options);
      try {
        const context = action === 'grammar' ? `Use ${style || 'Indian'} English. Fix grammar only.` : undefined;
        const out = context ? await rewriter.rewrite(check.text, { context }) : await rewriter.rewrite(check.text);
        const cleaned = cleanOutput(out);
        if (!cleaned) throw new Error('Empty built-in result.');
        return { ok: true, text: cleaned, provider: 'builtin' };
      } finally { rewriter?.destroy?.(); }
    }

    if (detected.hasLanguageModel) {
      await assertAvailable(scope.LanguageModel, scope);
      const session = await scope.LanguageModel.create();
      try {
        const { system, user } = buildPrompt(action, check.text, { style });
        const out = await session.prompt(`${system}\n\nText:\n${user}`);
        const cleaned = cleanOutput(out);
        if (!cleaned) throw new Error('Empty built-in result.');
        return { ok: true, text: cleaned, provider: 'builtin' };
      } finally { session?.destroy?.(); }
    }

    return fail('builtin-unavailable', 'Built-in AI is not available in this browser yet.');
  } catch (error) {
    if (error?.code === 'builtin-unavailable') return fail('builtin-unavailable', 'Built-in AI is not available on this device yet.');
    return fail('builtin-failed', 'Built-in AI could not do this. Please try again.');
  }
}
