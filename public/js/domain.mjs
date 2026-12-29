/* MonetaX Engine - Pure Financial & Analytics Domain Module (Zero DOM / Zero I/O) */

/**
 * ============================================================================
 * LedgerDomain — 纯财务与统计计算领域模块
 * 原则：无 DOM、无 localStorage、无 fetch、无全局 state 副作用，可直接在 Vitest 零 mock 单测。
 * ============================================================================
 */

function roundCurrency(value) {
  return Number((Number(value) || 0).toFixed(2));
}

/**
 * 1. 计算月度收支汇总与分类占比
 */
function computeMonthlySummary(records, month = 'all') {
  const list = (Array.isArray(records) ? records : []).filter((r) =>
    month === 'all'
      ? true
      : Boolean(r?.date && String(r.date).startsWith(month)),
  );

  let totalIncome = 0;
  let totalExpense = 0;
  const categoryMap = new Map();
  for (const r of list) {
    const amt = Math.abs(parseFloat(r.amount) || 0);
    if (r.type === 'income') {
      totalIncome += amt;
    } else {
      totalExpense += amt;
      const cat = getBaseCategory(r.category) || 'Other Expense';
      categoryMap.set(cat, (categoryMap.get(cat) || 0) + amt);
    }
  }

  const categoryBreakdown = Array.from(categoryMap.entries())
    .map(([category, amount]) => ({ category, amount: roundCurrency(amount) }))
    .sort((a, b) => b.amount - a.amount);
  return {
    totalIncome: roundCurrency(totalIncome),
    totalExpense: roundCurrency(totalExpense),
    netBalance: roundCurrency(totalIncome - totalExpense),
    count: list.length,
    categoryBreakdown,
  };
}

/**
 * 1b. 计算首页 KPI 日常 / 全口径双视角拆分与动态现金流语义状态
 */
function computeKpiBreakdown(records, month = 'all', scope = 'daily') {
  const normalizedScope = scope === 'all' ? 'all' : 'daily';
  const list = (Array.isArray(records) ? records : []).filter((r) =>
    month === 'all'
      ? true
      : Boolean(r?.date && String(r.date).startsWith(month)),
  );

  let income = 0;
  let dailyExpense = 0;
  let projectExpense = 0;

  for (const r of list) {
    const amt = Math.abs(parseFloat(r?.amount) || 0);
    if (r?.type === 'income') {
      income += amt;
    } else if (isProjectLinkedRecord(r)) {
      projectExpense += amt;
    } else {
      dailyExpense += amt;
    }
  }

  const roundedIncome = roundCurrency(income);
  const roundedDaily = roundCurrency(dailyExpense);
  const roundedProject = roundCurrency(projectExpense);
  const totalExpense = roundCurrency(roundedDaily + roundedProject);
  const activeExpense =
    normalizedScope === 'all' ? totalExpense : roundedDaily;
  const netFlow = roundCurrency(roundedIncome - activeExpense);
  const flowStatus =
    netFlow > 0 ? 'surplus' : netFlow < 0 ? 'deficit' : 'balanced';

  return {
    scope: normalizedScope,
    income: roundedIncome,
    dailyExpense: roundedDaily,
    projectExpense: roundedProject,
    totalExpense,
    activeExpense,
    netFlow,
    flowStatus,
  };
}

/**
 * 2. 计算月度预算池、剩余额度与三段式告警状态（严格按真实金额判定 + 统一 80% 预警线）
 */
function computeBudgetPool({
  baseBudget = 3000,
  topUps = 0,
  lockedFunds = 0,
  totalExpense = 0,
  recurringTotal = 0,
  topupSpent = 0,
} = {}) {
  const effectiveBudget = Math.max(
    0,
    roundCurrency(
      (parseFloat(baseBudget) || 0) +
        (parseFloat(topUps) || 0) -
        (parseFloat(lockedFunds) || 0),
    ),
  );
  const spent = roundCurrency(Math.abs(parseFloat(totalExpense) || 0));
  const recurring = roundCurrency(Math.abs(parseFloat(recurringTotal) || 0));
  const topupUsed = roundCurrency(Math.abs(parseFloat(topupSpent) || 0));
  const totalUsed = roundCurrency(spent + recurring + topupUsed);
  const remaining = roundCurrency(effectiveBudget - totalUsed);
  const isOverBudget = totalUsed > effectiveBudget;
  const isExactLimit = effectiveBudget > 0 && totalUsed === effectiveBudget;
  const rawUsageRatio =
    effectiveBudget > 0
      ? totalUsed / effectiveBudget
      : totalUsed > 0
        ? Infinity
        : 0;
  const usagePercent =
    effectiveBudget > 0
      ? roundCurrency((totalUsed / effectiveBudget) * 100)
      : totalUsed > 0
        ? 100
        : 0;
  const displayPercent = isOverBudget
    ? Math.max(100, Math.round(usagePercent))
    : isExactLimit
      ? 100
      : Math.min(99, Math.round(usagePercent));
  const recurringPct =
    effectiveBudget > 0
      ? Math.min(100, roundCurrency((recurring / effectiveBudget) * 100))
      : recurring > 0
        ? 100
        : 0;
  const dailyPct =
    effectiveBudget > 0
      ? Math.min(
          Math.max(0, roundCurrency(100 - recurringPct)),
          roundCurrency((spent / effectiveBudget) * 100),
        )
      : spent > 0
        ? Math.max(0, roundCurrency(100 - recurringPct))
        : 0;
  const topupPct =
    effectiveBudget > 0
      ? Math.min(
          Math.max(0, roundCurrency(100 - recurringPct - dailyPct)),
          roundCurrency((topupUsed / effectiveBudget) * 100),
        )
      : topupUsed > 0
        ? Math.max(0, roundCurrency(100 - recurringPct - dailyPct))
        : 0;
  const status = isOverBudget
    ? 'danger'
    : rawUsageRatio >= 0.8
      ? 'warning'
      : 'normal';
  return {
    effectiveBudget,
    spent,
    recurring,
    topupUsed,
    totalUsed,
    remaining,
    usagePercent,
    displayPercent,
    isOverBudget,
    isExactLimit,
    recurringPct,
    dailyPct,
    topupPct,
    status,
  };
}

/**
 * 2b. 计算「所有月份」模式下的累计基础预算（按账单实际涉及的不重复 YYYY-MM 月数逐月累加）
 */
function computeAllMonthsBudgetLimit(
  records,
  monthlyBudgetsMap = {},
  defaultBudget = 3000,
) {
  const fallback = Math.max(0, roundCurrency(parseFloat(defaultBudget) || 0));
  const map =
    monthlyBudgetsMap && typeof monthlyBudgetsMap === 'object'
      ? monthlyBudgetsMap
      : {};
  const months = new Set();
  (Array.isArray(records) ? records : []).forEach((r) => {
    const monthStr = r?.date ? String(r.date).slice(0, 7) : '';
    if (/^\d{4}-\d{2}$/.test(monthStr)) {
      months.add(monthStr);
    }
  });
  if (months.size === 0) {
    return { totalBaseBudget: fallback, monthCount: 1 };
  }
  let totalBaseBudget = 0;
  for (const m of months) {
    const raw = map[m];
    const parsed =
      raw !== undefined &&
      raw !== null &&
      raw !== '' &&
      !Number.isNaN(Number(raw))
        ? Math.max(0, Number(raw))
        : fallback;
    totalBaseBudget += parsed;
  }
  return {
    totalBaseBudget: roundCurrency(totalBaseBudget),
    monthCount: months.size,
  };
}

/**
 * 3. 计算连续记账打卡天数（兼容今天 / 昨天锚点）
 */
function computeStreak(records, todayStr) {
  const dates = new Set(
    (Array.isArray(records) ? records : [])
      .map((r) => (r?.date ? String(r.date).slice(0, 10) : ''))
      .filter(Boolean),
  );
  if (dates.size === 0 || !todayStr) return 0;

  const prevDay = (iso) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  };

  let cursor = dates.has(todayStr)
    ? todayStr
    : dates.has(prevDay(todayStr))
      ? prevDay(todayStr)
      : null;
  if (!cursor) return 0;

  let streak = 0;
  while (dates.has(cursor)) {
    streak++;
    cursor = prevDay(cursor);
  }
  return streak;
}

/**
 * 4. 计算 AA 分账与代垫收款状态
 */
function computeSplitBill(totalAmount, friends = []) {
  const total = roundCurrency(Math.max(0, parseFloat(totalAmount) || 0));
  const list = Array.isArray(friends) ? friends : [];
  let friendsSum = 0;
  let received = 0;
  let pending = 0;
  for (const f of list) {
    const amt = roundCurrency(Math.max(0, parseFloat(f?.amount) || 0));
    friendsSum += amt;
    if (f?.paid) received += amt;
    else pending += amt;
  }

  friendsSum = roundCurrency(friendsSum);
  received = roundCurrency(received);
  pending = roundCurrency(pending);
  const isOverSum = total > 0 ? friendsSum > total + 0.001 : friendsSum > 0.001;
  const myShare = Math.max(0, roundCurrency(total - friendsSum));
  const isPureAdvance = total > 0 && myShare === 0 && friendsSum > 0;
  const status =
    list.length > 0 && list.every((f) => Boolean(f?.paid))
      ? 'settled'
      : 'active';
  return {
    total,
    friendsSum,
    myShare,
    isOverSum,
    isPureAdvance,
    received,
    pending,
    status,
  };
}

/**
 * 5. 计算专款项目已用金额、剩余额度与进度百分比
 */
function computeProjectProgress(project) {
  const target = roundCurrency(
    Math.max(0, parseFloat(project?.target_amount) || 0),
  );
  const entries = Array.isArray(project?.entries) ? project.entries : [];
  const spent =
    entries.length > 0
      ? roundCurrency(
          entries.reduce(
            (sum, e) => sum + Math.max(0, parseFloat(e?.amount) || 0),
            0,
          ),
        )
      : roundCurrency(Math.max(0, parseFloat(project?.spent_amount) || 0));

  const remaining = roundCurrency(target - spent);
  const progressPercent =
    target > 0 ? roundCurrency((spent / target) * 100) : spent > 0 ? 100 : 0;
  const isOverBudget = target > 0 && spent > target;
  return { target, spent, remaining, progressPercent, isOverBudget };
}

/**
 * 6. 校验全量 JSON 备份快照结构与版本，返回标准化快照及 6 类数据条数摘要
 */
function validateBackupSnapshot(payload) {
  const isPlainObject = (v) =>
    Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  if (!isPlainObject(payload)) {
    return { valid: false, error: 'Invalid JSON backup payload' };
  }
  if (payload.schemaVersion !== 1) {
    return { valid: false, error: 'Unsupported backup schemaVersion' };
  }
  const d = payload.data;
  if (!isPlainObject(d)) {
    return { valid: false, error: 'Missing backup data object' };
  }
  const hasValidTopUps =
    isPlainObject(d.budgetTopUps) ||
    (Array.isArray(d.budgetTopUps) && d.budgetTopUps.length === 0);
  if (
    !Array.isArray(d.records) ||
    !isPlainObject(d.budgets) ||
    !hasValidTopUps ||
    !Array.isArray(d.projects) ||
    !Array.isArray(d.recurringItems) ||
    !Array.isArray(d.claims)
  ) {
    return { valid: false, error: 'Invalid backup data collections' };
  }
  const normalizedTopUps = Array.isArray(d.budgetTopUps) ? {} : d.budgetTopUps;
  const topUpCount = Object.values(normalizedTopUps).reduce(
    (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
    0,
  );
  const rawScope = isPlainObject(payload.scope) ? payload.scope : null;
  const validScopeTypes = new Set(['all', 'year', 'month']);
  const normalizedScope =
    rawScope && validScopeTypes.has(rawScope.type)
      ? {
          type: rawScope.type,
          value:
            rawScope.type === 'all'
              ? null
              : typeof rawScope.value === 'string' && rawScope.value.trim()
                ? rawScope.value.trim()
                : null,
        }
      : { type: 'all', value: null };
  return {
    valid: true,
    snapshot: {
      schemaVersion: 1,
      appVersion:
        typeof payload.appVersion === 'string' ? payload.appVersion : 'unknown',
      exportedAt:
        typeof payload.exportedAt === 'string' ? payload.exportedAt : null,
      currency: typeof payload.currency === 'string' ? payload.currency : null,
      scope: normalizedScope,
      data: {
        records: d.records,
        budgets: d.budgets,
        budgetTopUps: normalizedTopUps,
        projects: d.projects,
        recurringItems: d.recurringItems,
        claims: d.claims,
      },
    },
    summary: {
      records: d.records.length,
      budgets: Object.keys(d.budgets).length,
      budgetTopUps: topUpCount,
      projects: d.projects.length,
      recurringItems: d.recurringItems.length,
      claims: d.claims.length,
    },
  };
}

/**
 * 6b. 按时间范围（all / year / month）切片 6 类备份数据
 */
function filterBackupDataByScope(data, scope = { type: 'all', value: null }) {
  const safe = {
    records: Array.isArray(data?.records) ? data.records : [],
    budgets:
      data?.budgets &&
      typeof data.budgets === 'object' &&
      !Array.isArray(data.budgets)
        ? data.budgets
        : {},
    budgetTopUps:
      data?.budgetTopUps &&
      typeof data.budgetTopUps === 'object' &&
      !Array.isArray(data.budgetTopUps)
        ? data.budgetTopUps
        : {},
    projects: Array.isArray(data?.projects) ? data.projects : [],
    recurringItems: Array.isArray(data?.recurringItems)
      ? data.recurringItems
      : [],
    claims: Array.isArray(data?.claims) ? data.claims : [],
  };

  if (!scope || scope.type === 'all' || !scope.value) {
    return safe;
  }

  const target = String(scope.value).trim();
  const matchesDate = (val) => {
    if (!val) return false;
    const str = String(val);
    if (scope.type === 'year')
      return str.startsWith(`${target}-`) || str === target;
    if (scope.type === 'month') return str.startsWith(target);
    return true;
  };
  const matchesMonthKey = (monthKey) => {
    if (!monthKey) return false;
    const str = String(monthKey);
    if (scope.type === 'year') return str.startsWith(`${target}-`);
    if (scope.type === 'month') return str === target;
    return true;
  };

  const records = safe.records.filter((r) => matchesDate(r?.date));

  const budgets = {};
  for (const [k, v] of Object.entries(safe.budgets)) {
    if (matchesMonthKey(k)) budgets[k] = v;
  }

  const budgetTopUps = {};
  for (const [k, v] of Object.entries(safe.budgetTopUps)) {
    if (matchesMonthKey(k)) budgetTopUps[k] = v;
  }

  const projects = safe.projects.filter(
    (p) =>
      matchesMonthKey(p?.month) ||
      matchesDate(p?.start_date) ||
      matchesDate(p?.deadline) ||
      matchesDate(p?.created_at) ||
      (Array.isArray(p?.entries) &&
        p.entries.some((e) => matchesDate(e?.date))),
  );

  const recurringItems = safe.recurringItems
    .map((item) => {
      if (!Array.isArray(item?.entries)) return item;
      return {
        ...item,
        entries: item.entries.filter((e) => matchesDate(e?.date)),
      };
    })
    .filter(
      (item) =>
        (Array.isArray(item?.entries) && item.entries.length > 0) ||
        matchesDate(item?.created_at),
    );

  const claims = safe.claims.filter(
    (c) =>
      matchesDate(c?.date) ||
      matchesDate(c?.start_date) ||
      matchesDate(c?.deadline),
  );

  return {
    records,
    budgets,
    budgetTopUps,
    projects,
    recurringItems,
    claims,
  };
}

/**
 * 7. 安全合并本地与备份集合（按 keyFn 去重，保留本地已有记录并补齐缺失项）
 */
function mergeBackupCollection(
  localItems,
  incomingItems,
  keyFn = (item) => item?.id,
) {
  const localList = Array.isArray(localItems) ? localItems : [];
  const incomingList = Array.isArray(incomingItems) ? incomingItems : [];
  const merged = new Map();
  const getKey = (item) => {
    const raw = typeof keyFn === 'function' ? keyFn(item) : item?.id;
    if (raw === undefined || raw === null || raw === '') return null;
    return String(raw);
  };
  for (const item of localList) {
    const key = getKey(item);
    if (key !== null && !merged.has(key)) {
      merged.set(key, item);
    }
  }
  for (const item of incomingList) {
    const key = getKey(item);
    if (key !== null && !merged.has(key)) {
      merged.set(key, item);
    }
  }
  return Array.from(merged.values());
}

/**
 * 8. 解析账单 image_url 字段（兼容空值、历史单图字符串、多图 JSON 数组与非法 JSON 兜底）
 */
function parseImageUrls(raw) {
  if (Array.isArray(raw)) {
    return raw
      .map((u) => (typeof u === 'string' ? u.trim() : ''))
      .filter(Boolean);
  }
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((u) => (typeof u === 'string' ? u.trim() : ''))
          .filter(Boolean);
      }
    } catch {
      return [];
    }
    return [];
  }
  return [trimmed];
}

/**
 * 9. 序列化多图数组回 image_url（0 张 -> null，1 张 -> 原字符串，2-5 张 -> JSON 字符串）
 */
function serializeImageUrls(urls, maxCount = 5) {
  const list = Array.isArray(urls)
    ? urls.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)
    : parseImageUrls(urls);
  const limit = Math.max(1, Number(maxCount) || 5);
  const capped = list.slice(0, limit);
  if (capped.length === 0) return null;
  if (capped.length === 1) return capped[0];
  return JSON.stringify(capped);
}

/**
 * 10. 计算周期分期还清模式（installment）进度与自动已还清判定
 */
function computeInstallmentProgress(item) {
  const target = roundCurrency(
    Math.max(0, parseFloat(item?.target_total) || 0),
  );
  const entries = Array.isArray(item?.entries) ? item.entries : [];
  const paid = roundCurrency(
    entries.reduce(
      (sum, e) => sum + Math.max(0, parseFloat(e?.amount) || 0),
      0,
    ),
  );
  const remaining = roundCurrency(Math.max(0, target - paid));
  const progressPercent =
    target > 0 ? Math.min(100, roundCurrency((paid / target) * 100)) : 0;
  const isSettled =
    item?.mode === 'installment' && target > 0 && paid >= target - 0.001;
  const totalMonths = Math.max(0, parseInt(item?.total_months, 10) || 0);
  const paidMonths = entries.length;
  const remainingMonths =
    totalMonths > 0 ? Math.max(0, totalMonths - paidMonths) : 0;
  return {
    target,
    paid,
    remaining,
    progressPercent,
    isSettled,
    totalMonths,
    paidMonths,
    remainingMonths,
  };
}

/**
 * 11. 汇总指定月份的日常支出总额（自动排除专款消费记录，防止重复扣减月度日常预算）
 */
function computeDailyExpenseExcludingProjects(records, month = 'all') {
  const list = (Array.isArray(records) ? records : []).filter((r) => {
    if (!r || r.type === 'income') return false;
    if (month !== 'all' && !String(r.date || '').startsWith(month)) {
      return false;
    }
    return !isProjectLinkedRecord(r);
  });

  const total = list.reduce(
    (sum, r) => sum + Math.abs(parseFloat(r.amount) || 0),
    0,
  );
  return roundCurrency(total);
}

/**
 * 12. 白名单解析金额输入框简易加减算式（严禁 eval / Function，仅允许数字、小数点与 + / -）
 */
function evaluateAmountExpression(raw) {
  const cleaned = String(raw ?? '').replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, value: null, isExpression: false };
  }

  const exprRegex =
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[+-](?:\d+(?:\.\d*)?|\.\d+))*$/;
  const isExpression = /[+-]/.test(cleaned.slice(1));
  if (!exprRegex.test(cleaned)) {
    return { valid: false, value: null, isExpression };
  }

  const tokens = cleaned.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/g) || [];
  const sum = tokens.reduce((acc, tok) => acc + parseFloat(tok), 0);
  if (!Number.isFinite(sum)) {
    return { valid: false, value: null, isExpression };
  }

  return { valid: true, value: roundCurrency(sum), isExpression };
}

/**
 * 13. 过滤掉 image_url 中的内联 data:image/ Base64（兼容单图与多图 JSON 数组），防止大体积 Base64 写入云端数据库
 */
function stripInlineDataImages(raw, maxCount = 5) {
  const urls = parseImageUrls(raw);
  const cloudOnly = urls.filter(
    (u) => !String(u).toLowerCase().startsWith('data:image/'),
  );
  return serializeImageUrls(cloudOnly, maxCount);
}

/**
 * 14. 拆分 image_url 中的已上传云端图与待补传内联 Base64 图（用于弱网多图分批重试）
 */
function partitionImageUrls(raw) {
  const all = parseImageUrls(raw);
  const cloudUrls = [];
  const pendingDataUrls = [];

  for (const u of all) {
    if (String(u).toLowerCase().startsWith('data:image/')) {
      pendingDataUrls.push(u);
    } else {
      cloudUrls.push(u);
    }
  }
  return {
    cloudUrls,
    pendingDataUrls,
    hasPending: pendingDataUrls.length > 0,
  };
}

/**
 * 15. 统一生成带专款标签前缀的总账备注（如 "[专款 · 旅游] 机票"）
 */
function formatProjectNotePrefix(fundTitle, entryTitle = '') {
  const cleanFund = String(fundTitle || '').trim();
  const cleanEntry = String(entryTitle || '').trim();
  if (!cleanFund) return cleanEntry;
  const tag = `[专款 · ${cleanFund}]`;
  return cleanEntry ? `${tag} ${cleanEntry}` : tag;
}

/**
 * 16. 从总账备注中解析专款名称（兼容 [专款 · X]、[专款:X]、[Fund · X]），无标签返回 null
 */
function parseProjectNoteTitle(note) {
  const str = String(note || '').trim();
  if (!str) return null;
  const m = str.match(/\[(?:专款:|专款\s*·\s*|Fund\s*·\s*)\s*([^\]]+)\]/);
  return m && m[1] ? m[1].trim() : null;
}

/**
 * 17. 统一判断一条总账记录是否关联专款（带 project_id 或备注含专款标签）
 */
function isProjectLinkedRecord(record) {
  if (record?.project_id) return true;
  return Boolean(parseProjectNoteTitle(record?.note));
}

/**
 * 18. 拆分分类为基础分类与自定义子分类（仅针对 Other Expense / Other Income）
 *     例如 "Other Expense - 充值" -> { base: "Other Expense", sub: "充值" }
 */
function parseCategoryParts(raw) {
  const str = String(raw || '').trim();
  if (!str) return { base: '', sub: '' };
  const match = str.match(/^(Other Expense|Other Income)\s*-\s*(.+)$/);
  if (match) {
    return { base: match[1], sub: match[2].trim() };
  }
  return { base: str, sub: '' };
}

/**
 * 19. 拼接基础分类与可选自定义子分类
 */
function formatCategoryKey(base, sub = '') {
  const cleanBase = String(base || '').trim();
  const cleanSub = String(sub || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  if (
    (cleanBase === 'Other Expense' || cleanBase === 'Other Income') &&
    cleanSub
  ) {
    return `${cleanBase} - ${cleanSub}`;
  }
  return cleanBase;
}

/**
 * 20. 提取基础分类（用于环形图汇总、图标与高频分类统计）
 */
function getBaseCategory(raw) {
  return parseCategoryParts(raw).base;
}

/**
 * 21. 计算当月支出较上月的环比变化（MoM）
 *     上月无支出或查看全部月份时返回 null，避免无意义百分比
 */
function computeMonthOverMonthDelta(records, targetMonth) {
  if (!targetMonth || targetMonth === 'all' || !/^\d{4}-\d{2}$/.test(targetMonth)) {
    return null;
  }
  const [yStr, mStr] = targetMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const prevDate = new Date(year, month - 2, 1);
  const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  let currentExpense = 0;
  let prevExpense = 0;
  for (const r of records || []) {
    if (!r || r.type !== 'expense' || !r.date) continue;
    const amt = Number(r.amount) || 0;
    if (String(r.date).startsWith(targetMonth)) {
      currentExpense += amt;
    } else if (String(r.date).startsWith(prevMonth)) {
      prevExpense += amt;
    }
  }
  currentExpense = roundCurrency(currentExpense);
  prevExpense = roundCurrency(prevExpense);
  if (prevExpense <= 0) return null;

  const deltaPercent = Math.round(((currentExpense - prevExpense) / prevExpense) * 100);
  const direction = deltaPercent > 0 ? 'up' : deltaPercent < 0 ? 'down' : 'flat';
  return { currentExpense, prevExpense, prevMonth, deltaPercent, direction };
}

/**
 * 22. 从近 N 天记录中提取高频搜索关键词（剔除空值与专款标签前缀）
 */
function extractTopSearchKeywords(
  records,
  maxCount = 4,
  daysWindow = 60,
  todayStr = null,
) {
  const baseDate = todayStr ? new Date(`${todayStr}T00:00:00`) : new Date();
  const cutoff = new Date(baseDate.getTime() - daysWindow * 24 * 60 * 60 * 1000);
  const cutoffStr = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;

  const counts = new Map();
  for (const r of records || []) {
    if (!r || !r.note) continue;
    if (r.date && String(r.date).slice(0, 10) < cutoffStr) continue;
    const clean = String(r.note)
      .replace(/\[(?:专款:|专款\s*·\s*|Fund\s*·\s*)[^\]]+\]\s*/g, '')
      .trim();
    if (clean.length < 2 || clean.length > 20) continue;
    counts.set(clean, (counts.get(clean) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCount)
    .map(([kw]) => kw);
}

/**
 * 23. Appearance preset palettes & pure CSS variable derivation (WCAG readable)
 */
const APPEARANCE_PRESETS = {
  default: {
    id: 'default',
    labelEn: 'Teal',
    labelZh: '青绿',
    light: { accent: '#0f766e', canvas: '#f1f5f9', surface: '#ffffff' },
    dark: { accent: '#2dd4bf', canvas: '#0b1120', surface: '#151f32' },
  },
  indigo: {
    id: 'indigo',
    labelEn: 'Indigo',
    labelZh: '靛蓝',
    light: { accent: '#4338ca', canvas: '#eef2ff', surface: '#ffffff' },
    dark: { accent: '#818cf8', canvas: '#0c1024', surface: '#171d3a' },
  },
  amber: {
    id: 'amber',
    labelEn: 'Amber',
    labelZh: '琥珀',
    light: { accent: '#b45309', canvas: '#fffbeb', surface: '#ffffff' },
    dark: { accent: '#fbbf24', canvas: '#14110b', surface: '#221c12' },
  },
  forest: {
    id: 'forest',
    labelEn: 'Forest',
    labelZh: '苔绿',
    light: { accent: '#15803d', canvas: '#f0fdf4', surface: '#ffffff' },
    dark: { accent: '#4ade80', canvas: '#0a1610', surface: '#12241b' },
  },
  rose: {
    id: 'rose',
    labelEn: 'Rose',
    labelZh: '玫瑰',
    light: { accent: '#be123c', canvas: '#fff1f2', surface: '#ffffff' },
    dark: { accent: '#fb7185', canvas: '#170d12', surface: '#26161e' },
  },
  oled: {
    id: 'oled',
    labelEn: 'OLED',
    labelZh: '纯黑',
    light: { accent: '#0f766e', canvas: '#f8fafc', surface: '#ffffff' },
    dark: { accent: '#2dd4bf', canvas: '#000000', surface: '#0e1116' },
  },
};

function normalizeHexColor(raw) {
  const s = String(raw || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return `#${s.toLowerCase()}`;
  }
  return null;
}

function hexToRgb(hex) {
  const norm = normalizeHexColor(hex);
  if (!norm) return { r: 15, g: 118, b: 110 };
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

function mixHexColors(hexA, hexB, weightB = 0.2) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, Number(weightB) || 0));
  const mix = (x, y) => Math.round(x * (1 - w) + y * w);
  const toHex = (n) => n.toString(16).padStart(2, '0');
  return `#${toHex(mix(a.r, b.r))}${toHex(mix(a.g, b.g))}${toHex(mix(a.b, b.b))}`;
}

function getRelativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const chan = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}

function deriveAppearanceTokens(config = {}, resolvedTheme = 'dark') {
  const cfg = config && typeof config === 'object' ? config : {};
  const presetId =
    cfg.preset && APPEARANCE_PRESETS[cfg.preset] ? cfg.preset : 'default';
  const mode = resolvedTheme === 'light' ? 'light' : 'dark';
  const presetColors = APPEARANCE_PRESETS[presetId][mode];

  const customAccent = normalizeHexColor(cfg.accent);
  const customCanvas = normalizeHexColor(cfg.canvas);
  const customSurface = normalizeHexColor(cfg.surface);

  if (
    presetId === 'default' &&
    !customAccent &&
    !customCanvas &&
    !customSurface
  ) {
    return { preset: 'default', tokens: {}, isDarkSurface: mode === 'dark' };
  }

  const accent = customAccent || presetColors.accent;
  const canvas = customCanvas || presetColors.canvas;
  const isDarkCanvas = getRelativeLuminance(canvas) < 0.35;
  const surface =
    customSurface ||
    (customCanvas
      ? mixHexColors(canvas, '#ffffff', isDarkCanvas ? 0.07 : 0.88)
      : presetColors.surface);
  const isDarkSurface = getRelativeLuminance(surface) < 0.35;

  const accentRgb = hexToRgb(accent);
  const onAccent = getRelativeLuminance(accent) > 0.4 ? '#0f172a' : '#ffffff';
  const accentHover = mixHexColors(
    accent,
    isDarkCanvas ? '#ffffff' : '#000000',
    0.14,
  );
  const accentSubtle = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, ${isDarkSurface ? 0.16 : 0.12})`;
  const accentGlow = `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, ${isDarkSurface ? 0.28 : 0.18})`;

  const tokens = {
    '--brand-cyan': accent,
    '--brand-cyan-hover': accentHover,
    '--brand-cyan-subtle': accentSubtle,
    '--brand-cyan-glow': accentGlow,
    '--border-focus': accent,
    '--on-accent': onAccent,
    '--bg-canvas': canvas,
    '--bg-surface': surface,
    '--bg-input': isDarkSurface
      ? mixHexColors(canvas, '#000000', 0.15)
      : mixHexColors(surface, '#f1f5f9', 0.6),
    '--bg-subtle': isDarkSurface
      ? mixHexColors(surface, '#ffffff', 0.08)
      : mixHexColors(canvas, '#cbd5e1', 0.35),
    '--bg-hover': isDarkSurface
      ? mixHexColors(surface, '#ffffff', 0.11)
      : mixHexColors(canvas, '#cbd5e1', 0.25),
    '--border-card': isDarkSurface
      ? mixHexColors(surface, '#ffffff', 0.14)
      : mixHexColors(canvas, '#94a3b8', 0.35),
    '--border-input': isDarkSurface
      ? mixHexColors(surface, '#ffffff', 0.24)
      : mixHexColors(canvas, '#64748b', 0.45),
    '--text-primary': isDarkSurface ? '#f8fafc' : '#0f172a',
    '--text-secondary': isDarkSurface ? '#e2e8f0' : '#1e293b',
    '--text-muted': isDarkSurface ? '#cbd5e1' : '#475569',
  };

  return {
    preset: presetId,
    accent,
    canvas,
    surface,
    tokens,
    isDarkSurface,
  };
}

const LedgerDomain = {
  roundCurrency,
  computeMonthlySummary,
  computeKpiBreakdown,
  computeBudgetPool,
  computeAllMonthsBudgetLimit,
  computeStreak,
  computeSplitBill,
  computeProjectProgress,
  validateBackupSnapshot,
  filterBackupDataByScope,
  mergeBackupCollection,
  parseImageUrls,
  serializeImageUrls,
  computeInstallmentProgress,
  computeDailyExpenseExcludingProjects,
  evaluateAmountExpression,
  stripInlineDataImages,
  partitionImageUrls,
  formatProjectNotePrefix,
  parseProjectNoteTitle,
  isProjectLinkedRecord,
  parseCategoryParts,
  formatCategoryKey,
  getBaseCategory,
  computeMonthOverMonthDelta,
  extractTopSearchKeywords,
  APPEARANCE_PRESETS,
  normalizeHexColor,
  getRelativeLuminance,
  deriveAppearanceTokens,
};

export {
  roundCurrency,
  computeMonthlySummary,
  computeKpiBreakdown,
  computeBudgetPool,
  computeAllMonthsBudgetLimit,
  computeStreak,
  computeSplitBill,
  computeProjectProgress,
  validateBackupSnapshot,
  filterBackupDataByScope,
  mergeBackupCollection,
  parseImageUrls,
  serializeImageUrls,
  computeInstallmentProgress,
  computeDailyExpenseExcludingProjects,
  evaluateAmountExpression,
  stripInlineDataImages,
  partitionImageUrls,
  formatProjectNotePrefix,
  parseProjectNoteTitle,
  isProjectLinkedRecord,
  parseCategoryParts,
  formatCategoryKey,
  getBaseCategory,
  computeMonthOverMonthDelta,
  extractTopSearchKeywords,
  APPEARANCE_PRESETS,
  normalizeHexColor,
  getRelativeLuminance,
  deriveAppearanceTokens,
  LedgerDomain,
};

if (typeof window !== 'undefined') {
  window.LedgerDomain = LedgerDomain;
}
