import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  callChatCompletions, callOpenRouter, normalizeBaseUrl, originPatternForUrl,
  parseChatResponse, parseResponsesResponse, resolveRemoteProvider, rewriteWithBuiltIn,
  friendlyHttpMessage,
} from '../src/shared/ai.js';

function fakeResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test('normalizeBaseUrl trims endpoint and slashes', () => {
  assert.equal(normalizeBaseUrl('https://api.openai.com/v1/chat/completions/'), 'https://api.openai.com/v1');
  assert.equal(normalizeBaseUrl(' https://example.com/v1/// '), 'https://example.com/v1');
});

test('originPatternForUrl builds a host pattern', () => {
  assert.equal(originPatternForUrl('https://api.openai.com/v1'), 'https://api.openai.com/*');
});

test('provider resolution prefers sign-in, then own key', () => {
  assert.equal(resolveRemoteProvider({ aiSource: 'auto', openRouterKey: 'k', ownKey: { apiKey: 'x', baseUrl: 'https://a/v1', model: 'm' } }), 'openrouter');
  assert.equal(resolveRemoteProvider({ aiSource: 'auto', ownKey: { apiKey: 'x', baseUrl: 'https://a/v1', model: 'm' } }), 'own-key');
  assert.equal(resolveRemoteProvider({ aiSource: 'builtin', openRouterKey: 'k' }), null);
  assert.equal(resolveRemoteProvider({ aiSource: 'auto' }), null);
});

test('chat response parsing returns clean text', () => {
  assert.equal(parseChatResponse({ choices: [{ message: { content: 'Fixed text.' } }] }), 'Fixed text.');
  assert.equal(parseChatResponse({}), '');
});

test('responses parsing handles output_text and output arrays', () => {
  assert.equal(parseResponsesResponse({ output_text: 'Hello.' }), 'Hello.');
  assert.equal(parseResponsesResponse({ output: [{ content: [{ type: 'output_text', text: 'Hello.' }] }] }), 'Hello.');
});

test('own-key call sends bearer key to chat completions', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => { seen = { url, init }; return fakeResponse(200, { choices: [{ message: { content: 'This is fixed.' } }] }); };
  const result = await callChatCompletions({ baseUrl: 'https://api.example.com/v1/', apiKey: 'sk-test', model: 'm1', action: 'grammar', text: 'this is test', fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'This is fixed.');
  assert.equal(seen.url, 'https://api.example.com/v1/chat/completions');
  assert.equal(seen.init.headers.Authorization, 'Bearer sk-test');
  assert.equal(JSON.parse(seen.init.body).model, 'm1');
});

test('openrouter call uses the responses endpoint', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => { seen = { url, init }; return fakeResponse(200, { output_text: 'Fixed.' }); };
  const result = await callOpenRouter({ apiKey: 'sk-or-test', model: 'openai/gpt-4o-mini', action: 'grammar', text: 'this is test', fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(seen.url, 'https://openrouter.ai/api/v1/responses');
  assert.equal(seen.init.headers.Authorization, 'Bearer sk-or-test');
});

test('http errors map to friendly messages', async () => {
  const fetchImpl = async () => fakeResponse(429, {});
  const result = await callOpenRouter({ apiKey: 'k', action: 'grammar', text: 'hi', fetchImpl });
  assert.equal(result.ok, false);
  assert.match(friendlyHttpMessage(429), /busy/);
  assert.match(friendlyHttpMessage(401), /sign-in/i);
  assert.match(friendlyHttpMessage(402), /credits/);
});

test('built-in rewriter mapping is used when available', async () => {
  const scope = {
    Rewriter: {
      availability: async () => 'available',
      create: async (options) => {
        assert.equal(options.tone, 'more-formal');
        return { rewrite: async (text) => `Formal: ${text}`, destroy() {} };
      },
    },
  };
  const result = await rewriteWithBuiltIn({ action: 'professional', text: 'hey there', scope });
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'builtin');
  assert.equal(result.text, 'Formal: hey there');
});

test('built-in unavailable falls back cleanly with a code', async () => {
  const result = await rewriteWithBuiltIn({ action: 'grammar', text: 'hi', scope: {} });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'builtin-unavailable');
});
