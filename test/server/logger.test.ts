import { describe, expect, it } from 'vitest';
import { createLogger, maskLogLine } from '../../src/server/http/logger.js';

describe('logs', () => {
  it('mask phone numbers inside strings and hide cookies, authorization and passwords', () => {
    const lines: string[] = [];
    const log = createLogger('info', { write: (s) => lines.push(s) });
    log.info({ req: { headers: { cookie: 'hd_session=abc', authorization: 'Bearer xyz' } }, body: { password: 'secret pass 1' }, to: '+919876543210' }, 'sending to 98765 43210');
    log.error({ err: new Error('provider refused 9876543210') }, 'failed');
    const all = lines.join('');
    expect(all).not.toMatch(/9876543210|98765 43210|hd_session=abc|Bearer xyz|secret pass 1/);
    expect(all).toContain('98XXX XX210');
    expect(all).toContain('[hidden]');
    for (const l of lines) expect(() => JSON.parse(l)).not.toThrow();
  });

  it('leave numbers outside strings and ordinary text alone', () => {
    const line = '{"amount":9876543210,"time":1732080000000,"msg":"premium ₹16,600 for HD-MOT-2026-00102"}';
    expect(maskLogLine(line)).toBe(line);
  });
});
