import { describe, expect, it } from 'vitest';
import { EarlyRequest } from './early-request.js';

function setup() {
  const started: string[] = [];
  const aborted: string[] = [];
  const er = new EarlyRequest<string>({
    start: (text, signal) => new Promise((resolve, reject) => {
      started.push(text);
      signal.addEventListener('abort', () => { aborted.push(text); reject(new Error('aborted')); });
      setTimeout(() => resolve('reply to ' + text), 5);
    }),
  });
  return { er, started, aborted };
}

describe('early request on a stable partial', () => {
  it('starts before the final once the partial has held, and uses the result when the final matches', async () => {
    const { er, started } = setup();
    er.onPartial('yes please');
    expect(started).toEqual([]);
    er.onPartial('Yes, please');
    expect(started).toHaveLength(1);
    const s = await er.settle('yes please');
    expect(s).toEqual({ value: 'reply to Yes, please', early: true });
  });

  it('cancels when the final differs and returns nothing to play', async () => {
    const { er, aborted } = setup();
    er.onPartial('send the quote'); er.onPartial('send the quote');
    const s = await er.settle('send the quote by whatsapp');
    expect(s).toBeNull();
    expect(aborted).toEqual(['send the quote']);
    expect(er.cancelled).toBe(1);
  });

  it('cancels when the partial changes after the start', async () => {
    const { er, started, aborted } = setup();
    er.onPartial('call me'); er.onPartial('call me');
    er.onPartial('call me tomorrow');
    expect(aborted).toEqual(['call me']);
    er.onPartial('call me tomorrow');
    expect(started).toEqual(['call me', 'call me tomorrow']);
  });

  it('does not start on a single word or an unstable partial', () => {
    const { er, started } = setup();
    er.onPartial('yes'); er.onPartial('yes');
    er.onPartial('call'); er.onPartial('call me'); er.onPartial('call me now');
    expect(started).toEqual([]);
  });

  it('runs each tool call once per turn, so a cancelled request leaves none behind', () => {
    const { er } = setup();
    let calls = 0;
    const call = () => er.once('update_slots:budget=5000', () => ++calls);
    expect(call()).toBe(1);
    expect(call()).toBe(1);
    expect(calls).toBe(1);
    er.reset();
    expect(call()).toBe(2);
  });
});
