/* A model trained on the broker's own renewals reaches the place the server reads it. tools/ml/install_model.py writes
   src/core/scoring/model.ts (and the screens' copy) from what tools/ml/train.py makes; here it installs the current
   model into a scratch folder, and the file it writes must be this module's model, marked by where it came from. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCORE_MODEL } from './model.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const python = spawnSync('python3', ['--version']).status === 0;

describe.skipIf(!python)('tools/ml/install_model.py', () => {
  function installed(model: object): { ts: string; js: string } {
    const dir = mkdtempSync(join(tmpdir(), 'hd-model-'));
    const src = join(dir, 'score-model.js');
    writeFileSync(src, '/* test */\nconst SCORE_MODEL = ' + JSON.stringify(model) + ';\n');
    const r = spawnSync('python3', [join(ROOT, 'tools/ml/install_model.py'), src, '--root', dir], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    return { ts: readFileSync(join(dir, 'src/core/scoring/model.ts'), 'utf8'), js: readFileSync(join(dir, 'web-src/js/score-model.js'), 'utf8') };
  }
  const objectIn = (ts: string): Record<string, unknown> => JSON.parse(/export const SCORE_MODEL: ScoreModel = (\{[\s\S]*\});\s*$/.exec(ts)![1]!);

  it('writes the path the server reads, in the same shape, and the made-up history stays marked as made up', () => {
    const { trainedOn: _t, ...browser } = SCORE_MODEL;
    const out = installed(browser);
    expect(objectIn(out.ts)).toEqual(SCORE_MODEL);
    expect(out.ts).toContain("import type { ScoreModel } from './model-types.js';");
    expect(out.js).toContain('const SCORE_MODEL = ');
  });

  it('marks a model trained on the broker\'s own renewals as such', () => {
    const { trainedOn: _t, ...browser } = SCORE_MODEL;
    const out = installed({ ...browser, synthetic: false, source: 'Your history: renewals-2025.csv' });
    expect(objectIn(out.ts).trainedOn).toBe('your_history');
    expect(out.ts).toMatch(/trained on the broker's own past renewals/);
  });

  it('is what train_on_your_data.py --use-in-page runs', () => {
    const script = readFileSync(join(ROOT, 'tools/ml/train_on_your_data.py'), 'utf8');
    expect(script).toMatch(/install_model\.install\(/);
    expect(readFileSync(join(ROOT, 'tools/ml/install_model.py'), 'utf8')).toMatch(/SERVER_MODEL = os\.path\.join\('src', 'core', 'scoring', 'model\.ts'\)/);
  });
});
