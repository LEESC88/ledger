/* MonetaX Engine - Offline Queue, Local Hydration, Cloud Sync & Supabase Auth */

/**
 * Offline Draft Queue & Cloud Synchronization Manager
 */
const inFlightDraftIds = new Set();
let lastPhotoFlushFailedCount = 0;

function generateStableDraftId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `draft-${Date.now()}-${rand}`;
}

function getOfflineQueueStorageKey() {
  const userKey = state.user?.id || 'guest';
  return `ledger_offline_queue_${userKey}`;
}

function getLocalReceiptMapKey(userId = state.user?.id) {
  return `ledger_local_receipt_map_${userId || 'guest'}`;
}

function getReceiptGraceKey(userId = state.user?.id) {
  return `ledger_receipt_grace_started_at_${userId || 'guest'}`;
}

function getOfflineQueue() {
  try {
    const raw = localStorage.getItem(getOfflineQueueStorageKey());
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveOfflineQueue(queue, options = {}) {
  const key = getOfflineQueueStorageKey();
  const normalizedQueue = Array.isArray(queue) ? queue : [];
  try {
    localStorage.setItem(key, JSON.stringify(normalizedQueue));
    updateSyncStatusUI();
    return { ok: true, mode: 'full' };
  } catch (e) {
    console.error('Failed to save offline queue (possible quota exceeded):', e);
    // QuotaExceededError fallback: strip heavy inline data:image/ blobs to guarantee record text is never lost
    try {
      const textOnlyQueue = normalizedQueue.map((item) => {
        if (!item?.payload?.image_url) return item;
        const urls =
          typeof parseReceiptImageUrls === 'function'
            ? parseReceiptImageUrls(item.payload.image_url)
            : [item.payload.image_url];
        const keptCloudUrls = urls.filter(
          (u) => !String(u).startsWith('data:image/'),
        );
        const serialized =
          typeof serializeReceiptImageUrls === 'function'
            ? serializeReceiptImageUrls(keptCloudUrls)
            : keptCloudUrls[0] || null;
        return {
          ...item,
          payload: {
            ...item.payload,
            image_url: serialized,
          },
        };
      });
      localStorage.setItem(key, JSON.stringify(textOnlyQueue));
      if (!options.silent && typeof showToast === 'function') {
        showToast(
          typeof t === 'function'
            ? t('storage_quota_warning_toast')
            : 'Local storage full; saved record text without offline photo cache',
          true,
        );
      }
      updateSyncStatusUI();
      return { ok: true, mode: 'text-only' };
    } catch (fallbackErr) {
      console.error('Offline queue text-only fallback also failed:', fallbackErr);
      updateSyncStatusUI();
      return { ok: false, mode: 'failed' };
    }
  }
}

function getMetaSyncQueueStorageKey() {
  const userKey = state.user?.id || 'guest';
  return `ledger_meta_sync_queue_${userKey}`;
}

function getMetaSyncQueue() {
  try {
    const raw = localStorage.getItem(getMetaSyncQueueStorageKey());
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function saveMetaSyncQueue(queue) {
  try {
    localStorage.setItem(getMetaSyncQueueStorageKey(), JSON.stringify(queue));
  } catch (e) {
    console.error('Failed to save meta sync queue:', e);
  }
  updateSyncStatusUI();
}

function enqueueMetaSync(entityType, action, payload) {
  if (!payload || !payload.id) return;
  const key = `${entityType}:${payload.id}`;
  const queue = getMetaSyncQueue().filter((item) => item.key !== key);
  queue.push({
    key,
    entityType,
    action,
    payload,
    updatedAt: new Date().toISOString(),
  });
  saveMetaSyncQueue(queue);
}

function removeMetaSync(entityType, id) {
  if (!id) return;
  const key = `${entityType}:${id}`;
  const queue = getMetaSyncQueue();
  const next = queue.filter((item) => item.key !== key);
  if (next.length !== queue.length) {
    saveMetaSyncQueue(next);
  }
}

function getPendingPhotoQueueStorageKey() {
  const userKey = state.user?.id || 'guest';
  return `ledger_pending_photos_${userKey}`;
}

function getPendingPhotoQueue() {
  try {
    const raw = localStorage.getItem(getPendingPhotoQueueStorageKey());
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function savePendingPhotoQueue(queue) {
  try {
    localStorage.setItem(
      getPendingPhotoQueueStorageKey(),
      JSON.stringify(Array.isArray(queue) ? queue : []),
    );
  } catch (e) {
    console.warn('Pending photo queue quota warning:', e);
    if (typeof showToast === 'function') {
      showToast(
        typeof t === 'function'
          ? t('storage_quota_warning_toast')
          : 'Local storage full; pending photo retry cache skipped',
        true,
      );
    }
  }
  updateSyncStatusUI();
}

function enqueuePendingPhotoUpload(task) {
  if (!task || !task.entityType || !task.entityId || !task.imageUrls) return;
  const key = `${task.entityType}:${task.entityId}`;
  const queue = getPendingPhotoQueue().filter((item) => item.key !== key);
  queue.push({
    key,
    entityType: task.entityType,
    entityId: String(task.entityId),
    projectId: task.projectId ? String(task.projectId) : null,
    imageUrls: task.imageUrls,
    imageSizeKb: Number(task.imageSizeKb) || 0,
    recordPayload: task.recordPayload || null,
    updatedAt: new Date().toISOString(),
  });
  savePendingPhotoQueue(queue);
}
window.enqueuePendingPhotoUpload = enqueuePendingPhotoUpload;

async function flushPendingPhotoUploads() {
  lastPhotoFlushFailedCount = 0;
  if (!navigator.onLine || typeof uploadReceiptToCloud !== 'function') return 0;
  const queue = getPendingPhotoQueue();
  if (queue.length === 0) return 0;

  const confirmedByKey = new Map();
  const updatedByKey = new Map();
  let completedCount = 0;
  let failedCount = 0;

  for (const task of queue) {
    const taskKey = task.key || `${task.entityType}:${task.entityId}`;
    const snapshotStamp = task.updatedAt || '';
    try {
      const nextSerialized = await uploadReceiptToCloud(task.imageUrls);
      const domain =
        typeof window !== 'undefined' ? window.LedgerDomain : undefined;
      const part =
        typeof domain?.partitionImageUrls === 'function'
          ? domain.partitionImageUrls(nextSerialized)
          : {
              cloudUrls: [],
              pendingDataUrls: [],
              hasPending: String(nextSerialized || '').includes('data:image/'),
            };
      const cloudOnly =
        typeof domain?.stripInlineDataImages === 'function'
          ? domain.stripInlineDataImages(nextSerialized)
          : nextSerialized;

      if (task.entityType === 'record' && cloudOnly) {
        const rec = (state.records || []).find(
          (r) => String(r.id) === String(task.entityId),
        );
        const basePayload = rec || task.recordPayload;
        if (basePayload) {
          await LedgerStore.records.update(
            task.entityId,
            {
              ...basePayload,
              image_url: cloudOnly,
              image_size_kb: task.imageSizeKb || basePayload.image_size_kb || 0,
            },
            false,
          );
          if (rec) {
            rec.image_url = nextSerialized;
            rec.image_size_kb = task.imageSizeKb || rec.image_size_kb || 0;
          }
        }
      } else if (
        task.entityType === 'project_entry' &&
        task.projectId &&
        cloudOnly
      ) {
        const fund = (state.projects || []).find(
          (p) => String(p.id) === String(task.projectId),
        );
        if (fund && Array.isArray(fund.entries)) {
          const entry = fund.entries.find(
            (e) => String(e.id) === String(task.entityId),
          );
          if (entry) {
            entry.image_url = nextSerialized;
            if (typeof saveProjects === 'function') saveProjects(state.projects, true);
            if (typeof syncProjectChangeToCloud === 'function') {
              await syncProjectChangeToCloud(fund);
            }
          }
        }
      }

      if (part.hasPending) {
        failedCount++;
        updatedByKey.set(taskKey, {
          updatedAt: snapshotStamp,
          imageUrls: nextSerialized,
        });
      } else {
        confirmedByKey.set(taskKey, snapshotStamp);
        completedCount++;
      }
    } catch (err) {
      failedCount++;
      // Failed task remains untouched in latest queue
    }
  }

  lastPhotoFlushFailedCount = failedCount;

  // Re-read latest queue so tasks added or updated mid-sync are never overwritten
  const latestQueue = getPendingPhotoQueue();
  const nextQueue = [];
  for (const latestTask of latestQueue) {
    const latestKey =
      latestTask.key || `${latestTask.entityType}:${latestTask.entityId}`;
    const latestStamp = latestTask.updatedAt || '';
    if (
      confirmedByKey.has(latestKey) &&
      confirmedByKey.get(latestKey) === latestStamp
    ) {
      continue;
    }
    if (
      updatedByKey.has(latestKey) &&
      updatedByKey.get(latestKey).updatedAt === latestStamp
    ) {
      nextQueue.push({
        ...latestTask,
        imageUrls: updatedByKey.get(latestKey).imageUrls,
      });
      continue;
    }
    nextQueue.push(latestTask);
  }

  savePendingPhotoQueue(nextQueue);
  if (completedCount > 0 && typeof renderTable === 'function') {
    renderTable();
  }
  return completedCount;
}
window.flushPendingPhotoUploads = flushPendingPhotoUploads;

function getTotalPendingSyncCount() {
  return (
    getOfflineQueue().length +
    getMetaSyncQueue().length +
    getPendingPhotoQueue().length
  );
}

function updateSyncStatusUI() {
  if (!elements.syncStatusPill || !elements.syncStatusText) return;

  const pendingCount = getTotalPendingSyncCount();
  state.isOnline = navigator.onLine;
  if (pendingCount === 0) {
    state.lastSyncFailedCount = 0;
  }

  if (state.isSyncing) {
    elements.syncStatusPill.className = 'sync-status-pill sync-pill-syncing';
    elements.syncSpinnerIcon?.classList.remove('hidden');
    const label = `${t('sync_syncing')} (${pendingCount})`;
    elements.syncStatusText.textContent = label;
    elements.syncStatusPill.setAttribute('aria-label', label);
    elements.syncStatusPill.setAttribute('title', label);
    return;
  }

  elements.syncSpinnerIcon?.classList.add('hidden');

  if (!state.isOnline) {
    elements.syncStatusPill.className = 'sync-status-pill sync-pill-offline';
    const label =
      pendingCount > 0
        ? `${t('sync_offline')} (${pendingCount})`
        : t('sync_offline');
    elements.syncStatusText.textContent = label;
    elements.syncStatusPill.setAttribute('aria-label', label);
    elements.syncStatusPill.setAttribute('title', label);
  } else if (pendingCount > 0 && Number(state.lastSyncFailedCount || 0) > 0) {
    elements.syncStatusPill.className = 'sync-status-pill sync-pill-failed';
    const label = `${t('sync_failed')} (${pendingCount})`;
    elements.syncStatusText.textContent = label;
    elements.syncStatusPill.setAttribute('aria-label', label);
    elements.syncStatusPill.setAttribute(
      'title',
      state.lang === 'zh'
        ? `${label} · 点击重试同步`
        : `${label} · Tap to retry sync`,
    );
  } else if (pendingCount > 0) {
    elements.syncStatusPill.className = 'sync-status-pill sync-pill-pending';
    const label = `${t('sync_pending')} (${pendingCount})`;
    elements.syncStatusText.textContent = label;
    elements.syncStatusPill.setAttribute('aria-label', label);
    elements.syncStatusPill.setAttribute(
      'title',
      state.lang === 'zh'
        ? `${label} · 点击立即同步`
        : `${label} · Tap to sync now`,
    );
  } else {
    elements.syncStatusPill.className = 'sync-status-pill sync-pill-online';
    const label = t('sync_synced');
    elements.syncStatusText.textContent = label;
    elements.syncStatusPill.setAttribute('aria-label', label);
    elements.syncStatusPill.setAttribute('title', label);
  }
}

async function syncOfflineDrafts() {
  if (state.isSyncing) return;
  if (!navigator.onLine) {
    showToast(
      state.lang === 'zh'
        ? '当前处于离线状态，无法同步'
        : 'Cannot sync while offline',
      true,
    );
    return;
  }

  const queue = getOfflineQueue();
  const metaQueue = getMetaSyncQueue();
  const photoQueue = getPendingPhotoQueue();
  if (queue.length === 0 && metaQueue.length === 0 && photoQueue.length === 0) {
    state.lastSyncFailedCount = 0;
    updateSyncStatusUI();
    return;
  }

  state.isSyncing = true;
  updateSyncStatusUI();

  let successCount = 0;
  let draftFailedCount = 0;
  const confirmedDraftIds = new Set();

  for (const item of queue) {
    const itemId = String(item?.id || '');
    if (itemId && inFlightDraftIds.has(itemId)) {
      continue;
    }
    if (itemId) inFlightDraftIds.add(itemId);
    try {
      const payloadToSend = { ...item.payload };
      let pendingAfterUpload = null;
      const domain =
        typeof window !== 'undefined' ? window.LedgerDomain : undefined;
      if (
        payloadToSend.image_url &&
        (typeof hasPendingDataImage === 'function'
          ? hasPendingDataImage(payloadToSend.image_url)
          : String(payloadToSend.image_url).includes('data:image/')) &&
        typeof uploadReceiptToCloud === 'function'
      ) {
        const uploadedUrl = await uploadReceiptToCloud(payloadToSend.image_url);
        const part =
          typeof domain?.partitionImageUrls === 'function'
            ? domain.partitionImageUrls(uploadedUrl)
            : { hasPending: String(uploadedUrl || '').includes('data:image/') };
        if (part.hasPending) {
          pendingAfterUpload = uploadedUrl;
          payloadToSend.image_url =
            typeof domain?.stripInlineDataImages === 'function'
              ? domain.stripInlineDataImages(uploadedUrl)
              : null;
        } else {
          payloadToSend.image_url = uploadedUrl;
        }
      }

      const created = await LedgerStore.records.create(payloadToSend);
      const createdId = created?.id || created?.data?.id || null;
      if (pendingAfterUpload && createdId) {
        enqueuePendingPhotoUpload({
          entityType: 'record',
          entityId: createdId,
          imageUrls: pendingAfterUpload,
          imageSizeKb: payloadToSend.image_size_kb || 0,
          recordPayload: payloadToSend,
        });
      }
      confirmedDraftIds.add(itemId);
      successCount++;
    } catch (err) {
      draftFailedCount++;
      // Failed draft stays in the latest queue
    } finally {
      if (itemId) inFlightDraftIds.delete(itemId);
    }
  }

  const confirmedMetaByKey = new Map();
  let metaSuccessCount = 0;
  let metaFailedCount = 0;
  for (const item of metaQueue) {
    const metaKey = item.key || `${item.entityType}:${item.payload?.id}`;
    try {
      let ok = false;
      if (item.entityType === 'project') {
        if (item.action === 'delete') {
          ok = await LedgerStore.projects.remove(item.payload.id, {
            fromQueue: true,
          });
        } else if (typeof syncProjectChangeToCloud === 'function') {
          ok = await syncProjectChangeToCloud(
            item.payload,
            {},
            { fromQueue: true },
          );
        }
      } else if (item.entityType === 'claim') {
        if (item.action === 'delete') {
          ok = await LedgerStore.claims.remove(item.payload.id, {
            fromQueue: true,
          });
        } else {
          ok = await LedgerStore.claims.upsert(item.payload, {
            fromQueue: true,
          });
        }
      }
      if (ok) {
        confirmedMetaByKey.set(metaKey, item.updatedAt || '');
        metaSuccessCount++;
      } else {
        metaFailedCount++;
      }
    } catch (err) {
      metaFailedCount++;
      // Failed meta operation stays in the latest queue
    }
  }

  // Re-read latest queues from localStorage and remove only confirmed items
  if (confirmedDraftIds.size > 0) {
    const latestOfflineQueue = getOfflineQueue();
    const nextOfflineQueue = latestOfflineQueue.filter(
      (item) => !confirmedDraftIds.has(String(item?.id)),
    );
    saveOfflineQueue(nextOfflineQueue);
  }
  if (confirmedMetaByKey.size > 0) {
    const latestMetaQueue = getMetaSyncQueue();
    const nextMetaQueue = latestMetaQueue.filter((item) => {
      const metaKey = item?.key || `${item?.entityType}:${item?.payload?.id}`;
      if (!confirmedMetaByKey.has(metaKey)) return true;
      return (item?.updatedAt || '') !== confirmedMetaByKey.get(metaKey);
    });
    saveMetaSyncQueue(nextMetaQueue);
  }
  const photoSuccessCount = await flushPendingPhotoUploads();
  const totalFailed =
    draftFailedCount + metaFailedCount + lastPhotoFlushFailedCount;
  state.lastSyncFailedCount = getTotalPendingSyncCount() > 0 ? totalFailed : 0;
  state.isSyncing = false;
  updateSyncStatusUI();

  const totalSynced = successCount + metaSuccessCount + photoSuccessCount;
  if (totalSynced > 0) {
    showToast(
      state.lang === 'zh'
        ? `已同步 ${totalSynced} 条离线记录`
        : `Synced ${totalSynced} offline item(s)!`,
    );
    const refreshTasks = [];
    if (successCount > 0) {
      refreshTasks.push(loadRecords(), loadSummary());
    }
    if (metaSuccessCount > 0) {
      if (typeof fetchProjectsFromBackend === 'function') {
        refreshTasks.push(fetchProjectsFromBackend());
      }
      if (typeof fetchClaimsFromBackend === 'function') {
        refreshTasks.push(fetchClaimsFromBackend());
      }
    }
    if (refreshTasks.length > 0) {
      await Promise.all(refreshTasks);
    }
  }
}

function updateSummaryStatusBadge(netBalance) {
  if (!elements.balanceTrendBadge) return;
  const net = Number(netBalance || 0);
  if (net > 0) {
    elements.balanceTrendBadge.className = 'status-pill status-positive';
    elements.balanceTrendBadge.textContent = t('status_surplus');
  } else if (net < 0) {
    elements.balanceTrendBadge.className = 'status-pill status-negative';
    elements.balanceTrendBadge.textContent = t('status_deficit');
  } else {
    elements.balanceTrendBadge.className = 'status-pill status-neutral';
    elements.balanceTrendBadge.textContent = t('status_balanced');
  }
}

function renderKpiStrip(kpi) {
  if (!kpi) return;
  const sym = state.currency || 'RM';
  const flowStatus =
    kpi.flowStatus ||
    (kpi.netFlow > 0 ? 'surplus' : kpi.netFlow < 0 ? 'deficit' : 'balanced');
  const netAbs = Math.abs(Number(kpi.netFlow) || 0);

  if (elements.kpiBalanceCard) {
    elements.kpiBalanceCard.classList.remove(
      'kpi-flow-surplus',
      'kpi-flow-deficit',
      'kpi-flow-balanced',
    );
    elements.kpiBalanceCard.classList.add(`kpi-flow-${flowStatus}`);
  }

  if (elements.netBalanceLabel) {
    const labelKey =
      flowStatus === 'surplus'
        ? 'kpi_surplus_title'
        : flowStatus === 'deficit'
          ? 'kpi_deficit_title'
          : 'kpi_balanced_title';
    elements.netBalanceLabel.textContent = t(labelKey);
  }

  if (elements.netBalanceValWrap) {
    elements.netBalanceValWrap.classList.remove('text-income', 'text-expense');
    if (flowStatus === 'surplus') {
      elements.netBalanceValWrap.classList.add('text-income');
    } else if (flowStatus === 'deficit') {
      elements.netBalanceValWrap.classList.add('text-expense');
    }
  }

  if (elements.netBalanceCurrencySym) {
    elements.netBalanceCurrencySym.textContent =
      flowStatus === 'surplus'
        ? `+${sym}`
        : flowStatus === 'deficit'
          ? `−${sym}`
          : sym;
  }

  if (elements.netBalanceValue) {
    elements.netBalanceValue.textContent = formatNumber(netAbs);
  }
  if (elements.totalIncomeValue) {
    elements.totalIncomeValue.textContent = formatNumber(kpi.income || 0);
  }
  if (elements.totalExpenseValue) {
    elements.totalExpenseValue.textContent = formatNumber(
      kpi.activeExpense || 0,
    );
  }

  if (elements.expenseScopeSubnote) {
    const projectExp = Number(kpi.projectExpense) || 0;
    const dailyExp = Number(kpi.dailyExpense) || 0;
    if (projectExp > 0) {
      elements.expenseScopeSubnote.classList.remove('hidden');
      if (kpi.scope === 'all') {
        elements.expenseScopeSubnote.textContent =
          state.lang === 'zh'
            ? `日常 ${formatNumber(dailyExp)} · 专款 ${formatNumber(projectExp)}`
            : `Daily ${formatNumber(dailyExp)} · Funds ${formatNumber(projectExp)}`;
      } else {
        elements.expenseScopeSubnote.textContent =
          state.lang === 'zh'
            ? `另含专款 ${sym} ${formatNumber(projectExp)}`
            : `+ Funds ${sym} ${formatNumber(projectExp)}`;
      }
    } else {
      elements.expenseScopeSubnote.classList.add('hidden');
      elements.expenseScopeSubnote.textContent = '';
    }
  }

  fitKpiMiniValues();
  updateSummaryStatusBadge(kpi.netFlow);
}

function calculateLocalSummaryMetrics() {
  const computed = LedgerDomain.computeMonthlySummary(
    state.records,
    state.currentMonth,
  );
  const kpi =
    typeof LedgerDomain.computeKpiBreakdown === 'function'
      ? LedgerDomain.computeKpiBreakdown(
          state.records,
          state.currentMonth,
          state.kpiScope,
        )
      : {
          scope: state.kpiScope === 'all' ? 'all' : 'daily',
          income: computed.totalIncome,
          dailyExpense: computed.totalExpense,
          projectExpense: 0,
          totalExpense: computed.totalExpense,
          activeExpense: computed.totalExpense,
          netFlow: computed.netBalance,
          flowStatus:
            computed.netBalance > 0
              ? 'surplus'
              : computed.netBalance < 0
                ? 'deficit'
                : 'balanced',
        };
  const categoryBreakdown = {};
  computed.categoryBreakdown.forEach((item) => {
    categoryBreakdown[item.category] = item.amount;
  });
  state.summary = {
    month: state.currentMonth,
    totalIncome: computed.totalIncome,
    totalExpense: computed.totalExpense,
    netBalance: computed.netBalance,
    kpiBreakdown: kpi,
    categoryBreakdown,
  };

  renderKpiStrip(kpi);

  if (state.activePage === 'analytics') {
    renderCategoryChart(categoryBreakdown);
    updateDailySpendingTrend();
    renderBudgetTracker();
  } else if (typeof markViewsDirty === 'function') {
    markViewsDirty(['analytics']);
  }
}

function saveOfflineRecord(payload) {
  const queue = getOfflineQueue();
  const draftId = payload?._draftId || generateStableDraftId();
  const existingInQueue = queue.find(
    (item) => String(item?.id) === String(draftId),
  );
  if (existingInQueue) {
    return (
      (state.records || []).find((r) => String(r?.id) === String(draftId)) || {
        id: draftId,
        ...existingInQueue.payload,
        isDraft: true,
      }
    );
  }
  const cleanPayload = { ...payload };
  delete cleanPayload._draftId;
  const draftItem = {
    id: draftId,
    payload: cleanPayload,
    createdAt: new Date().toISOString(),
  };
  const nextQueue = [draftItem, ...queue];
  const saveResult = saveOfflineQueue(nextQueue, { silent: true });

  if (!saveResult || !saveResult.ok || saveResult.mode === 'failed') {
    showToast(
      state.lang === 'zh'
        ? '保存失败，请释放存储空间后重试'
        : 'Save failed. Please free up storage space and try again',
      true,
    );
    return null;
  }

  const persistedImageUrl =
    saveResult.mode === 'text-only'
      ? typeof window !== 'undefined' &&
        typeof window.LedgerDomain?.stripInlineDataImages === 'function'
        ? window.LedgerDomain.stripInlineDataImages(cleanPayload.image_url)
        : null
      : cleanPayload.image_url || null;

  const draftRecord = {
    id: draftId,
    type: cleanPayload.type,
    amount: cleanPayload.amount,
    category: cleanPayload.category,
    account_name: cleanPayload.account_name || 'Cash',
    date: cleanPayload.date,
    note: cleanPayload.note,
    image_url: persistedImageUrl,
    image_size_kb:
      saveResult.mode === 'text-only' ? 0 : cleanPayload.image_size_kb || 0,
    isDraft: true,
  };
  state.pendingReceiptDataUrl = null;
  state.pendingReceiptSizeKb = 0;
  state.records = [draftRecord, ...state.records];

  updateMonthFilterDropdown(state.records);
  renderTable();
  calculateLocalSummaryMetrics();
  updateAccountModalData();
  renderStreakAndBadges();

  if (saveResult.mode === 'text-only') {
    showToast(
      state.lang === 'zh'
        ? '账单已保存，照片因存储不足未保存，请重新添加'
        : 'Record saved, but photos were skipped due to low storage. Please re-add them.',
      true,
    );
  } else {
    showToast(
      state.lang === 'zh'
        ? `已离线保存（待同步 ${nextQueue.length} 笔）`
        : `Offline: Saved locally (${nextQueue.length} pending)`,
    );
  }
  if (elements.inputAmount) elements.inputAmount.value = '';
  if (elements.inputNote) elements.inputNote.value = '';
  closeCreateModal();
  return draftRecord;
}

/**
 * Fetch and Render Financial Summary
 */
async function loadSummary() {
  try {
    if (supabaseClient && state.user?.id) {
      calculateLocalSummaryMetrics();
      await loadBudget(state.currentMonth);
      return;
    }

    const url =
      state.currentMonth === 'all'
        ? '/api/records/summary'
        : `/api/records/summary?month=${state.currentMonth}`;

    const res = await fetch(url, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('Failed to fetch summary');
    const data = await res.json();
    const kpi =
      Array.isArray(state.records) &&
      state.records.length > 0 &&
      typeof LedgerDomain?.computeKpiBreakdown === 'function'
        ? LedgerDomain.computeKpiBreakdown(
            state.records,
            state.currentMonth,
            state.kpiScope,
          )
        : {
            scope: state.kpiScope === 'all' ? 'all' : 'daily',
            income: Number(data.totalIncome) || 0,
            dailyExpense: Number(data.totalExpense) || 0,
            projectExpense: 0,
            totalExpense: Number(data.totalExpense) || 0,
            activeExpense: Number(data.totalExpense) || 0,
            netFlow: Number(data.netBalance) || 0,
            flowStatus:
              Number(data.netBalance) > 0
                ? 'surplus'
                : Number(data.netBalance) < 0
                  ? 'deficit'
                  : 'balanced',
          };
    state.summary = { ...data, kpiBreakdown: kpi };

    renderKpiStrip(kpi);
    renderCategoryChart(data.categoryBreakdown);
    updateDailySpendingTrend();
    await loadBudget(state.currentMonth);
  } catch (err) {
    calculateLocalSummaryMetrics();
    await loadBudget(state.currentMonth);
  }
}

/**
 * Fetch and Render All Records
 */
async function loadRecords() {
  const requestUserId = state.user?.id || null;
  if (!requestUserId) {
    return;
  }
  const userKey = requestUserId;
  const cacheKey = `ledger_cached_records_${userKey}`;
  try {
    localStorage.removeItem('ledger_cached_records_guest');
  } catch (e) {}
  const queue = getOfflineQueue();
  const draftRecords = queue.map((item) => ({
    id: item.id,
    type: item.payload.type,
    amount: item.payload.amount,
    category: item.payload.category,
    account_name: item.payload.account_name || 'Cash',
    date: item.payload.date,
    note: item.payload.note,
    image_url: item.payload.image_url || null,
    image_size_kb: item.payload.image_size_kb || 0,
    isDraft: true,
  }));

  const inFlightPhotoMap = new Map();
  (state.records || []).forEach((rec) => {
    if (rec?.id && String(rec.image_url || '').includes('data:image/')) {
      inFlightPhotoMap.set(String(rec.id), {
        image_url: rec.image_url,
        image_size_kb: rec.image_size_kb || 0,
      });
    }
  });

  const normalizeRecordList = (list) => {
    let localReceipts = {};
    try {
      localReceipts = JSON.parse(
        localStorage.getItem(getLocalReceiptMapKey(requestUserId)) || '{}',
      );
    } catch (e) {}
    return (Array.isArray(list) ? list : [])
      .filter((r) => {
        const ownerId = r?.user_id || r?.userId;
        return !ownerId || String(ownerId) === String(requestUserId);
      })
      .map((r) => {
        const normDate = normalizeRecordDateYMD(r?.date) || r?.date || '';
        const fallbackKey = `${normDate}_${r?.type}_${Number(r?.amount)}_${r?.category}`;
        const localEntry =
          (r?.id && localReceipts[String(r.id)]) ||
          localReceipts[fallbackKey] ||
          null;
        const inFlightEntry = r?.id ? inFlightPhotoMap.get(String(r.id)) : null;
        return {
          ...r,
          date: normDate,
          image_url:
            r?.image_url ||
            inFlightEntry?.image_url ||
            localEntry?.image_url ||
            null,
          image_size_kb:
            r?.image_size_kb ||
            inFlightEntry?.image_size_kb ||
            localEntry?.image_size_kb ||
            0,
          image_archived:
            r?.image_archived !== undefined
              ? r.image_archived
              : Boolean(localEntry?.image_archived),
        };
      });
  };

  const applyRecords = (serverRecords) => {
    if ((state.user?.id || null) !== requestUserId) {
      return;
    }
    const cleanServerRecords = normalizeRecordList(serverRecords);
    try {
      localStorage.setItem(cacheKey, JSON.stringify(cleanServerRecords));
    } catch (e) {
      // Ignore storage quota warning
    }

    state.records = [
      ...normalizeRecordList(draftRecords),
      ...cleanServerRecords,
    ];
    updateMonthFilterDropdown(state.records);
    renderTable();
    calculateLocalSummaryMetrics();
    updateAccountModalData();
    loadAccounts();
    renderStreakAndBadges();
    if (typeof checkTwoYearReceiptRetention === 'function') {
      checkTwoYearReceiptRetention();
    }
  };

  const userId = requestUserId;

  try {
    if (supabaseClient && userId) {
      const { data, error } = await supabaseClient
        .from('records')
        .select('*')
        .eq('user_id', userId)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        applyRecords(data);
        return;
      }
    }

    const res = await fetch('/api/records', { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('Failed to fetch records');
    const data = await res.json();
    applyRecords(Array.isArray(data) ? data : []);
  } catch (err) {
    let cachedRecords = [];
    try {
      const cachedRaw = localStorage.getItem(cacheKey);
      if (cachedRaw) cachedRecords = JSON.parse(cachedRaw);
    } catch (e) {
      // Ignore parse error
    }

    state.records = [
      ...normalizeRecordList(draftRecords),
      ...normalizeRecordList(cachedRecords),
    ];
    updateMonthFilterDropdown(state.records);
    renderTable();
    calculateLocalSummaryMetrics();
    updateAccountModalData();
    loadAccounts();
    renderStreakAndBadges();
  }
}

/**
 * Populate Month Selector dynamically
 * Always includes the current calendar month (YYYY-MM) and defaults selection to state.currentMonth.
 */
function updateMonthFilterDropdown(records) {
  if (!elements.monthFilter) return;
  const currentMonthKey = getCurrentMonthKey();
  const months = new Set([currentMonthKey]);
  if (Array.isArray(records)) {
    records.forEach((r) => {
      if (r.date && r.date.length >= 7) {
        months.add(r.date.substring(0, 7));
      }
    });
  }
  if (Array.isArray(state.claims)) {
    state.claims.forEach((c) => {
      if (c.date && c.date.length >= 7) {
        months.add(c.date.substring(0, 7));
      }
    });
  }

  const sortedMonths = Array.from(months).sort().reverse();
  const desiredValue = state.currentMonth || currentMonthKey;

  let optionsHtml = `<option value="all">${escapeHtml(t('all_months'))}</option>`;
  sortedMonths.forEach((m) => {
    optionsHtml += `<option value="${m}">${m}</option>`;
  });

  elements.monthFilter.innerHTML = optionsHtml;
  if (desiredValue === 'all' || sortedMonths.includes(desiredValue)) {
    elements.monthFilter.value = desiredValue;
  } else {
    state.currentMonth = currentMonthKey;
    elements.monthFilter.value = currentMonthKey;
  }
}

/**
 * Sync User Profile & Preferences to Cloud Supabase Auth metadata
 */
async function syncUserProfileToCloud(updates) {
  if (!supabaseClient || !state.user?.id) return;
  try {
    const { data, error } = await supabaseClient.auth.updateUser({
      data: updates,
    });
    if (!error && data?.user) {
      state.user = data.user;
    }
  } catch (err) {
    console.warn('Could not sync user profile to cloud:', err);
  }
}

/**
 * Dynamically fetch public configuration and initialize Supabase client
 */
async function initSupabaseClient() {
  if (!window.supabase) return;

  let url = SUPABASE_DEFAULT_CONFIG.url;
  let anonKey = SUPABASE_DEFAULT_CONFIG.anonKey;

  const isNative = !!(window.NativeUpdater || window.Capacitor);
  if (!isNative) {
    try {
      const res = await fetch('/api/records/config');
      if (res.ok) {
        const config = await res.json();
        if (config.supabaseUrl && config.supabaseAnonKey) {
          url = config.supabaseUrl;
          anonKey = config.supabaseAnonKey;
        }
      }
    } catch (err) {
      // Standalone mobile APK uses default BaaS config
    }
  }

  try {
    supabaseClient = window.supabase.createClient(url, anonKey);
  } catch (err) {
    console.error('Failed to create Supabase client:', err);
  }
}

/**
 * Native Android OAuth Deep-Link Callback Receiver (com.leesc88.ledger://oauth)
 */
window.__handleNativeOAuthCallback = async function (payloadStr) {
  if (!payloadStr || !supabaseClient) return;
  try {
    const clean = String(payloadStr).replace(/^[#?]+/, '');
    const params = new URLSearchParams(clean);
    const access_token = params.get('access_token');
    const refresh_token = params.get('refresh_token');

    if (access_token && refresh_token) {
      const { data, error } = await supabaseClient.auth.setSession({
        access_token,
        refresh_token,
      });
      if (!error && data?.session?.user) {
        state.user = data.session.user;
        updateAuthUI(state.user);
        showToast(
          `Welcome, ${state.user.user_metadata?.full_name || state.user.email}!`,
        );
        await Promise.all([
          loadRecords(),
          loadSummary(),
          fetchProjectsFromBackend(),
          fetchClaimsFromBackend(),
        ]);
      }
    }
  } catch (err) {
    console.error('Native OAuth callback error:', err);
  }
};

/**
 * Initiate Google OAuth Sign-in Flow
 */
async function signInWithGoogle() {
  if (!supabaseClient)
    return showToast('Supabase client not initialized', true);
  const redirectTarget = window.Capacitor
    ? 'com.leesc88.ledger://oauth'
    : window.location.origin;
  await supabaseClient.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectTarget,
    },
  });
}

/**
 * Sign out current authenticated user session
 */
function signOutUser() {
  showConfirmModal({
    title: state.lang === 'zh' ? '确认退出登录？' : 'Sign Out?',
    subtitle: state.user?.email || '',
    desc:
      state.lang === 'zh'
        ? '确定要退出当前登录的 Google 账号吗？'
        : 'Are you sure you want to sign out of your account?',
    confirmText: state.lang === 'zh' ? '退出登录' : 'Sign Out',
    danger: true,
    onConfirm: async () => {
      if (supabaseClient) {
        await supabaseClient.auth.signOut().catch(() => {});
      }
      state.user = null;
      state.records = [];
      state.projects = [];
      state.claims = [];
      state.summary = null;
      localStorage.removeItem('ledger_last_active_user_id');
      elements.receiptRetentionBanner?.classList.add('hidden');
      renderTable();
      switchAppPage('ledger');
      updateAuthUI(null);
      showToast(
        state.lang === 'zh' ? '已安全退出登录' : 'Signed out successfully',
      );
    },
  });
}

/**
 * Update UI presentation based on authentication state
 */
function updateAuthUI(user) {
  if (user) {
    localStorage.setItem('ledger_has_session', 'true');
    document.documentElement.classList.add('has-auth-session');
    elements.loginLandingView?.classList.add('hidden');
    elements.appLayout?.classList.remove('hidden');

    const meta = user.user_metadata || {};

    // 1. Restore Custom Name from Cloud metadata
    if (meta.custom_name && meta.custom_name.trim()) {
      localStorage.setItem(
        'ledger_custom_name_' + user.id,
        meta.custom_name.trim(),
      );
    }

    // 2. Restore Custom Avatar from Cloud metadata
    if (meta.custom_avatar) {
      localStorage.setItem(
        'ledger_custom_avatar_' + user.id,
        meta.custom_avatar,
      );
    }

    // 3. Restore or Anchor First Login Date (Active Days) in Cloud
    const firstLoginKey = 'ledger_first_login_' + user.id;
    let firstLogin = meta.first_login_at || localStorage.getItem(firstLoginKey);
    if (!firstLogin) {
      firstLogin = new Date().toISOString();
      localStorage.setItem(firstLoginKey, firstLogin);
      syncUserProfileToCloud({ first_login_at: firstLogin });
    } else {
      localStorage.setItem(firstLoginKey, firstLogin);
      if (!meta.first_login_at) {
        syncUserProfileToCloud({ first_login_at: firstLogin });
      }
    }

    // 4. Restore Preferences from Cloud if present
    if (meta.currency && meta.currency !== state.currency) {
      state.currency = meta.currency;
      localStorage.setItem('ledger_currency', state.currency);
      if (elements.currencySelector)
        elements.currencySelector.value = state.currency;
      updateCurrencySymbols();
    }
    if (meta.lang && meta.lang !== state.lang) {
      setAppLanguage(meta.lang);
    }
    if (
      meta.theme &&
      meta.theme !== (localStorage.getItem('ledger_theme') || 'system')
    ) {
      setAppTheme(meta.theme);
    }
    if (
      meta.ledger_appearance_config &&
      typeof meta.ledger_appearance_config === 'object' &&
      typeof applyAppearanceConfig === 'function'
    ) {
      applyAppearanceConfig(meta.ledger_appearance_config, {
        syncCloud: false,
      });
    }
    if (
      meta.ledger_budget_topups &&
      typeof meta.ledger_budget_topups === 'object'
    ) {
      loadBudgetTopUps();
      state.budgetTopUps = {
        ...meta.ledger_budget_topups,
        ...(state.budgetTopUps || {}),
      };
      localStorage.setItem(
        getBudgetTopUpsStorageKey(),
        JSON.stringify(state.budgetTopUps),
      );
      renderBudgetTracker();
    }

    if (Array.isArray(meta.ledger_recurring_items)) {
      if (typeof loadRecurringItems === 'function') loadRecurringItems();
      const deletedRecurring = getDeletedIdsSet(
        `ledger_deleted_recurring_${user.id}`,
      );
      const byId = new Map();
      meta.ledger_recurring_items.forEach((item) => {
        if (item && item.id && !deletedRecurring.has(String(item.id))) {
          byId.set(String(item.id), item);
        }
      });
      (state.recurringItems || []).forEach((localItem) => {
        if (
          !localItem ||
          !localItem.id ||
          deletedRecurring.has(String(localItem.id))
        ) {
          return;
        }
        const cloudItem = byId.get(String(localItem.id));
        if (
          !cloudItem ||
          String(localItem.updated_at || '') >=
            String(cloudItem.updated_at || '')
        ) {
          byId.set(String(localItem.id), localItem);
        }
      });
      const hasDirtyRecurring =
        localStorage.getItem(`ledger_recurring_dirty_${user.id}`) === '1';
      if (typeof saveRecurringItems === 'function') {
        saveRecurringItems(Array.from(byId.values()), hasDirtyRecurring);
      }
      if (typeof renderRecurringItems === 'function') renderRecurringItems();
      renderBudgetTracker();
    }

    const displayName = getUserDisplayName(user);
    if (elements.userName) elements.userName.textContent = displayName;
    if (elements.dropdownUserName) {
      elements.dropdownUserName.textContent = displayName;
    }

    setAvatarWithFallback(elements.userAvatar, user);
    setAvatarWithFallback(elements.dropdownAvatar, user);
    updateAccountModalData();
  } else {
    localStorage.removeItem('ledger_has_session');
    document.documentElement.classList.remove('has-auth-session');
    elements.loginLandingView?.classList.remove('hidden');
    elements.appLayout?.classList.add('hidden');
    closeProfileDropdown();
    closeCreateModal();
    closeInAppUpdateModal();
  }
  updateSyncStatusUI();
  if (typeof updateUndoJsonRestoreVisibility === 'function') {
    updateUndoJsonRestoreVisibility();
  }
}

/**
 * Instant Local Cache Hydration (<16ms 0-delay first-frame render)
 * Restores previous active session's records, summary, projects, and claims directly from localStorage
 * so the user sees full UI immediately without waiting for network/cloud round-trips.
 */
function hydrateLocalCacheImmediately() {
  try {
    // Purge any legacy unauthenticated guest cache to guarantee strict tenant isolation
    localStorage.removeItem('ledger_cached_records_guest');
    localStorage.removeItem('ledger_projects_guest');
    localStorage.removeItem('ledger_claims_guest');
    localStorage.removeItem('ledger_local_receipt_map');
    localStorage.removeItem('ledger_receipt_grace_started_at');

    const userKey = localStorage.getItem('ledger_last_active_user_id');
    if (!userKey) return;

    // Synchronously hydrate projects, claims, and budget top-ups before metric/budget render
    try {
      const rawProjects = localStorage.getItem(`ledger_projects_${userKey}`);
      const parsedProjects = rawProjects ? JSON.parse(rawProjects) : [];
      const deletedProjects = getDeletedIdsSet(
        `ledger_deleted_projects_${userKey}`,
      );
      if (Array.isArray(parsedProjects)) {
        state.projects = parsedProjects.filter(
          (p) => p && p.id && !deletedProjects.has(String(p.id)),
        );
      }
    } catch (e) {}

    try {
      const rawClaims = localStorage.getItem(`ledger_claims_${userKey}`);
      const parsedClaims = rawClaims ? JSON.parse(rawClaims) : [];
      const deletedClaims = getDeletedIdsSet(
        `ledger_deleted_claims_${userKey}`,
      );
      if (Array.isArray(parsedClaims)) {
        state.claims = parsedClaims.filter(
          (c) => c && c.id && !deletedClaims.has(String(c.id)),
        );
      }
    } catch (e) {}

    try {
      const rawTopUps = localStorage.getItem(`ledger_budget_topups_${userKey}`);
      const parsedTopUps = rawTopUps ? JSON.parse(rawTopUps) : null;
      if (parsedTopUps && typeof parsedTopUps === 'object') {
        state.budgetTopUps = parsedTopUps;
      }
    } catch (e) {}

    try {
      const rawRecurring = localStorage.getItem(`ledger_recurring_${userKey}`);
      const parsedRecurring = rawRecurring ? JSON.parse(rawRecurring) : [];
      if (Array.isArray(parsedRecurring)) {
        state.recurringItems = parsedRecurring.filter(
          (item) => item && item.id,
        );
      }
    } catch (e) {}

    const cacheKey = `ledger_cached_records_${userKey}`;
    const raw = localStorage.getItem(cacheKey);
    if (raw) {
      try {
        const cachedRecords = JSON.parse(raw);
        if (Array.isArray(cachedRecords) && cachedRecords.length > 0) {
          state.records = cachedRecords.filter((r) => {
            const ownerId = r?.user_id || r?.userId;
            return !ownerId || String(ownerId) === String(userKey);
          });
          updateMonthFilterDropdown(state.records);
          renderTable();
          calculateLocalSummaryMetrics();
          renderStreakAndBadges();
          updateAccountModalData();
          loadAccounts();
        }
      } catch (e) {
        console.error('Error parsing cached records:', e);
      }
    }
    if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
    if (typeof renderSinkingFunds === 'function') renderSinkingFunds();
    if (typeof renderClaims === 'function') renderClaims();
  } catch (err) {
    console.warn('Local cache hydration fallback:', err);
  }
}
