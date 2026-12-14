import React, { useEffect, useRef } from 'react';
import { EMAIL_TYPES, EMAIL_TONES } from '../shared/email-prompts.js';

const QUICK_REPLIES = [
  { id: 'accept', label: 'Accept' },
  { id: 'decline', label: 'Decline' },
  { id: 'more-time', label: 'Need more time' },
];

export default function Panel({
  style,
  emailType, tone, isReply,
  loading, error, statusText,
  result, selectedSubject, canReplace, hasSubjectInput,
  onTypeChange, onToneChange, onRewrite, onQuickReply,
  onReplace, onCopy, onUseSubject, onSelectSubject, onTryAgain, onClose, onOpenSettings,
}) {
  const firstChipRef = useRef(null);

  useEffect(() => { firstChipRef.current?.focus(); }, []);

  const busy = Boolean(loading);
  return (
    <div className="ct-panel" style={style} role="dialog" aria-modal="false" aria-label="ClearText Mail email rewrite">
      <button type="button" className="ct-close" aria-label="Close ClearText Mail" onClick={onClose}>×</button>
      <h2>ClearText Mail</h2>

      <div className="ct-label" id="ct-type-label">Email type</div>
      <div className="ct-chips" role="group" aria-labelledby="ct-type-label">
        {EMAIL_TYPES.map((t, i) => (
          <button
            key={t.id}
            ref={i === 0 ? firstChipRef : undefined}
            type="button"
            className={emailType === t.id ? 'ct-chip active' : 'ct-chip'}
            aria-pressed={emailType === t.id}
            disabled={busy}
            onClick={() => onTypeChange(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="ct-label" id="ct-tone-label">Tone</div>
      <div className="ct-chips" role="group" aria-labelledby="ct-tone-label">
        {EMAIL_TONES.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tone === t.id ? 'ct-chip active' : 'ct-chip'}
            aria-pressed={tone === t.id}
            disabled={busy}
            onClick={() => onToneChange(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {isReply ? (
        <div className="ct-quick" role="group" aria-label="Quick replies">
          <span className="ct-label-inline">Quick reply:</span>
          {QUICK_REPLIES.map((q) => (
            <button key={q.id} type="button" className="ct-chip" disabled={busy} onClick={() => onQuickReply(q.id)}>
              {q.label}
            </button>
          ))}
        </div>
      ) : null}

      <button type="button" className="ct-primary ct-rewrite" disabled={busy} onClick={() => onRewrite()}>
        {busy ? 'Rewriting…' : 'Rewrite email'}
      </button>

      {error ? <p className="ct-msg error" role="alert">{error}</p> : null}
      {statusText && !error ? <p className="ct-msg" role="status">{statusText}</p> : null}
      {error && /sign in|settings/i.test(error) ? (
        <p className="ct-msg"><button type="button" className="ct-link" onClick={onOpenSettings}>Open ClearText settings</button></p>
      ) : null}

      {result ? (
        <>
          <label className="ct-label" htmlFor="ct-result-body">Rewritten email</label>
          <textarea id="ct-result-body" className="ct-result" readOnly value={result.body} rows={7} />
          {result.changes ? <p className="ct-changes"><strong>What changed:</strong> {result.changes}</p> : null}
          {result.warning ? <p className="ct-warning" role="status">⚠ {result.warning}</p> : null}

          {result.subjects?.length ? (
            <div className="ct-subjects">
              <div className="ct-label">Subject suggestions</div>
              {result.subjects.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={selectedSubject === s ? 'ct-subject active' : 'ct-subject'}
                  aria-pressed={selectedSubject === s}
                  onClick={() => onSelectSubject(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          ) : null}

          <div className="ct-footer">
            {canReplace ? (
              <button type="button" className="ct-primary" onClick={onReplace}>Replace</button>
            ) : null}
            <button type="button" onClick={onCopy}>Copy</button>
            {result.subjects?.length && hasSubjectInput ? (
              <button type="button" onClick={onUseSubject}>Use subject</button>
            ) : null}
            <button type="button" disabled={busy} onClick={onTryAgain}>Try again</button>
          </div>
        </>
      ) : null}
    </div>
  );
}
