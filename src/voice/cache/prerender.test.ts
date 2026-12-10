import { describe, expect, it } from 'vitest';
import { en } from '../../core/langs/en.js';
import { ta } from '../../core/langs/ta.js';
import { FakeTts } from '../providers/fake-tts.js';
import { createVoice } from '../voice.js';
import { MemoryAudioCache } from './memory-cache.js';
import { fixedLines, prerenderFixedLines } from './prerender.js';

const rules = { brokerName: 'Test Brokers', agentName: 'Ria', agentNameByLang: { ta: 'ரியா' } as Record<string, string> };

describe('pre-rendered fixed lines (RR-283)', () => {
  it('finds the greeting for each time of day, the disclosure and the closings, and nothing personal', () => {
    const lines = fixedLines(en, rules);
    const open1 = lines.filter(l => l.key === 'open1');
    expect(open1).toHaveLength(3);
    expect(open1.every(l => /AI assistant/.test(l.text))).toBe(true);
    expect(lines.some(l => l.key === 'laterClose')).toBe(true);
    expect(lines.some(l => l.key === 'dnc')).toBe(true);
    expect(lines.every(l => !l.personal && !/\{\{/.test(l.speak))).toBe(true);
    expect(lines.some(l => l.key === 'open2' || l.key === 'offer1')).toBe(false);
    expect(fixedLines(ta, rules).filter(l => l.key === 'open1').length).toBeGreaterThan(0);
  });
  it('plays each pre-rendered line with no synthesis request at call time', async () => {
    const tts = new FakeTts('v');
    const voice = createVoice({ tts, cache: new MemoryAudioCache() });
    const lines = fixedLines(en, rules);
    const report = await prerenderFixedLines(voice, lines);
    expect(report).toMatchObject({ lines: lines.length, rendered: lines.length, alreadyCached: 0, failed: [] });
    const before = tts.requests.length;
    for (const l of lines) expect((await voice.lineAudio(l, 'shared')).cached).toBe(true);
    expect(tts.requests.length).toBe(before);
    // the second run finds everything already made
    expect(await prerenderFixedLines(voice, lines)).toMatchObject({ rendered: 0, alreadyCached: lines.length });
  });
  it('serves a clip of the same audio live and pre-rendered, so voice and level match', async () => {
    const cache = new MemoryAudioCache();
    const line = fixedLines(en, rules)[0];
    const live = await createVoice({ tts: new FakeTts('v'), cache: new MemoryAudioCache() }).lineAudio(line, 'shared');
    const voice = createVoice({ tts: new FakeTts('v'), cache });
    await prerenderFixedLines(voice, [line]);
    expect((await voice.lineAudio(line, 'shared')).audio.equals(live.audio)).toBe(true);
  });
  it('makes new clips when the voice or the wording changes, and never plays the old one', async () => {
    const cache = new MemoryAudioCache();
    const lines = fixedLines(en, rules);
    await prerenderFixedLines(createVoice({ tts: new FakeTts('voice-a'), cache }), lines);
    const tts2 = new FakeTts('voice-b');
    const v2 = createVoice({ tts: tts2, cache });
    expect((await v2.lineAudio(lines[0], 'shared')).cached).toBe(false);
    expect(tts2.requests).toHaveLength(1);
    const edited = { ...lines[0], speak: lines[0].speak + ' Edited.', text: lines[0].text + ' Edited.' };
    const v1 = createVoice({ tts: new FakeTts('voice-a'), cache });
    expect((await v1.lineAudio(edited, 'shared')).cached).toBe(false);
  });
  it('falls back to live synthesis for a line whose clip is missing, and reports a failed line', async () => {
    const tts = new FakeTts('v');
    const voice = createVoice({ tts, cache: new MemoryAudioCache() });
    const line = fixedLines(en, rules)[0];
    const live = await voice.lineAudio(line, 'shared');
    expect(live.cached).toBe(false);
    expect(live.audio.length).toBeGreaterThan(0);
    tts.fail = true;
    const r = await prerenderFixedLines(createVoice({ tts, cache: new MemoryAudioCache() }), [line]);
    expect(r.failed).toHaveLength(1);
    expect((await prerenderFixedLines(voice, [{ ...line, lang: 'xx' }])).failed[0].error).toMatch(/does not speak/);
  });
});
