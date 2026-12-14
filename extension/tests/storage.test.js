import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeSettings, DEFAULT_OPENROUTER_MODEL } from '../src/shared/storage.js';

test('defaults are sane for a fresh install', () => {
  const s = normalizeSettings(null);
  assert.equal(s.aiSource, 'auto');
  assert.equal(s.style, 'Indian');
  assert.equal(s.openRouterModel, DEFAULT_OPENROUTER_MODEL);
  assert.equal(s.openRouterKey, '');
  assert.equal(s.ownKey.apiKey, '');
});

test('unknown values fall back to safe defaults', () => {
  const s = normalizeSettings({ aiSource: 'nonsense', style: 'Martian', openRouterModel: '  ', ownKey: 'bad' });
  assert.equal(s.aiSource, 'auto');
  assert.equal(s.style, 'Indian');
  assert.equal(s.openRouterModel, DEFAULT_OPENROUTER_MODEL);
});

test('saved values are kept', () => {
  const s = normalizeSettings({
    aiSource: 'own-key', style: 'British', openRouterModel: 'openai/gpt-4o-mini',
    ownKey: { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'sk-x' },
  });
  assert.equal(s.aiSource, 'own-key');
  assert.equal(s.style, 'British');
  assert.equal(s.ownKey.apiKey, 'sk-x');
});
