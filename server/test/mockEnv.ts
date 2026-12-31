import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Env } from '../src/env';

class MockD1Statement {
  private values: unknown[] = [];
  constructor(
    private db: DatabaseSync,
    private sql: string
  ) {}

  bind(...values: unknown[]) {
    this.values = values.map((v) => (v === undefined ? null : v));
    return this;
  }

  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...(this.values as never[])) as T | undefined;
    return row ?? null;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean; meta: { changes: number } }> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...(this.values as never[])) as T[];
    return { results: rows, success: true, meta: { changes: 0 } };
  }

  async run(): Promise<{ success: boolean; meta: { changes: number } }> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...(this.values as never[]));
    return { success: true, meta: { changes: Number(info.changes ?? 0) } };
  }
}

export function createTestD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  const migDir = path.resolve(__dirname, '../migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    db.exec(fs.readFileSync(path.join(migDir, file), 'utf8'));
  }

  return {
    prepare(query: string) {
      return new MockD1Statement(db, query);
    },
    async batch(statements: MockD1Statement[]) {
      const results = [];
      for (const s of statements) {
        results.push(await s.run());
      }
      return results;
    },
    async exec(query: string) {
      db.exec(query);
      return { count: 1, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;
}

export function createTestR2(): R2Bucket {
  const store = new Map<string, { data: Uint8Array; metadata?: R2HTTPMetadata }>();

  return {
    async put(key: string, value: ArrayBuffer | Uint8Array | string, options?: R2PutOptions) {
      let bytes: Uint8Array;
      if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else {
        bytes = new Uint8Array(value);
      }
      store.set(key, { data: bytes, metadata: options?.httpMetadata as R2HTTPMetadata });
      return { key } as R2Object;
    },
    async head(key: string) {
      return store.has(key) ? ({ key } as R2Object) : null;
    },
    async get(key: string) {
      const entry = store.get(key);
      if (!entry) return null;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(entry.data);
          controller.close();
        },
      });
      return {
        key,
        body,
        httpMetadata: entry.metadata ?? {},
        writeHttpMetadata(headers: Headers) {
          if (entry.metadata?.contentType) {
            headers.set('content-type', entry.metadata.contentType);
          }
        },
      } as unknown as R2ObjectBody;
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as R2Bucket;
}

export function createTestEnv(overrides?: Partial<Env>): Env {
  return {
    DB: createTestD1(),
    BUCKET: createTestR2(),
    JWT_SECRET: 'test-jwt-secret-key-at-least-32-bytes-long',
    DEV_AUTH_BYPASS: 'true',
    ...overrides,
  };
}

export function createMockExecutionContext() {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  return {
    ctx,
    async flush() {
      await Promise.allSettled(pending);
      pending.length = 0;
    },
  };
}
