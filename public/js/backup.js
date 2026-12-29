/* MonetaX Engine - Full JSON Backup Export, Scope Slice, Import Restore & Rollback */

// ============================================================================
// Phase 1: Full JSON Backup Export, Import Restore & Rollback Safety Net
// ============================================================================

function getCurrentRollbackOwnerId() {
  return state.user?.id || 'guest';
}

function getPreImportRollbackKey(userId = getCurrentRollbackOwnerId()) {
  return `ledger_pre_import_backup_${userId || 'guest'}`;
}

function saveOwnedRollbackSnapshot() {
  const ownerUserId = getCurrentRollbackOwnerId();
  const key = getPreImportRollbackKey(ownerUserId);
  try {
    const preBackup = {
      ...buildBackupSnapshotPayload(),
      ownerUserId,
    };
    localStorage.setItem(key, JSON.stringify(preBackup));
    // Read-back verification gate before allowing destructive overwrite
    const rawReadBack = localStorage.getItem(key);
    if (!rawReadBack) return false;
    const parsed = JSON.parse(rawReadBack);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.ownerUserId !== ownerUserId
    ) {
      return false;
    }
    const validated =
      typeof window !== 'undefined'
        ? window.LedgerDomain?.validateBackupSnapshot?.(parsed)
        : null;
    if (validated && !validated.valid) return false;
    return Boolean(parsed.data && Array.isArray(parsed.data.records));
  } catch (quotaErr) {
    console.warn(
      'Could not save or verify pre-import rollback snapshot:',
      quotaErr,
    );
    return false;
  }
}

function readOwnedRollbackSnapshot() {
  const ownerUserId = getCurrentRollbackOwnerId();
  const key = getPreImportRollbackKey(ownerUserId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.ownerUserId !== 'string' ||
      parsed.ownerUserId !== ownerUserId
    ) {
      return null;
    }
    const validated =
      typeof window !== 'undefined'
        ? window.LedgerDomain?.validateBackupSnapshot?.(parsed)
        : null;
    if (validated && !validated.valid) return null;
    return {
      key,
      ownerUserId,
      snapshot: validated ? validated.snapshot : parsed,
    };
  } catch (e) {
    return null;
  }
}

let isJsonBackupBusy = false;
let pendingJsonBackup = null;

function handleJsonBackupBeforeUnload(e) {
  if (!isJsonBackupBusy) return;
  e.preventDefault();
  e.returnValue = '';
}

function setJsonBackupBusy(busy) {
  isJsonBackupBusy = Boolean(busy);
  const exportBtn = document.getElementById('exportJsonBackupBtn');
  const importBtn = document.getElementById('importJsonBackupBtn');
  const confirmBtn = document.getElementById('confirmJsonImportBtn');
  const undoBtn = document.getElementById('undoJsonRestoreBtn');
  [exportBtn, importBtn, confirmBtn, undoBtn].forEach((btn) => {
    if (btn) btn.disabled = isJsonBackupBusy;
  });
  if (isJsonBackupBusy) {
    window.addEventListener('beforeunload', handleJsonBackupBeforeUnload);
  } else {
    window.removeEventListener('beforeunload', handleJsonBackupBeforeUnload);
  }
}

function collectAllBudgetsFromStorage() {
  const userKey = state.user?.id || 'guest';
  const prefix = `ledger_budget_${userKey}_`;
  const budgets = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const month = k.slice(prefix.length);
      const val = Number(localStorage.getItem(k));
      if (month && !Number.isNaN(val) && val >= 0) {
        budgets[month] = val;
      }
    }
  } catch (e) {}
  if (budgets.default === undefined && typeof state.monthlyBudget === 'number') {
    budgets.default = state.monthlyBudget;
  }
  return budgets;
}

function buildBackupSnapshotPayload(scope = { type: 'all', value: null }) {
  const appVersion =
    typeof APP_VERSION === 'string'
      ? APP_VERSION
      : document.getElementById('appVersionBadge')?.textContent?.replace(/^v/i, '') || '1.7.6';
  const rawData = {
    records: Array.isArray(state.records) ? state.records : [],
    budgets: collectAllBudgetsFromStorage(),
    budgetTopUps:
      state.budgetTopUps && typeof state.budgetTopUps === 'object'
        ? state.budgetTopUps
        : {},
    projects: Array.isArray(state.projects) ? state.projects : [],
    recurringItems: Array.isArray(state.recurringItems)
      ? state.recurringItems
      : [],
    claims: Array.isArray(state.claims) ? state.claims : [],
  };
  const normalizedScope =
    scope && (scope.type === 'year' || scope.type === 'month') && scope.value
      ? { type: scope.type, value: String(scope.value) }
      : { type: 'all', value: null };
  const scopedData =
    normalizedScope.type !== 'all' &&
    typeof window.LedgerDomain?.filterBackupDataByScope === 'function'
      ? window.LedgerDomain.filterBackupDataByScope(rawData, normalizedScope)
      : rawData;
  return {
    schemaVersion: 1,
    appVersion,
    exportedAt: new Date().toISOString(),
    currency: state.currency || 'RM',
    scope: normalizedScope,
    data: scopedData,
  };
}

function collectAvailableBackupYears() {
  const years = new Set([String(new Date().getFullYear())]);
  const addYear = (val) => {
    if (!val) return;
    const match = String(val).match(/^(\d{4})/);
    if (match) years.add(match[1]);
  };
  (state.records || []).forEach((r) => addYear(r?.date));
  Object.keys(collectAllBudgetsFromStorage()).forEach((k) => addYear(k));
  (state.projects || []).forEach((p) => {
    addYear(p?.month);
    addYear(p?.start_date);
  });
  (state.claims || []).forEach((c) => addYear(c?.date));
  return Array.from(years).sort((a, b) => Number(b) - Number(a));
}

function getActiveBackupMonthTarget() {
  if (state.currentMonth && /^\d{4}-\d{2}$/.test(state.currentMonth)) {
    return state.currentMonth;
  }
  return typeof getCurrentMonthKey === 'function'
    ? getCurrentMonthKey()
    : new Date().toISOString().slice(0, 7);
}

function getSelectedExportScope() {
  const selectedType =
    document.querySelector('input[name="jsonExportScope"]:checked')?.value ||
    'all';
  if (selectedType === 'year') {
    const yearVal =
      document.getElementById('jsonExportYearSelect')?.value ||
      String(new Date().getFullYear());
    return { type: 'year', value: yearVal };
  }
  if (selectedType === 'month') {
    return { type: 'month', value: getActiveBackupMonthTarget() };
  }
  return { type: 'all', value: null };
}

function updateJsonExportPreview() {
  const previewEl = document.getElementById('jsonExportPreviewBar');
  if (!previewEl) return;
  const scope = getSelectedExportScope();
  const payload = buildBackupSnapshotPayload(scope);
  const d = payload.data;
  const budgetCount = Object.keys(d.budgets || {}).length;
  previewEl.textContent =
    state.lang === 'zh'
      ? `将导出：${d.records.length} 条账单 · ${budgetCount} 项预算 · ${d.projects.length} 个专款 · ${d.recurringItems.length} 个周期 · ${d.claims.length} 条代垫`
      : `Will export: ${d.records.length} records · ${budgetCount} budgets · ${d.projects.length} funds · ${d.recurringItems.length} recurring · ${d.claims.length} claims`;
}

function openJsonExportModal() {
  const yearSelect = document.getElementById('jsonExportYearSelect');
  if (yearSelect) {
    const years = collectAvailableBackupYears();
    yearSelect.innerHTML = years
      .map((y) => `<option value="${y}">${y}</option>`)
      .join('');
    const activeMonth = getActiveBackupMonthTarget();
    const activeYear = activeMonth.slice(0, 4);
    if (years.includes(activeYear)) yearSelect.value = activeYear;
  }
  const monthBadge = document.getElementById('jsonExportMonthBadge');
  if (monthBadge) {
    monthBadge.textContent = getActiveBackupMonthTarget();
  }
  const allRadio = document.querySelector(
    'input[name="jsonExportScope"][value="all"]',
  );
  if (allRadio) allRadio.checked = true;
  updateJsonExportPreview();

  const modal = document.getElementById('jsonExportModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
  }
}

function closeJsonExportModal() {
  const modal = document.getElementById('jsonExportModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
  }
}

function updateUndoJsonRestoreVisibility() {
  const undoBtn = document.getElementById('undoJsonRestoreBtn');
  if (!undoBtn) return;
  const hasRollback = Boolean(readOwnedRollbackSnapshot());
  undoBtn.classList.toggle('hidden', !hasRollback);
}

async function exportFullJsonBackup(scope = { type: 'all', value: null }) {
  if (isJsonBackupBusy) return;
  setJsonBackupBusy(true);
  try {
    const payload = buildBackupSnapshotPayload(scope);
    const jsonText = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const dateStamp =
      typeof getLocalDateString === 'function'
        ? getLocalDateString()
        : new Date().toISOString().slice(0, 10);
    const scopeSuffix =
      payload.scope?.type === 'year' && payload.scope.value
        ? payload.scope.value
        : payload.scope?.type === 'month' && payload.scope.value
          ? payload.scope.value
          : dateStamp;
    const fileName = `MonetaX_Backup_${scopeSuffix}.json`;

    if (typeof saveBlobWithPicker === 'function') {
      const res = await saveBlobWithPicker(
        blob,
        fileName,
        state.lang === 'zh' ? 'JSON 全量备份 (*.json)' : 'JSON Full Backup (*.json)',
        'application/json;charset=utf-8',
        ['.json'],
      );
      if (res?.canceled) return;
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    showToast(
      state.lang === 'zh'
        ? '全量 JSON 备份已导出'
        : 'Full JSON backup exported',
    );
  } catch (err) {
    console.error('exportFullJsonBackup failed:', err);
    showToast(
      state.lang === 'zh'
        ? '导出 JSON 备份失败，请重试'
        : 'Failed to export JSON backup',
      true,
    );
  } finally {
    setJsonBackupBusy(false);
  }
}

function closeJsonImportModal() {
  const modal = document.getElementById('jsonImportModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
  }
  pendingJsonBackup = null;
  const fileInput = document.getElementById('importJsonFileInput');
  if (fileInput) fileInput.value = '';
}

function updateJsonImportModeUI() {
  const selected = document.querySelector(
    'input[name="jsonImportMode"]:checked',
  )?.value;
  const isOverwrite = selected === 'overwrite';
  const confirmRow = document.getElementById('jsonOverwriteConfirmRow');
  const confirmCheck = document.getElementById('jsonOverwriteConfirmCheck');
  const confirmBtn = document.getElementById('confirmJsonImportBtn');
  if (confirmRow) confirmRow.classList.toggle('hidden', !isOverwrite);
  if (confirmBtn && !isJsonBackupBusy) {
    confirmBtn.disabled = isOverwrite && !confirmCheck?.checked;
  }
}

function openJsonImportModal(validated) {
  pendingJsonBackup = validated;
  const { snapshot, summary } = validated;

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setText('jsonSumRecords', summary.records);
  setText('jsonSumBudgets', summary.budgets);
  setText('jsonSumTopUps', summary.budgetTopUps);
  setText('jsonSumProjects', summary.projects);
  setText('jsonSumRecurring', summary.recurringItems);
  setText('jsonSumClaims', summary.claims);

  const metaEl = document.getElementById('jsonImportMetaInfo');
  const scope = snapshot.scope || { type: 'all', value: null };
  const isPartialScope = scope.type === 'year' || scope.type === 'month';
  if (metaEl) {
    const exportedLabel = snapshot.exportedAt
      ? snapshot.exportedAt.replace('T', ' ').slice(0, 16)
      : '-';
    const scopeLabel =
      scope.type === 'year'
        ? state.lang === 'zh'
          ? `${scope.value} 年`
          : `Year ${scope.value}`
        : scope.type === 'month'
          ? scope.value
          : state.lang === 'zh'
            ? '全部历史'
            : 'All History';
    metaEl.textContent =
      state.lang === 'zh'
        ? `范围 ${scopeLabel} · v${snapshot.appVersion} · ${exportedLabel}`
        : `Scope ${scopeLabel} · v${snapshot.appVersion} · ${exportedLabel}`;
  }

  const mergeRadio = document.querySelector(
    'input[name="jsonImportMode"][value="merge"]',
  );
  const overwriteRadio = document.querySelector(
    'input[name="jsonImportMode"][value="overwrite"]',
  );
  const overwriteLabel = document.getElementById('jsonOverwriteOptionLabel');
  const partialHint = document.getElementById('jsonPartialScopeHint');
  if (mergeRadio) mergeRadio.checked = true;
  if (overwriteRadio) overwriteRadio.disabled = isPartialScope;
  if (overwriteLabel) overwriteLabel.classList.toggle('is-disabled', isPartialScope);
  if (partialHint) partialHint.classList.toggle('hidden', !isPartialScope);
  const confirmCheck = document.getElementById('jsonOverwriteConfirmCheck');
  if (confirmCheck) confirmCheck.checked = false;
  updateJsonImportModeUI();

  const modal = document.getElementById('jsonImportModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
  }
}

async function handleJsonBackupFileSelected(e) {
  const file = e.target?.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (parseErr) {
      showToast(
        state.lang === 'zh'
          ? '所选文件不是有效的 JSON 格式'
          : 'Selected file is not valid JSON',
        true,
      );
      if (e.target) e.target.value = '';
      return;
    }

    const validator = window.LedgerDomain?.validateBackupSnapshot;
    if (typeof validator !== 'function') {
      showToast('LedgerDomain.validateBackupSnapshot is unavailable', true);
      return;
    }

    const result = validator(parsed);
    if (!result || !result.valid) {
      showToast(
        state.lang === 'zh'
          ? `备份校验失败：${result?.error || '数据结构不兼容'}`
          : `Backup validation failed: ${result?.error || 'Incompatible format'}`,
        true,
      );
      if (e.target) e.target.value = '';
      return;
    }

    openJsonImportModal(result);
  } catch (err) {
    console.error('handleJsonBackupFileSelected failed:', err);
    showToast(
      state.lang === 'zh' ? '读取备份文件失败' : 'Failed to read backup file',
      true,
    );
  }
}

function removeRestoredIdsFromTombstone(storageKey, items) {
  if (!storageKey || !Array.isArray(items) || items.length === 0) return;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const restoredSet = new Set(
      items.map((item) => (item?.id ? String(item.id) : '')).filter(Boolean),
    );
    const remaining = parsed.filter((id) => !restoredSet.has(String(id)));
    localStorage.setItem(storageKey, JSON.stringify(remaining));
  } catch (e) {}
}

function mergeBudgetTopUpsMap(localMap, incomingMap) {
  const mergeFn = window.LedgerDomain?.mergeBackupCollection;
  const result = { ...(localMap && typeof localMap === 'object' ? localMap : {}) };
  const incoming = incomingMap && typeof incomingMap === 'object' ? incomingMap : {};
  for (const [month, list] of Object.entries(incoming)) {
    if (!Array.isArray(list)) continue;
    const localList = Array.isArray(result[month]) ? result[month] : [];
    result[month] =
      typeof mergeFn === 'function'
        ? mergeFn(localList, list, (t) => t?.id || `${t?.date || ''}_${t?.amount || 0}_${t?.note || ''}`)
        : [...localList, ...list];
  }
  return result;
}

async function applyBackupSnapshot(snapshot, mode = 'merge', options = {}) {
  if (isJsonBackupBusy) return { ok: false, busy: true };
  setJsonBackupBusy(true);
  try {
    const userKey = state.user?.id || 'guest';
    const mergeFn = window.LedgerDomain?.mergeBackupCollection;
    const incoming = snapshot.data;

    // 1. Save & read-back verify per-account rollback snapshot before overwrite
    if (mode === 'overwrite' && !options.skipRollbackSave) {
      const rollbackSaved = saveOwnedRollbackSnapshot();
      if (!rollbackSaved) {
        showToast(
          state.lang === 'zh'
            ? '无法保存回滚快照，已中止覆盖恢复以保护现有数据'
            : 'Could not save rollback snapshot; overwrite aborted to protect existing data',
          true,
        );
        return { ok: false, aborted: true };
      }
    }

    // 2. Compute next 6 data collections atomically in memory first
    const localBudgets = collectAllBudgetsFromStorage();
    const nextRecords =
      mode === 'overwrite'
        ? [...incoming.records]
        : typeof mergeFn === 'function'
          ? mergeFn(state.records || [], incoming.records, (r) => r?.id)
          : [...(state.records || [])];

    const nextBudgets =
      mode === 'overwrite'
        ? { ...incoming.budgets }
        : { ...incoming.budgets, ...localBudgets };

    const nextBudgetTopUps =
      mode === 'overwrite'
        ? { ...incoming.budgetTopUps }
        : mergeBudgetTopUpsMap(state.budgetTopUps, incoming.budgetTopUps);

    const nextProjects =
      mode === 'overwrite'
        ? [...incoming.projects]
        : typeof mergeFn === 'function'
          ? mergeFn(state.projects || [], incoming.projects, (p) => p?.id)
          : [...(state.projects || [])];

    const nextRecurring =
      mode === 'overwrite'
        ? [...incoming.recurringItems]
        : typeof mergeFn === 'function'
          ? mergeFn(state.recurringItems || [], incoming.recurringItems, (i) => i?.id)
          : [...(state.recurringItems || [])];

    const nextClaims =
      mode === 'overwrite'
        ? [...incoming.claims]
        : typeof mergeFn === 'function'
          ? mergeFn(state.claims || [], incoming.claims, (c) => c?.id)
          : [...(state.claims || [])];

    // 3. Clear deletion tombstones for restored projects/claims
    if (typeof getDeletedProjectsStorageKey === 'function') {
      removeRestoredIdsFromTombstone(getDeletedProjectsStorageKey(), nextProjects);
    }
    if (typeof getDeletedClaimsStorageKey === 'function') {
      removeRestoredIdsFromTombstone(getDeletedClaimsStorageKey(), nextClaims);
    }

    // 4. Commit all 6 collections to localStorage & runtime state
    state.records = nextRecords;
    try {
      localStorage.setItem(
        `ledger_cached_records_${userKey}`,
        JSON.stringify(nextRecords),
      );
    } catch (e) {}

    if (mode === 'overwrite') {
      const prefix = `ledger_budget_${userKey}_`;
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    }
    for (const [month, amount] of Object.entries(nextBudgets)) {
      const numeric = Number(amount);
      if (!Number.isNaN(numeric) && numeric >= 0) {
        try {
          localStorage.setItem(`ledger_budget_${userKey}_${month}`, String(numeric));
        } catch (e) {}
      }
    }
    const activeMonth =
      state.currentMonth === 'all'
        ? 'default'
        : state.currentMonth || 'default';
    const resolvedBudget =
      nextBudgets[activeMonth] !== undefined
        ? Number(nextBudgets[activeMonth])
        : nextBudgets.default !== undefined
          ? Number(nextBudgets.default)
          : state.monthlyBudget;
    if (!Number.isNaN(resolvedBudget)) {
      state.monthlyBudget = resolvedBudget;
    }

    if (typeof saveBudgetTopUps === 'function') {
      saveBudgetTopUps(nextBudgetTopUps, true);
    } else {
      state.budgetTopUps = nextBudgetTopUps;
    }
    if (typeof saveProjects === 'function') {
      saveProjects(nextProjects, true);
    } else {
      state.projects = nextProjects;
    }
    if (typeof saveRecurringItems === 'function') {
      saveRecurringItems(nextRecurring, true);
    } else {
      state.recurringItems = nextRecurring;
    }
    if (typeof saveClaims === 'function') {
      saveClaims(nextClaims, true);
    } else {
      state.claims = nextClaims;
    }

    if (snapshot.currency && typeof snapshot.currency === 'string') {
      state.currency = snapshot.currency;
      try {
        localStorage.setItem('ledger_currency', state.currency);
      } catch (e) {}
    }

    // 5. Refresh all views immediately
    if (typeof updateMonthFilterDropdown === 'function') {
      updateMonthFilterDropdown(state.records);
    }
    if (typeof renderTable === 'function') renderTable();
    if (typeof calculateLocalSummaryMetrics === 'function') {
      calculateLocalSummaryMetrics();
    }
    if (typeof loadAccounts === 'function') loadAccounts();
    if (typeof renderStreakAndBadges === 'function') renderStreakAndBadges();
    if (typeof renderSinkingFunds === 'function') renderSinkingFunds();
    if (typeof renderRecurringItems === 'function') renderRecurringItems();
    if (typeof renderClaims === 'function') renderClaims();
    if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
    updateUndoJsonRestoreVisibility();

    // 6. Trigger background cloud batch sync (non-destructive if offline)
    if (window.LedgerStore?.backup?.syncSnapshot) {
      window.LedgerStore.backup
        .syncSnapshot(
          {
            records: nextRecords,
            budgets: nextBudgets,
            budgetTopUps: nextBudgetTopUps,
            projects: nextProjects,
            recurringItems: nextRecurring,
            claims: nextClaims,
          },
          mode,
        )
        .then((syncRes) => {
          if (syncRes && syncRes.partial) {
            showToast(
              state.lang === 'zh'
                ? '部分云端数据写入失败，已跳过云端清理以防误删，回滚快照已保留'
                : 'Some cloud batches failed; skipped cloud cleanup to prevent data loss and kept rollback snapshot',
              true,
            );
          }
        })
        .catch((syncErr) => {
          console.warn('Background cloud backup sync warning:', syncErr);
        });
    }

    showToast(
      options.isUndo
        ? state.lang === 'zh'
          ? '已撤销恢复并还原至覆盖前状态'
          : 'Restored pre-import rollback snapshot'
        : state.lang === 'zh'
          ? `备份恢复成功（共 ${nextRecords.length} 条账单）`
          : `Backup restored (${nextRecords.length} records)`,
    );
    return { ok: true };
  } catch (err) {
    console.error('applyBackupSnapshot failed:', err);
    showToast(
      state.lang === 'zh' ? '恢复备份失败，未清空原有数据' : 'Restore failed; existing data kept intact',
      true,
    );
    return { ok: false, error: err };
  } finally {
    setJsonBackupBusy(false);
  }
}

async function undoLastJsonRestore() {
  if (isJsonBackupBusy) return;
  try {
    const ownedRollback = readOwnedRollbackSnapshot();
    if (!ownedRollback) {
      updateUndoJsonRestoreVisibility();
      const raw = localStorage.getItem(getPreImportRollbackKey());
      if (raw) {
        showToast(
          state.lang === 'zh'
            ? '回滚快照已损坏或不属于当前账号'
            : 'Rollback snapshot is invalid or belongs to another account',
          true,
        );
      }
      return;
    }
    const result = await applyBackupSnapshot(ownedRollback.snapshot, 'overwrite', {
      skipRollbackSave: true,
      isUndo: true,
    });
    if (result?.ok) {
      try {
        localStorage.removeItem(ownedRollback.key);
      } catch (storageErr) {
        console.warn('Could not clear rollback snapshot key:', storageErr);
      }
    }
    updateUndoJsonRestoreVisibility();
  } catch (err) {
    console.error('undoLastJsonRestore failed:', err);
    setJsonBackupBusy(false);
    showToast(
      state.lang === 'zh' ? '撤销恢复失败' : 'Failed to undo restore',
      true,
    );
  }
}

function initJsonBackupHandlers() {
  const exportBtn = document.getElementById('exportJsonBackupBtn');
  const importBtn = document.getElementById('importJsonBackupBtn');
  const undoBtn = document.getElementById('undoJsonRestoreBtn');
  const fileInput = document.getElementById('importJsonFileInput');
  const exportModal = document.getElementById('jsonExportModal');
  const closeExportBtn = document.getElementById('closeJsonExportModalBtn');
  const cancelExportBtn = document.getElementById('cancelJsonExportBtn');
  const confirmExportBtn = document.getElementById('confirmJsonExportBtn');
  const exportYearSelect = document.getElementById('jsonExportYearSelect');
  const modal = document.getElementById('jsonImportModal');
  const closeBtn = document.getElementById('closeJsonImportModalBtn');
  const cancelBtn = document.getElementById('cancelJsonImportBtn');
  const confirmBtn = document.getElementById('confirmJsonImportBtn');
  const overwriteCheck = document.getElementById('jsonOverwriteConfirmCheck');

  exportBtn?.addEventListener('click', () => {
    if (typeof triggerHaptic === 'function') triggerHaptic(10);
    openJsonExportModal();
  });
  closeExportBtn?.addEventListener('click', closeJsonExportModal);
  cancelExportBtn?.addEventListener('click', closeJsonExportModal);
  exportModal?.addEventListener('click', (e) => {
    if (e.target === exportModal) closeJsonExportModal();
  });
  document.querySelectorAll('input[name="jsonExportScope"]').forEach((radio) => {
    radio.addEventListener('change', updateJsonExportPreview);
  });
  exportYearSelect?.addEventListener('change', () => {
    const yearRadio = document.querySelector(
      'input[name="jsonExportScope"][value="year"]',
    );
    if (yearRadio) yearRadio.checked = true;
    updateJsonExportPreview();
  });
  confirmExportBtn?.addEventListener('click', async () => {
    const scope = getSelectedExportScope();
    closeJsonExportModal();
    await exportFullJsonBackup(scope);
  });
  importBtn?.addEventListener('click', () => {
    if (typeof triggerHaptic === 'function') triggerHaptic(10);
    if (fileInput) {
      fileInput.value = '';
      fileInput.click();
    }
  });
  undoBtn?.addEventListener('click', () => {
    if (typeof triggerHaptic === 'function') triggerHaptic(10);
    undoLastJsonRestore();
  });
  fileInput?.addEventListener('change', handleJsonBackupFileSelected);
  closeBtn?.addEventListener('click', closeJsonImportModal);
  cancelBtn?.addEventListener('click', closeJsonImportModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeJsonImportModal();
  });

  document.querySelectorAll('input[name="jsonImportMode"]').forEach((radio) => {
    radio.addEventListener('change', updateJsonImportModeUI);
  });
  overwriteCheck?.addEventListener('change', updateJsonImportModeUI);

  confirmBtn?.addEventListener('click', async () => {
    if (!pendingJsonBackup?.snapshot || isJsonBackupBusy) return;
    const mode =
      document.querySelector('input[name="jsonImportMode"]:checked')?.value ===
      'overwrite'
        ? 'overwrite'
        : 'merge';
    if (mode === 'overwrite' && !overwriteCheck?.checked) return;
    const snapshotToApply = pendingJsonBackup.snapshot;
    closeJsonImportModal();
    await applyBackupSnapshot(snapshotToApply, mode);
  });

  updateUndoJsonRestoreVisibility();
}
