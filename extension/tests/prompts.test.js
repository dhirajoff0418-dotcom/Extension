import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, buildPrompt, cleanOutput, validateText, MAX_CHARS } from '../src/shared/prompts.js';

test('the five quick actions exist', () => {
  assert.deepEqual(ACTIONS.map((a) => a.id), ['grammar', 'professional', 'friendly', 'shorten', 'hinglish']);
});

test('prompt asks for only the rewritten text', () => {
  const { system } = buildPrompt('grammar', 'he go office', { style: 'British' });
  assert.match(system, /ONLY the rewritten text/);
  assert.match(system, /British English/);
});

test('hinglish prompt asks for clear English', () => {
  const { system } = buildPrompt('hinglish', 'mujhe kal meeting me jana hai');
  assert.match(system, /Hinglish/);
  assert.match(system, /clear, natural English/);
});

test('validation rejects empty and too-long text', () => {
  assert.equal(validateText('  ').ok, false);
  assert.equal(validateText('x'.repeat(MAX_CHARS + 1)).code, 'too-long');
  assert.equal(validateText('hello').ok, true);
});

test('cleanOutput strips fences and surrounding quotes', () => {
  assert.equal(cleanOutput('```\nHello there\n```'), 'Hello there');
  assert.equal(cleanOutput('"Hello there"'), 'Hello there');
  assert.equal(cleanOutput('  plain  '), 'plain');
});
