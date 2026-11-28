/* Compressed replies. JSON, CSV, HTML, JavaScript and CSS made per request are compressed with brotli (fast
   setting) or gzip, whichever the browser accepts, when they are larger than a small packet. The built web app
   is compressed once at build time and served as it is (@fastify/static preCompressed). Live updates
   (server-sent events) are never compressed: they must reach the browser line by line. */
import { promisify } from 'node:util';
import { brotliCompress, constants as zc, gzip } from 'node:zlib';
import type { FastifyReply, FastifyRequest } from 'fastify';

const br = promisify(brotliCompress);
const gz = promisify(gzip);

/** below this a reply goes as it is: compressing would save less than the headers cost */
export const MIN_COMPRESS_BYTES = 1024;
const TYPES = /^(application\/json|text\/csv|text\/html|text\/css|text\/plain|application\/javascript|text\/javascript)\b/i;

/** the encoding to use for a request: brotli, then gzip, else none (q=0 means refused) */
export function pickEncoding(accept: string | undefined): 'br' | 'gzip' | null {
  if (!accept) return null;
  const offered = new Map<string, number>();
  for (const part of accept.toLowerCase().split(',')) {
    const [name, ...params] = part.trim().split(';');
    const q = params.map((p) => /^\s*q=([\d.]+)/.exec(p)).find(Boolean);
    offered.set(name!.trim(), q ? Number(q[1]) : 1);
  }
  const ok = (n: string) => (offered.get(n) ?? offered.get('*') ?? 0) > 0;
  return ok('br') ? 'br' : ok('gzip') ? 'gzip' : null;
}

export async function compressReply(req: FastifyRequest, reply: FastifyReply, payload: unknown): Promise<unknown> {
  if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;
  if (reply.getHeader('content-encoding')) return payload;
  const type = String(reply.getHeader('content-type') ?? '');
  if (!TYPES.test(type)) return payload;
  const buf = typeof payload === 'string' ? Buffer.from(payload) : payload;
  if (buf.length < MIN_COMPRESS_BYTES) return payload;
  reply.header('vary', 'accept-encoding');
  const enc = pickEncoding(req.headers['accept-encoding']);
  if (!enc) return payload;
  // quality 4 keeps an 8 MB state at tens of milliseconds; the size is within a few per cent of the best setting
  const out = enc === 'br'
    ? await br(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 4, [zc.BROTLI_PARAM_SIZE_HINT]: buf.length } })
    : await gz(buf, { level: 6 });
  reply.header('content-encoding', enc);
  reply.header('content-length', String(out.length));
  return out;
}
