/* Types for server.mjs, so the TypeScript test harness can share its lookup of the server binary. */
export declare const LIVEKIT_VERSION: string;
export declare const DEV_API_KEY: string;
export declare const DEV_API_SECRET: string;
export declare const BIN_DIR: string;
export declare function releaseAsset(platform?: string, arch?: string):
  | { error: string }
  | { error?: undefined; os: string; arch: string; ext: 'zip' | 'tar.gz'; name: string; url: string; checksumsUrl: string };
/** LIVEKIT_SERVER_BIN, then tools/livekit/bin, then the PATH; null when there is none */
export declare function findServerBin(): string | null;
export declare function serverVersion(bin: string): string | null;
/** whether a downloaded archive may be installed, and what to say about it */
export declare function checkDownload(o: { sums: string | null; name: string; actual: string; verify: boolean }): { ok: boolean; message: string };
/** download and install the server; with verify (the default) a checksum that cannot be checked refuses it */
export declare function fetchServer(o?: { verify?: boolean }): Promise<number>;
export declare function startDev(port: number): Promise<number>;
