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
export declare function fetchServer(): Promise<number>;
export declare function startDev(port: number): Promise<number>;
