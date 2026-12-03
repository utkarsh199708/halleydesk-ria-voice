/* What the browser page does to a recognised result before it sends it as the customer's words, for scenarios whose
   answer comes back with Ria's own voice in front of it (laptop speakers, no headset: the recogniser hears her line,
   then the customer). Runs the page's own code (web-src/js/live/voice-human.js + livekit.js) in a vm context, the
   way test/web does, so the suite checks the real helper and not a copy of it:
   - with lkStripEcho (the echo-prefix helper of this round): her words are taken off the front, the rest is sent;
   - without it (the page before this round): a result that is all echo is dropped, anything else is sent whole. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';

interface PageEcho {
  lkEchoOf(text: string, lines: string[]): boolean;
  lkStripEcho?: (text: string, lines: string[]) => { echo: string; rest: string };
}

let page: PageEcho | null = null;

function load(): PageEcho {
  if (page) return page;
  const dir = fileURLToPath(new URL('../../web-src/js/live/', import.meta.url));
  const src = readFileSync(dir + 'voice-human.js', 'utf8') + '\n' + readFileSync(dir + 'livekit.js', 'utf8');
  const noop = (): string => '';
  const ctx = createContext({
    window: { addEventListener: noop }, navigator: { userAgent: 'Mozilla/5.0 Chrome/131.0' },
    document: { addEventListener: noop, createElement: () => ({}) },
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    setTimeout, clearTimeout, setInterval, clearInterval, Date, TextEncoder, TextDecoder,
    liveStart: noop, liveHydrate: noop, liveMerge: noop, lcStart: noop, lcSummary: noop, liveCallEvent: noop,
    renderConnChip: noop, renderWindowChip: noop, lcIdle: noop, lcPaint: noop, lcWave: noop,
    displayText: (t: string) => String(t).replace(/\[\[d:([^\]]+)\]\]/g, '$1'),
    langName: (c: string) => c, esc: (t: string) => t, LC: { calls: {}, sel: null, views: {} },
  });
  runInContext(src + '\n;this.__echo = { lkEchoOf, lkStripEcho: typeof lkStripEcho === "function" ? lkStripEcho : undefined };', ctx);
  page = (ctx as unknown as { __echo: PageEcho }).__echo;
  return page;
}

/** the words the page sends for a recognised result, given Ria's recent lines (caption and spoken form of each);
    '' when it sends nothing */
export function pageSends(text: string, lines: string[]): string {
  const p = load();
  if (p.lkStripEcho) {
    const r = p.lkStripEcho(text, lines);
    return r.rest.trim();
  }
  return p.lkEchoOf(text, lines) ? '' : text;
}
