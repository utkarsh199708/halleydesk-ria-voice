import { describe, expect, it } from 'vitest';
import { securityHeaders } from '../../src/server/http/security.js';

describe('permissions policy (RR-228)', () => {
  it('lets only this app use the microphone, and nothing use the camera or location', () => {
    const policy = securityHeaders(true)['permissions-policy']!;
    expect(policy).toContain('microphone=(self)');
    expect(policy).toContain('camera=()');
    expect(policy).toContain('geolocation=()');
  });
});
