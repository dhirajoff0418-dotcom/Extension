import React, { useEffect, useState } from 'react';
import { loadSettings, saveSettings } from '../shared/storage.js';
import { detectBuiltIn, friendlyError, originPatternForUrl, rewriteWithBuiltIn } from '../shared/ai.js';
import { DEFAULT_OPENROUTER_MODEL } from '../shared/storage.js';

function send(message) {
  return chrome.runtime.sendMessage(message).then((r) => r || { ok: false, error: { message: 'No response from ClearText. Reload the extension from chrome://extensions.' } })
    .catch(() => ({ ok: false, error: { code: 'network', message: 'Could not reach ClearText. Reload the extension and try again.' } }));
}

async function requestHosts(patterns) {
  const origins = [...new Set(patterns.filter(Boolean))];
  if (!origins.length || !chrome.permissions?.request) return true;
  try { return await chrome.permissions.request({ origins }); } catch { return false; }
}

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState({ signedIn: false, hasOwnKey: false });
  const [aiSource, setAiSource] = useState('auto');
  const [style, setStyle] = useState('Indian');
  const [openRouterModel, setOpenRouterModel] = useState(DEFAULT_OPENROUTER_MODEL);
  const [ownBaseUrl, setOwnBaseUrl] = useState('https://api.openai.com/v1');
  const [ownModel, setOwnModel] = useState('gpt-4o-mini');
  const [ownKey, setOwnKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [builtinAvailable, setBuiltinAvailable] = useState(false);

  const refresh = async () => {
    const [settings, remote] = await Promise.all([loadSettings(), send({ type: 'GET_STATUS' })]);
    setAiSource(settings.aiSource || 'auto');
    setStyle(settings.style || 'Indian');
    setOpenRouterModel(settings.openRouterModel || DEFAULT_OPENROUTER_MODEL);
    setOwnBaseUrl(settings.ownKey?.baseUrl || 'https://api.openai.com/v1');
    setOwnModel(settings.ownKey?.model || 'gpt-4o-mini');
    setOwnKey(settings.ownKey?.apiKey || '');
    if (remote?.ok) setStatus(remote);
    return settings;
  };

  useEffect(() => {
    setBuiltinAvailable(detectBuiltIn().available);
    refresh().then(() => setLoaded(true));
  }, []);

  const savedSettings = async () => {
    await saveSettings({ aiSource, style, openRouterModel });
  };

  const flash = (text, isError = false) => {
    setMessage(isError ? '' : text);
    setError(isError ? text : '');
  };

  const handleSignIn = async () => {
    setBusy('sign-in'); flash('');
    await savedSettings();
    const allowed = await requestHosts(['https://openrouter.ai/*']);
    if (!allowed) { setBusy(''); flash('Permission was not granted, so sign-in cannot contact OpenRouter.', true); return; }
    const response = await send({ type: 'SIGN_IN' });
    setBusy('');
    if (!response.ok) { flash(friendlyError(response.error), true); return; }
    await refresh();
    flash('Signed in with OpenRouter. You can close this page and select text anywhere.');
  };

  const handleSignOut = async () => {
    setBusy('sign-out');
    const response = await send({ type: 'SIGN_OUT' });
    setBusy('');
    if (response.ok) setStatus(response);
    await refresh();
    flash('Signed out. Your OpenRouter key was removed from this browser.');
  };

  const handleSaveOwnKey = async () => {
    setBusy('save-key'); flash('');
    const pattern = originPatternForUrl(ownBaseUrl);
    await requestHosts([pattern]);
    const response = await send({ type: 'SAVE_OWN_KEY', ownKey: { baseUrl: ownBaseUrl, model: ownModel, apiKey: ownKey } });
    setBusy('');
    if (!response.ok) { flash(friendlyError(response.error), true); return; }
    await refresh();
    flash('Your own key settings were saved.');
  };

  const handleClearOwnKey = async () => {
    setBusy('clear-key');
    const response = await send({ type: 'CLEAR_OWN_KEY' });
    setBusy('');
    if (response.ok) { setOwnKey(''); setStatus(response); }
    flash(response.ok ? 'Your saved key was removed.' : friendlyError(response.error), !response.ok);
  };

  const handleSavePreferences = async () => {
    setBusy('save-prefs'); flash('');
    await savedSettings();
    setBusy('');
    flash('Saved.');
  };

  const handleTest = async () => {
    setBusy('test'); flash('');
    try {
      const source = aiSource;
      if (source === 'auto' || source === 'builtin') {
        if (detectBuiltIn().available) {
          const built = await rewriteWithBuiltIn({ action: 'grammar', text: 'This is a testt sentence.', style });
          if (built.ok) { setBusy(''); flash(`Built-in AI works: “${built.text}”`); return; }
          if (source === 'builtin') { setBusy(''); flash(friendlyError(built.error), true); return; }
          // auto: fall through to the signed-in provider below
        }
      }
      if (source === 'own-key') await requestHosts([originPatternForUrl(ownBaseUrl)]);
      else await requestHosts(['https://openrouter.ai/*']);
      const draft = source === 'own-key' ? { baseUrl: ownBaseUrl, model: ownModel, apiKey: ownKey } : null;
      const response = await send({ type: 'TEST_CONNECTION', draft });
      setBusy('');
      if (!response.ok) { flash(friendlyError(response.error), true); return; }
      flash(`Connection works. Result: “${response.text}”`);
    } catch {
      setBusy('');
      flash('The test could not finish. Please try again.', true);
    }
  };

  if (!loaded) return <main className="page"><p>Loading settings…</p></main>;

  return (
    <main className="page">
      <a className="skip" href="#ai-source">Skip to AI source</a>
      <h1>ClearText settings</h1>
      <p className="muted">Select text on any page, then use the small ClearText button. Nothing is sent anywhere until you click an action.</p>

      <section className="panel" aria-labelledby="source-heading">
        <h2 id="source-heading">AI source</h2>
        <p className="muted">
          {builtinAvailable
            ? 'Built-in AI looks available on this device, so no sign-in is needed when it can answer.'
            : 'Built-in AI is not available here yet, so signing in (or adding your own key) is needed.'}
        </p>
        <div className="field">
          <label htmlFor="ai-source">Use</label>
          <select id="ai-source" name="ai-source" value={aiSource} onChange={(e) => setAiSource(e.target.value)}>
            <option value="auto">Automatic (built-in AI first, then sign-in)</option>
            <option value="builtin">Built-in AI only</option>
            <option value="openrouter">OpenRouter sign-in</option>
            <option value="own-key">My own API key</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="style">English style</label>
          <select id="style" name="style" value={style} onChange={(e) => setStyle(e.target.value)}>
            <option value="Indian">Indian English</option>
            <option value="British">British English</option>
            <option value="American">American English</option>
          </select>
        </div>
        <div className="row">
          <button type="button" className="primary" disabled={busy === 'save-prefs'} onClick={handleSavePreferences}>
            {busy === 'save-prefs' ? 'Saving…' : 'Save preferences'}
          </button>
          <button type="button" disabled={busy === 'test'} onClick={handleTest} aria-label="Test the selected AI source">
            {busy === 'test' ? 'Testing…' : 'Test'}
          </button>
        </div>
        {message ? <p className="msg ok" role="status">{message}</p> : null}
        {error ? <p className="msg error" role="alert">{error}</p> : null}
      </section>

      <section className="panel" aria-labelledby="openrouter-heading">
        <h2 id="openrouter-heading">Sign in with OpenRouter</h2>
        <p className="muted">
          {status.signedIn
            ? <span><span className="badge">Signed in</span> You are using your own OpenRouter credits.</span>
            : 'One click to sign in. OpenRouter gives ClearText a key tied to your account — no key to copy or paste.'}
        </p>
        <div className="field">
          <label htmlFor="or-model">OpenRouter model</label>
          <input id="or-model" name="or-model" value={openRouterModel} onChange={(e) => setOpenRouterModel(e.target.value)} placeholder="openai/gpt-4o-mini" />
        </div>
        <div className="row">
          {!status.signedIn ? (
            <button type="button" className="primary" disabled={busy === 'sign-in'} onClick={handleSignIn}>
              {busy === 'sign-in' ? 'Waiting for sign-in…' : 'Sign in with OpenRouter'}
            </button>
          ) : (
            <button type="button" disabled={busy === 'sign-out'} onClick={handleSignOut}>
              {busy === 'sign-out' ? 'Signing out…' : 'Sign out'}
            </button>
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="own-heading">
        <h2 id="own-heading">Advanced: your own API key</h2>
        <p className="muted">For OpenAI-compatible services. The key stays in this browser and is only sent to the address you enter, when you click an action.</p>
        <div className="field">
          <label htmlFor="own-base-url">Base URL</label>
          <input id="own-base-url" name="own-base-url" value={ownBaseUrl} onChange={(e) => setOwnBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
        </div>
        <div className="field">
          <label htmlFor="own-model">Model</label>
          <input id="own-model" name="own-model" value={ownModel} onChange={(e) => setOwnModel(e.target.value)} placeholder="gpt-4o-mini" />
        </div>
        <div className="field">
          <label htmlFor="own-key">API key</label>
          <input id="own-key" name="own-key" type={showKey ? 'text' : 'password'} value={ownKey} onChange={(e) => setOwnKey(e.target.value)} autoComplete="off" placeholder={status.hasOwnKey ? 'Saved key' : 'Paste your key'} />
          <div className="row">
            <button type="button" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? 'Hide API key' : 'Show API key'}>
              {showKey ? 'Hide key' : 'Show key'}
            </button>
          </div>
        </div>
        <div className="row">
          <button type="button" className="primary" disabled={busy === 'save-key'} onClick={handleSaveOwnKey}>
            {busy === 'save-key' ? 'Saving…' : 'Save my key'}
          </button>
          <button type="button" disabled={busy === 'clear-key' || !status.hasOwnKey} onClick={handleClearOwnKey}>Remove saved key</button>
        </div>
      </section>

      <section className="panel" aria-labelledby="privacy-heading">
        <h2 id="privacy-heading">Privacy</h2>
        <p className="muted">
          Selected text is sent only after you click an action, and only to the AI source above. Built-in AI runs on your device.
        </p>
      </section>
    </main>
  );
}
