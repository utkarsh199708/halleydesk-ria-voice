/* RR-306 to RR-310, RR-313 to RR-318: the Live call board. call.js and live/callboard.js are plain
   browser scripts sharing one scope, so they run here in a vm sandbox with the globals they touch
   stubbed; the test drives the same functions the live events call and reads the markup. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const callJs = readFileSync(new URL('../../web-src/js/call.js', import.meta.url), 'utf8');
const boardJs = readFileSync(new URL('../../web-src/js/live/callboard.js', import.meta.url), 'utf8');

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function board(o: { calls?: unknown[]; leads?: unknown[] } = {}) {
  const sandbox: Record<string, unknown> = {
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    $: () => null, $$: () => [],
    renderLiveDot() {}, liveSyncSoon() {}, liveShowError() {}, toast() {},
    LIVE: { inflight: {} },
    getPolicy: () => null,
    esc,
    displayText: (t: string) => t,
    mmss: (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'),
    langName: (c: string) => (c === 'hi' ? 'Hindi' : c),
    toneClass: (t: string) => 'p-' + t,
    outcomeMark: (c: string) => '<span class="pill">' + c + '</span>',
    OUTCOMES: { not_interested: { label: 'Not interested' }, callback_requested: { label: 'Callback requested' } },
    S: { ui: { tab: 'log' }, live: { simulator: false, calls: [] }, calls: o.calls ?? [], leads: o.leads ?? [] },
    RV: { stop() {}, sync() {} },
    CONFIG: { agentVoiceName: 'Ria' },
    api: async () => ({}),
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(callJs, ctx, { filename: 'call.js' });
  vm.runInContext(boardJs, ctx, { filename: 'callboard.js' });
  const run = (code: string): unknown => vm.runInContext(code, ctx);
  const ev = (event: string, data: unknown) => run('liveCallEvent(' + JSON.stringify({ callId: 'C1', policyNo: 'P1', event, data }) + ')');
  run('lcCall("C1","P1").mine = true');
  return { run, ev };
}

describe('RR-307 live transcript', () => {
  it('partial words show while the customer speaks and the final replaces them', () => {
    const { run, ev } = board();
    ev('answered', {});
    ev('partial_transcript', { text: 'haan maine dekha' });
    expect(run('lcTranscript(LC.calls.C1)')).toContain('haan maine dekha');
    ev('heard', { text: 'Haan, maine lead dekha tha.' });
    const html = run('lcTranscript(LC.calls.C1)') as string;
    expect(html).not.toContain('cl-partial');
    expect(html).toContain('Haan, maine lead dekha tha.');
  });

  it('an interrupted line shows only what she said', () => {
    const { run, ev } = board();
    ev('line', { key: 'ask', text: 'What budget do you have in mind each month?', at: 3 });
    ev('state', { state: 'interrupted', key: 'ask', spoken: 'What budget do you…' });
    const html = run('lcTranscript(LC.calls.C1)') as string;
    expect(html).toContain('What budget do you…');
    expect(html).not.toContain('in mind each month');
    expect(html).toContain('Cut off by the customer');
  });

  it('Hinglish keeps the language mark of the line', () => {
    const { run, ev } = board();
    ev('line', { key: 'k', text: 'Aapko aur leads chahiye?', lang: 'hi', at: 1 });
    expect(run('lcTranscript(LC.calls.C1)')).toContain('lang="hi">Aapko aur leads chahiye?');
  });
});

describe('RR-308 reply time', () => {
  it('each agent turn shows its milliseconds and the average leaves out the cached greeting', () => {
    const { run, ev } = board();
    ev('line', { key: 'open1', text: 'Hello', at: 0 });
    ev('turn_latency', { latencyMs: 90, cached: true });
    ev('heard', { text: 'hi' });
    ev('turn_latency', { latencyMs: 612 }); // arrives before the line it measured
    ev('line', { key: 'q1', text: 'Did you see the lead?', at: 4 });
    ev('heard', { text: 'yes' });
    ev('line', { key: 'q2', text: 'Want more?', at: 8, latencyMs: 800 });
    const html = run('lcTranscript(LC.calls.C1)') as string;
    expect(html).toContain('612 ms');
    expect(html).toContain('800 ms');
    expect(html).toContain('90 ms, cached');
    expect(run('JSON.stringify(cbAvgLatency(LC.calls.C1))')).toBe('{"avg":706,"n":2}');
    expect(run('cbAvgHtml(LC.calls.C1)')).toContain('Average reply 706 ms over 2 turns');
  });
});

describe('RR-309 qualification panel', () => {
  it('a slot turns green with the quoted words; a correction updates value and quote', () => {
    const { run, ev } = board();
    ev('slot_updated', { slot: 'budget', value: '3000', quote: 'teen hazaar', confidence: 0.9 });
    let html = run('cbQualHtml(LC.calls.C1)') as string;
    expect(html).toMatch(/<li class="is-on" data-slot="budget">.*<b class="cb-sv">3000<\/b><q class="cb-quote">teen hazaar<\/q>/);
    expect(html).toContain('1 of 5 answered');
    ev('slot_updated', { slot: 'budget', value: '5000', quote: 'nahi, paanch hazaar' });
    html = run('cbQualHtml(LC.calls.C1)') as string;
    expect(html).toContain('5000');
    expect(html).toContain('nahi, paanch hazaar');
    expect(html).not.toContain('teen hazaar');
    expect(html).toContain('Corrected');
  });

  it('a low-confidence answer says so; the decision shows the deciding rule', () => {
    const { run, ev } = board();
    ev('slot_updated', { slot: 'is_decision_maker', value: false, quote: 'my brother decides', confidence: 0.6,
      qualification: { status: 'not_qualified', rule: 'is the decision maker must be yes', reason: 'not the decision maker' } });
    const html = run('cbQualHtml(LC.calls.C1)') as string;
    expect(html).toContain('Not sure, confidence 60%');
    expect(html).toContain('<b>Not qualified</b><span>Reason: not the decision maker</span><span>Rule: is the decision maker must be yes</span>');
  });
});

describe('RR-306 and RR-310 lead card, gauge and score changes', () => {
  const lead = { id: 'L1', policyNo: 'P1', business: 'Sharma Traders', city: 'Pune', category: 'Movers', source: 'Website form', lastEvent: 'Opened the lead email today' };
  const policy = 'var pol = { no: "P1", name: "Ravi Sharma", lang: "hi" };';

  it('the card matches the lead and the gauge follows the live score with its label', () => {
    const { run, ev } = board({ leads: [lead] });
    run(policy);
    let html = run('cbLeadHtml(pol, LC.calls.C1)') as string;
    for (const s of ['Ravi Sharma', 'Sharma Traders', 'Pune', 'Movers', 'Hindi', 'Website form', 'Opened the lead email today', 'Not scored yet']) expect(html).toContain(s);
    ev('score_changed', { score: 45, delta: 45, reason: 'wants more leads' });
    html = run('cbLeadHtml(pol, LC.calls.C1)') as string;
    expect(html).toContain('Lead score 45 of 100, Warm');
    ev('score_changed', { score: 75, delta: 30, reason: 'decision maker' });
    expect(run('cbLeadHtml(pol, LC.calls.C1)')).toContain('Lead score 75 of 100, Hot');
  });

  it('changes are listed in order, add up to the score and a reversal is negative', () => {
    const { run, ev } = board();
    ev('score_changed', { score: 20, delta: 20, reason: 'wants more leads' });
    ev('score_changed', { score: 35, delta: 15, reason: 'decision maker' });
    ev('score_changed', { score: 15, reason: 'not the decision maker after all' });
    const ch = run('JSON.stringify(LC.calls.C1.cb.changes)') as string;
    expect(JSON.parse(ch)).toEqual([
      { points: 20, reason: 'wants more leads' }, { points: 15, reason: 'decision maker' }, { points: -20, reason: 'not the decision maker after all' },
    ]);
    expect(run('LC.calls.C1.cb.score')).toBe(15);
    const html = run('cbChangesHtml(LC.calls.C1)') as string;
    expect(html.indexOf('+20')).toBeLessThan(html.indexOf('+15'));
    expect(html).toContain('<li class="cb-neg"><span class="num">−20</span>');
  });
});

describe('RR-313 to RR-316 after the call', () => {
  const summary = {
    lines: ['Saw the lead.', 'Wants more leads.', 'Owns the business.'], source: 'data', notice: 'The summary model is not connected. These lines are written from the answers and the outcome.',
    outcome: { code: 'QUALIFIED_ADVISOR', label: 'Qualified, advisor offered', rule: 'Qualified because saw the lead', reason: null, timeToQualifySec: 58, timeText: 'Qualified in 58 s' },
    score: { score: 100, label: 'Hot', reasons: [{ points: 60, reason: 'a' }, { points: 55, reason: 'b' }, { points: -15, reason: 'Capped at 100' }] },
    slots: [], stats: { durationSec: 4, turns: 1, avgLatencyMs: null, p95LatencyMs: null, interruptions: 0 },
  };

  it('while the summary is written the stage says so; then it shows lines, notice, outcome, score and figures', () => {
    const { run, ev } = board();
    ev('ended', { outcome: 'callback_requested' });
    expect(run('cbPostHtml(LC.calls.C1)')).toContain('within 10 seconds');
    ev('call_summary', summary);
    const html = run('cbPostHtml(LC.calls.C1)') as string;
    expect(html).toContain('not connected');
    expect(html).toContain('<li>Owns the business.</li>');
    expect(html).toContain('Qualified in 58 s');
    expect(html).toContain('Qualified because saw the lead');
    expect(html).toContain('−15</td><td>Capped at 100');
    expect(html).toContain('<td class="num">100</td><td>Final score');
    expect(html).toContain('Not measured');
    expect(html).not.toMatch(/NaN|undefined/);
  });

  it('a not-qualified outcome shows the reason', () => {
    const { run, ev } = board();
    ev('ended', {});
    ev('call_summary', { ...summary, outcome: { code: 'NOT_QUALIFIED', label: 'Not qualified', rule: 'Not qualified because budget', reason: 'no budget', timeText: null } });
    expect(run('cbPostHtml(LC.calls.C1)')).toContain('Reason: no budget');
  });

  it('a reloaded screen takes the summary from the call record', () => {
    const { run, ev } = board({ calls: [{ id: 'C1', postCall: summary }] });
    ev('ended', {});
    expect(run('cbPostHtml(LC.calls.C1)')).toContain('Saw the lead.');
  });
});

describe('RR-317 replay', () => {
  it('lines carry their time; a click on a line plays from there; without a recording nothing seeks', () => {
    const { run, ev } = board();
    ev('line', { key: 'k', text: 'Hello', at: 12.5 });
    expect(run('lcTranscript(LC.calls.C1)')).toContain('data-at="12.5"');
    expect(run('cbSeek({ dataset: { at: "12.5" } })')).toBe(false);
    run('lcRecAudio = { el: { currentTime: 0, paused: true, play() { this.paused = false; } } }');
    expect(run('cbSeek({ dataset: { at: "12.5" } })')).toBe(true);
    expect(run('lcRecAudio.el.currentTime')).toBe(12.5);
    expect(run('lcRecAudio.el.paused')).toBe(false);
  });
});

describe('RR-318 today\'s calls', () => {
  it('an empty day shows the empty state', () => {
    const { run } = board();
    expect(run('cbTodayHtml()')).toContain('No calls yet today.');
  });
  it('lists today\'s calls with outcomes; qualified count and average reply are right', () => {
    const calls = [
      { id: 'A', today: true, at: '2026-12-10T10:00:00+05:30', clock: '10:00 AM', name: 'Ravi', dur: '1:02', outcome: 'callback_requested',
        postCall: { outcome: { code: 'QUALIFIED_ADVISOR', label: 'Qualified, advisor offered' }, stats: { avgLatencyMs: 600 } } },
      { id: 'B', today: true, at: '2026-12-10T11:00:00+05:30', clock: '11:00 AM', name: 'Meena', dur: '0:20', outcome: 'not_interested',
        log: [{ t: 'line', who: 'agent', text: 'x', latencyMs: 800 }] },
      { id: 'X', today: false, at: '2026-12-09T11:00:00+05:30', name: 'Old', outcome: 'not_interested' },
    ];
    const { run } = board({ calls });
    const html = run('cbTodayHtml()') as string;
    expect(html).toContain('Ravi');
    expect(html).toContain('Meena');
    expect(html).not.toContain('Old');
    expect(html).toContain('Qualified, advisor offered');
    expect(html).toContain('<dd class="fig" id="cbQualified">1</dd>');
    expect(html).toContain('<dd class="fig" id="cbTodayAvg">700 ms</dd>');
  });
});
