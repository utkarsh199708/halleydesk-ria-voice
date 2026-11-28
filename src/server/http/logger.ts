/* Structured logs (pino, one JSON object per line).

   Two protections, because a log line is easy to copy and hard to recall:
   - cookies, authorization headers, passwords and tokens are replaced by "[hidden]";
   - every line passes through a filter that masks anything inside a JSON string that
     looks like an Indian phone number (98XXX XX210) before it is written. The filter works
     on the finished line, so it also covers messages from libraries. */
import { pino, stdSerializers, stdTimeFunctions, type DestinationStream, type Logger } from 'pino';
import { maskPhoneNumbers } from '../vault.js';

const REDACT = [
  'req.headers.cookie', 'req.headers.authorization', 'req.headers["x-api-key"]',
  'headers.cookie', 'headers.authorization', 'res.headers["set-cookie"]',
  'password', 'currentPassword', 'newPassword', 'token',
  '*.password', '*.current', '*.next', '*.currentPassword', '*.newPassword', '*.token', '*.dataKey', '*.apiKey',
];

const JSON_STRING = /"(?:[^"\\]|\\.)*"/g;

/* Addresses can carry secrets: the WhatsApp verify token and the import's file name in the
   query, the Exotel webhook secret and per-call ids in /voice/ paths, the audio socket's
   per-call token. The request log keeps the path without its query, and of a /voice/ path
   only the carrier and the kind of callback. */
export function loggableUrl(url: string | undefined): string | undefined {
  if (typeof url !== 'string') return url;
  const path = url.split('?')[0]!.split('#')[0]!;
  const v = /^\/voice\/([^/]*)(?:\/([^/]*))?/.exec(path);
  if (v) return '/voice/' + v[1] + (v[2] !== undefined ? '/' + v[2] : '') + (path.split('/').length > 4 ? '/[hidden]' : '');
  return path.length > 300 ? path.slice(0, 300) + '...' : path;
}

/** mask phone numbers inside the string values of one JSON log line */
export function maskLogLine(line: string): string {
  return line.replace(JSON_STRING, (s) => maskPhoneNumbers(s));
}

export function maskingStream(out: { write(s: string): unknown } = process.stdout): DestinationStream {
  return { write: (s: string) => { out.write(maskLogLine(s)); } };
}

export function createLogger(level: string, out?: { write(s: string): unknown }): Logger {
  return pino({
    level,
    base: undefined,
    timestamp: stdTimeFunctions.isoTime,
    redact: { paths: REDACT, censor: '[hidden]' },
    serializers: {
      err: stdSerializers.err,
      req: (req: { id?: string; method?: string; url?: string; ip?: string }) => ({ id: req.id, method: req.method, url: loggableUrl(req.url), ip: req.ip }),
      res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
    },
  }, maskingStream(out));
}
