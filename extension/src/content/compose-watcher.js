/**
 * Finds webmail compose bodies as they are created/destroyed and mounts one
 * ClearText widget per body. Compose windows are dynamic (open, pop-out,
 * minimise, close), so a MutationObserver keeps the mounted set in sync.
 */
import { resolveSite } from './sites.js';

export function findComposeBodies(doc, site) {
  if (!site) return [];
  const found = [];
  for (const sel of site.bodySelectors) {
    try {
      doc.querySelectorAll(sel).forEach((el) => { if (!found.includes(el)) found.push(el); });
    } catch { /* selector drift: try the next one */ }
  }
  // Drop false positives nested inside a real compose body, keep doc order.
  return found
    .filter((el) => el.isConnected && el.getClientRects().length > 0 || el.isConnected)
    .filter((el, _i, arr) => !arr.some((other) => other !== el && other.contains(el)))
    .sort((a, b) => {
      const pos = a.compareDocumentPosition(b);
      return pos & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1;
    });
}

export class ComposeWatcher {
  constructor({ onMount, onUnmount }) {
    this.onMount = onMount;
    this.onUnmount = onUnmount;
    this.mounted = new Map(); // element -> cleanup info from onMount
    this.site = null;
    this.observer = null;
    this.timer = 0;
  }

  start() {
    this.site = resolveSite(document);
    if (!this.site) return false;
    this.scan();
    this.observer = new MutationObserver(() => this.scheduleScan());
    this.observer.observe(document.documentElement, { childList: true, subtree: true });
    return true;
  }

  scheduleScan() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.scan(), 120);
  }

  scan() {
    if (!this.site) this.site = resolveSite(document);
    if (!this.site) return;
    const bodies = findComposeBodies(document, this.site);
    const current = new Set(bodies);

    for (const el of [...this.mounted.keys()]) {
      if (!el.isConnected || !current.has(el)) {
        const info = this.mounted.get(el);
        this.mounted.delete(el);
        try { this.onUnmount(el, info); } catch { /* already gone */ }
      }
    }
    for (const el of bodies) {
      if (!this.mounted.has(el)) {
        let info;
        try { info = this.onMount(el, this.site); } catch { continue; }
        this.mounted.set(el, info);
      }
    }
  }

  stop() {
    this.observer?.disconnect();
    clearTimeout(this.timer);
    for (const [el, info] of [...this.mounted.entries()]) {
      try { this.onUnmount(el, info); } catch { /* ignore */ }
      this.mounted.delete(el);
    }
  }
}
