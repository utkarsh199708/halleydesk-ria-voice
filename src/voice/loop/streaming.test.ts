/* The streaming bot loop: chunked synthesis and tool calls. */
import { describe, expect, it, vi } from 'vitest';
import { pushChunk, flushChunk, newChunkState, splitSentences } from './chunker.js';
import {
  BOT_TOOLS, chooseTurnMode, restModelAsStream, restTtsAsStream, runBotTool, streamTurn,
  type StreamingTts, type ToolContext,
} from './streaming.js';
import type { Synthesized } from '../contracts.js';

async function* tokensOf(chunks: string[]): AsyncIterable<string> {
  for (const c of chunks) yield c;
}

function fakeTts(spoken: string[]): StreamingTts {
  return {
    name: 'fake',
    speak: async (sentence, opts): Promise<Synthesized> => {
      spoken.push(opts.lang + ':' + sentence);
      return { audio: Buffer.from(sentence), format: { encoding: 'pcm16', sampleRate: 16000 }, chars: sentence.length, ms: 10 };
    },
  };
}

function toolCtx(): ToolContext & { cards: { kind: string; title: string; body: string }[] } {
  const cards: { kind: string; title: string; body: string }[] = [];
  return { turn: 3, slots: {}, showCard: (c) => { cards.push(c); }, cards };
}

describe('sentence chunker', () => {
  it('splits English sentences at boundaries', () => {
    expect(splitSentences('Namaste. I am Ria, calling about your renewal. Is now a good time?'))
      .toEqual(['Namaste.', 'I am Ria, calling about your renewal.', 'Is now a good time?']);
  });

  it('splits Hindi at the danda and keeps decimal amounts whole', () => {
    expect(splitSentences('Namaste। Aapka premium ₹16,600 hai. Kya yeh samay theek hai?'))
      .toEqual(['Namaste।', 'Aapka premium ₹16,600 hai.', 'Kya yeh samay theek hai?']);
  });

  it('never splits inside digit marks or decimals', () => {
    expect(splitSentences('Policy [[d:2291]] ends soon.')).toEqual(['Policy [[d:2291]] ends soon.']);
  });

  it('streams incrementally: incomplete tails wait for more tokens', () => {
    const s = newChunkState();
    expect(pushChunk(s, 'Hello there')).toEqual([]);
    expect(pushChunk(s, ', how are')).toEqual([]);
    expect(pushChunk(s, ' you? Fine.')).toEqual(['Hello there, how are you?', 'Fine.']);
    expect(flushChunk(s)).toBeUndefined();
  });

  it('flush releases the trailing fragment when the reply ends', () => {
    const s = newChunkState();
    expect(pushChunk(s, 'One. Two')).toEqual(['One.']);
    expect(flushChunk(s)).toBe('Two');
  });
});

describe('streamed turn', () => {
  it('synthesizes each sentence as soon as it completes, in order', async () => {
    const spoken: string[] = [];
    const seen: string[] = [];
    const out = await streamTurn(
      tokensOf(['Namaste. ', 'Main Ria ', 'bol rahi hoon. ', 'Kya samay hai?']),
      fakeTts(spoken),
      { lang: 'hi', onSentence: (s) => { seen.push(s.index + ':' + s.sentence); } },
    );
    expect(out.map((s) => s.sentence)).toEqual(['Namaste.', 'Main Ria bol rahi hoon.', 'Kya samay hai?']);
    expect(out.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(spoken).toEqual(['hi:Namaste.', 'hi:Main Ria bol rahi hoon.', 'hi:Kya samay hai?']);
    expect(seen).toEqual(['0:Namaste.', '1:Main Ria bol rahi hoon.', '2:Kya samay hai?']);
  });

  it('stops synthesizing once aborted', async () => {
    const spoken: string[] = [];
    const ac = new AbortController();
    const out = await streamTurn(tokensOf(['One. Two. Three.']), fakeTts(spoken), {
      lang: 'en',
      signal: ac.signal,
      onSentence: () => { ac.abort(); },
    });
    expect(out.length).toBe(1);
    expect(spoken).toEqual(['en:One.']);
  });

  it('wraps REST providers as single-chunk streams', async () => {
    const seen: string[] = [];
    for await (const t of restModelAsStream({ name: 'm', complete: async () => ({ text: 'Hi there.', ms: 1 }) })
      .stream({ system: 's', user: 'u', maxTokens: 5 })) seen.push(t);
    expect(seen).toEqual(['Hi there.']);
    const tts = restTtsAsStream({
      name: 'v',
      supports: () => true,
      voiceId: () => 'v',
      synthesize: async (r) => ({ audio: Buffer.from(r.text), format: r.format, chars: r.text.length, ms: 1 }),
    });
    const s = await tts.speak('Hello.', { lang: 'en' });
    expect(s.chars).toBe(6);
  });

  it('picks the pipeline without a direct provider and direct with one', () => {
    expect(chooseTurnMode(undefined)).toBe('pipeline');
    expect(chooseTurnMode({ name: 's2s', respond: async () => ({ audio: Buffer.of(), transcript: '' }) })).toBe('direct');
  });
});

describe('bot tools', () => {
  it('update_slots fills slots and the last value wins', () => {
    const ctx = toolCtx();
    runBotTool(ctx, 'update_slots', { slot: 'time', value: '5 PM' });
    runBotTool(ctx, 'update_slots', { slot: 'time', value: '6 PM', confidence: 0.8 });
    expect(ctx.slots.time).toEqual({ value: '6 PM', confidence: 0.8, turn: 3 });
  });

  it('score_lead is deterministic from the slots so far', () => {
    const c0 = toolCtx();
    expect(runBotTool(c0, 'score_lead', {})).toEqual({ score: 0, reasons: [] });
    const ctx = toolCtx();
    runBotTool(ctx, 'update_slots', { slot: 'need', value: 'renew' });
    runBotTool(ctx, 'update_slots', { slot: 'time', value: '5 PM' });
    runBotTool(ctx, 'update_slots', { slot: 'budget', value: '15000' });
    expect(runBotTool(ctx, 'score_lead', {})).toEqual({
      score: 65,
      reasons: ['stated a need', 'confirmed a time', 'named a budget'],
    });
  });

  it('show_card pushes to the side channel and unknown tools throw', () => {
    const ctx = toolCtx();
    const card = runBotTool(ctx, 'show_card', { kind: 'quote', title: 'Quote', body: 'Rs 16,600' });
    expect(card).toEqual({ kind: 'quote', title: 'Quote', body: 'Rs 16,600' });
    expect(ctx.cards).toHaveLength(1);
    expect(() => runBotTool(ctx, 'invent_plan', {})).toThrow(/Unknown bot tool/);
    expect(() => runBotTool(ctx, 'update_slots', { slot: 'time' })).toThrow(/needs 'value'/);
  });

  it('exposes exactly the three tools the loop supports', () => {
    expect(Object.keys(BOT_TOOLS).sort()).toEqual(['score_lead', 'show_card', 'update_slots']);
    expect(vi.isMockFunction(BOT_TOOLS.update_slots)).toBe(false);
  });
});

describe('review regressions', () => {
  it('does not cut an utterance after an abbreviation', () => {
    expect(splitSentences('Your premium is Rs. 16,600 for Mr. Sharma. Call after 5 p.m. today, Dr. Rao.'))
      .toEqual(['Your premium is Rs. 16,600 for Mr. Sharma.', 'Call after 5 p.m. today, Dr. Rao.']);
    const s = newChunkState();
    expect(pushChunk(s, 'It is Rs.')).toEqual([]);
    expect(pushChunk(s, ' 500. ')).toEqual(['It is Rs. 500.']);
  });

  it('releases a sentence that ends in a number or a digit mark without waiting for the next one', () => {
    const s = newChunkState();
    expect(pushChunk(s, 'Your premium is ₹16,600. ')).toEqual(['Your premium is ₹16,600.']);
    expect(pushChunk(s, 'Is your policy [[d:2291]]? ')).toEqual(['Is your policy [[d:2291]]?']);
    // a decimal split across tokens still stays whole
    expect(pushChunk(s, 'It is 16.')).toEqual([]);
    expect(pushChunk(s, '5 percent. ')).toEqual(['It is 16.5 percent.']);
    expect(splitSentences('1. Renew today.')).toEqual(['1. Renew today.']);
  });

  it('delivers no audio that finishes synthesizing after an abort (barge-in)', async () => {
    const ac = new AbortController();
    const seen: string[] = [];
    const tts: StreamingTts = {
      name: 'slow',
      speak: async (sentence) => {
        ac.abort();
        return { audio: Buffer.from(sentence), format: { encoding: 'pcm16', sampleRate: 16000 }, chars: sentence.length, ms: 1 };
      },
    };
    const out = await streamTurn(tokensOf(['One. Two.']), tts, { lang: 'en', signal: ac.signal, onSentence: (s) => { seen.push(s.sentence); } });
    expect(out).toEqual([]);
    expect(seen).toEqual([]);
  });

  it('treats a synthesis that rejects because of the abort as the end of the turn, not an error', async () => {
    const ac = new AbortController();
    const tts: StreamingTts = { name: 'abortable', speak: async () => { ac.abort(); throw new Error('aborted'); } };
    await expect(streamTurn(tokensOf(['One.']), tts, { lang: 'en', signal: ac.signal })).resolves.toEqual([]);
    const broken: StreamingTts = { name: 'broken', speak: async () => { throw new Error('voice down'); } };
    await expect(streamTurn(tokensOf(['One.']), broken, { lang: 'en' })).rejects.toThrow('voice down');
  });

  it('refuses inherited object names as tool or slot names', () => {
    const ctx = toolCtx();
    for (const name of ['constructor', 'toString', '__proto__']) {
      expect(() => runBotTool(ctx, name, {})).toThrow(/Unknown bot tool/);
    }
    expect(() => runBotTool(ctx, 'update_slots', { slot: '__proto__', value: 'x' })).toThrow(/slot name/);
  });
});
