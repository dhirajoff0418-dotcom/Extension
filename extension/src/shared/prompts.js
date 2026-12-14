export const MAX_CHARS = 4000;

export const ACTIONS = [
  { id: 'grammar', label: 'Fix grammar' },
  { id: 'professional', label: 'Make professional' },
  { id: 'friendly', label: 'Make friendly' },
  { id: 'shorten', label: 'Shorten' },
  { id: 'hinglish', label: 'Hinglish → English' },
];

const INSTRUCTIONS = {
  grammar: 'Fix spelling, grammar and punctuation. Keep the wording and meaning as close to the original as possible.',
  professional: 'Rewrite it clearly, politely and professionally. Keep the meaning.',
  friendly: 'Rewrite it warmly and naturally, like a helpful colleague. Keep the meaning.',
  shorten: 'Make it shorter and clearer. Keep the important meaning.',
  hinglish: 'Convert this Hinglish (Hindi written in English letters, mixed with English) into clear, natural English. Preserve the meaning and names.',
};

export const ENGLISH_STYLES = ['Indian', 'British', 'American'];

export function getAction(id) {
  return ACTIONS.find((a) => a.id === id) || ACTIONS[0];
}

export function normalizeStyle(style) {
  return ENGLISH_STYLES.includes(style) ? style : 'Indian';
}

export function validateText(text) {
  const value = typeof text === 'string' ? text : '';
  if (!value.trim()) return { ok: false, code: 'no-selection', message: 'Select some text first.' };
  if (value.length > MAX_CHARS) {
    return { ok: false, code: 'too-long', message: `That selection is too long. Keep it under ${MAX_CHARS} characters, or select part of it.` };
  }
  return { ok: true, text: value };
}

export function buildPrompt(actionId, text, settings = {}) {
  const action = getAction(actionId);
  const style = normalizeStyle(settings.style);
  const styleLine = action.id === 'hinglish' ? '' : ` Use ${style} English spelling and wording.`;
  const system = [
    'You rewrite the user\'s text.',
    INSTRUCTIONS[action.id] + styleLine,
    'Output ONLY the rewritten text. No explanations, no quotes around it, no markdown.',
  ].join(' ');
  return { system, user: text, action };
}

export function buildChatMessages(actionId, text, settings = {}) {
  const { system, user } = buildPrompt(actionId, text, settings);
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** Strip accidental code fences / surrounding quotes from a model reply. */
export function cleanOutput(raw) {
  let text = typeof raw === 'string' ? raw.trim() : '';
  if (text.startsWith('```')) {
    text = text.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim();
  }
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      text = text.slice(1, -1).trim();
    }
  }
  return text;
}
