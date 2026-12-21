/* MonetaX Engine - Dedicated Project Budget Cards & Entries */

// ============================================================================
// 13. PROJECTS, SINKING FUNDS & SPLIT BILL CLAIMS MODULE
// ============================================================================

function getActiveStorageUserKey() {
  return (
    state.user?.id ||
    localStorage.getItem('ledger_last_active_user_id') ||
    'guest'
  );
}

function getProjectsStorageKey() {
  return `ledger_projects_${getActiveStorageUserKey()}`;
}

function getDeletedProjectsStorageKey() {
  return `ledger_deleted_projects_${getActiveStorageUserKey()}`;
}

function getClaimsStorageKey() {
  return `ledger_claims_${getActiveStorageUserKey()}`;
}

function getDeletedClaimsStorageKey() {
  return `ledger_deleted_claims_${getActiveStorageUserKey()}`;
}

function getBudgetTopUpsStorageKey() {
  return `ledger_budget_topups_${getActiveStorageUserKey()}`;
}

function getDeletedIdsSet(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function addDeletedId(storageKey, id) {
  if (!id) return;
  try {
    const set = getDeletedIdsSet(storageKey);
    set.add(String(id));
    localStorage.setItem(storageKey, JSON.stringify(Array.from(set)));
  } catch (e) {}
}

function removeDeletedId(storageKey, id) {
  if (!id) return;
  try {
    const set = getDeletedIdsSet(storageKey);
    if (set.delete(String(id))) {
      localStorage.setItem(storageKey, JSON.stringify(Array.from(set)));
    }
  } catch (e) {}
}
window.removeDeletedId = removeDeletedId;

function loadProjects() {
  try {
    const raw = localStorage.getItem(getProjectsStorageKey());
    const parsed = raw ? JSON.parse(raw) : [];
    const deleted = getDeletedIdsSet(getDeletedProjectsStorageKey());
    state.projects = (Array.isArray(parsed) ? parsed : []).filter(
      (p) => p && p.id && !deleted.has(String(p.id)),
    );
  } catch (e) {
    state.projects = [];
  }
}

function normalizeProjectEntries(rawEntries) {
  let list = rawEntries;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch (e) {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && item.id)
    .map((item) => ({
      id: String(item.id),
      record_id: item.record_id ? String(item.record_id) : '',
      title: String(item.title || '').trim(),
      category: item.category || 'Other Expense',
      account_name: item.account_name || item.accountName || 'Cash',
      amount: Number((parseFloat(item.amount) || 0).toFixed(2)),
      date: item.date || getLocalDateString(),
      image_url: item.image_url || item.imageUrl || null,
      image_size_kb: Number(item.image_size_kb ?? item.imageSizeKb) || 0,
      created_at: item.created_at || item.createdAt || new Date().toISOString(),
    }))
    .filter((item) => item.amount > 0);
}

function getProjectSpentAmount(project) {
  if (!project) return 0;
  return LedgerDomain.computeProjectProgress({
    ...project,
    entries: normalizeProjectEntries(project.entries),
  }).spent;
}

function saveProjects(projects, syncCloudMeta = true) {
  const deleted = getDeletedIdsSet(getDeletedProjectsStorageKey());
  const clean = (Array.isArray(projects) ? projects : [])
    .filter((p) => p && p.id && !deleted.has(String(p.id)))
    .map((p) => {
      const entries = normalizeProjectEntries(p.entries);
      const spentAmount =
        entries.length > 0
          ? Number(entries.reduce((sum, e) => sum + e.amount, 0).toFixed(2))
          : Number((parseFloat(p.spent_amount) || 0).toFixed(2));
      return {
        ...p,
        entries,
        spent_amount: spentAmount,
      };
    });
  state.projects = clean;
  try {
    localStorage.setItem(getProjectsStorageKey(), JSON.stringify(clean));
  } catch (e) {}
  if (syncCloudMeta && state.user?.id) {
    syncUserProfileToCloud({
      ledger_projects: clean.map((p) => ({
        id: p.id,
        title: p.title,
        target_amount: p.target_amount,
        spent_amount: p.spent_amount,
        mode: p.mode || 'extra',
        month: p.month,
        status: p.status,
        include_in_budget: Boolean(p.include_in_budget),
        timeframe_type: p.timeframe_type || 'indefinite',
        start_date: p.start_date || null,
        deadline: p.deadline || null,
        entries: (p.entries || []).map((e) => ({
          ...e,
          image_url:
            typeof window.LedgerDomain?.stripInlineDataImages === 'function'
              ? window.LedgerDomain.stripInlineDataImages(e.image_url)
              : e.image_url && !String(e.image_url).includes('data:image/')
                ? e.image_url
                : null,
        })),
        created_at: p.created_at,
      })),
    });
  }
}

function loadBudgetTopUps() {
  try {
    const raw = localStorage.getItem(getBudgetTopUpsStorageKey());
    state.budgetTopUps = raw ? JSON.parse(raw) : {};
  } catch (e) {
    state.budgetTopUps = {};
  }
}

function saveBudgetTopUps(topups, syncCloudMeta = true) {
  state.budgetTopUps = topups || {};
  try {
    localStorage.setItem(
      getBudgetTopUpsStorageKey(),
      JSON.stringify(state.budgetTopUps),
    );
  } catch (e) {}
  if (syncCloudMeta && state.user?.id) {
    syncUserProfileToCloud({ ledger_budget_topups: state.budgetTopUps });
  }
}

function getBudgetTopUpTotal(month) {
  if (!month || month === 'all') month = getCurrentMonthKey();
  const list = state.budgetTopUps[month];
  if (!Array.isArray(list)) return 0;
  return list.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
}

function getLockedSinkingFundAmount() {
  // Independent project budget cards no longer lock or deduct from monthly daily budget
  return 0;
}

function renderRecordSourceBadgeHtml(record) {
  if (!record) return '';
  const note = record.note || '';
  if (record.project_title) {
    return `<span class="badge-source-fund">${SVG_ICONS.target} ${escapeHtml(record.project_title)}</span> `;
  }
  if (
    note.includes('[🎯') ||
    note.includes('[专款:') ||
    note.includes('[专款 · ') ||
    note.includes('[专款·') ||
    note.includes('[Fund · ')
  ) {
    const m = note.match(/\[(?:🎯|专款:|专款\s*·\s*|Fund\s*·\s*)\s*([^\]]+)\]/);
    if (m)
      return `<span class="badge-source-fund">${SVG_ICONS.target} ${escapeHtml(m[1].trim())}</span> `;
  }
  if (
    note.includes('[👥') ||
    note.includes('[AA分摊:') ||
    note.includes('[代垫:')
  ) {
    const m = note.match(/\[(?:👥|AA分摊:|代垫:)\s*([^\]]+)\]/);
    if (m)
      return `<span class="badge-source-claim">${SVG_ICONS.users} ${escapeHtml(m[1])}</span> `;
  }
  return '';
}

function formatRecordCleanNote(note) {
  if (!note) return '—';
  // Strip out bracket tags for cleaner secondary subtitle
  return (
    note
      .replace(/\[(?:🎯|👥|专款:|专款\s*·\s*|Fund\s*·\s*|AA分摊:|代垫:)[^\]]+\]/g, '')
      .trim() || '—'
  );
}

function buildProjectLedgerNote(fundTitle, entryTitle) {
  if (typeof window.LedgerDomain?.formatProjectNotePrefix === 'function') {
    const formatted = window.LedgerDomain.formatProjectNotePrefix(
      fundTitle,
      entryTitle,
    );
    if (formatted) return formatted;
  }
  const cleanFund = String(fundTitle || '').trim();
  const cleanEntry = String(entryTitle || '').trim();
  if (!cleanFund) return cleanEntry;
  const tag = `[专款 · ${cleanFund}]`;
  return cleanEntry ? `${tag} ${cleanEntry}` : tag;
}
window.buildProjectLedgerNote = buildProjectLedgerNote;

function setLiveProjectEntryRecordId(fundId, entryId, recordId) {
  if (!fundId || !entryId || !recordId) return;
  const liveFund = (state.projects || []).find(
    (p) => String(p.id) === String(fundId),
  );
  if (!liveFund) return;
  const liveEntries = normalizeProjectEntries(liveFund.entries);
  const target = liveEntries.find((e) => String(e.id) === String(entryId));
  if (!target) return;
  target.record_id = String(recordId);
  liveFund.entries = liveEntries;
  saveProjects(state.projects);
  if (typeof syncProjectChangeToCloud === 'function') {
    syncProjectChangeToCloud(liveFund).catch(() => {});
  }
}

function findLinkedLedgerRecord(fund, entry) {
  const records = Array.isArray(state.records) ? state.records : [];
  if (entry?.record_id) {
    const byId = records.find((r) => String(r.id) === String(entry.record_id));
    if (byId) return byId;
  }
  const ledgerNote = buildProjectLedgerNote(fund?.title, entry?.title);
  const cleanFundTitle = String(fund?.title || '').trim();
  const tagPrefixes = cleanFundTitle
    ? [
        `[专款 · ${cleanFundTitle}]`,
        `[专款·${cleanFundTitle}]`,
        `[专款:${cleanFundTitle}]`,
        `[Fund · ${cleanFundTitle}]`,
      ]
    : [];
  const normDate = (val) =>
    typeof normalizeRecordDateYMD === 'function'
      ? normalizeRecordDateYMD(val) || String(val || '').slice(0, 10)
      : String(val || '').slice(0, 10);
  const entryDate = normDate(entry?.date);
  const entryAmt = Number(entry?.amount) || 0;
  return (
    records.find((r) => {
      if (!r || r.type === 'income') return false;
      const rDate = normDate(r.date);
      const rAmt = Math.abs(Number(r.amount) || 0);
      if (rDate !== entryDate || Math.abs(rAmt - entryAmt) >= 0.001) return false;
      const rNote = String(r.note || '').trim();
      return (
        rNote === ledgerNote ||
        tagPrefixes.some((prefix) => rNote.startsWith(prefix))
      );
    }) || null
  );
}

function updateCachedRecordsAfterProjectSync() {
  const userKey = state.user?.id || 'guest';
  try {
    const serverOnly = (state.records || []).filter((r) => !r.isDraft);
    localStorage.setItem(
      `ledger_cached_records_${userKey}`,
      JSON.stringify(serverOnly),
    );
  } catch (e) {}
}

async function syncProjectEntryToLedger(fund, entry, action = 'create') {
  if (!fund || !entry) return;
  const ledgerNote = buildProjectLedgerNote(fund.title, entry.title);

  if (action === 'create') {
    const payload = {
      type: 'expense',
      amount: Number(entry.amount) || 0,
      category: entry.category || 'Other Expense',
      account_name: entry.account_name || 'Cash',
      date: entry.date || getLocalDateString(),
      note: ledgerNote,
      image_url: entry.image_url || null,
      image_size_kb: entry.image_size_kb || 0,
    };
    try {
      if (!navigator.onLine) {
        const draft = saveOfflineRecord(payload);
        if (draft?.id) {
          entry.record_id = String(draft.id);
          setLiveProjectEntryRecordId(fund.id, entry.id, draft.id);
        }
        return;
      }
      const created = await LedgerStore.records.create(payload);
      const createdId =
        created?.id || created?.data?.id || `temp-proj-${Date.now()}`;
      entry.record_id = String(createdId);
      const optimistic = {
        id: entry.record_id,
        ...payload,
        project_id: fund.id,
      };
      state.records = [optimistic, ...(state.records || [])];
      updateCachedRecordsAfterProjectSync();
      setLiveProjectEntryRecordId(fund.id, entry.id, entry.record_id);
      if (typeof renderTable === 'function') renderTable();
      if (typeof calculateLocalSummaryMetrics === 'function') {
        calculateLocalSummaryMetrics();
      }
      if (typeof loadAccounts === 'function') loadAccounts();
      if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
      if (typeof renderStreakAndBadges === 'function') renderStreakAndBadges();

      if (String(createdId).startsWith('temp-proj-')) {
        await Promise.all([loadRecords(), loadSummary()]);
        const matched = (state.records || []).find(
          (r) =>
            !String(r.id).startsWith('temp-') &&
            String(r.date || '').slice(0, 10) === String(payload.date).slice(0, 10) &&
            Math.abs(Number(r.amount) - Number(payload.amount)) < 0.001 &&
            String(r.note || '').trim() === ledgerNote,
        );
        if (matched?.id) {
          entry.record_id = String(matched.id);
          setLiveProjectEntryRecordId(fund.id, entry.id, matched.id);
        }
      }
    } catch (err) {
      if (!navigator.onLine || err?.name === 'TypeError' || err?.message?.includes('fetch')) {
        const draft = saveOfflineRecord(payload);
        if (draft?.id) {
          entry.record_id = String(draft.id);
          setLiveProjectEntryRecordId(fund.id, entry.id, draft.id);
        }
      } else {
        console.warn('syncProjectEntryToLedger create warning:', err);
      }
    }
    return;
  }

  if (action === 'update') {
    const rec = findLinkedLedgerRecord(fund, entry);
    const targetId = rec?.id || entry.record_id;
    if (!targetId) return;
    const updatedPayload = {
      type: 'expense',
      amount: Number(entry.amount) || 0,
      category: entry.category || 'Other Expense',
      account_name: entry.account_name || 'Cash',
      date: entry.date || getLocalDateString(),
      note: ledgerNote,
      image_url: entry.image_url || null,
      image_size_kb: entry.image_size_kb || 0,
    };
    if (rec) {
      Object.assign(rec, updatedPayload);
      updateCachedRecordsAfterProjectSync();
    }
    if (!entry.record_id) {
      setLiveProjectEntryRecordId(fund.id, entry.id, targetId);
    }
    try {
      if (!String(targetId).startsWith('draft-')) {
        await LedgerStore.records.update(targetId, updatedPayload, false);
      }
    } catch (err) {
      console.warn('syncProjectEntryToLedger update warning:', err);
    }
    if (typeof renderTable === 'function') renderTable();
    if (typeof calculateLocalSummaryMetrics === 'function') {
      calculateLocalSummaryMetrics();
    }
    if (typeof loadAccounts === 'function') loadAccounts();
    if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
    return;
  }

  if (action === 'delete') {
    let rec = findLinkedLedgerRecord(fund, entry);
    if (!rec && navigator.onLine && typeof loadRecords === 'function') {
      await loadRecords();
      rec = findLinkedLedgerRecord(fund, entry);
    }
    const targetId = String(rec?.id || entry.record_id || '');
    if (!targetId) return;
    state.records = (state.records || []).filter(
      (r) => String(r.id) !== targetId,
    );
    updateCachedRecordsAfterProjectSync();
    try {
      if (targetId.startsWith('draft-')) {
        const queue = getOfflineQueue().filter((q) => String(q.id) !== targetId);
        saveOfflineQueue(queue);
      } else if (!targetId.startsWith('temp-')) {
        await LedgerStore.records.remove(targetId);
      }
    } catch (err) {
      console.warn('syncProjectEntryToLedger delete warning:', err);
    }
    if (typeof renderTable === 'function') renderTable();
    if (typeof calculateLocalSummaryMetrics === 'function') {
      calculateLocalSummaryMetrics();
    }
    if (typeof loadAccounts === 'function') loadAccounts();
    if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
    if (navigator.onLine && typeof loadSummary === 'function') {
      loadSummary().catch(() => {});
    }
  }
}
window.syncProjectEntryToLedger = syncProjectEntryToLedger;

window.syncLedgerRecordToProject = function (
  record,
  action = 'update',
  options = {},
) {
  const { skipCloudSync = false } = options || {};
  if (!record || !record.id) return null;
  const recId = String(record.id);
  const projects = state.projects || [];
  let matchedFund = null;
  let matchedIdx = -1;

  for (const fund of projects) {
    const entries = normalizeProjectEntries(fund.entries);
    const idx = entries.findIndex((e) => e.record_id && String(e.record_id) === recId);
    if (idx !== -1) {
      matchedFund = fund;
      matchedIdx = idx;
      break;
    }
  }

  // Fallback match by [专款 · 项目名] tag + date + amount if record_id was not yet persisted
  if (!matchedFund) {
    const noteStr = String(record.note || '').trim();
    const tagMatch = noteStr.match(/^\[(?:专款\s*·\s*|Fund\s*·\s*)([^\]]+)\]/);
    if (tagMatch) {
      const targetFundTitle = tagMatch[1].trim();
      const recDate = String(record.date || '').slice(0, 10);
      const recAmt = Math.abs(Number(record.amount) || 0);
      for (const fund of projects) {
        if (String(fund.title || '').trim() !== targetFundTitle) continue;
        const entries = normalizeProjectEntries(fund.entries);
        const idx = entries.findIndex(
          (e) =>
            String(e.date || '').slice(0, 10) === recDate &&
            Math.abs((Number(e.amount) || 0) - recAmt) < 0.001,
        );
        if (idx !== -1) {
          matchedFund = fund;
          matchedIdx = idx;
          break;
        }
      }
    }
  }

  if (!matchedFund || matchedIdx === -1) return null;
  const entries = normalizeProjectEntries(matchedFund.entries);
  if (action === 'delete') {
    entries.splice(matchedIdx, 1);
  } else {
    const cleanTitle = formatRecordCleanNote(record.note);
    entries[matchedIdx] = {
      ...entries[matchedIdx],
      title: cleanTitle === '—' ? '' : cleanTitle,
      category: record.category || entries[matchedIdx].category,
      account_name: record.account_name || entries[matchedIdx].account_name,
      amount: Number((parseFloat(record.amount) || 0).toFixed(2)),
      date: record.date || entries[matchedIdx].date,
      image_url: record.image_url !== undefined ? record.image_url : entries[matchedIdx].image_url,
      image_size_kb:
        record.image_size_kb !== undefined
          ? record.image_size_kb
          : entries[matchedIdx].image_size_kb,
    };
  }
  matchedFund.entries = entries;
  matchedFund.spent_amount = getProjectSpentAmount(matchedFund);
  saveProjects(state.projects, !skipCloudSync);
  renderSinkingFunds();
  if (
    state.activeProjectId &&
    String(state.activeProjectId) === String(matchedFund.id)
  ) {
    renderProjectDetailModal();
  }
  if (!skipCloudSync) {
    syncProjectChangeToCloud(matchedFund).catch(() => {});
  }
  return matchedFund;
};

function normalizeProjectItem(d) {
  if (!d || !d.id) return null;
  const entries = normalizeProjectEntries(d.entries);
  const rawSpent = parseFloat(d.spent_amount ?? d.spentAmount) || 0;
  const spent =
    entries.length > 0
      ? Number(entries.reduce((sum, e) => sum + e.amount, 0).toFixed(2))
      : Number(rawSpent.toFixed(2));
  const rawCreatedDate =
    d.created_at || d.createdAt
      ? String(d.created_at || d.createdAt).slice(0, 10)
      : getLocalDateString();
  return {
    id: String(d.id),
    title: d.title || '',
    icon: SVG_ICONS.target,
    target_amount: parseFloat(d.target_amount ?? d.targetAmount) || 0,
    spent_amount: spent,
    mode: d.mode || 'extra',
    month: d.month || getCurrentMonthKey(),
    status: d.status || 'active',
    include_in_budget: Boolean(d.include_in_budget ?? d.includeInBudget),
    is_monthly_topup: Boolean(d.is_monthly_topup ?? d.isMonthlyTopup),
    timeframe_type: d.timeframe_type || d.timeframeType || 'indefinite',
    start_date: d.start_date || d.startDate || rawCreatedDate,
    deadline: d.deadline || null,
    entries,
    created_at: d.created_at || d.createdAt || new Date().toISOString(),
  };
}

async function fetchProjectsFromBackend() {
  const userId = state.user?.id;
  if (!userId) return;

  const deleted = getDeletedIdsSet(getDeletedProjectsStorageKey());
  const existingById = new Map();

  // Seed migration fallback from user_metadata snapshot first, then localStorage cache (local takes priority)
  const metaProjects = state.user?.user_metadata?.ledger_projects;
  if (Array.isArray(metaProjects)) {
    metaProjects.forEach((mp) => {
      const norm = normalizeProjectItem(mp);
      if (norm && !deleted.has(norm.id)) {
        existingById.set(norm.id, norm);
      }
    });
  }
  (state.projects || []).forEach((lp) => {
    const norm = normalizeProjectItem(lp);
    if (norm && !deleted.has(norm.id)) {
      existingById.set(norm.id, norm);
    }
  });

  const mergedMap = new Map();
  const projectsNeedingCloudBackfill = [];

  const mergeWithLocalFallback = (norm) => {
    const prev = existingById.get(norm.id);
    let needsBackfill = false;
    if (prev) {
      if (norm.entries.length === 0 && prev.entries?.length > 0) {
        norm.entries = normalizeProjectEntries(prev.entries);
        norm.spent_amount = getProjectSpentAmount(norm);
        needsBackfill = true;
      }
      if (!norm.include_in_budget && prev.include_in_budget) {
        norm.include_in_budget = prev.include_in_budget;
        needsBackfill = true;
      }
      if (
        norm.timeframe_type === 'indefinite' &&
        !norm.deadline &&
        (prev.deadline ||
          (prev.timeframe_type && prev.timeframe_type !== 'indefinite'))
      ) {
        norm.timeframe_type = prev.timeframe_type;
        norm.start_date = prev.start_date;
        norm.deadline = prev.deadline;
        needsBackfill = true;
      }
      if (prev.is_monthly_topup && !norm.is_monthly_topup) {
        norm.is_monthly_topup = true;
      }
    }
    if (needsBackfill) {
      projectsNeedingCloudBackfill.push(norm);
    }
    return norm;
  };

  // Fetch authoritatively from Supabase Cloud Table for current userId
  if (supabaseClient && userId) {
    try {
      const { data, error } = await supabaseClient
        .from('projects')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        data.forEach((d) => {
          if (d.user_id && String(d.user_id) !== String(userId)) return;
          const norm = normalizeProjectItem(d);
          if (norm && !deleted.has(norm.id)) {
            mergedMap.set(norm.id, mergeWithLocalFallback(norm));
          }
        });
        // Preserve & promote any local/metadata projects created before Supabase sync
        existingById.forEach((localProj, id) => {
          if (!mergedMap.has(id) && !deleted.has(id)) {
            mergedMap.set(id, localProj);
            projectsNeedingCloudBackfill.push(localProj);
          }
        });

        const finalProjects = Array.from(mergedMap.values()).sort((a, b) =>
          String(b.created_at || '').localeCompare(String(a.created_at || '')),
        );
        saveProjects(finalProjects, true);
        renderSinkingFunds();
        renderBudgetTracker();

        if (projectsNeedingCloudBackfill.length > 0) {
          Promise.allSettled(
            projectsNeedingCloudBackfill.map((p) =>
              syncProjectChangeToCloud(p),
            ),
          ).catch(() => {});
        }
        return;
      }
    } catch (e) {}
  }

  // Fallback to NestJS Backend API (strictly scoped by x-user-id header)
  try {
    const res = await fetch('/api/projects', {
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        data.forEach((d) => {
          const ownerId = d.user_id || d.userId;
          if (ownerId && String(ownerId) !== String(userId)) return;
          const norm = normalizeProjectItem(d);
          if (norm && !deleted.has(norm.id)) {
            mergedMap.set(norm.id, mergeWithLocalFallback(norm));
          }
        });
      }
    }
  } catch (e) {}

  existingById.forEach((localProj, id) => {
    if (!mergedMap.has(id) && !deleted.has(id)) {
      mergedMap.set(id, localProj);
    }
  });

  const finalProjects = Array.from(mergedMap.values()).sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || '')),
  );

  saveProjects(finalProjects, false);
  renderSinkingFunds();
  renderBudgetTracker();
}

function renderProjectsView() {
  loadProjects();
  loadClaims();
  loadBudgetTopUps();

  renderSinkingFunds();
  renderClaims();

  fetchProjectsFromBackend();
  fetchClaimsFromBackend();
}

function formatProjectOutcomeSummary(target, spent, isSettled) {
  const sym = state.currency || 'RM';
  const diff = Number((target - spent).toFixed(2));
  const isOverBudget = diff < 0;
  const absAmount = formatNumber(Math.abs(diff));
  const label = isOverBudget ? t('fund_over_budget') : t('fund_remaining');
  const fullText = isSettled
    ? `${t('fund_settled')} · ${label} ${sym} ${absAmount}`
    : `${label} ${sym} ${absAmount}`;
  return { diff, isOverBudget, absAmount, label, fullText };
}

function formatLocalDateObj(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDateStr(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function addMonthsSafe(dateObj, months) {
  const targetMonth = dateObj.getMonth() + months;
  const targetYear = dateObj.getFullYear() + Math.floor(targetMonth / 12);
  const normMonth = ((targetMonth % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(targetYear, normMonth + 1, 0).getDate();
  return new Date(
    targetYear,
    normMonth,
    Math.min(dateObj.getDate(), lastDayOfTargetMonth),
  );
}

function computeTimeframeDates(
  timeframeType,
  startStr,
  currentDeadlineStr = null,
) {
  const startDate = parseLocalDateStr(startStr) || new Date();
  const normalizedStart = formatLocalDateObj(startDate);

  if (timeframeType === 'indefinite') {
    return { start_date: normalizedStart, deadline: null };
  }
  if (timeframeType === '2w') {
    const end = new Date(startDate);
    end.setDate(end.getDate() + 14);
    return { start_date: normalizedStart, deadline: formatLocalDateObj(end) };
  }
  if (timeframeType === 'this_month') {
    const end = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0);
    return { start_date: normalizedStart, deadline: formatLocalDateObj(end) };
  }
  if (timeframeType === '1m') {
    return {
      start_date: normalizedStart,
      deadline: formatLocalDateObj(addMonthsSafe(startDate, 1)),
    };
  }
  if (timeframeType === '3m') {
    return {
      start_date: normalizedStart,
      deadline: formatLocalDateObj(addMonthsSafe(startDate, 3)),
    };
  }
  // Custom timeframe
  let deadline = currentDeadlineStr;
  if (!deadline || !parseLocalDateStr(deadline)) {
    const fallbackEnd = new Date(startDate);
    fallbackEnd.setDate(fallbackEnd.getDate() + 14);
    deadline = formatLocalDateObj(fallbackEnd);
  }
  return { start_date: normalizedStart, deadline };
}

function applyProjectTimeframeUI(prefix, timeframeType, startVal, deadlineVal) {
  const configs = {
    new: {
      pillsEl: elements.newProjectTimeframePills,
      datesRowEl: elements.newProjectDatesRow,
      startInput: elements.newProjectStartInput,
      deadlineInput: elements.newProjectDeadlineInput,
      stateKey: 'newProjectTimeframe',
    },
    edit: {
      pillsEl: elements.editProjectTimeframePills,
      datesRowEl: elements.editProjectDatesRow,
      startInput: elements.editProjectStartInput,
      deadlineInput: elements.editProjectDeadlineInput,
      stateKey: 'editProjectTimeframe',
    },
    claim: {
      pillsEl: elements.editClaimTimeframePills,
      datesRowEl: elements.editClaimDatesRow,
      startInput: elements.editClaimStartInput,
      deadlineInput: elements.editClaimDeadlineInput,
      stateKey: 'editClaimTimeframe',
    },
  };
  const cfg = configs[prefix] || configs.edit;
  const { pillsEl, datesRowEl, startInput, deadlineInput, stateKey } = cfg;

  const tf = timeframeType || 'indefinite';
  state[stateKey] = tf;

  pillsEl?.querySelectorAll('.timeframe-pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-timeframe') === tf);
  });

  const computed = computeTimeframeDates(tf, startVal, deadlineVal);
  if (startInput) startInput.value = computed.start_date;
  if (deadlineInput) deadlineInput.value = computed.deadline || '';

  const isIndefinite = tf === 'indefinite';
  datesRowEl?.classList.toggle('hidden', isIndefinite);
  if (prefix === 'new' && elements.newProjectTimeframeHint) {
    elements.newProjectTimeframeHint.classList.toggle('hidden', !isIndefinite);
  }
}

function formatProjectTimeframeBadge(fund) {
  const isZh = state.lang === 'zh';
  const deadline = fund?.deadline || null;
  if (!deadline || fund?.timeframe_type === 'indefinite') {
    return {
      text: isZh ? '长期未定' : 'Flexible',
      isOverdue: false,
    };
  }

  if (fund.status === 'settled') {
    return {
      text: isZh ? `期限至 ${deadline}` : `Due ${deadline}`,
      isOverdue: false,
    };
  }

  const today = parseLocalDateStr(getLocalDateString());
  const due = parseLocalDateStr(deadline);
  if (!today || !due) {
    return { text: deadline, isOverdue: false };
  }
  const diffDays = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (diffDays > 0) {
    return {
      text: isZh
        ? `剩 ${diffDays} 天 (${deadline.slice(5)})`
        : `${diffDays}d left (${deadline.slice(5)})`,
      isOverdue: false,
    };
  }
  if (diffDays === 0) {
    return {
      text: isZh ? '今日到期' : 'Due today',
      isOverdue: false,
    };
  }
  return {
    text: isZh
      ? `已超期 ${Math.abs(diffDays)} 天`
      : `${Math.abs(diffDays)}d overdue`,
    isOverdue: true,
  };
}

function syncProjectTimeframeVisibility(prefix, isMonthlyTopup) {
  const checked = Boolean(isMonthlyTopup);
  const groupId =
    prefix === 'edit' ? 'editProjectTimeframeGroup' : 'newProjectTimeframeGroup';
  const groupEl = document.getElementById(groupId);
  if (groupEl) {
    groupEl.classList.toggle('hidden', checked);
  }
  const descId =
    prefix === 'edit'
      ? 'editProjectIncludeBudgetDesc'
      : 'newProjectIncludeBudgetDesc';
  const descEl = document.getElementById(descId);
  if (descEl) {
    descEl.textContent = checked
      ? t('include_in_monthly_budget_desc_on')
      : t('include_in_monthly_budget_desc_off');
  }
  const cardId =
    prefix === 'edit'
      ? 'editProjectBudgetToggleCard'
      : 'newProjectBudgetToggleCard';
  const cardEl = document.getElementById(cardId);
  if (cardEl) {
    cardEl.classList.toggle('is-monthly-topup', checked);
  }
}

function getMonthlyTopupProjects(targetMonth) {
  const monthKey =
    !targetMonth || targetMonth === 'all' ? getCurrentMonthKey() : targetMonth;
  return (state.projects || []).filter((p) => {
    if (!p || p.status !== 'active' || !p.is_monthly_topup) return false;
    if (targetMonth === 'all') return true;
    return (
      p.month === monthKey ||
      String(p.start_date || '').startsWith(monthKey)
    );
  });
}

function getMonthlyTopupFundSummary(targetMonth) {
  const funds = getMonthlyTopupProjects(targetMonth);
  let totalTarget = 0;
  let totalSpent = 0;
  funds.forEach((f) => {
    totalTarget += parseFloat(f.target_amount) || 0;
    totalSpent += getProjectSpentAmount(f);
  });
  return {
    funds,
    totalTarget: Number(totalTarget.toFixed(2)),
    totalSpent: Number(totalSpent.toFixed(2)),
  };
}

function isProjectVisibleInBudgetMonth(fund, targetMonth) {
  if (!fund || fund.status !== 'active' || fund.is_monthly_topup) {
    return false;
  }
  if (!fund.deadline || fund.timeframe_type === 'indefinite') {
    // Active ongoing independent reserve funds stay visible every month until completed
    return true;
  }
  const monthKey =
    !targetMonth || targetMonth === 'all' ? getCurrentMonthKey() : targetMonth;
  const parts = monthKey.split('-').map(Number);
  if (parts.length !== 2 || parts.some((n) => Number.isNaN(n))) return true;
  const monthStart = `${parts[0]}-${String(parts[1]).padStart(2, '0')}-01`;
  const lastDay = new Date(parts[0], parts[1], 0).getDate();
  const monthEnd = `${parts[0]}-${String(parts[1]).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const startStr = fund.start_date || monthStart;
  // Overlaps viewed calendar month, OR still active/overdue in current real month
  const overlapsMonth = startStr <= monthEnd && fund.deadline >= monthStart;
  const isCurrentRealMonth = monthKey === getCurrentMonthKey();
  return overlapsMonth || isCurrentRealMonth;
}

function renderBudgetFundRowList(funds, sym, isTopup = false) {
  return funds
    .map((fund) => {
      const target = parseFloat(fund.target_amount) || 0;
      const spent = getProjectSpentAmount(fund);
      const pctBar =
        target > 0 ? Math.min(100, Math.round((spent / target) * 100)) : 0;
      const outcome = formatProjectOutcomeSummary(target, spent, false);
      const tf = isTopup
        ? {
            text: state.lang === 'zh' ? '仅限当月' : 'This Month',
            isOverdue: false,
          }
        : formatProjectTimeframeBadge(fund);

      return `
        <div
          class="budget-fund-row ${isTopup ? 'is-monthly-topup' : ''}"
          role="button"
          tabindex="0"
          onclick="openProjectDetailModal('${fund.id}')"
          onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openProjectDetailModal('${fund.id}');}"
        >
          <div class="budget-fund-row-top">
            <div class="budget-fund-row-left">
              <span class="budget-fund-row-title"><span class="inline-svg-icon">${SVG_ICONS.target}</span><span>${escapeHtml(fund.title)}</span></span>
              <span class="project-badge-timeframe ${tf.isOverdue ? 'is-overdue' : ''} ${isTopup ? 'is-topup-tag' : ''}">${escapeHtml(tf.text)}</span>
            </div>
            <div class="budget-fund-row-right">
              <span class="budget-fund-numbers">${sym} ${formatNumber(spent)} / ${sym} ${formatNumber(target)}</span>
              <span class="budget-fund-outcome ${outcome.isOverBudget ? 'is-over-budget' : 'is-remaining'}">
                ${outcome.label} ${sym} ${outcome.absAmount}
              </span>
            </div>
          </div>
          <div class="budget-fund-bar-track">
            <div
              class="budget-fund-bar-fill ${isTopup ? 'is-topup-bar' : ''} ${outcome.isOverBudget ? 'is-over-budget' : ''}"
              style="width: ${pctBar}%;"
            ></div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderBudgetFundsSection(
  targetMonth,
  dailyExpense = 0,
  baseDailyBudget = 0,
  topupBudget = 0,
  topupSpent = 0,
) {
  const topupSection = document.getElementById('budgetTopupFundsSection');
  const topupListEl = document.getElementById('budgetTopupFundsList');
  const topupCountEl = document.getElementById('budgetTopupFundsCountBadge');
  const topupSummaryEl = document.getElementById('budgetTopupFundsSummaryText');

  const section = elements.budgetFundsSection;
  const listEl = elements.budgetFundsList;
  const overviewEl = elements.budgetCombinedOverview;
  if (!section || !listEl) return;

  const topupFunds = getMonthlyTopupProjects(targetMonth);
  const independentFunds = (state.projects || []).filter((p) =>
    isProjectVisibleInBudgetMonth(p, targetMonth),
  );

  const sym = state.currency || 'RM';
  const isZh = state.lang === 'zh';

  // 1. Render Amber Monthly Top-Up Funds Section (separate from independent funds)
  if (topupSection && topupListEl) {
    if (topupFunds.length === 0) {
      topupSection.classList.add('hidden');
      topupListEl.innerHTML = '';
    } else {
      topupSection.classList.remove('hidden');
      if (topupCountEl) {
        topupCountEl.textContent = isZh
          ? `${topupFunds.length} 项当月`
          : `${topupFunds.length} this month`;
      }
      if (topupSummaryEl) {
        topupSummaryEl.textContent = isZh
          ? `已用 ${sym} ${formatNumber(topupSpent)} / ${sym} ${formatNumber(topupBudget)}`
          : `Spent ${sym} ${formatNumber(topupSpent)} / ${sym} ${formatNumber(topupBudget)}`;
      }
      topupListEl.innerHTML = renderBudgetFundRowList(topupFunds, sym, true);
    }
  }

  // 2. Render Purple Independent Reserved Funds Section
  let indepTarget = 0;
  let indepSpent = 0;
  independentFunds.forEach((f) => {
    indepTarget += parseFloat(f.target_amount) || 0;
    indepSpent += getProjectSpentAmount(f);
  });

  if (independentFunds.length === 0) {
    section.classList.add('hidden');
    listEl.innerHTML = '';
  } else {
    section.classList.remove('hidden');
    if (elements.budgetFundsCountBadge) {
      elements.budgetFundsCountBadge.textContent = isZh
        ? `${independentFunds.length} 项进行中`
        : `${independentFunds.length} active`;
    }
    if (elements.budgetFundsSummaryText) {
      elements.budgetFundsSummaryText.textContent = isZh
        ? `预留已用 ${sym} ${formatNumber(indepSpent)} / ${sym} ${formatNumber(indepTarget)}`
        : `Reserved Spent ${sym} ${formatNumber(indepSpent)} / ${sym} ${formatNumber(indepTarget)}`;
    }
    listEl.innerHTML = renderBudgetFundRowList(independentFunds, sym, false);
  }

  // 3. Render Top "Current Total Budget" Combined Overview
  if (overviewEl) {
    if (topupFunds.length === 0 && independentFunds.length === 0) {
      overviewEl.classList.add('hidden');
    } else {
      overviewEl.classList.remove('hidden');
      const combinedBudget = Number(
        (baseDailyBudget + topupBudget + indepTarget).toFixed(2),
      );
      const combinedSpent = Number(
        (dailyExpense + topupSpent + indepSpent).toFixed(2),
      );
      const parts = [
        isZh
          ? `日常 ${sym} ${formatNumber(baseDailyBudget)}`
          : `Daily ${sym} ${formatNumber(baseDailyBudget)}`,
      ];
      if (topupBudget > 0) {
        parts.push(
          isZh
            ? `追加预算专款 ${sym} ${formatNumber(topupBudget)}`
            : `Monthly Add-on ${sym} ${formatNumber(topupBudget)}`,
        );
      }
      if (indepTarget > 0) {
        parts.push(
          isZh
            ? `独立预留专款 ${sym} ${formatNumber(indepTarget)}`
            : `Independent Reserve ${sym} ${formatNumber(indepTarget)}`,
        );
      }
      if (elements.budgetCombinedFormula) {
        elements.budgetCombinedFormula.textContent = `${parts.join(' + ')} = ${sym} ${formatNumber(combinedBudget)}`;
      }
      if (elements.budgetCombinedUsage) {
        elements.budgetCombinedUsage.textContent = isZh
          ? `总已用 ${sym} ${formatNumber(combinedSpent)} / ${sym} ${formatNumber(combinedBudget)}`
          : `Total Spent ${sym} ${formatNumber(combinedSpent)} / ${sym} ${formatNumber(combinedBudget)}`;
      }
    }
  }
}

function renderSinkingFunds() {
  const container = elements.sinkingFundsList;
  if (!container) return;

  const sym = state.currency || 'RM';
  const isZh = state.lang === 'zh';
  const activeFunds = (state.projects || []).filter(
    (p) => p.status === 'active',
  );
  const settledFunds = (state.projects || []).filter(
    (p) => p.status === 'settled',
  );

  if (!state.projects || state.projects.length === 0) {
    container.innerHTML = `
      <div class="empty-state-card" style="text-align: center; padding: 36px 16px; background: var(--bg-surface); border: 1px dashed var(--border-card); border-radius: 16px;">
        <div class="empty-icon-wrap" style="display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 50%; background: var(--brand-cyan-subtle); color: var(--brand-cyan); margin-bottom: 12px;">
          ${SVG_ICONS.target}
        </div>
        <h4 style="font-weight: 700; color: var(--text-primary); margin: 0;">${t('sinking_fund_empty')}</h4>
      </div>
    `;
    return;
  }

  const allFunds = [...activeFunds, ...settledFunds];
  container.innerHTML = allFunds
    .map((fund) => {
      const target = parseFloat(fund.target_amount) || 0;
      const entries = normalizeProjectEntries(fund.entries);
      const spent = getProjectSpentAmount(fund);
      const isSettled = fund.status === 'settled';
      const pctRaw = target > 0 ? Math.round((spent / target) * 100) : 0;
      const pctBar = Math.min(100, Math.max(0, pctRaw));
      const outcome = formatProjectOutcomeSummary(target, spent, isSettled);
      const tf = formatProjectTimeframeBadge(fund);

      const statusPill = isSettled
        ? `<span class="project-status-badge status-completed">${t('fund_settled')}</span>`
        : `<span class="project-status-badge status-active">${t('fund_status_active')}</span>`;

      const isMonthlyTopup = Boolean(fund.is_monthly_topup);
      const scopePill = isMonthlyTopup
        ? `<span class="project-badge-included is-topup-tag">${t('badge_in_monthly_budget')}</span>`
        : `<span class="project-badge-included">${t('badge_independent_fund')}</span>`;

      const timeframePill = isMonthlyTopup
        ? `<span class="project-badge-timeframe is-topup-tag">${isZh ? '仅限当月' : 'This Month'}</span>`
        : `<span class="project-badge-timeframe ${tf.isOverdue ? 'is-overdue' : ''}">${escapeHtml(tf.text)}</span>`;

      const entryCountText = isZh
        ? `${entries.length} ${t('project_entry_count_suffix')}`
        : `${entries.length} ${entries.length === 1 ? 'entry' : t('project_entry_count_suffix')}`;

      const equationText = `${t('fund_target')} ${sym} ${formatNumber(target)} · ${t('fund_spent')} ${sym} ${formatNumber(spent)} · ${entryCountText}`;

      const actionBtn = isSettled
        ? `<button type="button" class="btn-card-action" onclick="event.stopPropagation(); resumeProject('${fund.id}')">${t('btn_resume_fund')}</button>`
        : `<button type="button" class="btn-card-action btn-action-settle" onclick="event.stopPropagation(); completeProject('${fund.id}')">${t('btn_complete_fund')}</button>`;

      return `
      <div
        class="project-card is-clickable ${isSettled ? 'is-completed' : ''} ${isMonthlyTopup ? 'is-monthly-topup' : ''}"
        data-fund-id="${fund.id}"
        tabindex="0"
        role="button"
        aria-label="${escapeHtml(fund.title)}"
        onclick="openProjectDetailModal('${fund.id}')"
        onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openProjectDetailModal('${fund.id}');}"
      >
        <div class="project-card-header">
          <div class="project-title-group">
            <div class="project-icon-badge">${SVG_ICONS.target}</div>
            <div>
              <h4 class="project-name-text">${escapeHtml(fund.title)}</h4>
              <div class="project-card-top-badges" style="margin-top: 4px; flex-wrap: wrap;">
                ${statusPill}
                ${scopePill}
                ${timeframePill}
              </div>
            </div>
          </div>
          <div class="project-card-header-actions">
            ${
              !isSettled
                ? `<button
                    type="button"
                    class="btn-card-edit-icon"
                    onclick="event.stopPropagation(); openProjectSettingsEdit('${fund.id}')"
                    title="${t('project_edit_meta')}"
                    aria-label="${t('project_edit_meta')}"
                  >${SVG_ICONS.edit}</button>`
                : ''
            }
            <button
              type="button"
              class="btn-del"
              onclick="event.stopPropagation(); deleteProject('${fund.id}')"
              title="${t('btn_delete_project')}"
              aria-label="${t('btn_delete_project')}"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            </button>
          </div>
        </div>

        <div class="project-math-equation">${equationText}</div>

        <div class="project-progress-track">
          <div
            class="project-progress-spent ${outcome.isOverBudget ? 'is-over-budget' : ''}"
            style="width: ${pctBar}%;"
          ></div>
        </div>

        <div class="project-card-stats">
          <span class="project-outcome-pill ${outcome.isOverBudget ? 'is-over-budget' : 'is-remaining'}">
            ${outcome.fullText}
          </span>
          <span class="mono-amount">${pctRaw}%</span>
        </div>

        ${(() => {
          const monthKey =
            state.currentMonth === 'all' ? 'all' : state.currentMonth || getCurrentMonthKey();
          const allFundEntries = normalizeProjectEntries(fund.entries);
          if (allFundEntries.length === 0) return '';
          const monthFundEntries = allFundEntries.filter((e) =>
            monthKey === 'all'
              ? true
              : String(e.date || '').startsWith(monthKey),
          );
          const usingAllFallback = monthFundEntries.length === 0;
          const displayEntries = usingAllFallback ? allFundEntries : monthFundEntries;
          const isZh = state.lang === 'zh';
          const isExp = Boolean(
            state.expandedProjectIds &&
            state.expandedProjectIds.has(String(fund.id)),
          );
          const latest = displayEntries[0];
          const latestAcc = getAccountDisplayLabel(latest.account_name || 'Cash');
          const summaryText = usingAllFallback
            ? isZh
              ? `全部明细 · 最近 ${latest.date} (${latestAcc})`
              : `All entries · Latest ${latest.date} (${latestAcc})`
            : isZh
              ? `当月记录 · 最近 ${latest.date} (${latestAcc})`
              : `Month log · Latest ${latest.date} (${latestAcc})`;
          const chevronSvg = `<svg class="card-month-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
          const rowsHtml = isExp
            ? `<div class="card-inline-entries" onclick="event.stopPropagation()">
                ${displayEntries
                  .map((e) => {
                    const displayDate = usingAllFallback
                      ? String(e.date || '')
                      : String(e.date || '').slice(5) || e.date || '';
                    const acc = getAccountDisplayLabel(e.account_name || 'Cash');
                    const label = e.title || getCategoryDisplayLabel(e.category);
                    const receiptBtn = e.image_url
                      ? `<button type="button" class="card-inline-receipt-btn" onclick="event.stopPropagation(); openProjectEntryReceiptLightbox('${escapeHtml(fund.id)}', '${escapeHtml(e.id)}')" title="${escapeHtml(t('view_receipt'))}" aria-label="${escapeHtml(t('view_receipt'))}">${SVG_ICONS.receipt}</button>`
                      : '';
                    return `<div class="card-inline-entry-row">
                      <span class="card-inline-entry-date mono-amount">${escapeHtml(displayDate)}</span>
                      <span class="card-inline-entry-main">${escapeHtml(label)} · ${escapeHtml(acc)}${receiptBtn}</span>
                      <span class="card-inline-entry-amt mono-amount">-${escapeHtml(sym)} ${formatNumber(e.amount)}</span>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : '';
          return `
            <button
              type="button"
              class="card-month-toggle is-project-toggle ${isExp ? 'is-expanded' : ''}"
              aria-expanded="${isExp ? 'true' : 'false'}"
              onclick="event.stopPropagation(); toggleProjectMonthEntries('${escapeHtml(fund.id)}')"
            >
              <span class="card-month-toggle-text">${escapeHtml(summaryText)}</span>
              <span class="card-month-toggle-meta">
                <span class="card-month-count-pill">${isZh ? `${displayEntries.length} 笔` : `${displayEntries.length}`}</span>
                ${chevronSvg}
              </span>
            </button>
            ${rowsHtml}
          `;
        })()}

        <div class="project-card-footer-meta">
          <span class="project-card-hint">${t('project_card_tap_hint')}</span>
          <div class="project-card-actions" style="margin-top: 0;">
            ${actionBtn}
          </div>
        </div>
      </div>
    `;
    })
    .join('');
}

// Modals: New Project
window.toggleProjectMonthEntries = function (fundId) {
  if (!state.expandedProjectIds) state.expandedProjectIds = new Set();
  const key = String(fundId);
  if (state.expandedProjectIds.has(key)) {
    state.expandedProjectIds.delete(key);
  } else {
    state.expandedProjectIds.add(key);
  }
  triggerHaptic(8);
  renderSinkingFunds();
};

function openNewProjectModal() {
  triggerHaptic(10);
  if (!elements.newProjectModal) return;
  if (elements.projectInputTitle) elements.projectInputTitle.value = '';
  if (elements.projectInputAmount) elements.projectInputAmount.value = '500';
  if (elements.newProjectIncludeBudgetCheck) {
    elements.newProjectIncludeBudgetCheck.checked = false;
    elements.newProjectIncludeBudgetCheck.onchange = () => {
      syncProjectTimeframeVisibility(
        'new',
        elements.newProjectIncludeBudgetCheck.checked,
      );
    };
  }
  syncProjectTimeframeVisibility('new', false);
  applyProjectTimeframeUI('new', 'indefinite', getLocalDateString(), null);
  elements.newProjectModal.classList.remove('hidden');
  pushModalHistoryState();
}

function closeNewProjectModal(fromPopState = false) {
  triggerHaptic(10);
  elements.newProjectModal?.classList.add('hidden');
  popModalHistoryIfCleared(fromPopState === true);
}

async function saveNewProject() {
  const title = (elements.projectInputTitle?.value || '').trim();
  const amount = parseFloat(elements.projectInputAmount?.value) || 0;
  const isMonthlyTopup = Boolean(
    elements.newProjectIncludeBudgetCheck?.checked,
  );
  const timeframeType = isMonthlyTopup
    ? 'this_month'
    : state.newProjectTimeframe || 'indefinite';
  const startStr = elements.newProjectStartInput?.value || getLocalDateString();
  const rawDeadlineStr = elements.newProjectDeadlineInput?.value || null;
  const computedDates = computeTimeframeDates(
    timeframeType,
    startStr,
    rawDeadlineStr,
  );
  const isZh = state.lang === 'zh';

  if (!title) {
    return showToast(
      isZh
        ? '请输入专款名称 (例如：修车保养、年度旅行)'
        : 'Please enter a project name (e.g., Car Service, Trip)',
      true,
    );
  }
  if (amount <= 0) {
    return showToast(
      isZh ? '请输入有效的专款预算金额' : 'Please enter a valid budget amount',
      true,
    );
  }
  if (
    timeframeType !== 'indefinite' &&
    computedDates.deadline &&
    computedDates.deadline < computedDates.start_date
  ) {
    return showToast(
      isZh
        ? '截止日期不能早于开始日期'
        : 'Deadline cannot be earlier than start date',
      true,
    );
  }

  const newProject = {
    id: 'proj_' + Date.now(),
    title: title,
    icon: SVG_ICONS.target,
    target_amount: amount,
    spent_amount: 0,
    mode: isMonthlyTopup ? 'budget_deduct' : 'extra',
    include_in_budget: true,
    is_monthly_topup: isMonthlyTopup,
    timeframe_type: timeframeType,
    start_date: computedDates.start_date,
    deadline: computedDates.deadline,
    month: getCurrentMonthKey(),
    status: 'active',
    entries: [],
    created_at: new Date().toISOString(),
  };

  const list = state.projects || [];
  list.unshift(newProject);
  saveProjects(list);
  renderSinkingFunds();
  renderBudgetTracker();

  triggerHaptic(15);
  closeNewProjectModal();
  showToast(isZh ? `专款【${title}】建立成功` : `Project "${title}" created!`);

  await syncProjectChangeToCloud(newProject, {}, { apiMethod: 'POST' });
}

function getActiveDetailProject() {
  if (!state.activeProjectId) return null;
  return (state.projects || []).find(
    (p) => String(p.id) === String(state.activeProjectId),
  );
}

async function syncProjectChangeToCloud(fund, extraFields = {}, options = {}) {
  if (!fund) return false;
  const { fromQueue = false, apiMethod = 'PATCH' } = options;
  const cleanEntries = normalizeProjectEntries(fund.entries).map((e) => ({
    id: e.id,
    record_id: e.record_id || '',
    title: e.title || '',
    category: e.category || 'Other Expense',
    account_name: e.account_name || 'Cash',
    amount: Number((parseFloat(e.amount) || 0).toFixed(2)),
    date: e.date || getLocalDateString(),
    image_url: e.image_url ?? null,
    image_size_kb: Number(e.image_size_kb) || 0,
    created_at: e.created_at || new Date().toISOString(),
  }));
  const nextStatus = extraFields.status || fund.status || 'active';
  const snapshot = {
    ...fund,
    ...extraFields,
    status: nextStatus,
    entries: cleanEntries,
  };

  if (!navigator.onLine) {
    if (!fromQueue) enqueueMetaSync('project', 'upsert', snapshot);
    return false;
  }

  let receiptsUpdated = false;
  if (typeof uploadReceiptToCloud === 'function') {
    for (const entry of cleanEntries) {
      if (
        entry.image_url &&
        String(entry.image_url).startsWith('data:image/')
      ) {
        try {
          const uploadedUrl = await uploadReceiptToCloud(entry.image_url);
          if (uploadedUrl) {
            entry.image_url = uploadedUrl;
            receiptsUpdated = true;
          }
        } catch (e) {}
      }
    }
  }
  if (receiptsUpdated) {
    fund.entries = cleanEntries;
    const liveFund = (state.projects || []).find(
      (p) => String(p.id) === String(fund.id),
    );
    if (liveFund) {
      liveFund.entries = cleanEntries;
    }
    saveProjects(state.projects, false);
  }

  return LedgerStore.projects.upsert(snapshot, extraFields, options);
}
function openProjectDetailModal(fundId) {
  const fund = (state.projects || []).find(
    (p) => String(p.id) === String(fundId),
  );
  if (!fund || !elements.projectDetailModal) return;

  triggerHaptic(10);
  state.activeProjectId = String(fund.id);
  state.editingProjectEntryId = null;

  elements.projectMetaEditPanel?.classList.add('hidden');
  resetProjectEntryForm();
  renderProjectDetailModal();

  elements.projectDetailModal.classList.remove('hidden');
  pushModalHistoryState();
}

function closeProjectDetailModal(fromPopState = false) {
  triggerHaptic(8);
  elements.projectDetailModal?.classList.add('hidden');
  elements.projectMetaEditPanel?.classList.add('hidden');
  state.activeProjectId = null;
  state.editingProjectEntryId = null;
  resetProjectEntryForm();
  popModalHistoryIfCleared(fromPopState === true);
}

let projectReceiptStripCtrl = null;

function getProjectReceiptStripCtrl() {
  if (
    !projectReceiptStripCtrl &&
    typeof window.createReceiptStripController === 'function'
  ) {
    projectReceiptStripCtrl = window.createReceiptStripController({
      itemsKey: 'pendingProjectReceiptItems',
      dataUrlKey: 'pendingProjectReceiptDataUrl',
      sizeKbKey: 'pendingProjectReceiptSizeKb',
      stripId: 'projectReceiptThumbStrip',
      addBtnId: 'projectReceiptStripAddBtn',
      getPreviewImg: () => elements.projectReceiptPreviewImg,
      getPreviewMeta: () => elements.projectReceiptPreviewMeta,
      getDrawer: () => elements.projectReceiptPreviewDrawer,
      getTriggerBtn: () => elements.triggerProjectReceiptBtn,
      getFileInput: () => elements.projectReceiptFileInput,
    });
  }
  return projectReceiptStripCtrl;
}

function syncPendingProjectReceiptFromItems() {
  const ctrl = getProjectReceiptStripCtrl();
  if (ctrl) {
    ctrl.syncFromItems();
    return;
  }
  state.pendingProjectReceiptDataUrl = null;
  state.pendingProjectReceiptSizeKb = 0;
}

function renderPendingProjectReceiptStrip() {
  getProjectReceiptStripCtrl()?.renderStrip();
}

function clearPendingProjectReceipt() {
  const ctrl = getProjectReceiptStripCtrl();
  if (ctrl) {
    ctrl.clear(false);
    return;
  }
  state.pendingProjectReceiptItems = [];
  state.pendingProjectReceiptDataUrl = null;
  state.pendingProjectReceiptSizeKb = 0;
}

async function handleProjectReceiptFileSelected(e) {
  return getProjectReceiptStripCtrl()?.handleFilesSelected(e);
}

function openProjectEntryReceiptLightbox(fundIdOrEntryId, maybeEntryId) {
  const hasFundId = typeof maybeEntryId !== 'undefined' && maybeEntryId !== null;
  const fund = hasFundId
    ? (state.projects || []).find(
        (p) => String(p.id) === String(fundIdOrEntryId),
      )
    : getActiveDetailProject();
  const targetEntryId = hasFundId ? maybeEntryId : fundIdOrEntryId;
  if (!fund) return;
  const entries = normalizeProjectEntries(fund.entries);
  const entry = entries.find((item) => String(item.id) === String(targetEntryId));
  if (!entry || !entry.image_url || typeof openReceiptLightbox !== 'function') {
    return;
  }
  const catLabel = getCategoryDisplayLabel(entry.category || 'Other Expense');
  const titleText = entry.title ? `${entry.title} (${catLabel})` : catLabel;
  const subText = `${entry.date || ''} · ${state.currency || 'RM'} ${formatNumber(entry.amount)}`;
  openReceiptLightbox(entry.image_url, titleText, subText);
}
window.openProjectEntryReceiptLightbox = openProjectEntryReceiptLightbox;

function resetProjectEntryForm() {
  state.editingProjectEntryId = null;
  state.selectedProjectEntryCategory =
    (CATEGORIES.expense && CATEGORIES.expense[0]) || 'Food & Dining';
  state.selectedProjectEntryAccount =
    (DEFAULT_ACCOUNTS[0] && DEFAULT_ACCOUNTS[0].name) || 'Cash';
  if (elements.projectEntryTitleInput) {
    elements.projectEntryTitleInput.value = '';
  }
  if (elements.projectEntryAmountInput) {
    elements.projectEntryAmountInput.value = '';
  }
  if (elements.projectEntryDateInput) {
    elements.projectEntryDateInput.value = getLocalDateString();
  }
  if (elements.saveProjectEntryBtn) {
    elements.saveProjectEntryBtn.textContent = t('btn_add_project_entry');
  }
  elements.cancelProjectEntryEditBtn?.classList.add('hidden');
  clearPendingProjectReceipt();
  renderProjectEntryCategoryGrid();
  renderProjectEntryAccountPicker();
}

function renderProjectEntryCategoryGrid() {
  const container = elements.projectEntryCategoryGrid;
  if (!container) return;

  const list = CATEGORIES.expense || [];
  const parsed =
    typeof window.LedgerDomain?.parseCategoryParts === 'function'
      ? window.LedgerDomain.parseCategoryParts(state.selectedProjectEntryCategory)
      : { base: state.selectedProjectEntryCategory || '', sub: '' };
  const selectedCat = list.includes(parsed.base)
    ? parsed.base
    : list[0] || 'Food & Dining';
  state.selectedProjectEntryCategory = selectedCat;

  container.innerHTML = list
    .map((cat) => {
      const isSelected = cat === selectedCat;
      const icon = getCategoryIcon(cat);
      const label = getCategoryDisplayLabel(cat);
      return `
        <button type="button" class="cat-grid-btn ${isSelected ? 'active' : ''}" data-project-cat="${escapeHtml(cat)}">
          <span class="cat-grid-icon">${icon}</span>
          <span class="cat-grid-label">${escapeHtml(label)}</span>
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('.cat-grid-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chosen = btn.getAttribute('data-project-cat');
      if (chosen) state.selectedProjectEntryCategory = chosen;
      container
        .querySelectorAll('.cat-grid-btn')
        .forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (typeof syncCustomSubCategoryUI === 'function') {
        syncCustomSubCategoryUI('project', chosen);
      }
    });
  });

  if (typeof syncCustomSubCategoryUI === 'function') {
    syncCustomSubCategoryUI('project', selectedCat, parsed.sub);
  }
}

function renderProjectEntryAccountPicker() {
  const container = elements.projectEntryAccountGrid;
  if (!container) return;

  const currentAcc = state.selectedProjectEntryAccount || 'Cash';
  container.innerHTML = DEFAULT_ACCOUNTS.map((acc) => {
    const isSelected = acc.name === currentAcc;
    const label = getAccountDisplayLabel(acc.name);
    return `
      <button type="button" class="account-chip-btn ${isSelected ? 'active' : ''}" data-project-acc="${escapeHtml(acc.name)}">
        <span class="account-chip-icon">${acc.icon}</span>
        <span class="account-chip-name">${escapeHtml(label)}</span>
      </button>
    `;
  }).join('');

  container.querySelectorAll('.account-chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chosen = btn.getAttribute('data-project-acc');
      if (chosen) state.selectedProjectEntryAccount = chosen;
      container
        .querySelectorAll('.account-chip-btn')
        .forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
}

function renderProjectDetailModal() {
  const fund = getActiveDetailProject();
  if (!fund) return;

  const sym = state.currency || 'RM';
  const isZh = state.lang === 'zh';
  const target = parseFloat(fund.target_amount) || 0;
  const entries = normalizeProjectEntries(fund.entries);
  const spent = getProjectSpentAmount(fund);
  const isSettled = fund.status === 'settled';
  const outcome = formatProjectOutcomeSummary(target, spent, isSettled);
  const pctBar =
    target > 0 ? Math.min(100, Math.round((spent / target) * 100)) : 0;

  if (elements.projectDetailTitle) {
    elements.projectDetailTitle.textContent = fund.title;
  }

  if (elements.projectDetailStatusBadge) {
    elements.projectDetailStatusBadge.textContent = isSettled
      ? t('fund_settled')
      : t('fund_status_active');
    elements.projectDetailStatusBadge.classList.toggle(
      'status-completed',
      isSettled,
    );
    elements.projectDetailStatusBadge.classList.toggle(
      'status-active',
      !isSettled,
    );
  }

  if (elements.toggleEditProjectMetaBtn) {
    elements.toggleEditProjectMetaBtn.classList.toggle('hidden', isSettled);
  }
  if (isSettled) {
    elements.projectMetaEditPanel?.classList.add('hidden');
  }

  if (elements.projectDetailTargetVal) {
    elements.projectDetailTargetVal.textContent = `${sym} ${formatNumber(target)}`;
  }
  if (elements.projectDetailSpentVal) {
    elements.projectDetailSpentVal.textContent = `${sym} ${formatNumber(spent)}`;
  }
  if (elements.projectDetailOutcomeLabel) {
    elements.projectDetailOutcomeLabel.textContent = outcome.label;
  }
  if (elements.projectDetailOutcomeVal) {
    elements.projectDetailOutcomeVal.textContent = `${sym} ${outcome.absAmount}`;
    elements.projectDetailOutcomeVal.classList.toggle(
      'is-over-budget',
      outcome.isOverBudget,
    );
    elements.projectDetailOutcomeVal.classList.toggle(
      'is-remaining',
      !outcome.isOverBudget,
    );
  }
  if (elements.projectDetailProgressFill) {
    elements.projectDetailProgressFill.style.width = `${pctBar}%`;
    elements.projectDetailProgressFill.classList.toggle(
      'is-over-budget',
      outcome.isOverBudget,
    );
  }

  // Toggle Active Add/Edit Form vs Completed Read-Only Banner & Footer Buttons
  elements.projectEntryForm?.classList.toggle('hidden', isSettled);
  elements.projectSettledNotice?.classList.toggle('hidden', !isSettled);
  elements.detailCompleteProjectBtn?.classList.toggle('hidden', isSettled);
  elements.detailResumeProjectBtn?.classList.toggle('hidden', !isSettled);
  if (!isSettled) {
    renderProjectEntryCategoryGrid();
    renderProjectEntryAccountPicker();
  }

  if (elements.projectEntriesCountLabel) {
    elements.projectEntriesCountLabel.textContent = isZh
      ? `${entries.length} ${t('project_entry_count_suffix')}`
      : `${entries.length} ${entries.length === 1 ? 'entry' : t('project_entry_count_suffix')}`;
  }

  if (!elements.projectEntriesList) return;
  if (entries.length === 0) {
    elements.projectEntriesList.innerHTML = `<div class="project-entries-empty">${t('project_entries_empty')}</div>`;
    return;
  }

  elements.projectEntriesList.innerHTML = entries
    .map((entry) => {
      const isEditing =
        state.editingProjectEntryId &&
        String(state.editingProjectEntryId) === String(entry.id);
      const catKey = entry.category || 'Other Expense';
      const catLabel = getCategoryDisplayLabel(catKey);
      const catIcon = getCategoryIcon(catKey);
      const catColor =
        (CATEGORY_META[catKey] && CATEGORY_META[catKey].color) || '';
      const accLabel = getAccountDisplayLabel(entry.account_name || 'Cash');
      const displayTitle = entry.title ? entry.title : catLabel;
      const metaParts = [catLabel, accLabel, entry.date].filter(Boolean);
      const actionsHtml = !isSettled
        ? `
          <div class="project-entry-actions">
            <button
              type="button"
              class="btn-project-entry-icon"
              onclick="editProjectEntry('${entry.id}')"
              title="${isZh ? '编辑' : 'Edit'}"
              aria-label="${isZh ? '编辑' : 'Edit'}"
            >${SVG_ICONS.edit}</button>
            <button
              type="button"
              class="btn-project-entry-icon is-delete"
              onclick="deleteProjectEntry('${entry.id}')"
              title="${isZh ? '删除' : 'Delete'}"
              aria-label="${isZh ? '删除' : 'Delete'}"
            >${SVG_ICONS.close}</button>
          </div>
        `
        : '';

      const pImgCount =
        entry.image_url && typeof parseReceiptImageUrls === 'function'
          ? parseReceiptImageUrls(entry.image_url).length
          : entry.image_url
            ? 1
            : 0;
      const pCountHtml =
        pImgCount > 1
          ? `<span class="receipt-count-badge">×${pImgCount}</span>`
          : '';
      const receiptBadgeHtml =
        pImgCount > 0
          ? `<span class="badge-receipt-photo" onclick="event.stopPropagation(); openProjectEntryReceiptLightbox('${entry.id}')" title="${escapeHtml(t('view_receipt'))}">${SVG_ICONS.receipt}${pCountHtml}</span>`
          : '';

      return `
        <div class="project-entry-item ${isEditing ? 'is-editing' : ''}">
          <div class="project-entry-left">
            <span class="project-entry-cat-icon" ${catColor ? `style="color: ${catColor}; background: ${catColor}1f;"` : ''}>
              ${catIcon}
            </span>
            <div class="project-entry-info">
              <span class="project-entry-name">${escapeHtml(displayTitle)}${receiptBadgeHtml}</span>
              <span class="project-entry-meta">${escapeHtml(metaParts.join(' · '))}</span>
            </div>
          </div>
          <div class="project-entry-right">
            <span class="project-entry-amount mono-amount">-${sym} ${formatNumber(entry.amount)}</span>
            ${actionsHtml}
          </div>
        </div>
      `;
    })
    .join('');
}

function toggleEditProjectMeta() {
  const fund = getActiveDetailProject();
  if (!fund || fund.status === 'settled' || !elements.projectMetaEditPanel)
    return;

  const willShow = elements.projectMetaEditPanel.classList.contains('hidden');
  if (willShow) {
    if (elements.projectDetailEditTitle) {
      elements.projectDetailEditTitle.value = fund.title || '';
    }
    if (elements.projectDetailEditTarget) {
      elements.projectDetailEditTarget.value = String(fund.target_amount || '');
    }
    if (elements.editProjectIncludeBudgetCheck) {
      elements.editProjectIncludeBudgetCheck.checked = Boolean(
        fund.is_monthly_topup,
      );
      elements.editProjectIncludeBudgetCheck.onchange = () => {
        syncProjectTimeframeVisibility(
          'edit',
          elements.editProjectIncludeBudgetCheck.checked,
        );
      };
    }
    syncProjectTimeframeVisibility('edit', Boolean(fund.is_monthly_topup));
    applyProjectTimeframeUI(
      'edit',
      fund.timeframe_type || 'indefinite',
      fund.start_date || getLocalDateString(),
      fund.deadline || null,
    );
    elements.projectMetaEditPanel.classList.remove('hidden');
    elements.projectDetailEditTitle?.focus();
  } else {
    elements.projectMetaEditPanel.classList.add('hidden');
  }
}

async function saveProjectMeta() {
  const fund = getActiveDetailProject();
  if (!fund || fund.status === 'settled') return;

  const isZh = state.lang === 'zh';
  const nextTitle = (elements.projectDetailEditTitle?.value || '').trim();
  const nextTarget = parseFloat(elements.projectDetailEditTarget?.value) || 0;
  const isMonthlyTopup = Boolean(
    elements.editProjectIncludeBudgetCheck?.checked,
  );
  const timeframeType = isMonthlyTopup
    ? 'this_month'
    : state.editProjectTimeframe || 'indefinite';
  const startStr =
    elements.editProjectStartInput?.value ||
    fund.start_date ||
    getLocalDateString();
  const rawDeadlineStr = elements.editProjectDeadlineInput?.value || null;
  const computedDates = computeTimeframeDates(
    timeframeType,
    startStr,
    rawDeadlineStr,
  );

  if (!nextTitle) {
    return showToast(
      isZh ? '专款名称不能为空' : 'Project name is required',
      true,
    );
  }
  if (nextTarget <= 0) {
    return showToast(
      isZh ? '请输入有效的预算金额' : 'Please enter a valid budget amount',
      true,
    );
  }
  if (
    timeframeType !== 'indefinite' &&
    computedDates.deadline &&
    computedDates.deadline < computedDates.start_date
  ) {
    return showToast(
      isZh
        ? '截止日期不能早于开始日期'
        : 'Deadline cannot be earlier than start date',
      true,
    );
  }

  fund.title = nextTitle;
  fund.target_amount = Number(nextTarget.toFixed(2));
  fund.include_in_budget = true;
  fund.is_monthly_topup = isMonthlyTopup;
  fund.mode = isMonthlyTopup ? 'budget_deduct' : 'extra';
  fund.timeframe_type = timeframeType;
  fund.start_date = computedDates.start_date;
  fund.deadline = computedDates.deadline;
  elements.projectMetaEditPanel?.classList.add('hidden');

  saveProjects(state.projects);
  renderSinkingFunds();
  renderBudgetTracker();
  renderProjectDetailModal();
  triggerHaptic(12);
  showToast(isZh ? '已更新专款设置' : 'Project updated');
  await syncProjectChangeToCloud(fund);
}

async function saveProjectEntry(e) {
  if (e) e.preventDefault();
  const fund = getActiveDetailProject();
  if (!fund || fund.status === 'settled') return;

  const isZh = state.lang === 'zh';
  const title = (elements.projectEntryTitleInput?.value || '').trim();
  const parsedAmt =
    typeof window.parseAmountInputValue === 'function'
      ? window.parseAmountInputValue(elements.projectEntryAmountInput?.value)
      : parseFloat(elements.projectEntryAmountInput?.value);
  const amount = Number.isFinite(parsedAmt) ? parsedAmt : 0;
  const date = elements.projectEntryDateInput?.value || getLocalDateString();
  const rawProjCat = state.selectedProjectEntryCategory || 'Other Expense';
  const projCustomSub =
    document.getElementById('projectCustomCategoryInput')?.value || '';
  const category =
    typeof window.LedgerDomain?.formatCategoryKey === 'function'
      ? window.LedgerDomain.formatCategoryKey(rawProjCat, projCustomSub)
      : rawProjCat;
  const accountName = state.selectedProjectEntryAccount || 'Cash';

  if (amount <= 0) {
    return showToast(
      isZh ? '请输入有效支出金额' : 'Please enter a valid amount',
      true,
    );
  }

  let entries = normalizeProjectEntries(fund.entries);

  // Preserve pre-existing aggregate spent_amount if converting a legacy card on first item
  if (entries.length === 0 && (parseFloat(fund.spent_amount) || 0) > 0) {
    entries.push({
      id: 'pentry_legacy_' + Date.now(),
      title: isZh ? '历史已用金额' : 'Previous Spent Balance',
      category: 'Other Expense',
      account_name: 'Cash',
      amount: Number((parseFloat(fund.spent_amount) || 0).toFixed(2)),
      date: getLocalDateString(),
      created_at: fund.created_at || new Date().toISOString(),
    });
  }

  const originalImageUrl = state.pendingProjectReceiptDataUrl || null;
  let nextImageUrl = originalImageUrl;
  const nextImageSizeKb = state.pendingProjectReceiptSizeKb || 0;
  const hasLocalProjectPhotos =
    Boolean(originalImageUrl) &&
    (typeof hasPendingDataImage === 'function'
      ? hasPendingDataImage(originalImageUrl)
      : String(originalImageUrl).includes('data:image/'));
  if (hasLocalProjectPhotos && typeof uploadReceiptToCloud === 'function') {
    nextImageUrl = await uploadReceiptToCloud(originalImageUrl);
  }

  let savedEntry = null;
  if (state.editingProjectEntryId) {
    const idx = entries.findIndex(
      (item) => String(item.id) === String(state.editingProjectEntryId),
    );
    if (idx !== -1) {
      const previousImageUrl = entries[idx].image_url || null;
      if (
        previousImageUrl &&
        previousImageUrl !== nextImageUrl &&
        typeof deleteReceiptFromCloud === 'function'
      ) {
        const prevUrls =
          typeof parseReceiptImageUrls === 'function'
            ? parseReceiptImageUrls(previousImageUrl)
            : [previousImageUrl];
        const nextSet = new Set(
          typeof parseReceiptImageUrls === 'function'
            ? parseReceiptImageUrls(nextImageUrl)
            : nextImageUrl
              ? [nextImageUrl]
              : [],
        );
        const removed = prevUrls.filter((u) => !nextSet.has(u));
        if (removed.length > 0) deleteReceiptFromCloud(removed).catch(() => {});
      }
      entries[idx] = {
        ...entries[idx],
        title,
        category,
        account_name: accountName,
        amount: Number(amount.toFixed(2)),
        date,
        image_url: nextImageUrl,
        image_size_kb: nextImageSizeKb,
      };
      savedEntry = entries[idx];
    }
  } else {
    savedEntry = {
      id: 'pentry_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      record_id: '',
      title,
      category,
      account_name: accountName,
      amount: Number(amount.toFixed(2)),
      date,
      image_url: nextImageUrl,
      image_size_kb: nextImageSizeKb,
      created_at: new Date().toISOString(),
    };
    entries.unshift(savedEntry);
  }

  fund.entries = entries;
  fund.spent_amount = getProjectSpentAmount(fund);

  const wasEditing = Boolean(state.editingProjectEntryId);
  resetProjectEntryForm();

  saveProjects(state.projects);
  renderSinkingFunds();
  renderBudgetTracker();
  renderProjectDetailModal();

  triggerHaptic(12);
  showToast(
    wasEditing
      ? isZh
        ? '明细已更新'
        : 'Entry updated'
      : isZh
        ? '已记入专款'
        : 'Entry added to project',
  );
  if (savedEntry) {
    if (
      savedEntry.image_url &&
      typeof hasPendingDataImage === 'function' &&
      hasPendingDataImage(savedEntry.image_url) &&
      typeof enqueuePendingPhotoUpload === 'function'
    ) {
      enqueuePendingPhotoUpload({
        entityType: 'project_entry',
        entityId: savedEntry.id,
        projectId: fund.id,
        imageUrls: savedEntry.image_url,
        imageSizeKb: savedEntry.image_size_kb || 0,
      });
    }
    await syncProjectEntryToLedger(fund, savedEntry, wasEditing ? 'update' : 'create');
  }
  await syncProjectChangeToCloud(fund);
}

function editProjectEntry(entryId) {
  const fund = getActiveDetailProject();
  if (!fund || fund.status === 'settled') return;

  const entries = normalizeProjectEntries(fund.entries);
  const targetEntry = entries.find(
    (item) => String(item.id) === String(entryId),
  );
  if (!targetEntry) return;

  triggerHaptic(8);
  state.editingProjectEntryId = String(targetEntry.id);
  state.selectedProjectEntryCategory = targetEntry.category || 'Other Expense';
  state.selectedProjectEntryAccount = targetEntry.account_name || 'Cash';

  if (elements.projectEntryTitleInput) {
    elements.projectEntryTitleInput.value = targetEntry.title || '';
  }
  if (elements.projectEntryAmountInput) {
    elements.projectEntryAmountInput.value = String(targetEntry.amount || '');
  }
  if (elements.projectEntryDateInput) {
    elements.projectEntryDateInput.value =
      targetEntry.date || getLocalDateString();
  }
  clearPendingProjectReceipt();
  if (targetEntry.image_url) {
    const existingUrls =
      typeof parseReceiptImageUrls === 'function'
        ? parseReceiptImageUrls(targetEntry.image_url)
        : [targetEntry.image_url];
    if (existingUrls.length > 0) {
      const perKb = targetEntry.image_size_kb
        ? Math.round(targetEntry.image_size_kb / existingUrls.length)
        : 0;
      state.pendingProjectReceiptItems = existingUrls.map((url) => ({
        url,
        sizeKb: perKb,
      }));
      syncPendingProjectReceiptFromItems();
      renderPendingProjectReceiptStrip();
    }
  }
  if (elements.saveProjectEntryBtn) {
    elements.saveProjectEntryBtn.textContent = t('btn_save_project_entry');
  }
  elements.cancelProjectEntryEditBtn?.classList.remove('hidden');
  renderProjectDetailModal();
  elements.projectEntryAmountInput?.focus();
}

function cancelProjectEntryEdit() {
  triggerHaptic(8);
  resetProjectEntryForm();
  renderProjectDetailModal();
}

async function deleteProjectEntry(entryId) {
  const fund = getActiveDetailProject();
  if (!fund || fund.status === 'settled') return;

  const isZh = state.lang === 'zh';
  const currentEntries = normalizeProjectEntries(fund.entries);
  const removedEntry = currentEntries.find(
    (item) => String(item.id) === String(entryId),
  );
  if (!removedEntry) return;

  const executeDelete = async () => {
    const liveFund = getActiveDetailProject() || fund;
    const prevProjectsSnapshot = JSON.stringify(state.projects || []);
    const prevRecordsSnapshot = [...(state.records || [])];
    const linkedRec = findLinkedLedgerRecord(liveFund, removedEntry);

    const liveEntries = normalizeProjectEntries(liveFund.entries);
    const entries = liveEntries.filter(
      (item) => String(item.id) !== String(entryId),
    );
    liveFund.entries = entries;
    liveFund.spent_amount = entries.reduce((sum, item) => sum + item.amount, 0);

    if (
      state.editingProjectEntryId &&
      String(state.editingProjectEntryId) === String(entryId)
    ) {
      resetProjectEntryForm();
    }

    saveProjects(state.projects, false);
    if (linkedRec?.id) {
      state.records = (state.records || []).filter(
        (r) => String(r.id) !== String(linkedRec.id),
      );
      updateCachedRecordsAfterProjectSync();
      if (typeof renderTable === 'function') renderTable();
      if (typeof calculateLocalSummaryMetrics === 'function') {
        calculateLocalSummaryMetrics();
      }
    }
    renderSinkingFunds();
    renderBudgetTracker();
    renderProjectDetailModal();
    triggerHaptic(12);

    const commitDelete = async () => {
      if (removedEntry.image_url && typeof deleteReceiptFromCloud === 'function') {
        deleteReceiptFromCloud(removedEntry.image_url).catch(() => {});
      }
      await syncProjectEntryToLedger(
        liveFund,
        linkedRec ? { ...removedEntry, record_id: linkedRec.id } : removedEntry,
        'delete',
      );
      saveProjects(state.projects, true);
      await syncProjectChangeToCloud(liveFund);
    };

    if (typeof window.scheduleUndoableDelete === 'function') {
      window.scheduleUndoableDelete({
        message: isZh ? '已删除该笔专款明细' : 'Project entry removed',
        undoMessage: isZh ? '已撤销删除，专款明细已还原' : 'Project entry restored',
        onUndo: () => {
          try {
            const restored = JSON.parse(prevProjectsSnapshot);
            if (Array.isArray(restored)) saveProjects(restored, false);
          } catch (e) {}
          state.records = prevRecordsSnapshot;
          updateCachedRecordsAfterProjectSync();
          if (typeof renderTable === 'function') renderTable();
          if (typeof calculateLocalSummaryMetrics === 'function') {
            calculateLocalSummaryMetrics();
          }
          renderSinkingFunds();
          renderBudgetTracker();
          renderProjectDetailModal();
        },
        onCommit: commitDelete,
      });
      return;
    }

    showToast(isZh ? '已删除该笔专款明细' : 'Project entry removed');
    await commitDelete();
  };

  if (typeof showConfirmModal === 'function') {
    const sym = state.currency || 'RM';
    const label = removedEntry.title || getCategoryDisplayLabel(removedEntry.category || 'Other Expense');
    showConfirmModal({
      title: isZh ? '确认删除该专款明细？' : 'Delete Project Entry?',
      subtitle: `${label} · ${sym} ${formatNumber(removedEntry.amount)}`,
      desc: isZh
        ? '确定删除这条专款记录吗？将同步从日常明细移除并扣减专款已用金额。'
        : 'Are you sure you want to delete this entry? It will also be removed from daily transactions.',
      confirmText: isZh ? '确认删除' : 'Delete',
      danger: true,
      onConfirm: executeDelete,
    });
    return;
  }

  await executeDelete();
}

function completeProject(fundId) {
  const targetId = fundId || state.activeProjectId;
  const fund = (state.projects || []).find(
    (p) => String(p.id) === String(targetId),
  );
  if (!fund) return;

  triggerHaptic(10);
  const isZh = state.lang === 'zh';
  const target = parseFloat(fund.target_amount) || 0;
  const spent = getProjectSpentAmount(fund);
  const outcome = formatProjectOutcomeSummary(target, spent, true);

  showConfirmModal({
    title: isZh ? '确认完成该专款？' : 'Complete Project Card?',
    subtitle: `${fund.title} · ${outcome.fullText}`,
    desc: t('confirm_complete_project'),
    confirmText: isZh ? '确认完成' : 'Complete',
    danger: false,
    onConfirm: async () => {
      fund.status = 'settled';
      resetProjectEntryForm();
      elements.projectMetaEditPanel?.classList.add('hidden');

      saveProjects(state.projects);
      renderSinkingFunds();
      renderBudgetTracker();
      if (
        state.activeProjectId &&
        String(state.activeProjectId) === String(fund.id)
      ) {
        renderProjectDetailModal();
      }

      triggerHaptic(15);
      showToast(
        isZh
          ? `专款【${fund.title}】已完成 (${outcome.fullText})`
          : `"${fund.title}" completed (${outcome.fullText})`,
      );

      await syncProjectChangeToCloud(fund, { status: 'settled' });
      try {
        await fetch('/api/projects/' + fund.id + '/settle', {
          method: 'PATCH',
          headers: getAuthHeaders(),
        });
      } catch (e) {}
    },
  });
}

function resumeProject(fundId) {
  const targetId = fundId || state.activeProjectId;
  const fund = (state.projects || []).find(
    (p) => String(p.id) === String(targetId),
  );
  if (!fund) return;

  triggerHaptic(10);
  const isZh = state.lang === 'zh';

  showConfirmModal({
    title: isZh ? '确认恢复该专款？' : 'Resume Project Card?',
    subtitle: fund.title,
    desc: t('confirm_resume_project'),
    confirmText: isZh ? '确认恢复' : 'Resume',
    danger: false,
    onConfirm: async () => {
      fund.status = 'active';
      resetProjectEntryForm();

      saveProjects(state.projects);
      renderSinkingFunds();
      renderBudgetTracker();
      if (
        state.activeProjectId &&
        String(state.activeProjectId) === String(fund.id)
      ) {
        renderProjectDetailModal();
      }

      triggerHaptic(12);
      showToast(
        isZh
          ? `专款【${fund.title}】已恢复为进行中`
          : `"${fund.title}" resumed`,
      );

      await syncProjectChangeToCloud(fund, { status: 'active' });
      try {
        await fetch('/api/projects/' + fund.id + '/resume', {
          method: 'PATCH',
          headers: getAuthHeaders(),
        });
      } catch (e) {}
    },
  });
}

function deleteProject(fundId) {
  triggerHaptic(10);
  const targetId = fundId || state.activeProjectId;
  const fund = (state.projects || []).find(
    (p) => String(p.id) === String(targetId),
  );
  if (!fund) return;

  const isZh = state.lang === 'zh';

  showConfirmModal({
    title: isZh ? '确认删除该专款？' : 'Delete Project Card?',
    subtitle: fund.title,
    desc: t('confirm_cancel_project'),
    confirmText: isZh ? '确认删除' : 'Delete',
    danger: true,
    onConfirm: async () => {
      const prevProjectsSnapshot = JSON.stringify(state.projects || []);
      const prevRecordsSnapshot = JSON.stringify(state.records || []);
      const deletedKey = getDeletedProjectsStorageKey();
      addDeletedId(deletedKey, fund.id);

      // Collect all daily ledger records linked to this fund (by entry.record_id or project tag)
      const linkedRecordIds = new Set();
      (Array.isArray(fund.entries) ? fund.entries : []).forEach((entry) => {
        if (entry?.record_id) linkedRecordIds.add(String(entry.record_id));
      });
      const recordsToDelete = (state.records || []).filter((r) => {
        if (!r) return false;
        if (linkedRecordIds.has(String(r.id))) return true;
        if (r.project_id && String(r.project_id) === String(fund.id)) return true;
        const parsedTitle =
          typeof window.LedgerDomain?.parseProjectNoteTitle === 'function'
            ? window.LedgerDomain.parseProjectNoteTitle(r.note)
            : null;
        return Boolean(parsedTitle && parsedTitle === fund.title);
      });
      const removedRecordIdSet = new Set(recordsToDelete.map((r) => String(r.id)));

      state.projects = (state.projects || []).filter(
        (p) => String(p.id) !== String(fund.id),
      );
      if (removedRecordIdSet.size > 0) {
        state.records = (state.records || []).filter(
          (r) => !removedRecordIdSet.has(String(r.id)),
        );
        try {
          const userKey = state.user?.id || 'guest';
          const serverOnly = state.records.filter((r) => !r.isDraft);
          localStorage.setItem(
            `ledger_cached_records_${userKey}`,
            JSON.stringify(serverOnly),
          );
        } catch (e) {}
      }

      if (
        state.activeProjectId &&
        String(state.activeProjectId) === String(fund.id)
      ) {
        closeProjectDetailModal(false);
      }
      saveProjects(state.projects, false);
      renderSinkingFunds();
      if (removedRecordIdSet.size > 0) {
        if (typeof renderTable === 'function') renderTable();
        if (typeof calculateLocalSummaryMetrics === 'function') {
          calculateLocalSummaryMetrics();
        }
      }
      renderBudgetTracker();
      triggerHaptic(15);

      const commitDelete = async () => {
        saveProjects(state.projects, true);
        await LedgerStore.projects.remove(fund.id);
        if (recordsToDelete.length > 0) {
          await Promise.allSettled(
            recordsToDelete.map(async (rec) => {
              if (rec.image_url && typeof deleteReceiptFromCloud === 'function') {
                deleteReceiptFromCloud(rec.image_url).catch(() => {});
              }
              if (rec.id && !String(rec.id).startsWith('temp-')) {
                await LedgerStore.records.remove(rec.id);
              }
            }),
          );
        }
      };

      if (typeof window.scheduleUndoableDelete === 'function') {
        window.scheduleUndoableDelete({
          message:
            removedRecordIdSet.size > 0
              ? isZh
                ? `专款卡片及 ${removedRecordIdSet.size} 笔关联明细已删除`
                : `Project card & ${removedRecordIdSet.size} linked records deleted`
              : isZh
                ? '专款卡片已删除'
                : 'Project card deleted',
          undoMessage: isZh
            ? '已撤销删除，专款与明细已还原'
            : 'Project card & records restored',
          onUndo: () => {
            removeDeletedId(deletedKey, fund.id);
            try {
              const restored = JSON.parse(prevProjectsSnapshot);
              if (Array.isArray(restored)) saveProjects(restored, false);
              const restoredRecords = JSON.parse(prevRecordsSnapshot);
              if (Array.isArray(restoredRecords)) {
                state.records = restoredRecords;
                const userKey = state.user?.id || 'guest';
                localStorage.setItem(
                  `ledger_cached_records_${userKey}`,
                  JSON.stringify(restoredRecords.filter((r) => !r.isDraft)),
                );
              }
            } catch (e) {}
            renderSinkingFunds();
            if (typeof renderTable === 'function') renderTable();
            if (typeof calculateLocalSummaryMetrics === 'function') {
              calculateLocalSummaryMetrics();
            }
            renderBudgetTracker();
          },
          onCommit: commitDelete,
        });
        return;
      }

      await commitDelete();
      showToast(isZh ? '专款卡片已删除' : 'Project card deleted');
    },
  });
}

function openProjectSettingsEdit(fundId) {
  openProjectDetailModal(fundId);
  if (elements.projectMetaEditPanel?.classList.contains('hidden')) {
    toggleEditProjectMeta();
  }
}
