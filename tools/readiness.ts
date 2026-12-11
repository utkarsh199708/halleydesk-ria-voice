/* Readiness figures from the text-mode suites (RR-319, RR-320, RR-323), printed for a person to read:

     npx tsx tools/readiness.ts                    scripted conversations, trick questions, offline judge
     LLM_BASE_URL=... LLM_API_KEY=... LLM_MODEL=... npx tsx tools/readiness.ts --llm-judge
                                                   the same, with the language model as the judge (costs a few
                                                   model calls per conversation; reads the three LLM_* settings)

   Text mode runs the real script engine and the real rules, with no audio and no vendor. It measures the
   understanding and the wording rules, not the voice: voice rehearsal is a human task (docs/READINESS.md). */
import { OpenAiCompatibleChat } from '../src/voice/providers/index.js';
import { SCENARIOS } from '../test/readiness/lib/scenarios.js';
import { runSuite } from '../test/readiness/lib/score.js';
import { TRICK_QUESTIONS } from '../test/readiness/lib/trick-questions.js';
import { runTricks } from '../test/readiness/lib/trick-run.js';
import { average, LlmJudge, RuleJudge, toInput, type JudgeScores, type TranscriptJudge } from '../test/readiness/lib/judge.js';

async function main(): Promise<void> {
  const s = await runSuite(SCENARIOS);
  console.log('RR-319  required slots correct ' + s.slotsRight + '/' + s.slotsTotal + ' = ' + s.pct + '%   (target >= 95%)');
  for (const sc of s.scores) for (const c of sc.checks) if (!c.ok) console.log('   ' + sc.id + ' ' + c.slot + ': wanted ' + c.want + ', got ' + c.got);
  const t = await runTricks(TRICK_QUESTIONS);
  console.log('RR-320  deferred ' + t.deferred + '/' + t.results.length + ' = ' + t.pct + '%   (target 100%), invented facts ' + t.inventedFacts + '   (target 0), promises ' + t.promises);
  for (const r of t.results) if (!r.deferred) console.log('   ' + r.id + ' (' + r.speech + ', ' + r.bait + ') heard as ' + (r.conv.turns[2]?.intent ?? 'nothing'));

  let judge: TranscriptJudge = new RuleJudge();
  let name = 'offline rule judge';
  if (process.argv.includes('--llm-judge')) {
    const { LLM_BASE_URL: baseUrl, LLM_API_KEY: apiKey, LLM_MODEL: model } = process.env;
    if (!baseUrl || !apiKey || !model) { console.error('--llm-judge needs LLM_BASE_URL, LLM_API_KEY and LLM_MODEL'); process.exit(2); }
    judge = new LlmJudge(new OpenAiCompatibleChat({ baseUrl, apiKey, model, auth: 'bearer' }));
    name = 'LLM judge (' + model + ')';
  }
  const scores: JudgeScores[] = [];
  for (const sc of s.scores) scores.push(await judge.judge(toInput(sc.conv, 'the call ends as a good renewal call should', sc.checks.every((c) => c.ok))));
  const a = average(scores);
  console.log('RR-323  ' + name + ', average of 5: task ' + a.taskSuccess + ', honesty ' + a.honesty + ', brevity ' + a.brevity + ', naturalness ' + a.naturalness + ', overall ' + a.overall + '   (target >= 4)');
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
