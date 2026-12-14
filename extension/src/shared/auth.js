/**
 * OpenRouter OAuth PKCE helpers.
 * Verified against current OpenRouter docs:
 * - Authorize: https://openrouter.ai/auth?callback_url=&code_challenge=&code_challenge_method=S256
 * - Exchange:  POST https://openrouter.ai/api/v1/auth/keys { code, code_verifier, code_challenge_method: "S256" }
 */

export const OPENROUTER_AUTH_URL = 'https://openrouter.ai/auth';
export const OPENROUTER_EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Pure base64url encoding (no padding) for arbitrary bytes. */
export function bytesToBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64[(triple >> 18) & 63] + B64[(triple >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(triple >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[triple & 63];
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_');
}

export function createCodeVerifier(randomBytes) {
  const bytes = randomBytes || globalThis.crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64Url(bytes);
}

export async function sha256Base64Url(input, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error('Web Crypto is not available.');
  const data = new TextEncoder().encode(input);
  const digest = await subtle.digest('SHA-256', data);
  return bytesToBase64Url(new Uint8Array(digest));
}

export async function createPkcePair(randomBytes) {
  const verifier = createCodeVerifier(randomBytes);
  const challenge = await sha256Base64Url(verifier);
  const stateBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return { verifier, challenge, state: bytesToBase64Url(stateBytes) };
}

export function buildOpenRouterAuthUrl({ callbackUrl, codeChallenge, state, keyLabel = 'ClearText' }) {
  const url = new URL(OPENROUTER_AUTH_URL);
  url.searchParams.set('callback_url', callbackUrl);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (state) url.searchParams.set('state', state);
  if (keyLabel) url.searchParams.set('key_label', keyLabel);
  return url.toString();
}

export function parseAuthRedirect(redirectUrl) {
  if (!redirectUrl) return { ok: false, code: 'cancelled', message: 'Sign-in was cancelled.' };
  let parsed;
  try { parsed = new URL(redirectUrl); } catch { return { ok: false, code: 'bad-redirect', message: 'Sign-in did not return a valid response. Please try again.' }; }
  const error = parsed.searchParams.get('error');
  if (error) return { ok: false, code: 'denied', message: 'Sign-in was cancelled or denied.' };
  const code = parsed.searchParams.get('code');
  const state = parsed.searchParams.get('state');
  if (!code) return { ok: false, code: 'no-code', message: 'Sign-in did not return a code. Please try again.' };
  return { ok: true, code, state };
}

export function buildExchangeRequest({ code, verifier }) {
  return {
    url: OPENROUTER_EXCHANGE_URL,
    options: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
    },
  };
}

export function parseExchangeResponse(payload) {
  const key = payload && typeof payload.key === 'string' ? payload.key.trim() : '';
  if (!key) return { ok: false, message: 'OpenRouter did not return a key. Please sign in again.' };
  return { ok: true, key, userId: typeof payload.user_id === 'string' ? payload.user_id : '' };
}
