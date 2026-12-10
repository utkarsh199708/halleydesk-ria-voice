/* RR-220: one press dials once.

   web-src/js/call.js is a plain browser script, so this test runs it in a vm sandbox
   with the globals it touches stubbed. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../web-src/js/call.js', import.meta.url), 'utf8');

function screen() {
  const asked: unknown[] = [];
  const answers: ((r: unknown) => void)[] = [];
  const sandbox: Record<string, unknown> = {
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    $$: () => [],
    $: () => null,
    getPolicy: (no: string) => ({ no, name: no, lang: 'en' }),
    liveLangs: () => [{ code: 'en' }],
    CONFIG: {},
    S: { ui: { tab: 'log' } },
    showTab() {},
    cmd: (_name: string, args: unknown) => {
      asked.push(args);
      return new Promise((resolve) => { answers.push(resolve); });
    },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(source, ctx, { filename: 'call.js' });
  const start = vm.runInContext('(btn) => lcStart("P1", btn, "list")', ctx) as (btn?: unknown) => Promise<void>;
  return { start, asked, answers };
}

describe('RR-220 start call', () => {
  it('a second press while the first is on its way asks nothing', async () => {
    const { start, asked, answers } = screen();
    const first = start();
    await start();
    expect(asked).toHaveLength(1);
    answers[0]!({ ok: false });
    await first;
  });

  it('a refused start can be pressed again', async () => {
    const { start, asked, answers } = screen();
    const first = start();
    answers[0]!({ ok: false });
    await first;
    void start();
    expect(asked).toHaveLength(2);
  });

  it('leaves the button to cmd, which holds it down and gives it back', async () => {
    const { start, answers } = screen();
    const btn = { disabled: false, isConnected: true };
    const first = start(btn);
    expect(btn.disabled).toBe(false); // the stubbed cmd does not touch it, and neither does lcStart
    answers[0]!({ ok: false });
    await first;
  });
});
