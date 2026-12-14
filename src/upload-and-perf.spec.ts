import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const recordsSource = fs.readFileSync(
  path.resolve('public/js/records.js'),
  'utf8',
);
const coreSource = fs.readFileSync(path.resolve('public/js/core.js'), 'utf8');

function extractFunction(source: string, fnHeader: string): string {
  const start = source.indexOf(fnHeader);
  if (start === -1) throw new Error(`Function not found: ${fnHeader}`);
  let braceStart = source.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  throw new Error(`Unbalanced braces for: ${fnHeader}`);
}

describe('MonetaX v1.7.1 upload retry, concurrency, cache cleanup & lazy dirtyViews', () => {
  it('retries failed upload on JWT/401, calls refreshSession, and succeeds on 2nd attempt', async () => {
    const fnCode = [
      extractFunction(recordsSource, 'function dataUrlToBlob('),
      extractFunction(recordsSource, 'function getReceiptExtFromMime('),
      extractFunction(recordsSource, 'async function uploadSingleReceiptDataUrl('),
    ].join('\n\n');

    let uploadCalls = 0;
    const refreshSession = vi.fn().mockResolvedValue({ data: {}, error: null });
    const warnSpy = vi.fn();

    const sandbox: Record<string, unknown> = {
      state: { user: { id: 'user-123' } },
      navigator: { onLine: true },
      atob: (b64: string) => Buffer.from(b64, 'base64').toString('binary'),
      Blob,
      Uint8Array,
      Date,
      Math,
      Promise,
      setTimeout: (cb: () => void) => {
        cb();
        return 0;
      },
      console: { warn: warnSpy },
      supabaseClient: {
        auth: { refreshSession },
        storage: {
          from: () => ({
            upload: async (filePath: string) => {
              uploadCalls++;
              if (uploadCalls === 1) {
                return { error: { message: 'JWT expired', statusCode: 401 } };
              }
              return { data: { path: filePath }, error: null };
            },
            getPublicUrl: (filePath: string) => ({
              data: { publicUrl: `https://cdn.example.com/receipt-images/${filePath}` },
            }),
          }),
        },
      },
    };

    vm.createContext(sandbox);
    vm.runInContext(fnCode, sandbox);

    const sampleDataUrl =
      'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const uploadFn = sandbox.uploadSingleReceiptDataUrl as (
      u: string,
    ) => Promise<string>;
    const result = await uploadFn(sampleDataUrl);

    expect(uploadCalls).toBe(2);
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatch(/^https:\/\/cdn\.example\.com\/receipt-images\/user-123\//);
  });

  it('uploads multiple data:image/ URLs concurrently via Promise.all and preserves cloud URLs', async () => {
    const fnCode = extractFunction(
      recordsSource,
      'async function uploadReceiptToCloud(',
    );

    let inFlight = 0;
    let peakConcurrency = 0;

    const sandbox: Record<string, unknown> = {
      Promise,
      parseReceiptImageUrls: (raw: string) => JSON.parse(raw),
      serializeReceiptImageUrls: (arr: string[]) => JSON.stringify(arr),
      uploadSingleReceiptDataUrl: async (u: string) => {
        inFlight++;
        peakConcurrency = Math.max(peakConcurrency, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight--;
        return `https://cdn.example.com/${u.slice(-4)}.webp`;
      },
    };

    vm.createContext(sandbox);
    vm.runInContext(fnCode, sandbox);

    const uploadMany = sandbox.uploadReceiptToCloud as (
      raw: string,
    ) => Promise<string>;
    const input = JSON.stringify([
      'https://cdn.example.com/existing.webp',
      'data:image/webp;base64,AAA1',
      'data:image/webp;base64,BBB2',
      'data:image/webp;base64,CCC3',
    ]);
    const output = JSON.parse(await uploadMany(input));

    expect(peakConcurrency).toBe(3);
    expect(output).toEqual([
      'https://cdn.example.com/existing.webp',
      'https://cdn.example.com/AAA1.webp',
      'https://cdn.example.com/BBB2.webp',
      'https://cdn.example.com/CCC3.webp',
    ]);
  });

  it('cleans up uploaded Base64 entries from localReceipts without touching other records', () => {
    const fnCode = extractFunction(
      recordsSource,
      'function cleanupLocalReceiptCache(',
    );

    const store = new Map<string, string>();
    store.set(
      'ledger_local_receipts_u1',
      JSON.stringify({
        '101': { image_url: 'data:image/webp;base64,AAA' },
        '2026-12-14_expense_50_Food': { image_url: 'data:image/webp;base64,AAA' },
        '999': { image_url: 'data:image/webp;base64,KEEP' },
      }),
    );

    const sandbox: Record<string, unknown> = {
      getLocalReceiptMapKey: () => 'ledger_local_receipts_u1',
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    };

    vm.createContext(sandbox);
    vm.runInContext(fnCode, sandbox);

    const cleanup = sandbox.cleanupLocalReceiptCache as (
      id: string | number,
      fk: string,
    ) => void;
    cleanup(101, '2026-12-14_expense_50_Food');

    const remaining = JSON.parse(store.get('ledger_local_receipts_u1') || '{}');
    expect(remaining).toEqual({
      '999': { image_url: 'data:image/webp;base64,KEEP' },
    });
  });

  it('marks only off-screen views dirty and skips state.activePage', () => {
    const fnCode = extractFunction(coreSource, 'function markViewsDirty(');
    const state = {
      activePage: 'ledger',
      dirtyViews: {
        ledger: false,
        analytics: false,
        projects: false,
        settings: false,
      },
    };

    const sandbox: Record<string, unknown> = { state };
    vm.createContext(sandbox);
    vm.runInContext(fnCode, sandbox);

    const mark = sandbox.markViewsDirty as (views: string[]) => void;
    mark(['ledger', 'analytics', 'projects', 'unknown']);

    expect(state.dirtyViews).toEqual({
      ledger: false,
      analytics: true,
      projects: true,
      settings: false,
    });
  });
});
