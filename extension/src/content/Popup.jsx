import React, { useEffect, useRef } from 'react';
import { ACTIONS } from '../shared/prompts.js';

export default function Popup({ open, canReplace, loadingAction, result, error, statusText, style, onAction, onReplace, onCopy, onClose, onOpenSettings }) {
  const firstActionRef = useRef(null);

  useEffect(() => {
    if (open) firstActionRef.current?.focus();
  }, [open]);

  if (!open) return null;

  const busy = Boolean(loadingAction);
  return (
    <div className="ct-popup" style={style} role="dialog" aria-modal="false" aria-label="ClearText rewrite">
      <button type="button" className="ct-close" aria-label="Close ClearText" onClick={onClose}>×</button>
      <h2>Rewrite with ClearText</h2>
      <div className="ct-actions">
        {ACTIONS.map((action, index) => (
          <button
            key={action.id}
            ref={index === 0 ? firstActionRef : undefined}
            type="button"
            disabled={busy}
            onClick={() => onAction(action.id)}
          >
            {loadingAction === action.id ? 'Working…' : action.label}
          </button>
        ))}
      </div>

      {busy ? <p className="ct-msg" role="status">Working…</p> : null}
      {error ? <p className="ct-msg error" role="alert">{error}</p> : null}
      {statusText && !error ? <p className="ct-msg" role="status">{statusText}</p> : null}
      {error && /sign in|settings/i.test(error) ? (
        <p className="ct-msg"><button type="button" onClick={onOpenSettings}>Open ClearText settings</button></p>
      ) : null}

      {result ? (
        <>
          <label className="ct-msg" htmlFor="ct-result">Result</label>
          <textarea id="ct-result" className="ct-result" readOnly value={result} rows={5} />
          <div className="ct-footer">
            <button type="button" onClick={onCopy}>Copy</button>
            {canReplace ? (
              <button type="button" className="ct-primary" onClick={onReplace}>Replace</button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
