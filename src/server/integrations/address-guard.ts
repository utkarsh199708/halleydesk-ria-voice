/* Which network addresses an API connection may reach.

   A connection's address is typed by an administrator and the request is made by the server,
   from inside the broker's network. Without a check, a connection could read the cloud's
   instance metadata (169.254.169.254 holds credentials), the database, or any internal
   service. Every address a host name resolves to is checked, and the request then connects
   to exactly the addresses that were checked (http-tool.ts), so a name that resolves to a
   public address first and a private one later cannot slip through.

   Refused: private (10/8, 172.16/12, 192.168/16), loopback (127/8, ::1), link-local
   (169.254/16, fe80::/10), carrier-grade NAT (100.64/10, also Alibaba's metadata address),
   "this network" (0/8, ::), multicast (224/4, ff00::/8), reserved and broadcast (240/4),
   documentation and benchmarking ranges, IPv6 unique-local (fc00::/7, holds AWS's IPv6
   metadata fd00:ec2::254) and site-local (fec0::/10), and IPv6 forms that carry an IPv4
   address inside (::ffff:a.b.c.d mapped, ::a.b.c.d compatible, 64:ff9b::/96 NAT64,
   2002::/16 6to4), which are judged by the IPv4 address they carry. */
import { isIP } from 'node:net';

/** refused IPv4 ranges: (first address as a 32-bit number, prefix length, what the range is) */
const V4_BLOCKED: Array<[number, number, string]> = [
  [ip4('0.0.0.0'), 8, 'this network'],
  [ip4('10.0.0.0'), 8, 'private'],
  [ip4('100.64.0.0'), 10, 'carrier-grade NAT'],
  [ip4('127.0.0.0'), 8, 'loopback'],
  [ip4('169.254.0.0'), 16, 'link-local'],
  [ip4('172.16.0.0'), 12, 'private'],
  [ip4('192.0.0.0'), 24, 'protocol assignments'],
  [ip4('192.0.2.0'), 24, 'documentation'],
  [ip4('192.88.99.0'), 24, '6to4 relay'],
  [ip4('192.168.0.0'), 16, 'private'],
  [ip4('198.18.0.0'), 15, 'benchmarking'],
  [ip4('198.51.100.0'), 24, 'documentation'],
  [ip4('203.0.113.0'), 24, 'documentation'],
  [ip4('224.0.0.0'), 4, 'multicast'],
  [ip4('240.0.0.0'), 4, 'reserved'],
];

function ip4(a: string): number {
  const p = a.split('.').map(Number);
  return ((p[0]! << 24) >>> 0) + (p[1]! << 16) + (p[2]! << 8) + p[3]!;
}

function inV4(n: number, base: number, bits: number): boolean {
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1)) >>> 0;
  return ((n & mask) >>> 0) === ((base & mask) >>> 0);
}

/** 8 groups of 16 bits; undefined when it is not an IPv6 address */
function v6Groups(addr: string): number[] | undefined {
  let a = addr.toLowerCase();
  const zone = a.indexOf('%');
  if (zone >= 0) a = a.slice(0, zone);
  // a dotted IPv4 tail (::ffff:1.2.3.4) becomes two groups
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (dotted) {
    if (isIP(dotted[1]!) !== 4) return undefined;
    const n = ip4(dotted[1]!);
    a = a.slice(0, -dotted[1]!.length) + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16);
  }
  const halves = a.split('::');
  if (halves.length > 2) return undefined;
  const parse = (s: string) => (s === '' ? [] : s.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)));
  const left = parse(halves[0]!);
  const right = halves.length === 2 ? parse(halves[1]!) : [];
  if ([...left, ...right].some((g) => Number.isNaN(g))) return undefined;
  if (halves.length === 1) return left.length === 8 ? left : undefined;
  const fill = 8 - left.length - right.length;
  if (fill < 1) return undefined;
  return [...left, ...Array(fill).fill(0), ...right];
}

const v4FromGroups = (hi: number, lo: number): string => [hi >>> 8, hi & 0xff, lo >>> 8, lo & 0xff].join('.');

/** why an address may not be called ('private', 'loopback' ...), or null when it is a public address */
export function blockedReason(address: string): string | null {
  const a = address.replace(/^\[|\]$/g, '');
  const kind = isIP(a.includes('%') ? a.slice(0, a.indexOf('%')) : a);
  if (kind === 4) {
    const n = ip4(a);
    if (n === 0xffffffff) return 'broadcast';
    for (const [base, bits, why] of V4_BLOCKED) if (inV4(n, base, bits)) return why;
    return null;
  }
  if (kind !== 6) return 'not an address';
  const g = v6Groups(a);
  if (!g) return 'not an address';
  const zeros = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
  // forms that carry an IPv4 address are judged by that address
  if (zeros(0, 5) && g[5] === 0xffff) return blockedReason(v4FromGroups(g[6]!, g[7]!)) ?? null;            // ::ffff:a.b.c.d
  if (zeros(0, 4) && g[4] === 0xffff && g[5] === 0) return blockedReason(v4FromGroups(g[6]!, g[7]!)) ?? null; // ::ffff:0:a.b.c.d (SIIT)
  if (g[0] === 0x64 && g[1] === 0xff9b && zeros(2, 6)) return blockedReason(v4FromGroups(g[6]!, g[7]!)) ?? null; // NAT64
  if (g[0] === 0x2002) return blockedReason(v4FromGroups(g[1]!, g[2]!)) ?? null;                           // 6to4
  if (zeros(0, 7) && g[7] === 0) return 'this network';
  if (zeros(0, 7) && g[7] === 1) return 'loopback';
  if (zeros(0, 6)) return blockedReason(v4FromGroups(g[6]!, g[7]!)) ?? 'reserved';                          // ::a.b.c.d (compatible)
  const first = g[0]!;
  if ((first & 0xfe00) === 0xfc00) return 'unique-local';
  if ((first & 0xffc0) === 0xfe80) return 'link-local';
  if ((first & 0xffc0) === 0xfec0) return 'site-local';
  if ((first & 0xff00) === 0xff00) return 'multicast';
  if (first === 0x2001 && g[1] === 0x0db8) return 'documentation';
  if (first === 0x0100 && zeros(1, 4)) return 'discard';
  if (first === 0x2001 && g[1]! < 0x0200) return 'protocol assignments';
  return null;
}

export const isBlockedAddress = (address: string): boolean => blockedReason(address) !== null;
