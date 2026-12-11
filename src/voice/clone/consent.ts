/* Voice-clone consent and the voice catalogue (RR-270).

   Rules this module enforces, so that they are not left to someone remembering them:
     - a cloned voice exists only for a person who signed a note covering purpose, where the
       voice is used and the right to withdraw (the note itself is kept by the broker; this record
       holds its reference and the facts that were signed)
     - the person is a team member or the client's own sales person, and the audio was recorded
       for this purpose: never a public clip, never a celebrity, never someone who did not sign
     - every voice id the product may speak with is either a stock voice from the catalogue or a
       clone with an active consent record
     - when consent is withdrawn the clone is deleted at the vendor, the record says so, and the
       configuration falls back to the stock voice

   What cannot be checked by code: that the person named is who they say they are, and that the
   signed note exists. The record carries a reference to it for the person who audits. */
import { z } from 'zod';
import { NotConfiguredError } from '../contracts.js';

const IST_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?\+05:30$/;

export const ConsentRecordSchema = z.object({
  /** the vendor's id of the cloned voice */
  voiceId: z.string().trim().min(1).max(100),
  ownerName: z.string().trim().min(2).max(120),
  ownerRole: z.enum(['team_member', 'client_sales_person']),
  purpose: z.string().trim().min(10).max(500),
  /** where the voice is used, e.g. "renewal calls for <broker>" */
  usedWhere: z.array(z.string().trim().min(3).max(200)).min(1),
  /** the signed note says the owner may withdraw at any time and the clone is then deleted */
  rightToWithdrawStated: z.literal(true),
  deletedIfWithdrawn: z.literal(true),
  /** the audio was recorded by the owner for this purpose, not taken from public clips */
  audioSource: z.literal('recorded_for_this_purpose'),
  /** where the signed note is kept: a file path in the broker's records or a document id */
  signedNoteRef: z.string().trim().min(3).max(300),
  signedAt: z.string().regex(IST_TIME, 'must be an India time stamp ending +05:30'),
  status: z.enum(['active', 'withdrawn']),
  withdrawnAt: z.string().regex(IST_TIME).optional(),
}).strict().superRefine((r, ctx) => {
  if (r.status === 'withdrawn' && !r.withdrawnAt) ctx.addIssue({ code: 'custom', path: ['withdrawnAt'], message: 'a withdrawn record needs the time it was withdrawn' });
});
export type ConsentRecord = z.infer<typeof ConsentRecordSchema>;

export const StockVoiceSchema = z.object({
  voiceId: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(80),
  vendor: z.string().trim().min(1).max(40),
}).strict();
export type StockVoice = z.infer<typeof StockVoiceSchema>;

export const VoiceCatalogueSchema = z.object({
  stock: z.array(StockVoiceSchema).min(1),
  clones: z.array(ConsentRecordSchema),
  /** the voice used when a clone is not authorised or has been withdrawn: a stock voice id */
  fallback: z.string().trim().min(1),
  /** the voice the product speaks with now: a stock voice id or a consented clone id */
  active: z.string().trim().min(1),
}).strict();
export type VoiceCatalogue = z.infer<typeof VoiceCatalogueSchema>;

/** thrown when a voice is used that is not in the catalogue or has no active consent */
export class UnauthorisedVoiceError extends Error {
  constructor(public voiceId: string, why: string) {
    super('voice ' + voiceId + ' cannot be used: ' + why);
    this.name = 'UnauthorisedVoiceError';
  }
}

export function parseVoiceCatalogue(input: unknown): VoiceCatalogue {
  const r = VoiceCatalogueSchema.safeParse(input);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new RangeError('voice catalogue: ' + i.path.join('.') + ': ' + i.message);
  }
  const c = r.data;
  const stockIds = new Set(c.stock.map(s => s.voiceId));
  const cloneIds = c.clones.map(x => x.voiceId);
  if (new Set(cloneIds).size !== cloneIds.length) throw new RangeError('voice catalogue: a voice id has two consent records');
  for (const id of cloneIds) if (stockIds.has(id)) throw new RangeError('voice catalogue: ' + id + ' is both a stock voice and a clone');
  if (!stockIds.has(c.fallback)) throw new RangeError('voice catalogue: the fallback voice must be a stock voice');
  authorise(c, c.active);
  return c;
}

export type AuthorisedVoice = { kind: 'stock'; stock: StockVoice } | { kind: 'clone'; consent: ConsentRecord };

/** the one question every use of a voice id must pass */
export function authorise(c: VoiceCatalogue, voiceId: string): AuthorisedVoice {
  const stock = c.stock.find(s => s.voiceId === voiceId);
  if (stock) return { kind: 'stock', stock };
  const consent = c.clones.find(x => x.voiceId === voiceId);
  if (!consent) throw new UnauthorisedVoiceError(voiceId, 'it is neither a stock voice nor a clone with a consent record');
  if (consent.status !== 'active') throw new UnauthorisedVoiceError(voiceId, 'consent was withdrawn');
  return { kind: 'clone', consent };
}

/** every voice id named in configuration must pass; returns the ones that do not */
export function unauthorisedVoices(c: VoiceCatalogue, configured: readonly string[]): string[] {
  const bad: string[] = [];
  for (const id of configured) {
    try { authorise(c, id); } catch { bad.push(id); }
  }
  return bad;
}

/** the voice to use now: the active one, or the stock fallback if the active one is not authorised */
export function resolveVoice(c: VoiceCatalogue): { voiceId: string; fellBack: boolean } {
  try {
    authorise(c, c.active);
    return { voiceId: c.active, fellBack: false };
  } catch {
    return { voiceId: c.fallback, fellBack: true };
  }
}

/* ---------- creating and deleting clones at a vendor ---------- */

export interface CloneVendor {
  readonly name: string;
  /** upload samples and return the new voice's id */
  createInstantClone(req: { name: string; samples: Buffer[] }): Promise<{ voiceId: string }>;
  deleteVoice(voiceId: string): Promise<void>;
}

/** The vendor is asked to make a clone only when a signed, active consent for it is in hand. The
    consent record must be for a voice id that does not exist yet, so it is supplied without one
    and completed with the vendor's id afterwards. */
export type NewConsent = Omit<ConsentRecord, 'voiceId' | 'status' | 'withdrawnAt'>;

export async function createCloneWithConsent(
  vendor: CloneVendor,
  catalogue: VoiceCatalogue,
  consent: NewConsent | undefined,
  samples: Buffer[],
): Promise<{ catalogue: VoiceCatalogue; voiceId: string }> {
  if (!consent) throw new UnauthorisedVoiceError('(new clone)', 'no signed consent is on file; get the voice owner to sign before any clone is created');
  // validated before anything leaves this machine
  const check = ConsentRecordSchema.safeParse({ ...consent, voiceId: 'pending', status: 'active' });
  if (!check.success) throw new RangeError('consent record: ' + check.error.issues[0].path.join('.') + ': ' + check.error.issues[0].message);
  if (!samples.length || samples.some(s => s.length === 0)) throw new RangeError('no audio samples to clone');
  const made = await vendor.createInstantClone({ name: consent.ownerName, samples });
  const record: ConsentRecord = { ...consent, voiceId: made.voiceId, status: 'active' };
  return { voiceId: made.voiceId, catalogue: { ...catalogue, clones: [...catalogue.clones, record] } };
}

/** Withdrawal drill: delete the clone at the vendor, mark the record, and make the configuration
    use the stock voice. If the vendor delete fails the record is still marked withdrawn (so the
    voice is no longer used here) and the error is returned for the person to retry. */
export async function withdrawConsent(
  vendor: CloneVendor,
  catalogue: VoiceCatalogue,
  voiceId: string,
  nowIst: string,
): Promise<{ catalogue: VoiceCatalogue; deletedAtVendor: boolean; error?: string }> {
  const rec = catalogue.clones.find(x => x.voiceId === voiceId);
  if (!rec) throw new UnauthorisedVoiceError(voiceId, 'there is no consent record to withdraw');
  const next: VoiceCatalogue = {
    ...catalogue,
    clones: catalogue.clones.map(x => (x.voiceId === voiceId ? { ...x, status: 'withdrawn', withdrawnAt: nowIst } : x)),
    active: catalogue.active === voiceId ? catalogue.fallback : catalogue.active,
  };
  try {
    await vendor.deleteVoice(voiceId);
    return { catalogue: next, deletedAtVendor: true };
  } catch (e) {
    return { catalogue: next, deletedAtVendor: false, error: (e as Error).message };
  }
}

/** a real vendor is not connected here; this is what is raised until an account exists */
export function cloneVendorNotConfigured(vendor: string): CloneVendor {
  const fail = (): never => { throw new NotConfiguredError(vendor + ' account and API key for voice cloning'); };
  return { name: vendor, createInstantClone: async () => fail(), deleteVoice: async () => fail() };
}
