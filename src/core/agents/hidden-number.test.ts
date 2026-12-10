import { describe, expect, it } from 'vitest';
import { keepHiddenTeamNumber } from './commands.js';
import { defaultAgentConfig } from './config.js';

const withNumber = (n: string) => { const c = defaultAgentConfig('renewals', 'scripted', 'A'); return { ...c, transfer: { ...c.transfer, number: n } }; };

describe('the hidden team number sent back by the screens', () => {
  it('keeps the stored number when the hidden form comes back unchanged', () => {
    expect(keepHiddenTeamNumber(withNumber('98XXX XX000'), withNumber('+919800000000')).transfer.number).toBe('+919800000000');
  });
  it('takes a new number typed in full', () => {
    expect(keepHiddenTeamNumber(withNumber('+919811111111'), withNumber('+919800000000')).transfer.number).toBe('+919811111111');
  });
  it('does not keep the stored number for a hidden form of another number', () => {
    expect(keepHiddenTeamNumber(withNumber('97XXX XX123'), withNumber('+919800000000')).transfer.number).toBe('97XXX XX123');
  });
});
