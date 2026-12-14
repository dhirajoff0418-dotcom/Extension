/**
 * Draft text handling for compose bodies.
 * Separates the NEW text the user wrote from signature and quoted history.
 * The line-based splitting here is pure and unit-tested; DOM helpers sit
 * below and are exercised against the fake compose page.
 */
import { matchesAny } from './sites.js';

function findOutlookHeaderBlock(lines) {
  for (let i = 0; i < lines.length - 1; i += 1) {
    if (/^From:\s/.test(lines[i]) && /^(Sent|Date):\s/.test(lines[i + 1])) return i;
  }
  return -1;
}

/**
 * Split plain draft text into { newText, signatureText, quoteText }.
 * Quote markers win over signature markers (history sits below everything).
 */
export function splitEmailText(text) {
  const value = typeof text === 'string' ? text : '';
  const lines = value.split('\n');

  let quoteLine = -1;
  // Line-scoped quote markers first.
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (
      /^On\s+.{0,100}\s+wrote:$/.test(line) ||
      /^-{3,}\s*Forwarded message\s*-{3,}$/i.test(line) ||
      /^-----Original Message-----$/i.test(line)
    ) { quoteLine = i; break; }
  }
  if (quoteLine < 0) {
    const outlook = findOutlookHeaderBlock(lines);
    if (outlook >= 0) quoteLine = outlook;
  }

  const bodyEnd = quoteLine >= 0 ? quoteLine : lines.length;
  let signatureLine = -1;
  for (let i = 0; i < bodyEnd; i += 1) {
    const line = lines[i];
    if (/^--\s*$/.test(line) && i > 0) { signatureLine = i; break; }
    if (/^Sent from my (iPhone|iPad|Galaxy|Android|Mail)/i.test(line.trim())) { signatureLine = i; break; }
    if (/^Get (Outlook|Mail) for (iOS|Android)/i.test(line.trim())) { signatureLine = i; break; }
  }

  const signatureStart = signatureLine >= 0 ? signatureLine : bodyEnd;
  return {
    newText: lines.slice(0, signatureStart).join('\n').trim(),
    signatureText: lines.slice(signatureStart, bodyEnd).join('\n').trim(),
    quoteText: quoteLine >= 0 ? lines.slice(quoteLine).join('\n').trim() : '',
  };
}

function isExcluded(el, site) {
  return matchesAny(el, site.signatureSelectors) || matchesAny(el, site.quoteSelectors);
}

function collectTextNodes(root, site) {
  const nodes = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      let cur = node.parentElement;
      while (cur && cur !== root) {
        if (isExcluded(cur, site)) return NodeFilter.FILTER_REJECT;
        cur = cur.parentElement;
      }
      return node.textContent ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  let node = walker.nextNode();
  while (node) { nodes.push(node); node = walker.nextNode(); }
  return nodes;
}

function elementTextWithout(root, site, selectors) {
  const clone = root.cloneNode(true);
  for (const sel of selectors) {
    clone.querySelectorAll(sel).forEach((el) => el.remove());
  }
  return (clone.innerText || clone.textContent || '').replace(/\u00a0/g, ' ');
}

/**
 * Read a compose body: new draft text (signature/quote blocks excluded,
 * then line markers applied) plus the quoted text as reply context.
 */
export function getDraftFromBody(bodyEl, site) {
  if (!bodyEl || !site) return { newText: '', signatureText: '', quoteText: '' };
  const quoteTextParts = [];
  for (const sel of site.quoteSelectors) {
    bodyEl.querySelectorAll(sel).forEach((el) => {
      const t = (el.innerText || el.textContent || '').trim();
      if (t) quoteTextParts.push(t);
    });
  }
  const withoutBlocks = elementTextWithout(bodyEl, site, [...site.signatureSelectors, ...site.quoteSelectors]);
  const split = splitEmailText(withoutBlocks);
  return {
    newText: split.newText,
    signatureText: [split.signatureText, ...[]].filter(Boolean).join('\n').trim(),
    quoteText: [quoteTextParts.join('\n\n'), split.quoteText].filter(Boolean).join('\n\n').trim(),
  };
}

/**
 * Length, in raw text-node characters, of the new-text region — used to
 * select exactly that region for replacement without touching the rest.
 */
export function getNewTextRangeLength(bodyEl, site) {
  if (!bodyEl || !site) return 0;
  const joined = collectTextNodes(bodyEl, site).map((n) => n.textContent).join('');
  return splitEmailText(joined).newText.length;
}

export function isExcludedContext(node, site) {
  let cur = node?.nodeType === 1 ? node : node?.parentElement;
  while (cur) {
    if (matchesAny(cur, [...site.signatureSelectors, ...site.quoteSelectors])) return true;
    cur = cur.parentElement;
  }
  return false;
}

/** Current selection inside the body, unless it lies in excluded blocks. */
export function getSelectionInBody(bodyEl, site) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!bodyEl.contains(range.commonAncestorContainer)) return null;
  if (isExcludedContext(range.commonAncestorContainer, site)) return null;
  const text = selection.toString();
  if (!text.trim()) return null;
  return { text, range: range.cloneRange() };
}

export function findSubjectInput(bodyEl, site) {
  let scope = bodyEl;
  for (let depth = 0; depth < 10 && scope; depth += 1) {
    for (const sel of site.subjectSelectors) {
      try {
        const found = scope.querySelector(sel);
        if (found) return found;
      } catch { /* keep climbing */ }
    }
    scope = scope.parentElement;
  }
  return null;
}

export function detectReply({ bodyEl, site, quoteText, subjectValue }) {
  if (quoteText && quoteText.trim()) return true;
  if (bodyEl && site.quoteSelectors.some((sel) => bodyEl.querySelector(sel))) return true;
  if (typeof subjectValue === 'string' && /^(re|aw|betreff|回复|回复：)\s*:/i.test(subjectValue.trim())) return true;
  return false;
}

function setValueNative(input, value) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(input, value); else input.value = value;
}

export function setSubject(input, value) {
  if (!input) return false;
  input.focus();
  setValueNative(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

function fireEditorEvents(el) {
  el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'insertText', data: null }));
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: null }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function insertTextViaCommand(text) {
  // execCommand('insertText') is how Gmail/Outlook editors register edits
  // (and keep Ctrl+Z working). Returns false when the editor refuses it.
  try { return document.execCommand('insertText', false, text); } catch { return false; }
}

function insertHtmlViaCommand(html) {
  try { return document.execCommand('insertHTML', false, html); } catch { return false; }
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Insert replacement text preserving paragraph breaks. Returns success. */
export function insertFormattedText(newText) {
  const paragraphs = String(newText).replace(/\r\n/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (!paragraphs.length) paragraphs.push('');
  let ok = true;
  paragraphs.forEach((para, index) => {
    if (index > 0) {
      const broke = insertHtmlViaCommand('<br><br>') || insertTextViaCommand('\n\n');
      if (!broke) ok = false;
    }
    const lines = para.split('\n');
    lines.forEach((line, lineIndex) => {
      if (lineIndex > 0 && !insertTextViaCommand('\n')) ok = false;
      if (line && !insertTextViaCommand(line)) ok = false;
    });
  });
  return ok;
}

function selectRange(range) {
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Replace an existing range (e.g. the user's selection) with new text. */
export function replaceRangeText(bodyEl, range, newText) {
  if (!bodyEl || !range) return false;
  bodyEl.focus();
  selectRange(range.cloneRange());
  const done = insertFormattedText(newText);
  if (done) fireEditorEvents(bodyEl);
  return done;
}

/**
 * Replace only the NEW text region of the body: from the first included
 * text node up to the character offset where signature/quote content begins.
 * Signature and quoted blocks after that region are left untouched.
 */
export function replaceNewText(bodyEl, site, newText, newTextLength) {
  if (!bodyEl || !site) return false;
  const nodes = collectTextNodes(bodyEl, site);
  bodyEl.focus();

  let range;
  if (!nodes.length) {
    range = document.createRange();
    range.setStart(bodyEl, 0);
    range.collapse(true);
  } else {
    let remaining = Math.max(0, newTextLength);
    let endNode = nodes[nodes.length - 1];
    let endOffset = endNode.textContent.length;
    for (const node of nodes) {
      if (remaining <= node.textContent.length) { endNode = node; endOffset = remaining; break; }
      remaining -= node.textContent.length;
    }
    range = document.createRange();
    range.setStart(nodes[0], 0);
    range.setEnd(endNode, endOffset);
  }
  selectRange(range);
  const done = insertFormattedText(newText);
  if (done) fireEditorEvents(bodyEl);
  return done;
}
