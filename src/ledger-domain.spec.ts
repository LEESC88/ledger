import { describe, expect, it } from 'vitest';
import * as domain from '../public/js/domain.mjs';

describe('LedgerDomain (Pure Financial Calculations)', () => {
  it('computes monthly summary and descending category breakdown', () => {
    const res = domain.computeMonthlySummary(
      [
        {
          date: '2026-11-01',
          type: 'income',
          amount: 5000,
          category: 'Salary',
        },
        {
          date: '2026-11-02',
          type: 'expense',
          amount: 120.5,
          category: 'Food & Dining',
        },
        {
          date: '2026-11-03',
          type: 'expense',
          amount: 300,
          category: 'Shopping',
        },
        {
          date: '2026-11-04',
          type: 'expense',
          amount: 80,
          category: 'Food & Dining',
        },
        {
          date: '2026-10-28',
          type: 'expense',
          amount: 999,
          category: 'Shopping',
        },
      ],
      '2026-11',
    );

    expect(res.totalIncome).toBe(5000);
    expect(res.totalExpense).toBe(500.5);
    expect(res.netBalance).toBe(4499.5);
    expect(res.count).toBe(4);
    expect(res.categoryBreakdown).toEqual([
      { category: 'Shopping', amount: 300 },
      { category: 'Food & Dining', amount: 200.5 },
    ]);
  });

  it('computes budget pool thresholds and zero-budget safety', () => {
    const warn = domain.computeBudgetPool({
      baseBudget: 1000,
      topUps: 200,
      lockedFunds: 200,
      totalExpense: 850,
    });
    expect(warn).toEqual({
      effectiveBudget: 1000,
      spent: 850,
      recurring: 0,
      topupUsed: 0,
      totalUsed: 850,
      remaining: 150,
      usagePercent: 85,
      displayPercent: 85,
      isOverBudget: false,
      isExactLimit: false,
      recurringPct: 0,
      dailyPct: 85,
      topupPct: 0,
      status: 'warning',
    });

    const triple = domain.computeBudgetPool({
      baseBudget: 700,
      topUps: 300,
      totalExpense: 300,
      recurringTotal: 200,
      topupSpent: 150,
    });
    expect(triple.effectiveBudget).toBe(1000);
    expect(triple.recurringPct).toBe(20);
    expect(triple.dailyPct).toBe(30);
    expect(triple.topupPct).toBe(15);
    expect(triple.totalUsed).toBe(650);
    expect(triple.remaining).toBe(350);
    expect(triple.status).toBe('normal');

    const dual = domain.computeBudgetPool({
      baseBudget: 1000,
      totalExpense: 400,
      recurringTotal: 350,
    });
    expect(dual.recurringPct).toBe(35);
    expect(dual.dailyPct).toBe(40);
    expect(dual.totalUsed).toBe(750);
    expect(dual.remaining).toBe(250);
    expect(dual.status).toBe('normal');

    const capped = domain.computeBudgetPool({
      baseBudget: 1000,
      totalExpense: 500,
      recurringTotal: 800,
    });
    expect(capped.recurringPct).toBe(80);
    expect(capped.dailyPct).toBe(20);
    expect(capped.status).toBe('danger');

    const over = domain.computeBudgetPool({
      baseBudget: 0,
      totalExpense: 50,
    });
    expect(over.usagePercent).toBe(100);
    expect(over.isOverBudget).toBe(true);
    expect(over.status).toBe('danger');
  });

  it('computes consecutive streak with today/yesterday anchors and breaks', () => {
    expect(
      domain.computeStreak(
        [
          { date: '2026-11-25' },
          { date: '2026-11-24' },
          { date: '2026-11-23' },
          { date: '2026-11-21' },
        ],
        '2026-11-25',
      ),
    ).toBe(3);

    expect(
      domain.computeStreak(
        [{ date: '2026-11-24' }, { date: '2026-11-23' }],
        '2026-11-25',
      ),
    ).toBe(2);

    expect(domain.computeStreak([{ date: '2026-11-22' }], '2026-11-25')).toBe(
      0,
    );
  });

  it('computes split bill shares, pure advance, over-sum, and settled status', () => {
    const active = domain.computeSplitBill(200, [
      { name: 'A', amount: 60, paid: true },
      { name: 'B', amount: 70, paid: false },
    ]);
    expect(active).toEqual({
      total: 200,
      friendsSum: 130,
      myShare: 70,
      isOverSum: false,
      isPureAdvance: false,
      received: 60,
      pending: 70,
      status: 'active',
    });

    const pureSettled = domain.computeSplitBill(100, [
      { name: 'A', amount: 100, paid: true },
    ]);
    expect(pureSettled.isPureAdvance).toBe(true);
    expect(pureSettled.status).toBe('settled');
  });

  it('computes project progress from entries or fallback spent_amount', () => {
    const p = domain.computeProjectProgress({
      target_amount: 1000,
      entries: [{ amount: 400 }, { amount: 750 }],
    });
    expect(p).toEqual({
      target: 1000,
      spent: 1150,
      remaining: -150,
      progressPercent: 115,
      isOverBudget: true,
    });
  });

  it('validates backup snapshots and rejects invalid schema or missing collections', () => {
    const validPayload = {
      schemaVersion: 1,
      appVersion: '1.7.0',
      exportedAt: '2026-12-08T08:00:00.000Z',
      currency: 'RM',
      data: {
        records: [{ id: 'r1', amount: 50 }],
        budgets: { default: 3000, '2026-12': 3500 },
        budgetTopUps: { '2026-12': [{ id: 't1', amount: 200 }] },
        projects: [{ id: 'p1', title: 'Trip' }],
        recurringItems: [{ id: 'rec1', title: 'Rent' }],
        claims: [{ id: 'c1', title: 'Dinner' }],
      },
    };

    const ok = domain.validateBackupSnapshot(validPayload);
    expect(ok.valid).toBe(true);
    expect(ok.summary).toEqual({
      records: 1,
      budgets: 2,
      budgetTopUps: 1,
      projects: 1,
      recurringItems: 1,
      claims: 1,
    });
    expect(ok.snapshot?.currency).toBe('RM');

    expect(domain.validateBackupSnapshot(null).valid).toBe(false);
    expect(
      domain.validateBackupSnapshot({ ...validPayload, schemaVersion: 2 })
        .valid,
    ).toBe(false);
    expect(
      domain.validateBackupSnapshot({
        ...validPayload,
        data: { ...validPayload.data, records: 'bad' },
      }).valid,
    ).toBe(false);
  });

  it('merges backup collections safely without overwriting local entries or duplicating keys', () => {
    const local = [
      { id: '1', note: 'local-edited' },
      { id: '2', note: 'local-only' },
    ];
    const incoming = [
      { id: '1', note: 'backup-old' },
      { id: '3', note: 'backup-restored' },
      { id: '', note: 'invalid-empty-key' },
    ];

    const merged = domain.mergeBackupCollection(local, incoming, (x) => x?.id);
    expect(merged).toEqual([
      { id: '1', note: 'local-edited' },
      { id: '2', note: 'local-only' },
      { id: '3', note: 'backup-restored' },
    ]);
  });

  it('filters backup data cleanly by year and month scope while preserving scope metadata', () => {
    const sampleData = {
      records: [
        { id: 'r1', date: '2025-11-10', amount: 100 },
        { id: 'r2', date: '2026-11-15', amount: 200 },
        { id: 'r3', date: '2026-12-02', amount: 300 },
      ],
      budgets: { default: 3000, '2025-11': 2500, '2026-11': 3000, '2026-12': 3200 },
      budgetTopUps: {
        '2025-11': [{ id: 't0', amount: 50 }],
        '2026-12': [{ id: 't1', amount: 100 }],
      },
      projects: [
        { id: 'p1', month: '2025-11', entries: [] },
        { id: 'p2', month: '2026-12', entries: [] },
      ],
      recurringItems: [
        {
          id: 'rec1',
          entries: [
            { id: 'e1', date: '2025-11-01', amount: 500 },
            { id: 'e2', date: '2026-12-01', amount: 500 },
          ],
        },
      ],
      claims: [
        { id: 'c1', date: '2025-11-05' },
        { id: 'c2', date: '2026-12-03' },
      ],
    };

    const byYear = domain.filterBackupDataByScope(sampleData, {
      type: 'year',
      value: '2026',
    });
    expect(byYear.records.map((r) => r.id)).toEqual(['r2', 'r3']);
    expect(Object.keys(byYear.budgets)).toEqual(['2026-11', '2026-12']);
    expect(Object.keys(byYear.budgetTopUps)).toEqual(['2026-12']);
    expect(byYear.projects.map((p) => p.id)).toEqual(['p2']);
    expect(byYear.recurringItems[0].entries.map((e) => e.id)).toEqual(['e2']);
    expect(byYear.claims.map((c) => c.id)).toEqual(['c2']);

    const byMonth = domain.filterBackupDataByScope(sampleData, {
      type: 'month',
      value: '2026-12',
    });
    expect(byMonth.records.map((r) => r.id)).toEqual(['r3']);
    expect(Object.keys(byMonth.budgets)).toEqual(['2026-12']);

    const validatedScoped = domain.validateBackupSnapshot({
      schemaVersion: 1,
      appVersion: '1.7.0',
      scope: { type: 'year', value: '2026' },
      data: byYear,
    });
    expect(validatedScoped.valid).toBe(true);
    expect(validatedScoped.snapshot?.scope).toEqual({
      type: 'year',
      value: '2026',
    });
  });

  it('parses legacy single image URLs, multi-image JSON arrays, and malformed strings safely', () => {
    expect(domain.parseImageUrls(null)).toEqual([]);
    expect(domain.parseImageUrls('')).toEqual([]);
    expect(domain.parseImageUrls('  ')).toEqual([]);
    expect(domain.parseImageUrls('https://cdn.example.com/a.webp')).toEqual([
      'https://cdn.example.com/a.webp',
    ]);
    expect(domain.parseImageUrls('data:image/webp;base64,AAA')).toEqual([
      'data:image/webp;base64,AAA',
    ]);
    expect(
      domain.parseImageUrls(
        JSON.stringify(['https://cdn.example.com/1.webp', 'https://cdn.example.com/2.webp']),
      ),
    ).toEqual([
      'https://cdn.example.com/1.webp',
      'https://cdn.example.com/2.webp',
    ]);
    expect(domain.parseImageUrls('[invalid-json')).toEqual([]);
    expect(domain.parseImageUrls([' https://a.webp ', '', null as any])).toEqual([
      'https://a.webp',
    ]);
  });

  it('serializes image URL lists with zero-migration backward compatibility and max-5 cap', () => {
    expect(domain.serializeImageUrls([])).toBeNull();
    expect(domain.serializeImageUrls(['', '   '])).toBeNull();
    expect(domain.serializeImageUrls(['https://cdn.example.com/only.webp'])).toBe(
      'https://cdn.example.com/only.webp',
    );
    expect(
      domain.serializeImageUrls([
        'https://cdn.example.com/1.webp',
        'https://cdn.example.com/2.webp',
      ]),
    ).toBe(
      JSON.stringify([
        'https://cdn.example.com/1.webp',
        'https://cdn.example.com/2.webp',
      ]),
    );
    const six = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'];
    expect(JSON.parse(domain.serializeImageUrls(six) as string)).toEqual([
      'u1',
      'u2',
      'u3',
      'u4',
      'u5',
    ]);
  });

  it('computes installment progress and auto-marks settled when fully paid', () => {
    const partial = domain.computeInstallmentProgress({
      mode: 'installment',
      target_total: 1440,
      total_months: 12,
      entries: [{ amount: 120 }, { amount: 240 }],
    });
    expect(partial).toEqual({
      target: 1440,
      paid: 360,
      remaining: 1080,
      progressPercent: 25,
      isSettled: false,
      totalMonths: 12,
      paidMonths: 2,
      remainingMonths: 10,
    });

    const settled = domain.computeInstallmentProgress({
      mode: 'installment',
      target_total: 1000,
      total_months: 2,
      entries: [{ amount: 500 }, { amount: 500 }],
    });
    expect(settled.remaining).toBe(0);
    expect(settled.progressPercent).toBe(100);
    expect(settled.isSettled).toBe(true);
    expect(settled.remainingMonths).toBe(0);

    const regular = domain.computeInstallmentProgress({
      mode: 'regular',
      target_total: 1000,
      entries: [{ amount: 1200 }],
    });
    expect(regular.isSettled).toBe(false);
  });

  it('excludes sinking fund records from daily budget expense to prevent double deduction', () => {
    const records = [
      { date: '2026-12-01', type: 'expense', amount: 100, note: 'Lunch' },
      {
        date: '2026-12-02',
        type: 'expense',
        amount: 500,
        project_id: 'proj_1',
        note: '[专款 · Japan Trip] Flight',
      },
      {
        date: '2026-12-03',
        type: 'expense',
        amount: 300,
        note: '[Fund · Laptop] SSD upgrade',
      },
      { date: '2026-12-04', type: 'income', amount: 4000, note: 'Salary' },
      { date: '2026-11-28', type: 'expense', amount: 90, note: 'Last month' },
    ];
    expect(
      domain.computeDailyExpenseExcludingProjects(records, '2026-12'),
    ).toBe(100);
    expect(domain.computeDailyExpenseExcludingProjects(records, 'all')).toBe(
      190,
    );
  });

  it('evaluates safe +/- amount expressions without eval and rejects invalid syntax', () => {
    expect(domain.evaluateAmountExpression('25.50')).toEqual({
      valid: true,
      value: 25.5,
      isExpression: false,
    });
    expect(domain.evaluateAmountExpression('25.5 + 12.8 - 3.3')).toEqual({
      valid: true,
      value: 35,
      isExpression: true,
    });
    expect(domain.evaluateAmountExpression('0.1 + 0.2')).toEqual({
      valid: true,
      value: 0.3,
      isExpression: true,
    });
    expect(domain.evaluateAmountExpression('10 +').valid).toBe(false);
    expect(domain.evaluateAmountExpression('10 ++ 2').valid).toBe(false);
    expect(domain.evaluateAmountExpression('alert(1)').valid).toBe(false);
    expect(domain.evaluateAmountExpression('').valid).toBe(false);
  });

  it('strips inline data:image/ base64 entries from single and multi-image payloads before cloud sync', () => {
    expect(domain.stripInlineDataImages(null)).toBeNull();
    expect(domain.stripInlineDataImages('data:image/webp;base64,AAA')).toBeNull();
    expect(
      domain.stripInlineDataImages('https://cdn.example.com/1.webp'),
    ).toBe('https://cdn.example.com/1.webp');
    expect(
      domain.stripInlineDataImages(
        JSON.stringify([
          'https://cdn.example.com/1.webp',
          'data:image/webp;base64,HUGE',
          'https://cdn.example.com/2.webp',
        ]),
      ),
    ).toBe(
      JSON.stringify([
        'https://cdn.example.com/1.webp',
        'https://cdn.example.com/2.webp',
      ]),
    );
    expect(
      domain.stripInlineDataImages(
        JSON.stringify([
          'https://cdn.example.com/only-cloud.webp',
          'data:image/png;base64,BBB',
        ]),
      ),
    ).toBe('https://cdn.example.com/only-cloud.webp');
  });

  it('partitions image URLs into uploaded cloud URLs and pending base64 data URLs', () => {
    expect(domain.partitionImageUrls(null)).toEqual({
      cloudUrls: [],
      pendingDataUrls: [],
      hasPending: false,
    });
    expect(
      domain.partitionImageUrls(
        JSON.stringify([
          'https://cdn.example.com/1.webp',
          'data:image/webp;base64,AAA',
          'https://cdn.example.com/2.webp',
        ]),
      ),
    ).toEqual({
      cloudUrls: [
        'https://cdn.example.com/1.webp',
        'https://cdn.example.com/2.webp',
      ],
      pendingDataUrls: ['data:image/webp;base64,AAA'],
      hasPending: true,
    });
  });

  it('formats, parses, and detects project-linked note prefixes consistently', () => {
    expect(domain.formatProjectNotePrefix('Japan Trip', 'Flight')).toBe(
      '[专款 · Japan Trip] Flight',
    );
    expect(domain.formatProjectNotePrefix('购物用', '')).toBe('[专款 · 购物用]');
    expect(domain.formatProjectNotePrefix('', 'Lunch')).toBe('Lunch');

    expect(domain.parseProjectNoteTitle('[专款 · 购物用] 模型')).toBe('购物用');
    expect(domain.parseProjectNoteTitle('[专款:旅游] 机票')).toBe('旅游');
    expect(domain.parseProjectNoteTitle('[Fund · Laptop] SSD')).toBe('Laptop');
    expect(domain.parseProjectNoteTitle('普通午餐')).toBeNull();

    expect(domain.isProjectLinkedRecord({ project_id: 'p1', note: '' })).toBe(
      true,
    );
    expect(
      domain.isProjectLinkedRecord({ note: '[专款 · 购物用] 模型' }),
    ).toBe(true);
    expect(domain.isProjectLinkedRecord({ note: '普通午餐' })).toBe(false);
  });

  it('parses, formats, and rolls up custom Other Expense / Other Income sub-categories', () => {
    expect(domain.formatCategoryKey('Other Expense', '充值')).toBe(
      'Other Expense - 充值',
    );
    expect(domain.formatCategoryKey('Other Expense', '   ')).toBe(
      'Other Expense',
    );
    expect(domain.formatCategoryKey('Food & Dining', '忽略')).toBe(
      'Food & Dining',
    );
    expect(domain.parseCategoryParts('Other Expense - 修车')).toEqual({
      base: 'Other Expense',
      sub: '修车',
    });
    expect(domain.getBaseCategory('Other Income - 二手闲置')).toBe(
      'Other Income',
    );

    const summary = domain.computeMonthlySummary(
      [
        { type: 'expense', amount: 50, category: 'Other Expense - 充值', date: '2026-12-16' },
        { type: 'expense', amount: 120, category: 'Other Expense - 修车', date: '2026-12-16' },
        { type: 'expense', amount: 30, category: 'Other Expense', date: '2026-12-16' },
      ],
      '2026-12',
    );
    expect(summary.categoryBreakdown).toEqual([
      { category: 'Other Expense', amount: 200 },
    ]);
  });

  it('computes month-over-month expense delta and returns null when previous month has no expense', () => {
    const records = [
      { type: 'expense', amount: 1000, date: '2026-11-10' },
      { type: 'expense', amount: 880, date: '2026-12-05' },
      { type: 'income', amount: 5000, date: '2026-12-01' },
    ];
    expect(domain.computeMonthOverMonthDelta(records, '2026-12')).toEqual({
      currentExpense: 880,
      prevExpense: 1000,
      prevMonth: '2026-11',
      deltaPercent: -12,
      direction: 'down',
    });
    expect(domain.computeMonthOverMonthDelta(records, '2026-11')).toBeNull();
    expect(domain.computeMonthOverMonthDelta(records, 'all')).toBeNull();
  });

  it('extracts top frequent recent search keywords while stripping project tags', () => {
    const records = [
      { date: '2026-12-15', note: 'Grab 咖啡' },
      { date: '2026-12-14', note: 'Grab 咖啡' },
      { date: '2026-12-13', note: '[专款 · 日本游] 机票' },
      { date: '2026-12-12', note: '加油' },
      { date: '2026-12-11', note: '加油' },
      { date: '2026-12-10', note: '加油' },
      { date: '2026-08-01', note: '旧账单不计入' },
    ];
    expect(
      domain.extractTopSearchKeywords(records, 3, 60, '2026-12-18'),
    ).toEqual(['加油', 'Grab 咖啡', '机票']);
  });

  it('derives accessible appearance tokens for presets and custom colors', () => {
    const def = domain.deriveAppearanceTokens({ preset: 'default' }, 'dark');
    expect(Object.keys(def.tokens)).toHaveLength(0);

    const brightAccent = domain.deriveAppearanceTokens(
      { preset: 'amber', accent: '#facc15', canvas: '#0f172a' },
      'dark',
    );
    expect(brightAccent.tokens['--on-accent']).toBe('#0f172a');
    expect(brightAccent.tokens['--text-primary']).toBe('#f8fafc');
    expect(brightAccent.tokens['--bg-canvas']).toBe('#0f172a');

    const lightCustom = domain.deriveAppearanceTokens(
      { accent: '#1d4ed8', canvas: '#f8fafc', surface: '#ffffff' },
      'light',
    );
    expect(lightCustom.tokens['--on-accent']).toBe('#ffffff');
    expect(lightCustom.tokens['--text-primary']).toBe('#0f172a');
    expect(lightCustom.tokens['--brand-cyan']).toBe('#1d4ed8');
  });

  it('v1.7.6 #05: enforces exact-amount budget boundaries and unified 80% warning threshold', () => {
    const cases = [
      {
        expense: 2399.99,
        status: 'normal',
        isOverBudget: false,
        isExactLimit: false,
        remaining: 600.01,
        displayPercent: 80,
      },
      {
        expense: 2400,
        status: 'warning',
        isOverBudget: false,
        isExactLimit: false,
        remaining: 600,
        displayPercent: 80,
      },
      {
        expense: 2990,
        status: 'warning',
        isOverBudget: false,
        isExactLimit: false,
        remaining: 10,
        displayPercent: 99,
      },
      {
        expense: 2999.99,
        status: 'warning',
        isOverBudget: false,
        isExactLimit: false,
        remaining: 0.01,
        displayPercent: 99,
      },
      {
        expense: 3000,
        status: 'warning',
        isOverBudget: false,
        isExactLimit: true,
        remaining: 0,
        displayPercent: 100,
      },
      {
        expense: 3000.01,
        status: 'danger',
        isOverBudget: true,
        isExactLimit: false,
        remaining: -0.01,
        displayPercent: 100,
      },
    ];

    for (const c of cases) {
      const pool = domain.computeBudgetPool({
        baseBudget: 3000,
        totalExpense: c.expense,
      });
      expect(pool.status).toBe(c.status);
      expect(pool.isOverBudget).toBe(c.isOverBudget);
      expect(pool.isExactLimit).toBe(c.isExactLimit);
      expect(pool.remaining).toBe(c.remaining);
      expect(pool.displayPercent).toBe(c.displayPercent);
    }
  });

  it('v1.7.6 #06: accumulates all-months budget limit across distinct record months', () => {
    const records = [
      { date: '2026-11-05', type: 'expense', amount: 1000 },
      { date: '2026-11-20', type: 'expense', amount: 800 },
      { date: '2026-12-03', type: 'expense', amount: 1800 },
    ];
    const multi = domain.computeAllMonthsBudgetLimit(records, {}, 3000);
    expect(multi).toEqual({ totalBaseBudget: 6000, monthCount: 2 });

    const pool = domain.computeBudgetPool({
      baseBudget: multi.totalBaseBudget,
      totalExpense: 3600,
    });
    expect(pool.displayPercent).toBe(60);
    expect(pool.remaining).toBe(2400);
    expect(pool.status).toBe('normal');

    const withOverride = domain.computeAllMonthsBudgetLimit(
      records,
      { '2026-11': 2500 },
      3000,
    );
    expect(withOverride).toEqual({ totalBaseBudget: 5500, monthCount: 2 });

    expect(domain.computeAllMonthsBudgetLimit([], {}, 3000)).toEqual({
      totalBaseBudget: 3000,
      monthCount: 1,
    });
  });

  it('v1.7.6 KPI: splits daily vs all-scope expenses and computes dynamic cash flow semantics', () => {
    const records = [
      { date: '2026-12-01', type: 'income', amount: 630, category: 'Salary' },
      {
        date: '2026-12-05',
        type: 'expense',
        amount: 400,
        category: 'Food & Dining',
        note: 'Lunch',
      },
      {
        date: '2026-12-08',
        type: 'expense',
        amount: 200,
        category: 'Shopping',
        project_id: 'proj-1',
        note: 'Camera gear',
      },
      {
        date: '2026-12-10',
        type: 'expense',
        amount: 179,
        category: 'Shopping',
        note: '[专款 · 购物用] 耳机',
      },
    ];

    const daily = domain.computeKpiBreakdown(records, '2026-12', 'daily');
    expect(daily).toEqual({
      scope: 'daily',
      income: 630,
      dailyExpense: 400,
      projectExpense: 379,
      totalExpense: 779,
      activeExpense: 400,
      netFlow: 230,
      flowStatus: 'surplus',
    });

    const all = domain.computeKpiBreakdown(records, '2026-12', 'all');
    expect(all).toEqual({
      scope: 'all',
      income: 630,
      dailyExpense: 400,
      projectExpense: 379,
      totalExpense: 779,
      activeExpense: 779,
      netFlow: -149,
      flowStatus: 'deficit',
    });

    const balanced = domain.computeKpiBreakdown(
      [
        { date: '2026-12-01', type: 'income', amount: 400 },
        { date: '2026-12-02', type: 'expense', amount: 400 },
        {
          date: '2026-12-03',
          type: 'expense',
          amount: 120,
          project_id: 'proj-2',
        },
      ],
      '2026-12',
      'daily',
    );
    expect(balanced.netFlow).toBe(0);
    expect(balanced.flowStatus).toBe('balanced');
  });
});
