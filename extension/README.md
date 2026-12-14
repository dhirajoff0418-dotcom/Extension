# ClearText

Select text on any web page, click the small ClearText button, pick an action
(Fix grammar, Make professional, Make friendly, Shorten, Hinglish → English),
then **Replace** or **Copy** the result. Replace works in text fields and
rich-text editors; read-only text offers Copy only.

No server runs anywhere. How text gets rewritten, in this priority:

1. **Chrome built-in AI** (Rewriter / Prompt API) when this Chrome offers it — no key, on-device.
2. **Sign in with OpenRouter** from the settings page (OAuth PKCE). ClearText stores the
   resulting key in `chrome.storage.local`; only the service worker reads it.
3. **Your own key** (advanced): paste an OpenAI-compatible base URL, model and key in settings.

Keys never reach web pages or the content script. All network calls happen in the
service worker, only after you click an action. Password fields are never read.

## Build and load

```powershell
cd extension
npm install
npm run build
```

Then in Chrome: `chrome://extensions` → Developer mode on → **Load unpacked** →
select the **`dist`** folder. Rebuild after changes, then press the reload arrow
on the extension card (and refresh already-open pages).

## Privacy

- Selected text is sent only when you click an action, only to the AI source you picked.
- Built-in AI runs on your device; nothing leaves it.
- Your key lives only in `chrome.storage.local` in this browser. Sign out or remove
  the saved key any time from the settings page.

## Where to look for errors

- Extension card on `chrome://extensions` → “service worker” (background errors).
- DevTools console on the web page and on the settings page.
