import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Popup from './Popup.jsx';
import popupCss from './popup.css?inline';
import { rewriteWithBuiltIn, detectBuiltIn, friendlyError } from '../shared/ai.js';
import { loadSettings } from '../shared/storage.js';

const HOST_ID = 'cleartext-root';

function isPasswordLike(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = el.tagName?.toLowerCase();
  if (tag === 'input') {
    const type = (el.getAttribute('type') || '').toLowerCase();
    const auto = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (type === 'password' || type === 'hidden') return true;
    if (/password|one-time-code|otp|pin|cc-/.test(auto)) return true;
  }
  const labelled = `${el.getAttribute?.('aria-label') || ''} ${el.getAttribute?.('name') || ''} ${el.getAttribute?.('id') || ''}`.toLowerCase();
  return /(^|\s)(password|passwd|otp|pin)(\s|$)/.test(labelled) && (tag === 'input' || el.isContentEditable);
}

function editableContext(selection) {
  const anchor = selection?.anchorNode;
  const node = anchor?.nodeType === 1 ? anchor : anchor?.parentElement;
  if (!node) return { canReplace: false, element: null };
  if (node.closest?.(`#${HOST_ID}`)) return { canReplace: false, element: null, inside: true };

  const field = node.closest?.('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
  if (!field) return { canReplace: false, element: null };

  if (isPasswordLike(field)) return { canReplace: false, element: null, password: true };
  if (field.disabled || field.readOnly) return { canReplace: false, element: field, readOnly: true };

  if (field.tagName === 'INPUT' || field.tagName === 'TEXTAREA') {
    if (typeof field.selectionStart !== 'number') return { canReplace: false, element: field };
    return { canReplace: true, element: field, kind: 'field', start: field.selectionStart, end: field.selectionEnd };
  }
  if (field.isContentEditable) return { canReplace: true, element: field, kind: 'editable' };
  return { canReplace: false, element: field };
}

/** Caret position inside a field, measured with a hidden mirror element. */
function caretRect(field, position) {
  const rect = field.getBoundingClientRect();
  const fallback = { left: rect.left + 8, top: rect.top, width: 0, height: rect.height || 20 };
  try {
    const mirror = document.createElement('div');
    const cs = getComputedStyle(field);
    for (const p of ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing','paddingTop','paddingRight','paddingBottom','paddingLeft','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','boxSizing']) {
      mirror.style[p] = cs[p];
    }
    mirror.style.position = 'absolute';
    mirror.style.visibility = 'hidden';
    mirror.style.top = '0';
    mirror.style.left = '0';
    mirror.style.width = `${rect.width}px`;
    mirror.style.whiteSpace = field.tagName === 'TEXTAREA' ? 'pre-wrap' : 'pre';
    mirror.style.overflowWrap = 'break-word';
    mirror.textContent = (field.value || '').slice(0, position);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    const mr = mirror.getBoundingClientRect();
    const cr = marker.getBoundingClientRect();
    mirror.remove();
    const height = cr.height || 20;
    // Marker coords are relative to the mirror (parked at the page origin).
    // Convert to viewport coords by anchoring at the field's own origin,
    // minus the field's internal scroll.
    const rawLeft = rect.left + (cr.left - mr.left) - (field.scrollLeft || 0);
    const rawTop = rect.top + (cr.top - mr.top) - (field.scrollTop || 0);
    const left = Math.min(Math.max(rawLeft, rect.left), Math.max(rect.left, rect.right - 4));
    const top = Math.min(Math.max(rawTop, rect.top), Math.max(rect.top, rect.bottom - height));
    return { left, top, width: 0, height };
  } catch {
    return fallback;
  }
}

/**
 * Selection inside <input>/<textarea>. window.getSelection() is empty for
 * these fields, so read selectionStart/selectionEnd from the focused field.
 */
function getFieldSelection() {
  const el = document.activeElement;
  if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return null;
  if (isPasswordLike(el)) return null;
  if (typeof el.selectionStart !== 'number' || typeof el.selectionEnd !== 'number') return null;
  if (el.selectionEnd <= el.selectionStart) return null;
  const text = (el.value || '').slice(el.selectionStart, el.selectionEnd);
  if (!text.trim()) return null;
  const readOnly = Boolean(el.disabled || el.readOnly);
  const caret = caretRect(el, el.selectionStart);
  const fieldRect = el.getBoundingClientRect();
  // Anchor below the field itself, not the caret line inside it — otherwise
  // the button overlaps the box (and things like search suggestions cover it).
  const rect = { left: caret.left, top: fieldRect.bottom - caret.height, width: 0, height: caret.height };
  return {
    text,
    rect,
    ctx: readOnly
      ? { canReplace: false, element: el, readOnly: true }
      : { canReplace: true, element: el, kind: 'field', start: el.selectionStart, end: el.selectionEnd },
  };
}

function fireEvents(el) {
  el.dispatchEvent(new InputEvent('input', { bubbles: true, data: null, inputType: 'insertText' }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function replaceInField(ctx, newText) {
  const el = ctx.element;
  el.focus();
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  const current = el.value || '';
  const next = current.slice(0, ctx.start) + newText + current.slice(ctx.end);
  if (setter) setter.call(el, next); else el.value = next;
  const caret = ctx.start + newText.length;
  try { el.setSelectionRange(caret, caret); } catch { /* some input types reject this */ }
  fireEvents(el);
}

function replaceInEditable(ctx, newText, savedRange) {
  const el = ctx.element;
  el.focus();
  const selection = window.getSelection();
  if (savedRange) {
    selection.removeAllRanges();
    selection.addRange(savedRange.cloneRange());
  }
  let done = false;
  try { done = document.execCommand('insertText', false, newText); } catch { done = false; }
  if (!done && selection.rangeCount) {
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(newText);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  fireEvents(el);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

function sendMessage(message) {
  return chrome.runtime.sendMessage(message).catch(() => ({ ok: false, error: { code: 'network', message: 'Could not reach ClearText. Reload the extension and try again.' } }));
}

function App() {
  const [selectionInfo, setSelectionInfo] = useState(null);
  const [open, setOpen] = useState(false);
  const [loadingAction, setLoadingAction] = useState(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [statusText, setStatusText] = useState('');
  const savedRef = useRef(null);

  const close = useCallback(() => {
    setOpen(false); setResult(''); setError(''); setStatusText(''); setLoadingAction(null); setSelectionInfo(null);
  }, []);

  useEffect(() => {
    let timer = 0;
    const inspect = () => {
      // Form fields first: their selection is not visible via window.getSelection().
      const fieldSel = getFieldSelection();
      if (fieldSel) {
        savedRef.current = { text: fieldSel.text, ctx: fieldSel.ctx, range: null };
        setSelectionInfo({ rect: fieldSel.rect });
        return;
      }
      const selection = window.getSelection();
      const text = selection && !selection.isCollapsed ? selection.toString() : '';
      if (!text.trim()) { if (!open) setSelectionInfo(null); return; }
      const ctx = editableContext(selection);
      if (ctx.password || ctx.inside) { setSelectionInfo(null); return; }
      let rect = null;
      let range = null;
      try { range = selection.getRangeAt(0); rect = range.getBoundingClientRect(); } catch { rect = null; }
      if (!rect || !range || (!rect.width && !rect.height)) return;
      savedRef.current = { text, ctx, range: range.cloneRange() };
      setSelectionInfo({ rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } });
    };
    const onSelectionChange = () => { clearTimeout(timer); timer = setTimeout(inspect, 120); };
    const onKeyDown = (e) => { if (e.key === 'Escape') close(); };
    const onMouseDown = (e) => {
      if (e.target?.closest?.(`#${HOST_ID}`)) return;
      if (open) close();
    };
    const onScroll = () => { if (!open) setSelectionInfo(null); else close(); };
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('select', onSelectionChange, true);
    document.addEventListener('keyup', onSelectionChange);
    document.addEventListener('mouseup', onSelectionChange);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('select', onSelectionChange, true);
      document.removeEventListener('keyup', onSelectionChange);
      document.removeEventListener('mouseup', onSelectionChange);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, close]);

  const openPopup = () => {
    setError(''); setResult(''); setStatusText('');
    setOpen(true);
  };

  const runAction = async (action) => {
    const saved = savedRef.current;
    if (!saved?.text) { setError('Select some text first.'); return; }
    setLoadingAction(action); setError(''); setResult(''); setStatusText('');

    try {
      const settings = await loadSettings().catch(() => ({}));
      const source = settings.aiSource || 'auto';
      let outcome = null;

      // Priority 1: Chrome built-in AI, when this window context offers it.
      // Guard with a timeout: a first-time model download must not hang the popup.
      if (source === 'auto' || source === 'builtin') {
        if (detectBuiltIn().available) {
          let timer = 0;
          const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ ok: false, error: { code: 'builtin-unavailable' } }), 8000); });
          outcome = await Promise.race([
            rewriteWithBuiltIn({ action, text: saved.text, style: settings.style }),
            timeout,
          ]);
          clearTimeout(timer);
          if (!outcome.ok && outcome.error?.code !== 'builtin-unavailable' && source === 'builtin') {
            setError(friendlyError(outcome.error)); return;
          }
          if (!outcome.ok) outcome = null;
        } else if (source === 'builtin') {
          setError(friendlyError({ code: 'builtin-unavailable' })); return;
        }
      }

      // Priority 2/3: service worker (OpenRouter sign-in, then own key).
      if (!outcome) {
        const response = await sendMessage({ type: 'REWRITE', action, text: saved.text });
        if (!response.ok) {
          setError(friendlyError(response.error));
          return;
        }
        outcome = { text: response.text };
      }
      setResult(outcome.text);
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setLoadingAction(null);
    }
  };

  const doReplace = async () => {
    const saved = savedRef.current;
    if (!saved?.ctx?.canReplace || !result) return;
    if (saved.ctx.kind === 'field') replaceInField(saved.ctx, result);
    else replaceInEditable(saved.ctx, result, saved.range);
    setStatusText('Replaced.');
    setTimeout(close, 350);
  };

  const doCopy = async () => {
    const ok = await copyText(result);
    setStatusText(ok ? 'Copied to clipboard.' : 'Nothing to copy yet.');
    if (!ok) setError('Copying did not work here. Select the result and copy it manually.');
  };

  const canReplace = Boolean(savedRef.current?.ctx?.canReplace);
  const rect = selectionInfo?.rect;
  // Keep the button fully on screen even when the caret is at the left edge.
  const fabCenter = rect ? rect.left + rect.width / 2 : 0;
  const fabLeft = Math.min(Math.max(fabCenter, 56), Math.max(56, window.innerWidth - 56));
  const fabStyle = rect ? { left: `${fabLeft}px`, top: `${rect.top + rect.height}px` } : {};
  const popupStyle = rect ? {
    left: `${Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - 392))}px`,
    top: `${Math.min(rect.top + rect.height + 10, Math.max(12, window.innerHeight - 320))}px`,
  } : {};

  return (
    <div className="ct-root">
      {!open && selectionInfo ? (
        <button type="button" className="ct-fab" style={fabStyle} aria-label="Open ClearText rewrite actions" onMouseDown={(e) => e.preventDefault()} onClick={openPopup}>
          ✎ ClearText
        </button>
      ) : null}
      {open ? (
        <div>
          <Popup
            style={popupStyle}
            open={open}
            canReplace={canReplace}
            loadingAction={loadingAction}
            result={result}
            error={error}
            statusText={statusText}
            onAction={runAction}
            onReplace={doReplace}
            onCopy={doCopy}
            onClose={close}
            onOpenSettings={() => sendMessage({ type: 'OPEN_OPTIONS' })}
          />
        </div>
      ) : null}
    </div>
  );
}

if (!document.getElementById(HOST_ID)) {
  const host = document.createElement('div');
  host.id = HOST_ID;
  // The host itself must be the top stacking context, or heavy pages
  // (Gmail, Google) paint their own layers over the button/popup.
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = popupCss;
  shadow.appendChild(style);
  const mount = document.createElement('div');
  shadow.appendChild(mount);
  createRoot(mount).render(<App />);
}
