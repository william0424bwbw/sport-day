// 測試用：記憶體裡的最小 R2 bucket（get／head／put／list／delete；附件模組的單元測試用，不會打包進 Worker）

interface Stored {
  data: Uint8Array;
  contentType?: string;
  customMetadata: Record<string, string>;
  uploaded: Date;
  etag: string;
}

export interface FakeR2 extends R2Bucket {
  /** 直接看存了什麼（測試檢查用） */
  readonly store: Map<string, Stored>;
}

export function fakeR2(now: () => number = Date.now): FakeR2 {
  const store = new Map<string, Stored>();
  let seq = 0;
  const meta = (key: string, s: Stored) => ({
    key,
    size: s.data.byteLength,
    etag: s.etag,
    httpEtag: `"${s.etag}"`,
    uploaded: s.uploaded,
    httpMetadata: { contentType: s.contentType },
    customMetadata: { ...s.customMetadata },
  });
  const bucket = {
    store,
    async head(key: string) {
      const s = store.get(key);
      return s ? meta(key, s) : null;
    },
    async get(key: string) {
      const s = store.get(key);
      if (!s) return null;
      return { ...meta(key, s), body: new Blob([s.data]).stream() };
    },
    async put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: R2PutOptions) {
      const data =
        typeof value === 'string'
          ? new TextEncoder().encode(value)
          : value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      const http = opts?.httpMetadata as R2HTTPMetadata | undefined;
      const s: Stored = {
        data: data.slice(),
        contentType: http?.contentType,
        customMetadata: { ...(opts?.customMetadata ?? {}) },
        uploaded: new Date(now()),
        etag: `etag-${++seq}`,
      };
      store.set(key, s);
      return meta(key, s);
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
    async list(opts?: R2ListOptions) {
      const all = [...store.keys()].sort().filter((k) => !opts?.prefix || k.startsWith(opts.prefix));
      const start = opts?.cursor ? Number(opts.cursor) : 0;
      const limit = opts?.limit ?? 1000;
      const page = all.slice(start, start + limit);
      const truncated = start + limit < all.length;
      return {
        objects: page.map((k) => meta(k, store.get(k) as Stored)),
        truncated,
        ...(truncated ? { cursor: String(start + limit) } : {}),
        delimitedPrefixes: [],
      };
    },
  };
  return bucket as unknown as FakeR2;
}
