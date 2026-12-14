/**
 * Email types × tones → prompts, plus safe parsing of the structured reply.
 * Pure functions, unit-tested. The AI is always asked to reply with JSON:
 * { body, changes, subjects[], warning } and we fall back to plain text.
 */
import { cleanOutput, ENGLISH_STYLES } from './prompts.js';

export const EMAIL_TYPES = [
  { id: 'leave', label: 'Leave request' },
  { id: 'followup', label: 'Follow-up' },
  { id: 'apology', label: 'Apology' },
  { id: 'complaint', label: 'Complaint' },
  { id: 'reschedule', label: 'Reschedule meeting' },
  { id: 'thankyou', label: 'Thank you' },
  { id: 'reply', label: 'Reply' },
  { id: 'general', label: 'General' },
];

export const EMAIL_TONES = [
  { id: 'polite', label: 'Polite' },
  { id: 'firm', label: 'Firm but polite' },
  { id: 'friendly', label: 'Friendly' },
];

export const EMAIL_TYPE_IDS = EMAIL_TYPES.map((t) => t.id);
export const EMAIL_TONE_IDS = EMAIL_TONES.map((t) => t.id);
export const DEFAULT_EMAIL_TYPE = 'general';
export const DEFAULT_TONE = 'polite';
export const MAX_SUBJECT_LENGTH = 70;
export const MAX_CONTEXT_CHARS = 2000;

const TYPE_GUIDANCE = {
  leave: 'This is a leave request. Keep any dates, number of days and reasons exactly as written. If no dates are mentioned, do not invent any.',
  followup: 'This is a follow-up message. Politely check on the earlier conversation without sounding impatient.',
  apology: 'This is an apology. Acknowledge the problem briefly, take responsibility, and keep it sincere without over-explaining.',
  complaint: 'This is a complaint. State the problem clearly and say what resolution is being requested, only if the draft asks for one.',
  reschedule: 'This proposes moving a meeting. Keep the original and proposed times exactly as written; do not invent new times.',
  thankyou: 'This is a thank-you message. Keep it warm, specific to what the draft thanks them for, and concise.',
  reply: 'This replies to the previous message shown as context. Answer the points actually raised there. Do not quote the previous message back.',
  general: 'This is a general email. Keep it clear, complete and easy to act on.',
};

const TONE_GUIDANCE = {
  polite: 'Tone: courteous and professional.',
  firm: 'Tone: firm but polite. Be direct about what is needed while staying respectful.',
  friendly: 'Tone: warm and friendly, still professional.',
};

const QUICK_REPLY_INTENT = {
  accept: 'Accept the proposal/agreement from the previous message.',
  decline: 'Decline the proposal/agreement from the previous message, politely and briefly.',
  'more-time': 'Ask for more time before responding properly, and say when a full reply will follow only if the draft gives a date.',
};

export function normalizeEmailType(id) {
  return EMAIL_TYPE_IDS.includes(id) ? id : DEFAULT_EMAIL_TYPE;
}

export function normalizeTone(id) {
  return EMAIL_TONE_IDS.includes(id) ? id : DEFAULT_TONE;
}

export function normalizeStyle(style) {
  return ENGLISH_STYLES.includes(style) ? style : 'Indian';
}

function clipContext(context) {
  return typeof context === 'string' ? context.slice(0, MAX_CONTEXT_CHARS) : '';
}

/**
 * Build system/user prompts for an email rewrite.
 * `text` is ONLY the new draft text (never signature/quoted history).
 * `context` is the quoted previous message, for reply understanding only.
 */
export function buildEmailPrompt({ emailType, tone, style, text, context = '', quickReply = null } = {}) {
  const type = normalizeEmailType(emailType);
  const toneId = normalizeTone(tone);
  const englishStyle = normalizeStyle(style);
  const intent = quickReply ? QUICK_REPLY_INTENT[quickReply] : null;

  const system = [
    'You rewrite the user\'s email draft into clear, professional English.',
    'The draft may be Hinglish (Hindi in Roman script mixed with English); understand it and write English.',
    `Use ${englishStyle} English spelling and wording.`,
    TYPE_GUIDANCE[type],
    TONE_GUIDANCE[toneId],
    intent ? `Intent of this reply: ${intent}` : '',
    'Keep all names, numbers, dates, amounts, links and email addresses EXACTLY as written.',
    'Do not invent facts, deadlines, attachments or commitments. Keep the user\'s meaning.',
    'If something important seems missing (for example a leave request with no dates, or the draft mentions an attachment), add one short warning.',
    'Reply with ONLY a JSON object, no markdown, in exactly this shape:',
    '{"body":"the rewritten email body only","changes":"one short sentence on what you changed","subjects":["subject one","subject two","subject three"],"warning":"one short warning or null"}',
    'Subject suggestions: exactly 3, each under 70 characters, no ALL CAPS, no emoji.',
    'The body must contain only the email body — no preface, no quotes around it, no markdown.',
  ].filter(Boolean).join(' ');

  const parts = [`Draft to rewrite:\n${text || ''}`];
  if (intent && !text?.trim()) parts.push(`Write the reply from the intent above, using the previous message as context.`);
  const ctx = clipContext(context);
  if (ctx.trim()) parts.push(`Previous message (context only — do NOT rewrite or repeat it):\n${ctx}`);

  return { system, user: parts.join('\n\n'), emailType: type, tone: toneId };
}

export function cleanSubject(raw) {
  let s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  s = s.replace(/^["“”']|["“”']$/g, '').trim();
  if (s.length > MAX_SUBJECT_LENGTH) s = s.slice(0, MAX_SUBJECT_LENGTH).trim();
  return s;
}

function cleanSubjects(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const s = cleanSubject(item);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length === 3) break;
  }
  return out;
}

function cleanWarning(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const firstSentence = raw.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/)[0];
  return firstSentence.length > 220 ? `${firstSentence.slice(0, 217)}…` : firstSentence;
}

function cleanChanges(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.replace(/\s+/g, ' ').trim();
  return s.length > 240 ? `${s.slice(0, 237)}…` : s;
}

/**
 * Parse a model reply into { body, changes, subjects, warning }.
 * Falls back to treating the whole reply as the body when JSON parsing fails.
 */
export function parseStructuredEmailOutput(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return { body: '', changes: '', subjects: [], warning: null };

  let jsonText = text;
  if (jsonText.startsWith('```')) {
    jsonText = jsonText.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim();
  }

  try {
    const parsed = JSON.parse(jsonText);
    if (parsed && typeof parsed === 'object' && typeof parsed.body === 'string' && parsed.body.trim()) {
      return {
        body: parsed.body.trim(),
        changes: cleanChanges(parsed.changes),
        subjects: cleanSubjects(parsed.subjects),
        warning: cleanWarning(parsed.warning),
      };
    }
  } catch { /* fall through to plain-text handling */ }

  // The model may wrap JSON in surrounding prose; try the outermost object.
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1));
      if (parsed && typeof parsed === 'object' && typeof parsed.body === 'string' && parsed.body.trim()) {
        return {
          body: parsed.body.trim(),
          changes: cleanChanges(parsed.changes),
          subjects: cleanSubjects(parsed.subjects),
          warning: cleanWarning(parsed.warning),
        };
      }
    } catch { /* fall through */ }
  }

  return { body: cleanOutput(text), changes: '', subjects: [], warning: null };
}
