/* Erasing a customer at their request, the part outside the records. The core command records.erase erases what
   the records hold and returns the list of what lives elsewhere: the full number in the phone vault, the spoken
   lines with this customer's details in the audio cache, and the call recordings. This deletes those, after the
   command has committed, and writes one Activity entry that says what was deleted (never the customer's name).
   A part that cannot be deleted is said plainly; running the erasure again tries it again. */
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Actor } from '../core/kernel.js';
import { audioCacheFor } from './wiring/audio.js';
import type { PhoneVault } from './contracts.js';
import type { PlatformRunner } from './runner.js';
import { maskPhoneNumbers } from './vault.js';

export interface EraseDeps {
  runner: Pick<PlatformRunner, 'read' | 'record'>;
  vault: PhoneVault;
  /** DATA_DIR; ':memory:' when there is no data directory (tests, nothing on disk) */
  dataDir: string;
  log?: { error(o: object | string, m?: string): void };
}

export interface OutsideItem { kind: string; id: string; what?: string }

export interface OutsideResult {
  /** true when everything outside the records was deleted */
  complete: boolean;
  deleted: { phone: boolean; audioClips: number; recordings: number };
  failed: { what: string; error: string }[];
  /** one sentence for the person who asked */
  message: string;
}

const RECORDING = /^recordings\/[\w.-]+\.wav$/;

function errText(err: unknown): string {
  return maskPhoneNumbers(err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').slice(0, 200) || 'unknown error';
}

/** what was deleted, as the Activity entry and the reply say it */
function words(r: OutsideResult['deleted']): string {
  const parts = [
    r.phone ? 'the full phone number in the encrypted store' : 'no stored phone number (none was held)',
    r.audioClips + ' cached spoken ' + (r.audioClips === 1 ? 'line' : 'lines') + ' with the customer\'s details',
    r.recordings + ' call ' + (r.recordings === 1 ? 'recording' : 'recordings'),
  ];
  return parts.join(', ');
}

/** Delete what records.erase listed as outside the records, for one policy. Never throws for a failed part. */
export async function eraseOutside(deps: EraseDeps, actor: Actor, policyNo: string, outside: readonly OutsideItem[]): Promise<OutsideResult> {
  const out: OutsideResult = { complete: true, deleted: { phone: false, audioClips: 0, recordings: 0 }, failed: [], message: '' };
  const dir = deps.dataDir && deps.dataDir !== ':memory:' ? deps.dataDir : null;

  /* the full number: the vault is the only place it lives */
  try {
    out.deleted.phone = (await deps.vault.get(policyNo)) !== undefined;
    await deps.vault.remove(policyNo);
  } catch (err) {
    out.deleted.phone = false;
    out.failed.push({ what: 'the full phone number in the encrypted store', error: errText(err) });
  }

  /* spoken lines with the customer's details */
  if (dir && existsSync(join(dir, 'audio'))) {
    try {
      out.deleted.audioClips = await audioCacheFor(dir).removeScope('policy:' + policyNo);
    } catch (err) {
      out.failed.push({ what: 'the cached spoken lines with the customer\'s details', error: errText(err) });
    }
  }

  /* recordings: those the plan named, and any file under a call id of this policy (a second run finds them by id,
     because the call records no longer name them) */
  if (dir) {
    const refs = new Set(outside.filter((o) => o.kind === 'recording' && RECORDING.test(o.id)).map((o) => o.id));
    const calls = await deps.runner.read((store) => store.list('call', { where: { policyNo } }));
    for (const c of calls) if (/^[\w.-]+$/.test(c.id)) refs.add('recordings/' + c.id + '.wav');
    for (const ref of refs) {
      const file = join(dir, ref);
      if (!existsSync(file)) continue;
      try {
        await rm(file);
        out.deleted.recordings++;
      } catch (err) {
        out.failed.push({ what: 'the call recording ' + ref.slice('recordings/'.length), error: errText(err) });
      }
    }
  }

  out.complete = out.failed.length === 0;
  const done = 'Deleted outside the records after erasing the customer on policy ' + policyNo + ': ' + words(out.deleted) + '.';
  const text = out.complete ? done
    : done + ' Not deleted: ' + out.failed.map((f) => f.what + ' (' + f.error + ')').join('; ') + '. Run the erasure again to try these again.';
  out.message = text;
  try {
    await deps.runner.record(actor, 'record', text, policyNo);
  } catch (err) {
    deps.log?.error({ policyNo, err: errText(err) }, 'the Activity entry for an erasure could not be written');
    out.complete = false;
    out.failed.push({ what: 'the Activity entry recording this deletion', error: errText(err) });
  }
  return out;
}
