/* How long each recorded line takes, from the recorded voice pack of the web app (voice/index.json, made by
   tools/voice-pack.mjs). The simulator paces a call played out for the Live call screen by these lengths, so the
   transcript and the recorded voice in the page stay together. Without a pack there is nothing to return and the
   simulator keeps its estimate. */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SpokenLine } from '../../core/kernel.js';
import { displayText } from '../../core/format.js';

/** a short breath between two lines, in seconds */
const GAP_SEC = 0.35;

export function recordedLineSeconds(indexPath?: string): ((line: SpokenLine) => number | undefined) | undefined {
  const path = indexPath ?? ['../../web/dist/voice/index.json', '../../../src/web/dist/voice/index.json']
    .map((rel) => fileURLToPath(new URL(rel, import.meta.url))).find((p) => existsSync(p));
  if (!path || !existsSync(path)) return undefined;
  const byLang = new Map<string, Map<string, number>>();
  try {
    const index = JSON.parse(readFileSync(path, 'utf8')) as { langs?: Record<string, { clips?: Record<string, [string, number]> }> };
    for (const [lang, pack] of Object.entries(index.langs ?? {})) {
      const m = new Map<string, number>();
      for (const [text, clip] of Object.entries(pack.clips ?? {})) if (Array.isArray(clip) && Number.isFinite(clip[1]) && clip[1] > 0) m.set(text, clip[1]);
      if (m.size) byLang.set(lang, m);
    }
  } catch {
    return undefined; // an unreadable pack is the same as no pack
  }
  if (!byLang.size) return undefined;
  return (line) => {
    const ms = byLang.get(line.lang)?.get(displayText(line.text));
    return ms === undefined ? undefined : Math.round((ms / 1000 + GAP_SEC) * 10) / 10;
  };
}
