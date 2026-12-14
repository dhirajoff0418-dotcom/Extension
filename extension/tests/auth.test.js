import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildExchangeRequest, buildOpenRouterAuthUrl, bytesToBase64Url, parseAuthRedirect,
  parseExchangeResponse, sha256Base64Url,
} from '../src/shared/auth.js';

test('base64url encoding has no padding and is url-safe', () => {
  assert.equal(bytesToBase64Url(new Uint8Array([251, 255, 254])), '-__-');
  assert.equal(bytesToBase64Url(new TextEncoder().encode('hello')), 'aGVsbG8');
});

test('sha256 challenge matches the known vector for "abc"', async () => {
  // SHA-256("abc") base64url, well-known test vector.
  assert.equal(await sha256Base64Url('abc'), 'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
});

test('auth url follows current OpenRouter PKCE params', () => {
  const url = new URL(buildOpenRouterAuthUrl({
    callbackUrl: 'https://abc.chromiumapp.org/',
    codeChallenge: 'challenge123',
    state: 'state42',
  }));
  assert.equal(url.origin + url.pathname, 'https://openrouter.ai/auth');
  assert.equal(url.searchParams.get('callback_url'), 'https://abc.chromiumapp.org/');
  assert.equal(url.searchParams.get('code_challenge'), 'challenge123');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), 'state42');
});

test('redirect parsing extracts code and honours errors', () => {
  assert.deepEqual(parseAuthRedirect('https://abc.chromiumapp.org/?code=xyz&state=s1'), { ok: true, code: 'xyz', state: 's1' });
  assert.equal(parseAuthRedirect('https://abc.chromiumapp.org/?error=access_denied').ok, false);
  assert.equal(parseAuthRedirect(undefined).code, 'cancelled');
});

test('exchange request shape matches the documented endpoint', () => {
  const { url, options } = buildExchangeRequest({ code: 'the-code', verifier: 'the-verifier' });
  assert.equal(url, 'https://openrouter.ai/api/v1/auth/keys');
  assert.equal(options.method, 'POST');
  assert.deepEqual(JSON.parse(options.body), { code: 'the-code', code_verifier: 'the-verifier', code_challenge_method: 'S256' });
});

test('exchange response parsing', () => {
  assert.deepEqual(parseExchangeResponse({ key: 'sk-or-v1-abc', user_id: 'user-1' }), { ok: true, key: 'sk-or-v1-abc', userId: 'user-1' });
  assert.equal(parseExchangeResponse({}).ok, false);
});
