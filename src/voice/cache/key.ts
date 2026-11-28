/* The audio cache key: a hash of everything that changes the sound. */
import { createHash } from 'node:crypto';
import type { LangCode } from '../../core/kernel.js';
import type { AudioFormat } from '../contracts.js';

export function audioKey(voiceId: string, lang: LangCode, format: AudioFormat, textSent: string): string {
  // a separator that cannot appear in the parts keeps ('ab','c') and ('a','bc') apart
  const material = ['v1', voiceId, lang, format.encoding, String(format.sampleRate), textSent.normalize('NFC')].join('\u0000');
  return createHash('sha256').update(material, 'utf8').digest('hex');
}

/** 'shared' or 'policy:<policy number>' */
export function validScope(scope: string): boolean {
  return scope === 'shared' || /^policy:[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(scope);
}
