declare module 'node:test' {
  type TestFn = () => void | Promise<void>;
  export default function test(name: string, fn: TestFn): void;
}

declare module 'node:assert/strict' {
  export function ok(value: unknown, message?: string): asserts value;
  export function equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
  export function notEqual(actual: unknown, expected: unknown, message?: string): void;
  export function deepEqual<T>(actual: unknown, expected: T, message?: string): void;
  export function throws(fn: () => unknown, message?: string | RegExp): void;
  export function match(value: string, regexp: RegExp, message?: string): void;
  const assert: {
    ok: typeof ok;
    equal: typeof equal;
    notEqual: typeof notEqual;
    deepEqual: typeof deepEqual;
    throws: typeof throws;
    match: typeof match;
  };
  export default assert;
}

declare module 'node:url' {
  export function pathToFileURL(path: string): { href: string };
}

declare module 'node:fs' {
  export function existsSync(p: string): boolean;
  export function readdirSync(p: string): string[];
  export function readFileSync(p: string): Uint8Array;
  export function readFileSync(p: string, encoding: 'utf8'): string;
  export function mkdtempSync(prefix: string): string;
  export function writeFileSync(p: string, data: string | Uint8Array): void;
  export function rmSync(p: string, opts?: { recursive?: boolean; force?: boolean }): void;
  const fs: {
    existsSync: typeof existsSync;
    readdirSync: typeof readdirSync;
    readFileSync: typeof readFileSync;
    mkdtempSync: typeof mkdtempSync;
    writeFileSync: typeof writeFileSync;
    rmSync: typeof rmSync;
  };
  export default fs;
}

declare module 'node:os' {
  export function tmpdir(): string;
  const os: { tmpdir: typeof tmpdir };
  export default os;
}

declare module 'node:child_process' {
  export function execFileSync(file: string, args?: string[], opts?: { cwd?: string; encoding?: 'utf8' }): string | Uint8Array;
}

declare module 'node:path' {
  export function resolve(...segments: string[]): string;
  export function join(...segments: string[]): string;
  const path: {
    resolve: typeof resolve;
    join: typeof join;
  };
  export default path;
}

declare module 'node:http' {
  export interface IncomingMessage {
    statusCode?: number;
    headers: Record<string, string | string[] | undefined>;
    on(event: 'data', cb: (chunk: Uint8Array) => void): this;
    on(event: 'end', cb: () => void): this;
    on(event: 'error', cb: (err: unknown) => void): this;
  }
  export interface Server {
    listen(port: number, host: string, cb?: () => void): this;
    address(): { port: number; address: string } | string | null;
    close(cb?: (err?: unknown) => void): this;
  }
  export function request(
    opts: {
      hostname: string;
      port: number;
      path: string;
      method?: string;
      headers?: Record<string, string>;
    },
    cb: (res: IncomingMessage) => void,
  ): {
    on(event: 'error', cb: (err: unknown) => void): void;
    end(): void;
  };
  const http: { request: typeof request };
  export default http;
}

declare module 'node:zlib' {
  export function brotliDecompressSync(buf: Uint8Array): Uint8Array;
  export function gunzipSync(buf: Uint8Array): Uint8Array;
  const zlib: {
    brotliDecompressSync: typeof brotliDecompressSync;
    gunzipSync: typeof gunzipSync;
  };
  export default zlib;
}

declare module '*server.mjs' {
  import type { Server } from 'node:http';
  export const SECURITY_HEADERS: Record<string, string>;
  export function createAppServer(distDir?: string): Server;
}

declare const process: {
  argv: string[];
  execPath: string;
  cwd(): string;
};
