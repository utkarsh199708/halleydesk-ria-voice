import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { speechText } from '../text/index.js';
import { loadPack, normaliseLine, PackIndex } from './pack.js';
import { offlineLineText, packCoverage } from './index.js';

const REAL_PACK = fileURLToPath(new URL('../../../web-src/voice', import.meta.url));

function tmpPack(index: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'ria-pack-'));
  mkdirSync(join(dir, 'en'));
  writeFileSync(join(dir, 'index.json'), typeof index === 'string' ? index : JSON.stringify(index));
  return dir;
}

describe('normaliseLine', () => {
  it('treats curly and straight quotes, dashes, ellipses and spacing alike', () => {
    expect(normaliseLine('  I’ll  call you – “soon”… ')).toBe('I\'ll call you - "soon"...');
    expect(normaliseLine('a​b')).toBe('ab');
  });
  it('keeps Tamil text as it is apart from spacing', () => {
    const ta = 'அனுப்பிவிட்டேன். ஒரு நிமிடத்தில் லிங்க் வரும்.';
    expect(normaliseLine(' ' + ta.replace(' ', '   ') + ' ')).toBe(ta);
  });
});

describe('loadPack', () => {
  it('reports a missing or unreadable pack as not available instead of throwing', () => {
    const none = loadPack(join(tmpdir(), 'no-such-pack-' + process.pid));
    expect(none.ok).toBe(false);
    expect(loadPack(tmpPack('{ not json')).ok).toBe(false);
    expect(loadPack(tmpPack({ v: 1 })).ok).toBe(false);
    expect(loadPack(tmpPack({ v: 1, langs: { en: { clips: {} } } })).ok).toBe(false);
  });

  it('skips entries with unsafe file names, bad lengths or a format it cannot decode', () => {
    const dir = tmpPack({
      v: 1,
      langs: {
        en: { mime: 'audio/ogg; codecs=opus', voice: 'v', clips: { Good: ['0123456789abcdef.ogg', 900], Escape: ['../../etc/passwd', 900], Zero: ['00112233.ogg', 0] } },
        ta: { mime: 'audio/mpeg', voice: 'v', clips: { X: ['0123456789abcdef.ogg', 900] } },
        '../x': { clips: { Y: ['0123456789abcdef.ogg', 900] } },
      },
    });
    const r = loadPack(dir);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect([...r.pack.langs.keys()]).toEqual(['en']);
    expect([...r.pack.langs.get('en')!.clips.values()].map((c) => c.text)).toEqual(['Good']);
    expect(r.pack.hash).toMatch(/^[0-9a-f]{10}$/);
  });
});

describe('finding a line in the pack', () => {
  it('matches the same words written with different quotes and spacing, both ways round', () => {
    const r = loadPack(tmpPack({ v: 1, langs: { en: { voice: 'v', clips: { 'I’ll send it now.': ['0123456789abcdef.ogg', 900], 'Okay, "fine".': ['fedcba9876543210.ogg', 500] } } } }));
    if (!r.ok) throw new Error(r.reason);
    const ix = new PackIndex(r.pack);
    expect(ix.find('en', "I'll  send it now. ")?.file).toBe('en/0123456789abcdef.ogg');
    expect(ix.find('en', 'Okay, “fine”.')?.file).toBe('en/fedcba9876543210.ogg');
    expect(ix.find('en-IN', "I'll send it now.")).toBeDefined();
    expect(ix.find('en', 'Something never recorded.')).toBeUndefined();
    expect(ix.find('ta', "I'll send it now.")).toBeUndefined();
  });

  it('finds a line handed over with digit markers, as shown, or with numbers spelled out', () => {
    const r = loadPack(REAL_PACK);
    if (!r.ok) throw new Error(r.reason);
    const ix = new PackIndex(r.pack);
    const shown = [...r.pack.langs.get('en')!.clips.values()].find((c) => /₹\d/.test(c.text))!;
    expect(ix.find('en', shown.text)).toBe(shown);
    expect(ix.find('en', speechText(shown.text, 'en'))).toBe(shown);
    const ta = [...r.pack.langs.get('ta')!.clips.values()].find((c) => /\d{1,2}:\d{2}/.test(c.text))!;
    expect(ix.find('ta', speechText(ta.text, 'ta'))).toBe(ta);
  });

  it('reads a registration number marked to be said digit by digit', () => {
    const r = loadPack(tmpPack({ v: 1, langs: { en: { voice: 'v', clips: { 'Your car ending 2291 is due.': ['0123456789abcdef.ogg', 900] } } } }));
    if (!r.ok) throw new Error(r.reason);
    const ix = new PackIndex(r.pack);
    const speak = 'Your car ending [[d:2291]] is due.';
    expect(ix.find('en', offlineLineText(speak))?.text).toBe('Your car ending 2291 is due.');
    expect(ix.find('en', speechText(speak, 'en'))?.text).toBe('Your car ending 2291 is due.');
    expect(ix.find('en', speak)?.text).toBe('Your car ending 2291 is due.');
  });
});

describe('packCoverage', () => {
  it('counts the recorded lines per language of the pack in the repository', () => {
    const index = JSON.parse(readFileSync(join(REAL_PACK, 'index.json'), 'utf8')) as { langs: Record<string, { clips: object }> };
    expect(packCoverage(REAL_PACK, 'en')).toBe(Object.keys(index.langs.en!.clips).length);
    expect(packCoverage(REAL_PACK, 'ta')).toBe(Object.keys(index.langs.ta!.clips).length);
    expect(packCoverage(REAL_PACK, 'en')).toBeGreaterThan(100);
    expect(packCoverage(REAL_PACK, 'hi')).toBe(0);
    expect(packCoverage(join(tmpdir(), 'no-such-pack-' + process.pid), 'en')).toBe(0);
  });
});
