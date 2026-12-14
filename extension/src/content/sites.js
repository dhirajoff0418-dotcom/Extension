/**
 * Per-site selectors for webmail compose boxes. This is the ONE place to fix
 * selectors when Gmail/Outlook change their DOM.
 * Values are best-effort matches against the known compose structures:
 * - Gmail: body is a contenteditable div (role="textbox", aria-label
 *   "Message Body"); subject is input[name="subjectbox"]; signature lives in
 *   .gmail_signature and quoted history in .gmail_quote.
 * - Outlook on the web: body is a contenteditable role="textbox"; subject is
 *   an input with a "subject" aria-label; replies carry a separator area
 *   before the quoted original message.
 */
export const SITES = {
  gmail: {
    id: 'gmail',
    hosts: ['mail.google.com'],
    bodySelectors: [
      'div[role="textbox"][aria-label="Message Body"]',
      'div[aria-label="Message Body"][contenteditable="true"]',
      'div.editable[contenteditable="true"]',
      '[contenteditable="true"][role="textbox"]',
    ],
    subjectSelectors: [
      'input[name="subjectbox"]',
      'input[placeholder*="Subject" i]',
    ],
    signatureSelectors: ['.gmail_signature'],
    quoteSelectors: ['.gmail_quote'],
  },
  outlook: {
    id: 'outlook',
    hosts: ['outlook.live.com', 'outlook.office.com', 'outlook.office365.com'],
    bodySelectors: [
      'div[role="textbox"][aria-label*="essage body" i]',
      'div[role="textbox"][contenteditable="true"]',
      'div[contenteditable="true"][aria-label*="essage" i]',
    ],
    subjectSelectors: [
      'input[aria-label*="subject" i]',
      'input[name="subject"]',
      'input[placeholder*="subject" i]',
    ],
    signatureSelectors: [
      '[data-testid="signature"]',
      '.signature',
      '#Signature',
    ],
    quoteSelectors: [
      '#divRplyFwdMsg',
      '[data-testid="reply-message"]',
      '[data-testid="forward-message"]',
    ],
  },
};

export const MAIL_HOSTS = Object.values(SITES).flatMap((s) => s.hosts);

export function siteForHost(hostname) {
  const host = (hostname || '').toLowerCase();
  return Object.values(SITES).find((s) => s.hosts.includes(host)) || null;
}

export function matchesAny(el, selectors) {
  if (!el || !selectors?.length) return false;
  return selectors.some((sel) => {
    try { return el.matches(sel); } catch { return false; }
  });
}

/**
 * Fallback for local testing only: the bundled fake compose page imitates the
 * Gmail structure on a non-mail host. Real Gmail/Outlook are matched by host.
 */
export function looksLikeFakeCompose(doc) {
  return Boolean(
    doc.querySelector('input[name="subjectbox"]') &&
    doc.querySelector('div[role="textbox"][aria-label="Message Body"]')
  );
}

export function resolveSite(doc) {
  return siteForHost(doc.location?.hostname) || (looksLikeFakeCompose(doc) ? SITES.gmail : null);
}
