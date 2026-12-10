import { describe, expect, it } from 'vitest';
import { NotConfiguredError } from '../contracts.js';
import {
  authorise, cloneVendorNotConfigured, createCloneWithConsent, parseVoiceCatalogue, resolveVoice, unauthorisedVoices,
  UnauthorisedVoiceError, withdrawConsent, type CloneVendor, type NewConsent,
} from './consent.js';

const consent: NewConsent = {
  ownerName: 'A. Sales Person', ownerRole: 'client_sales_person',
  purpose: 'Speak renewal reminder calls for the broker', usedWhere: ['renewal calls for the broker'],
  rightToWithdrawStated: true, deletedIfWithdrawn: true, audioSource: 'recorded_for_this_purpose',
  signedNoteRef: 'records/voice-consent/2026-12-01-a-sales.pdf', signedAt: '2026-12-01T11:00:00+05:30',
};
const base = () => parseVoiceCatalogue({
  stock: [{ voiceId: 'stock-1', name: 'Premium stock voice', vendor: 'vendor' }],
  clones: [], fallback: 'stock-1', active: 'stock-1',
});

class FakeVendor implements CloneVendor {
  readonly name = 'fake';
  created: string[] = [];
  deleted: string[] = [];
  failDelete = false;
  async createInstantClone(): Promise<{ voiceId: string }> { const id = 'clone-' + (this.created.length + 1); this.created.push(id); return { voiceId: id }; }
  async deleteVoice(id: string): Promise<void> { if (this.failDelete) throw new Error('vendor unavailable'); this.deleted.push(id); }
}
const wav = [Buffer.from([1, 2, 3, 4])];

describe('voice-clone consent (RR-270)', () => {
  it('creates no clone without a signed consent on file', async () => {
    const v = new FakeVendor();
    await expect(createCloneWithConsent(v, base(), undefined, wav)).rejects.toThrow(UnauthorisedVoiceError);
    expect(v.created).toHaveLength(0);
  });
  it('refuses consent that lacks withdrawal terms, a public-clip source, a non-IST time or a wrong role', async () => {
    const v = new FakeVendor();
    for (const bad of [
      { ...consent, rightToWithdrawStated: false }, { ...consent, deletedIfWithdrawn: false }, { ...consent, audioSource: 'public_clip' },
      { ...consent, signedAt: '2026-12-01T05:30:00Z' }, { ...consent, ownerRole: 'celebrity' }, { ...consent, signedNoteRef: '' },
    ]) await expect(createCloneWithConsent(v, base(), bad as unknown as NewConsent, wav)).rejects.toThrow(/consent record/);
    expect(v.created).toHaveLength(0);
  });
  it('records the consent against the new voice id', async () => {
    const v = new FakeVendor();
    const out = await createCloneWithConsent(v, base(), consent, wav);
    expect(v.created).toEqual(['clone-1']);
    expect(authorise(out.catalogue, 'clone-1')).toMatchObject({ kind: 'clone', consent: { ownerName: 'A. Sales Person', status: 'active' } });
  });
  it('maps every configured voice id to a consent record or a stock voice', async () => {
    const out = await createCloneWithConsent(new FakeVendor(), base(), consent, wav);
    expect(unauthorisedVoices(out.catalogue, ['stock-1', 'clone-1'])).toEqual([]);
    expect(unauthorisedVoices(out.catalogue, ['stock-1', 'celebrity-voice', 'clone-9'])).toEqual(['celebrity-voice', 'clone-9']);
    expect(() => parseVoiceCatalogue({ ...out.catalogue, active: 'unknown' })).toThrow(UnauthorisedVoiceError);
  });
  it('withdrawal drill: clone deleted at the vendor and configuration falls back to stock', async () => {
    const v = new FakeVendor();
    const made = await createCloneWithConsent(v, base(), consent, wav);
    const active = parseVoiceCatalogue({ ...made.catalogue, active: 'clone-1' });
    expect(resolveVoice(active)).toEqual({ voiceId: 'clone-1', fellBack: false });
    const w = await withdrawConsent(v, active, 'clone-1', '2026-12-10T10:00:00+05:30');
    expect(w.deletedAtVendor).toBe(true);
    expect(v.deleted).toEqual(['clone-1']);
    expect(w.catalogue.active).toBe('stock-1');
    expect(resolveVoice(w.catalogue)).toEqual({ voiceId: 'stock-1', fellBack: false });
    expect(() => authorise(w.catalogue, 'clone-1')).toThrow(/withdrawn/);
  });
  it('stops using a voice even when the vendor delete fails, and says so', async () => {
    const v = new FakeVendor();
    const made = await createCloneWithConsent(v, base(), consent, wav);
    v.failDelete = true;
    const w = await withdrawConsent(v, { ...made.catalogue, active: 'clone-1' }, 'clone-1', '2026-12-10T10:00:00+05:30');
    expect(w.deletedAtVendor).toBe(false);
    expect(w.error).toMatch(/unavailable/);
    expect(resolveVoice(w.catalogue).voiceId).toBe('stock-1');
  });
  it('falls back when the active clone is no longer authorised', async () => {
    const made = await createCloneWithConsent(new FakeVendor(), base(), consent, wav);
    const withdrawn = { ...made.catalogue, active: 'clone-1', clones: made.catalogue.clones.map(c => ({ ...c, status: 'withdrawn' as const, withdrawnAt: '2026-12-10T10:00:00+05:30' })) };
    expect(resolveVoice(withdrawn)).toEqual({ voiceId: 'stock-1', fellBack: true });
  });
  it('needs an account before a real vendor can be used', async () => {
    await expect(cloneVendorNotConfigured('ElevenLabs').createInstantClone({ name: 'x', samples: wav })).rejects.toThrow(NotConfiguredError);
  });
});
