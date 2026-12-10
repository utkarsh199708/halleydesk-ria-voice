/* Customer list import and file downloads.

   The import runs the command `import.load`. The full phone numbers it returns under
   `secrets` go into the phone vault inside the same transaction and are never sent back.
   Every download, including the file of rejected rows, is written to the Activity log
   before the file is sent. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { demoDataRefusal, nonDemoNumbers } from '../demo-data.js';
import type { AppDeps } from './context.js';
import { actorOf, sendJson } from './context.js';
import { HttpRefusal } from './errors.js';
import { downloadRefusal } from './security.js';
import { maskPhoneNumbers } from '../vault.js';
import { can, seesCall } from '../../core/people/permissions.js';
import { spreadDoNotCall } from '../scheduler/guards.js';

/* Downloads open to every person on the customers they see, like the core's consent.export.
   Every other download needs the export permission (administrator and renewal desk), as the
   core's export.download and the screens do. */
const OPEN_EXPORTS: ReadonlySet<string> = new Set(['consent']);

/* the only recording reference ever written (see erase.ts and the voice session): a file under recordings/, named for the call */
const RECORDING_REF = /^recordings\/[\w.-]+\.wav$/;

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

const secretsSchema = z.array(z.object({ policyNo: z.string().min(1), phoneE164: z.string().min(1) }));
const importJson = z.object({ csv: z.string(), fileName: z.string().max(200).optional() });

function cleanFileName(name: string | undefined, fallback: string): string {
  const base = (name ?? '').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  // the name is kept with the import and written to the Activity log, which never forgets
  const safe = maskPhoneNumbers(base.replace(/[\u0000-\u001f\u007f"]/g, '')).trim().slice(0, 120);
  return safe || fallback;
}

function attachment(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function countRejects(result: Record<string, unknown>, csv: string | undefined): number {
  for (const k of ['rejected', 'rejectCount']) if (typeof result[k] === 'number') return result[k] as number;
  if (Array.isArray(result.rejects)) return result.rejects.length;
  if (!csv) return 0;
  return Math.max(0, csv.split(/\r?\n/).filter((l) => l.trim() !== '').length - 1);
}

export function registerDataRoutes(app: FastifyInstance, deps: AppDeps, now: () => Date): void {
  const { config, runner, vault } = deps;

  app.post('/api/import', { config: { session: true, roles: ['admin'] }, bodyLimit: MAX_IMPORT_BYTES + 64 * 1024 }, async (req, reply) => {
    let csv: string;
    let fileName: string | undefined;
    if (typeof req.body === 'string') {
      csv = req.body;
      fileName = typeof (req.query as Record<string, unknown>).fileName === 'string' ? (req.query as Record<string, string>).fileName : undefined;
    } else {
      const b = importJson.safeParse(req.body);
      if (!b.success) throw new HttpRefusal(400, 'bad_request', 'Send the customer list as CSV text, either as the request body or as {"csv": "...", "fileName": "..."}.');
      csv = b.data.csv;
      fileName = b.data.fileName;
    }
    if (Buffer.byteLength(csv, 'utf8') > MAX_IMPORT_BYTES) throw new HttpRefusal(413, 'too_large', 'The file is larger than 5 MB. Split it into smaller files and import them one after another.');
    if (csv.trim() === '') throw new HttpRefusal(400, 'bad_request', 'The file is empty.');
    const name = cleanFileName(fileName, 'customer-list.csv');
    const actor = actorOf(req);
    // RR-329: a demo or rehearsal server takes made-up or masked numbers only
    if (config.demoDataOnly) {
      const found = nonDemoNumbers(csv, config.demoDataOnly.phonePrefixes);
      if (found.length) {
        await runner.record(actor, 'import', 'Renewal list ' + name + ' refused: ' + found.length + ' phone numbers outside the demo ranges (DEMO_DATA_ONLY).');
        throw new HttpRefusal(422, 'demo_data_only', demoDataRefusal(found));
      }
    }

    const stored: string[] = [];
    const { after } = await runner.runWith('import.load', { csvText: csv, fileName: name }, actor, async (tx, raw) => {
      const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      if (r.secrets !== undefined) {
        const secrets = secretsSchema.safeParse(r.secrets);
        // a malformed list is a fault of the import code: roll back rather than lose numbers
        if (!secrets.success) throw new Error('import.load returned secrets that are not { policyNo, phoneE164 } pairs');
        for (const s of secrets.data) { await vault.put(s.policyNo, s.phoneE164); stored.push(s.policyNo); }
      }
      // the import command names the reject file rejectsCsv
      const rawRejects = typeof r.rejectsCsv === 'string' ? r.rejectsCsv : typeof r.rejectCsv === 'string' ? r.rejectCsv : '';
      const rejectCsv = rawRejects.trim() !== '' ? maskPhoneNumbers(rawRejects) : undefined;
      const { secrets: _s, rejectCsv: _c, rejectsCsv: _c2, ...summary } = r;
      const id = 'imp-' + String(await tx.store.nextId('import_batch')).padStart(5, '0');
      await tx.db.query(
        `INSERT INTO import_batches (id, created_at, by_id, by_name, file_name, summary, reject_count, rejects_csv)
         VALUES ($1, $2::timestamptz, $3, $4, $5, $6::jsonb, $7, $8)`,
        [id, now().toISOString(), actor.id, actor.name, name, JSON.stringify(summary), countRejects(r, rejectCsv), rejectCsv ?? null]);
      return { id, summary, hasRejects: rejectCsv !== undefined };
    });
    /* a number already on another list may belong to a customer who asked not to be called: only the vault can
       tell, so the do-not-call is applied to the new policies on that number now (after the import committed) */
    let sameNumberDnc: string[] = [];
    try {
      sameNumberDnc = await spreadDoNotCall({ runner, vault }, stored);
    } catch (err) {
      req.log.error({ err }, 'policies on a number already on the do-not-call list could not be checked after the import; the scheduler checks again at its next pass');
    }
    return sendJson(req, reply, 200, {
      ok: true,
      result: { ...after.summary, batchId: after.id, ...(sameNumberDnc.length ? { sameNumberDnc } : {}), ...(after.hasRejects ? { rejectsUrl: `/api/import/${after.id}/rejects` } : {}) },
    }, 'import');
  });

  app.get<{ Params: { id: string } }>('/api/import/:id/rejects', { config: { session: true, roles: ['admin'] } }, async (req, reply) => {
    const refused = downloadRefusal(req);
    if (refused) throw new HttpRefusal(403, 'cross_origin', refused);
    const id = req.params.id;
    if (!/^imp-\d{1,12}$/.test(id)) throw new HttpRefusal(404, 'not_found', 'There is no import with this reference.');
    const { rows } = await deps.db.query<{ rejects_csv: string | null; file_name: string }>('SELECT rejects_csv, file_name FROM import_batches WHERE id = $1', [id]);
    const row = rows[0];
    if (!row) throw new HttpRefusal(404, 'not_found', 'There is no import with this reference.');
    if (!row.rejects_csv) throw new HttpRefusal(404, 'not_found', 'Every row of this import was taken; there is no file of rejected rows.');
    const filename = `rejected-rows-${id}.csv`;
    const actor = actorOf(req);
    await runner.record(actor, 'export', `${actor.name} downloaded the rejected rows of the import of ${row.file_name} (${id}).`);
    return reply.status(200).header('content-type', 'text/csv; charset=utf-8').header('content-disposition', attachment(filename)).send(row.rejects_csv);
  });

  app.get<{ Params: { name: string } }>('/api/export/:name', { config: { session: true } }, async (req, reply) => {
    const fn = Object.prototype.hasOwnProperty.call(deps.composition.exportsByName, req.params.name) ? deps.composition.exportsByName[req.params.name] : undefined;
    if (!fn) throw new HttpRefusal(404, 'not_found', 'There is no download with this name.');
    const refused = downloadRefusal(req);
    if (refused) throw new HttpRefusal(403, 'cross_origin', refused);
    const actor = actorOf(req);
    if (!OPEN_EXPORTS.has(req.params.name) && !can(actor.role, 'export')) {
      throw new HttpRefusal(403, 'forbidden', 'Your role cannot download files. Ask the renewal desk or an administrator.');
    }
    const query: Record<string, string> = {};
    for (const [k, v] of Object.entries((req.query ?? {}) as Record<string, unknown>)) if (typeof v === 'string') query[k] = v;
    const t = now();
    const file = await runner.read((store, rules) => fn(store, rules, actor, t, query));
    const filename = cleanFileName(file.filename, req.params.name + '.csv');
    const body = maskPhoneNumbers(file.body);
    if (body !== file.body) req.log.warn({ export: req.params.name }, 'an export contained text that looks like a full phone number; it was masked');
    // written before the file leaves: a download that cannot be recorded does not happen
    await runner.record(actor, 'export', `${actor.name} downloaded ${filename}.`);
    return reply.status(200).header('content-type', file.contentType || 'application/octet-stream').header('content-disposition', attachment(filename)).send(body);
  });

  /* Call recordings (RR-227): the mixed WAV the voice runtime kept for the call, replayed and
     downloaded from the Live call screen. The reference on the record is always
     recordings/<callId>.wav (see erase.ts); anything else is never read. */
  app.get<{ Params: { id: string } }>('/api/calls/:id/recording', { config: { session: true } }, async (req, reply) => {
    const refused = downloadRefusal(req);
    if (refused) throw new HttpRefusal(403, 'cross_origin', refused);
    const id = req.params.id;
    if (!/^[\w.:-]{1,64}$/.test(id)) throw new HttpRefusal(404, 'not_found', 'There is no call with this reference.');
    const actor = actorOf(req);
    const call = await runner.read((store) => store.get('call', id));
    if (!call) throw new HttpRefusal(404, 'not_found', 'There is no call with this reference.');
    const policy = call.policyNo ? await runner.read((store) => store.get('policy', call.policyNo)) : null;
    if (!seesCall(actor, call, policy ?? undefined)) throw new HttpRefusal(403, 'forbidden', 'This call is not one of yours, so you cannot listen to its recording.');
    const ref = typeof call.recordingRef === 'string' && RECORDING_REF.test(call.recordingRef) ? call.recordingRef : null;
    if (!ref) throw new HttpRefusal(404, 'not_found', 'This call has no recording. Calls are recorded only while the server is set to record them.');
    if (!config.dataDir || config.dataDir === ':memory:') throw new HttpRefusal(404, 'not_found', 'This call has no recording. Recordings are not kept on this server.');
    let audio: Buffer;
    try {
      audio = await readFile(join(config.dataDir, ref));
    } catch {
      throw new HttpRefusal(404, 'not_found', 'The recording is no longer kept. Recordings are deleted after ' + config.retention.recordingDays + ' days.');
    }
    // written before the file leaves: a download that cannot be recorded does not happen
    await runner.record(actor, 'export', `${actor.name} downloaded the recording of the call ${id}.`, call.policyNo);
    return reply.status(200).header('content-type', 'audio/wav').header('content-disposition', attachment('call-' + id + '.wav')).send(audio);
  });
}
