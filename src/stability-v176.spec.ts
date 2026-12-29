import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import * as domain from '../public/js/domain.mjs';

const root = process.cwd();
const storeSource = readFileSync(join(root, 'public/js/store.js'), 'utf8');
const syncSource = readFileSync(join(root, 'public/js/sync.js'), 'utf8');
const backupSource = readFileSync(join(root, 'public/js/backup.js'), 'utf8');

function createStorageMock(
  setItemOverride?: (
    store: Map<string, string>,
    key: string,
    val: string,
  ) => void,
) {
  const store = new Map<string, string>();
  const api = {
    get length() {
      return store.size;
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      const strVal = String(v);
      if (setItemOverride) {
        setItemOverride(store, k, strVal);
        return;
      }
      store.set(k, strVal);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  return { store, api };
}

function createFakeElement(id = '') {
  const classes = new Set<string>();
  const attrs = new Map<string, string>();
  return {
    id,
    textContent: '',
    value: '',
    disabled: false,
    className: '',
    classList: {
      add: (...list: string[]) => list.forEach((c) => classes.add(c)),
      remove: (...list: string[]) => list.forEach((c) => classes.delete(c)),
      toggle: (c: string, force?: boolean) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
          return classes.has(c);
        }
        if (force) classes.add(c);
        else classes.delete(c);
        return force;
      },
      contains: (c: string) => classes.has(c),
    },
    setAttribute: (k: string, v: string) => attrs.set(k, String(v)),
    getAttribute: (k: string) => attrs.get(k) ?? null,
  };
}

function createV176Harness(options?: {
  userId?: string;
  lang?: 'zh' | 'en';
  online?: boolean;
  setItemOverride?: (
    store: Map<string, string>,
    key: string,
    val: string,
  ) => void;
}) {
  const { store, api: localStorageMock } = createStorageMock(
    options?.setItemOverride,
  );
  const toasts: Array<{ msg: string; isError: boolean }> = [];
  const closeCreateModal = vi.fn();

  const undoBtn = createFakeElement('undoJsonRestoreBtn');
  undoBtn.classList.add('hidden');
  const syncStatusPill = createFakeElement('syncStatusPill');
  const syncStatusText = createFakeElement('syncStatusText');
  const syncSpinnerIcon = createFakeElement('syncSpinnerIcon');
  const inputAmount = createFakeElement('inputAmount');
  const inputNote = createFakeElement('inputNote');

  const domById: Record<string, ReturnType<typeof createFakeElement>> = {
    undoJsonRestoreBtn: undoBtn,
    syncStatusPill,
    syncStatusText,
    syncSpinnerIcon,
    inputAmount,
    inputNote,
  };

  const zhDict: Record<string, string> = {
    sync_synced: '已同步',
    sync_pending: '待同步',
    sync_failed: '同步失败',
    sync_offline: '离线模式',
    sync_syncing: '同步中',
    storage_quota_warning_toast: '本地缓存空间不足，已优先保存账单文本',
  };
  const enDict: Record<string, string> = {
    sync_synced: 'Synced',
    sync_pending: 'Pending',
    sync_failed: 'Sync Failed',
    sync_offline: 'Offline',
    sync_syncing: 'Syncing',
    storage_quota_warning_toast: 'Local storage full; text-only saved',
  };

  const sandbox: Record<string, any> = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Set,
    Map,
    Promise,
    parseFloat,
    isNaN,
    navigator: { onLine: options?.online ?? true },
    localStorage: localStorageMock,
    document: {
      getElementById: (id: string) => domById[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    LedgerDomain: domain,
    APP_VERSION: '1.7.6',
    supabaseClient: null,
    state: {
      user: { id: options?.userId ?? 'user-a' },
      lang: options?.lang ?? 'zh',
      currency: 'RM',
      currentMonth: '2026-12',
      monthlyBudget: 3000,
      isOnline: options?.online ?? true,
      isSyncing: false,
      lastSyncFailedCount: 0,
      records: [],
      projects: [],
      claims: [],
      recurringItems: [],
      budgetTopUps: {},
      summary: null,
      pendingReceiptDataUrl: null,
      pendingReceiptSizeKb: 0,
    },
    elements: {
      syncStatusPill,
      syncStatusText,
      syncSpinnerIcon,
      inputAmount,
      inputNote,
    },
    t: (key: string) =>
      sandbox.state.lang === 'zh'
        ? (zhDict[key] ?? key)
        : (enDict[key] ?? key),
    showToast: (msg: string, isError = false) =>
      toasts.push({ msg, isError: Boolean(isError) }),
    getAuthHeaders: (h: Record<string, string> = {}) => h,
    getLocalDateString: () => '2026-12-18',
    getCurrentMonthKey: () => '2026-12',
    normalizeRecordDateYMD: (d: unknown) => (d ? String(d).slice(0, 10) : ''),
    formatNumber: (n: unknown) => Number(n || 0).toFixed(2),
    fitKpiMiniValues: () => {},
    loadBudget: async () => {},
    updateMonthFilterDropdown: () => {},
    renderTable: () => {},
    calculateLocalSummaryMetrics: () => {},
    updateAccountModalData: () => {},
    renderStreakAndBadges: () => {},
    loadRecords: async () => {},
    loadSummary: async () => {},
    loadAccounts: () => {},
    renderSinkingFunds: () => {},
    renderRecurringItems: () => {},
    renderClaims: () => {},
    renderBudgetTracker: () => {},
    fetchProjectsFromBackend: async () => {},
    fetchClaimsFromBackend: async () => {},
    saveProjects: (items: any[]) => {
      sandbox.state.projects = items;
    },
    saveClaims: (items: any[]) => {
      sandbox.state.claims = items;
    },
    saveRecurringItems: (items: any[]) => {
      sandbox.state.recurringItems = items;
    },
    saveBudgetTopUps: (map: any) => {
      sandbox.state.budgetTopUps = map;
    },
    closeCreateModal,
    parseReceiptImageUrls: (raw: string) => domain.parseImageUrls(raw),
    serializeReceiptImageUrls: (arr: string[]) => domain.serializeImageUrls(arr),
  };
  sandbox.window = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(storeSource, sandbox);
  vm.runInContext(syncSource, sandbox);
  vm.runInContext(backupSource, sandbox);

  return {
    sandbox,
    store,
    toasts,
    closeCreateModal,
    domById,
  };
}

describe('MonetaX v1.7.6 Stability & Data Safety Regressions (01-08)', () => {
  it('#01: preserves draft B added mid-sync while removing confirmed draft A', async () => {
    const { sandbox, store } = createV176Harness({
      userId: 'user-a',
      online: true,
    });

    const queueKey = 'ledger_offline_queue_user-a';
    store.set(
      queueKey,
      JSON.stringify([
        {
          id: 'draft-A',
          payload: {
            type: 'expense',
            amount: 25,
            category: 'Food & Dining',
            account_name: 'Cash',
            date: '2026-12-18',
            note: 'Coffee A',
          },
          createdAt: '2026-12-18T01:00:00.000Z',
        },
      ]),
    );

    const createdPayloads: any[] = [];
    sandbox.LedgerStore.setAdapters([
      {
        name: 'memory',
        isAvailable: () => true,
        createRecord: async (payload: any) => {
          createdPayloads.push(payload);
          // Simulate user saving draft-B while draft-A is in flight
          const cur = JSON.parse(store.get(queueKey) || '[]');
          cur.unshift({
            id: 'draft-B',
            payload: {
              type: 'expense',
              amount: 88,
              category: 'Shopping',
              account_name: 'eWallet',
              date: '2026-12-18',
              note: 'Book B',
            },
            createdAt: '2026-12-18T01:00:05.000Z',
          });
          store.set(queueKey, JSON.stringify(cur));
          return { id: 'server-A' };
        },
      },
    ]);

    await sandbox.syncOfflineDrafts();

    expect(createdPayloads).toHaveLength(1);
    expect(createdPayloads[0].note).toBe('Coffee A');

    const remaining = JSON.parse(store.get(queueKey) || '[]');
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('draft-B');
    expect(remaining[0].payload.note).toBe('Book B');
  });

  it('#02: keeps user input & modal open without fake draft when storage fails completely', () => {
    const { sandbox, toasts, closeCreateModal, domById } = createV176Harness({
      userId: 'user-a',
      online: false,
      setItemOverride: () => {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      },
    });

    domById.inputAmount.value = '128.50';
    domById.inputNote.value = 'Important dinner';
    sandbox.state.pendingReceiptDataUrl = 'data:image/jpeg;base64,AAA';

    const saveRes = sandbox.saveOfflineQueue([
      { id: 'draft-1', payload: { amount: 128.5 } },
    ]);
    expect(saveRes).toEqual({ ok: false, mode: 'failed' });

    const record = sandbox.saveOfflineRecord({
      type: 'expense',
      amount: 128.5,
      category: 'Food & Dining',
      account_name: 'Cash',
      date: '2026-12-18',
      note: 'Important dinner',
      image_url: 'data:image/jpeg;base64,AAA',
    });

    expect(record).toBeNull();
    expect(sandbox.state.records).toHaveLength(0);
    expect(domById.inputAmount.value).toBe('128.50');
    expect(domById.inputNote.value).toBe('Important dinner');
    expect(sandbox.state.pendingReceiptDataUrl).toBe(
      'data:image/jpeg;base64,AAA',
    );
    expect(closeCreateModal).not.toHaveBeenCalled();
    expect(toasts.some((t) => t.isError && t.msg.includes('保存失败'))).toBe(
      true,
    );
  });

  it('#02b: degrades cleanly to text-only mode when storage rejects inline photo blob', () => {
    const { sandbox, store, toasts, closeCreateModal } = createV176Harness({
      userId: 'user-a',
      online: false,
      setItemOverride: (map, key, val) => {
        if (val.includes('data:image/')) {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        map.set(key, val);
      },
    });

    const draft = sandbox.saveOfflineRecord({
      type: 'expense',
      amount: 55,
      category: 'Food & Dining',
      account_name: 'Cash',
      date: '2026-12-18',
      note: 'With heavy photo',
      image_url: 'data:image/jpeg;base64,HEAVYDATA',
      image_size_kb: 420,
    });

    expect(draft).not.toBeNull();
    expect(draft.image_url).toBeNull();
    expect(closeCreateModal).toHaveBeenCalledTimes(1);
    const savedQueue = JSON.parse(
      store.get('ledger_offline_queue_user-a') || '[]',
    );
    expect(savedQueue).toHaveLength(1);
    expect(savedQueue[0].payload.image_url).toBeNull();
    expect(toasts.some((t) => t.isError && t.msg.includes('照片'))).toBe(true);
  });

  it('#03a: skips cloud pruning in overwrite mode if any batch write fails', async () => {
    const { sandbox } = createV176Harness({
      userId: 'user-a',
      online: true,
    });

    const deleteCalls: string[] = [];
    sandbox.supabaseClient = {
      from: (table: string) => ({
        upsert: async () => {
          if (table === 'records') {
            return { data: null, error: { message: 'Simulated network failure' } };
          }
          return { data: [], error: null };
        },
        select: () => ({
          eq: async () => ({
            data: [{ id: 'old-cloud-row' }],
            error: null,
          }),
        }),
        delete: () => ({
          eq: () => ({
            in: async () => {
              deleteCalls.push(table);
              return { error: null };
            },
          }),
        }),
      }),
    };

    const res = await sandbox.LedgerStore.backup.syncSnapshot(
      {
        records: [
          {
            id: 'rec-new-1',
            type: 'expense',
            amount: 100,
            category: 'Food & Dining',
            account_name: 'Cash',
            date: '2026-12-18',
          },
        ],
        budgets: {},
        projects: [],
        claims: [],
      },
      'overwrite',
    );

    expect(res).toEqual({ synced: false, partial: true, failedBatches: 1 });
    expect(deleteCalls).toHaveLength(0);
  });

  it('#03b: aborts overwrite restore immediately if rollback snapshot cannot be saved', async () => {
    const { sandbox, toasts } = createV176Harness({
      userId: 'user-a',
      online: false,
      setItemOverride: (map, key, val) => {
        if (key.startsWith('ledger_pre_import_backup_')) {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        map.set(key, val);
      },
    });

    sandbox.state.records = [
      { id: 'existing-1', type: 'expense', amount: 99, date: '2026-12-01' },
    ];

    const result = await sandbox.applyBackupSnapshot(
      {
        schemaVersion: 1,
        currency: 'RM',
        data: {
          records: [
            { id: 'incoming-1', type: 'expense', amount: 12, date: '2026-12-18' },
          ],
          budgets: { default: 3000 },
          budgetTopUps: {},
          projects: [],
          recurringItems: [],
          claims: [],
        },
      },
      'overwrite',
    );

    expect(result).toEqual({ ok: false, aborted: true });
    expect(sandbox.state.records).toHaveLength(1);
    expect(sandbox.state.records[0].id).toBe('existing-1');
    expect(toasts.some((t) => t.isError && t.msg.includes('中止覆盖'))).toBe(
      true,
    );
  });

  it('#04: isolates rollback snapshots strictly per account and rejects cross-account/legacy snapshots', async () => {
    const { sandbox, store, domById } = createV176Harness({
      userId: 'user-a',
      online: false,
    });

    sandbox.state.records = [
      { id: 'a-orig', type: 'expense', amount: 200, date: '2026-12-01' },
    ];

    // User A performs overwrite -> creates owned rollback snapshot under user-a key
    const resA = await sandbox.applyBackupSnapshot(
      {
        schemaVersion: 1,
        currency: 'RM',
        data: {
          records: [
            { id: 'a-new', type: 'expense', amount: 50, date: '2026-12-18' },
          ],
          budgets: { default: 3000 },
          budgetTopUps: {},
          projects: [],
          recurringItems: [],
          claims: [],
        },
      },
      'overwrite',
    );
    expect(resA).toEqual({ ok: true });
    expect(store.has('ledger_pre_import_backup_user-a')).toBe(true);
    expect(domById.undoJsonRestoreBtn.classList.contains('hidden')).toBe(false);

    // Seed legacy unowned key too
    store.set(
      'ledger_pre_import_backup',
      JSON.stringify({
        schemaVersion: 1,
        data: {
          records: [{ id: 'legacy-1', amount: 10 }],
          budgets: {},
          budgetTopUps: {},
          projects: [],
          recurringItems: [],
          claims: [],
        },
      }),
    );

    // Switch to User B
    sandbox.state.user = { id: 'user-b' };
    sandbox.state.records = [
      { id: 'b-keep', type: 'income', amount: 999, date: '2026-12-18' },
    ];
    sandbox.updateUndoJsonRestoreVisibility();
    expect(domById.undoJsonRestoreBtn.classList.contains('hidden')).toBe(true);

    // Even if someone tampers with User B's key using User A's snapshot, ownership check blocks it
    store.set(
      'ledger_pre_import_backup_user-b',
      store.get('ledger_pre_import_backup_user-a')!,
    );
    sandbox.updateUndoJsonRestoreVisibility();
    expect(domById.undoJsonRestoreBtn.classList.contains('hidden')).toBe(true);

    await sandbox.undoLastJsonRestore();
    expect(sandbox.state.records).toHaveLength(1);
    expect(sandbox.state.records[0].id).toBe('b-keep');
  });

  it('#07: displays Pending (1) / Failed (1) / Synced accurately instead of false Synced (1)', () => {
    const { sandbox, store, domById } = createV176Harness({
      userId: 'user-a',
      lang: 'zh',
      online: true,
    });

    // 1. Online with 1 pending draft -> 待同步 (1), NOT 已同步 (1)
    store.set(
      'ledger_offline_queue_user-a',
      JSON.stringify([{ id: 'draft-1', payload: { amount: 10 } }]),
    );
    sandbox.state.lastSyncFailedCount = 0;
    sandbox.updateSyncStatusUI();
    expect(domById.syncStatusText.textContent).toBe('待同步 (1)');
    expect(domById.syncStatusPill.className).toContain('sync-pill-pending');
    expect(domById.syncStatusText.textContent).not.toContain('已同步');

    // 2. Online with 1 pending & last sync failed -> 同步失败 (1)
    sandbox.state.lastSyncFailedCount = 1;
    sandbox.updateSyncStatusUI();
    expect(domById.syncStatusText.textContent).toBe('同步失败 (1)');
    expect(domById.syncStatusPill.className).toContain('sync-pill-failed');

    // 3. Offline with 1 pending -> 离线模式 (1)
    sandbox.navigator.onLine = false;
    sandbox.updateSyncStatusUI();
    expect(domById.syncStatusText.textContent).toBe('离线模式 (1)');
    expect(domById.syncStatusPill.className).toContain('sync-pill-offline');

    // 4. Online with 0 pending -> 已同步 (and resets failed count)
    sandbox.navigator.onLine = true;
    store.set('ledger_offline_queue_user-a', JSON.stringify([]));
    sandbox.updateSyncStatusUI();
    expect(domById.syncStatusText.textContent).toBe('已同步');
    expect(domById.syncStatusPill.className).toContain('sync-pill-online');
    expect(sandbox.state.lastSyncFailedCount).toBe(0);
  });

  it('#08: deduplicates offline drafts sharing the same stable draftId', () => {
    const { sandbox, store } = createV176Harness({
      userId: 'user-a',
      online: false,
    });

    const payload = {
      type: 'expense',
      amount: 42,
      category: 'Food & Dining',
      account_name: 'Cash',
      date: '2026-12-18',
      note: 'Noodles',
      _draftId: 'draft-stable-001',
    };

    const first = sandbox.saveOfflineRecord(payload);
    const second = sandbox.saveOfflineRecord(payload);

    expect(first.id).toBe('draft-stable-001');
    expect(second.id).toBe('draft-stable-001');

    const queue = JSON.parse(store.get('ledger_offline_queue_user-a') || '[]');
    expect(queue).toHaveLength(1);
    expect(sandbox.state.records).toHaveLength(1);
  });
});
