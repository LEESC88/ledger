import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import * as domain from '../public/js/domain.mjs';

function createProjectLedgerSandbox() {
  const storage = new Map<string, string>();
  const dbRecords: any[] = [];
  const dbProjects: any[] = [];
  let nextRecId = 1001;

  const supabaseClient = {
    from(table: string) {
      if (table === 'records') {
        return {
          insert(row: any) {
            const inserted = { id: `uuid-rec-${nextRecId++}`, ...row };
            dbRecords.push(inserted);
            return {
              select() {
                return {
                  async single() {
                    return { data: inserted, error: null };
                  },
                };
              },
            };
          },
          update(patch: any) {
            return {
              eq(col1: string, val1: any) {
                return {
                  async eq(col2: string, val2: any) {
                    const target = dbRecords.find(
                      (r) => String(r[col1]) === String(val1) && String(r[col2]) === String(val2),
                    );
                    if (target) Object.assign(target, patch);
                    return { data: target || null, error: null };
                  },
                };
              },
            };
          },
          delete() {
            return {
              eq(col1: string, val1: any) {
                return {
                  async eq(col2: string, val2: any) {
                    for (let i = dbRecords.length - 1; i >= 0; i--) {
                      if (
                        String(dbRecords[i][col1]) === String(val1) &&
                        String(dbRecords[i][col2]) === String(val2)
                      ) {
                        dbRecords.splice(i, 1);
                      }
                    }
                    return { data: null, error: null };
                  },
                };
              },
            };
          },
          select() {
            return {
              eq(_col: string, val: any) {
                return {
                  async order() {
                    return {
                      data: dbRecords.filter((r) => r.user_id === val),
                      error: null,
                    };
                  },
                };
              },
            };
          },
        };
      }
      return {
        async upsert(row: any) {
          const idx = dbProjects.findIndex((p) => p.id === row.id);
          if (idx >= 0) dbProjects[idx] = row;
          else dbProjects.push(row);
          return { data: row, error: null };
        },
        delete() {
          return {
            eq() {
              return { async eq() { return { error: null }; } };
            },
          };
        },
      };
    },
  };

  const state: any = {
    user: { id: 'user-test-1' },
    lang: 'zh',
    currency: 'RM',
    currentMonth: '2026-12',
    records: [],
    projects: [
      {
        id: 'proj_shop',
        title: '购物用',
        target_amount: 300,
        spent_amount: 0,
        status: 'active',
        month: '2026-12',
        entries: [],
      },
    ],
    activeProjectId: 'proj_shop',
    editingProjectEntryId: null,
    selectedProjectEntryCategory: 'Food & Dining',
    selectedProjectEntryAccount: 'Cash',
    pendingProjectReceiptDataUrl: null,
    pendingProjectReceiptSizeKb: 0,
  };

  const sandbox: any = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Boolean,
    Promise,
    parseFloat,
    parseInt,
    isNaN,
    navigator: { onLine: true },
    state,
    supabaseClient,
    LedgerDomain: domain.LedgerDomain,
    CATEGORIES: { expense: ['Food & Dining', 'Shopping'], income: ['Salary'] },
    DEFAULT_ACCOUNTS: [{ name: 'Cash' }, { name: 'eWallet' }],
    SVG_ICONS: { target: '', users: '', edit: '', close: '', receipt: '' },
    elements: {
      projectEntryAmountInput: { value: '20' },
      projectEntryTitleInput: { value: '' },
      projectEntryDateInput: { value: '2026-12-09' },
      projectEntryCategorySelect: { value: 'Food & Dining' },
    },
    localStorage: {
      getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
      setItem: (k: string, v: string) => storage.set(k, String(v)),
      removeItem: (k: string) => storage.delete(k),
    },
    getLocalDateString: () => '2026-12-09',
    getCurrentMonthKey: () => '2026-12',
    normalizeRecordDateYMD: (d: string) => String(d || '').slice(0, 10),
    getAuthHeaders: (extra: any = {}) => extra,
    enqueueMetaSync: () => {},
    removeMetaSync: () => {},
    syncUserProfileToCloud: async () => true,
    triggerHaptic: () => {},
    showToast: () => {},
    showConfirmModal: ({ onConfirm }: any) => onConfirm?.(),
    renderTable: () => {},
    calculateLocalSummaryMetrics: () => {},
    loadAccounts: () => {},
    renderBudgetTracker: () => {},
    renderStreakAndBadges: () => {},
    loadSummary: async () => {},
    loadRecords: async () => {
      state.records = dbRecords.map((r) => ({ ...r }));
    },
    t: (k: string) => k,
    escapeHtml: (s: string) => String(s || ''),
    formatNumber: (n: number) => Number(n || 0).toFixed(2),
    getCategoryDisplayLabel: (c: string) => c,
    getCategoryIcon: () => '',
    getAccountDisplayLabel: (a: string) => a,
    window: {} as any,
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
    },
  };
  sandbox.window = sandbox;

  const storeSource = fs.readFileSync(
    path.resolve(process.cwd(), 'public/js/store.js'),
    'utf8',
  );
  const projectsSource = fs.readFileSync(
    path.resolve(process.cwd(), 'public/js/projects.js'),
    'utf8',
  );
  vm.runInNewContext(storeSource, sandbox, { filename: 'public/js/store.js' });
  vm.runInNewContext(projectsSource, sandbox, { filename: 'public/js/projects.js' });

  return { sandbox, state, dbRecords, dbProjects, storage };
}

describe('Sinking Fund <-> Daily Ledger Bidirectional Sync', () => {
  it('creates linked ledger record with real UUID, persists record_id in cloud projects, and deletes it from both state and cloud DB after full reload', async () => {
    const { sandbox, state, dbRecords, dbProjects } = createProjectLedgerSandbox();

    // 1. Add RM 20 entry inside Sinking Fund "购物用"
    await sandbox.saveProjectEntry();

    expect(state.projects[0].entries).toHaveLength(1);
    const createdEntry = state.projects[0].entries[0];
    expect(createdEntry.record_id).toBe('uuid-rec-1001');
    expect(dbProjects[0].entries[0].record_id).toBe('uuid-rec-1001');
    expect(dbRecords).toHaveLength(1);
    expect(dbRecords[0].id).toBe('uuid-rec-1001');
    expect(dbRecords[0].note).toBe('[专款 · 购物用]');
    expect(state.records).toHaveLength(1);

    // 2. Simulate full page refresh (reload BOTH projects and records from cloud DB)
    state.projects = dbProjects.map((p) => ({
      ...p,
      entries: p.entries.map((e: any) => ({ ...e })),
    }));
    await sandbox.loadRecords();
    expect(state.projects[0].entries[0].record_id).toBe('uuid-rec-1001');

    // 3. Delete that entry from Sinking Fund modal after reload
    await sandbox.deleteProjectEntry(createdEntry.id);

    expect(state.projects[0].entries).toHaveLength(0);
    expect(state.records).toHaveLength(0);
    expect(dbRecords).toHaveLength(0);

    // 4. Simulate another full page refresh -> record must stay gone
    await sandbox.loadRecords();
    expect(state.records).toHaveLength(0);
  });

  it('still deletes linked ledger record via fallback match even if entry.record_id was empty', async () => {
    const { sandbox, state, dbRecords } = createProjectLedgerSandbox();

    dbRecords.push({
      id: 'uuid-legacy-55',
      user_id: 'user-test-1',
      type: 'expense',
      amount: 20,
      category: 'Food & Dining',
      account_name: 'Cash',
      date: '2026-12-09',
      note: '[专款 · 购物用]',
    });
    state.records = [{ ...dbRecords[0] }];
    state.projects[0].entries = [
      {
        id: 'pentry_unlinked',
        record_id: '',
        title: '',
        category: 'Food & Dining',
        account_name: 'Cash',
        amount: 20,
        date: '2026-12-09',
      },
    ];

    await sandbox.deleteProjectEntry('pentry_unlinked');

    expect(state.projects[0].entries).toHaveLength(0);
    expect(state.records).toHaveLength(0);
    expect(dbRecords).toHaveLength(0);
  });
});
