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
  export function readFileSync(p: string): Uint8Array;
  export function readFileSync(p: string, encoding: 'utf8'): string;
  const fs: {
    existsSync: typeof existsSync;
    readFileSync: typeof readFileSync;
  };
  export default fs;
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

declare const process: {
  argv: string[];
};
