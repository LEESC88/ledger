/* MonetaX Engine - Recurring Projects, History Entries & Locked-Category Log */

// ============================================================================
// 14. RECURRING PROJECTS MODULE (Project Detail + Locked-Category Log + Sync)
// ============================================================================

function normalizeRecurringEntries(rawEntries) {
  if (!Array.isArray(rawEntries)) return [];
  return rawEntries
    .filter((e) => e && e.id)
    .map((e) => ({
      id: String(e.id),
      record_id: e.record_id ? String(e.record_id) : '',
      amount: Number((parseFloat(e.amount) || 0).toFixed(2)),
      category: e.category || 'Housing',
      account_name: e.account_name || 'Cash',
      date: normalizeRecordDateYMD(e.date) || e.date || getLocalDateString(),
      note: String(e.note || '').trim(),
      image_url: e.image_url || null,
      created_at: e.created_at || new Date().toISOString(),
    }))
    .filter((e) => e.amount > 0)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

function loadRecurringItems() {
  if (typeof LedgerStore !== 'undefined' && LedgerStore.recurring?.list) {
    state.recurringItems = LedgerStore.recurring.list();
    return;
  }
  state.recurringItems = [];
}

function saveRecurringItems(items, syncCloudMeta = true) {
  const clean = (Array.isArray(items) ? items : [])
    .filter((item) => item && item.id)
    .map((item) => ({
      id: String(item.id),
      kind: 'recurring',
      title: String(item.title || '').trim(),
      description: String(item.description || '').trim(),
      category: item.category || 'Housing',
      entries: normalizeRecurringEntries(item.entries),
      updated_at: item.updated_at || new Date().toISOString(),
    }));
  state.recurringItems = clean;
  if (typeof LedgerStore !== 'undefined' && LedgerStore.recurring?.saveAll) {
    LedgerStore.recurring.saveAll(clean, syncCloudMeta).catch(() => {});
  }
}

function getRecurringCurrentMonthKey() {
  return state.currentMonth && state.currentMonth !== 'all'
    ? state.currentMonth
    : getCurrentMonthKey();
}

function getRecurringItemMonthTotal(item, monthKey) {
  const entries = normalizeRecurringEntries(item?.entries);
  return Number(
    entries
      .filter((e) => e.date && e.date.startsWith(monthKey))
      .reduce((sum, e) => sum + e.amount, 0)
      .toFixed(2),
  );
}

function getRecurringItemYearTotal(item, yearStr) {
  const entries = normalizeRecurringEntries(item?.entries);
  return Number(
    entries
      .filter((e) => e.date && e.date.startsWith(yearStr))
      .reduce((sum, e) => sum + e.amount, 0)
      .toFixed(2),
  );
}

function getActiveRecurringTotal() {
  if (
    !Array.isArray(state.recurringItems) ||
    state.recurringItems.length === 0
  ) {
    loadRecurringItems();
  }
  const monthKey = getRecurringCurrentMonthKey();
  return Number(
    (state.recurringItems || [])
      .reduce(
        (sum, item) => sum + getRecurringItemMonthTotal(item, monthKey),
        0,
      )
      .toFixed(2),
  );
}

function populateRecurringCategoryGrid(selectedCategory = 'Housing') {
  const cats = (CATEGORIES && CATEGORIES.expense) || [];
  const firstCat = cats[0]
    ? typeof cats[0] === 'string'
      ? cats[0]
      : cats[0].value || cats[0].name
    : 'Housing';
  const activeCat = selectedCategory || firstCat;

  if (elements.recurringCategorySelect) {
    elements.recurringCategorySelect.innerHTML = cats
      .map((c) => {
        const val = typeof c === 'string' ? c : c.value || c.name;
        return `<option value="${escapeHtml(val)}">${escapeHtml(getCategoryDisplayLabel(val))}</option>`;
      })
      .join('');
    elements.recurringCategorySelect.value = activeCat;
  }

  if (elements.recurringCategoryGrid) {
    elements.recurringCategoryGrid.innerHTML = cats
      .map((c) => {
        const val = typeof c === 'string' ? c : c.value || c.name;
        const isActive = val === activeCat;
        return `
          <button type="button" class="cat-grid-btn ${isActive ? 'active' : ''}" data-rec-cat="${escapeHtml(val)}">
            <span class="cat-grid-icon">${getCategoryIcon(val)}</span>
            <span class="cat-grid-label">${escapeHtml(getCategoryDisplayLabel(val))}</span>
          </button>
        `;
      })
      .join('');

    elements.recurringCategoryGrid
      .querySelectorAll('.cat-grid-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          triggerHaptic(6);
          const val = btn.getAttribute('data-rec-cat');
          if (elements.recurringCategorySelect) {
            elements.recurringCategorySelect.value = val;
          }
          elements.recurringCategoryGrid
            .querySelectorAll('.cat-grid-btn')
            .forEach((b) => b.classList.toggle('active', b === btn));
        });
      });
  }
}

function renderRecurringDetailHistory(item) {
  if (!elements.recurringEntriesList) return;
  const sym = state.currency || 'RM';
  const isZh = state.lang === 'zh';
  const monthKey = getRecurringCurrentMonthKey();
  const yearStr = monthKey.slice(0, 4);
  const monthNum =
    parseInt(monthKey.slice(5, 7), 10) || new Date().getMonth() + 1;

  const monthTotal = getRecurringItemMonthTotal(item, monthKey);
  const yearTotal = getRecurringItemYearTotal(item, yearStr);

  if (elements.recurringStatMonthLabel) {
    elements.recurringStatMonthLabel.textContent = isZh
      ? `本月已记 (${monthNum}月)`
      : `This Month (${monthKey})`;
  }
  if (elements.recurringStatMonthVal) {
    elements.recurringStatMonthVal.textContent = `${sym} ${formatNumber(monthTotal)}`;
  }
  if (elements.recurringStatYearLabel) {
    elements.recurringStatYearLabel.textContent = isZh
      ? `${yearStr}年累计`
      : `${yearStr} Yearly Total`;
  }
  if (elements.recurringStatYearVal) {
    elements.recurringStatYearVal.textContent = `${sym} ${formatNumber(yearTotal)}`;
  }

  const entries = normalizeRecurringEntries(item.entries);
  if (elements.recurringHistoryTitle) {
    elements.recurringHistoryTitle.textContent = t('recurring_history_title');
  }

  if (entries.length === 0) {
    elements.recurringEntriesList.innerHTML = `<div class="project-entries-empty">${escapeHtml(
      t('recurring_history_empty'),
    )}</div>`;
    return;
  }

  elements.recurringEntriesList.innerHTML = entries
    .map((entry) => {
      const catKey = entry.category || item.category || 'Housing';
      const catLabel = getCategoryDisplayLabel(catKey);
      const catIcon = getCategoryIcon(catKey);
      const catColor =
        (CATEGORY_META[catKey] && CATEGORY_META[catKey].color) || '';
      const accLabel = getAccountDisplayLabel(entry.account_name || 'Cash');
      const displayTitle = entry.note || item.title || catLabel;
      const metaParts = [catLabel, accLabel, entry.date].filter(Boolean);
      const receiptBadgeHtml = entry.image_url
        ? `<span class="badge-receipt-photo" onclick="event.stopPropagation(); if(typeof openReceiptLightbox==='function') openReceiptLightbox('${escapeHtml(entry.image_url)}', '${escapeHtml(displayTitle)}', '${escapeHtml(entry.date)}')" title="${escapeHtml(t('view_receipt'))}">${SVG_ICONS.receipt}</span>`
        : '';

      return `
        <div class="project-entry-item">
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
            <div class="project-entry-actions">
              <button
                type="button"
                class="btn-project-entry-icon"
                onclick="event.stopPropagation(); editRecurringEntry('${escapeHtml(item.id)}', '${escapeHtml(entry.id)}')"
                title="${escapeHtml(t('btn_edit'))}"
                aria-label="${escapeHtml(t('btn_edit'))}"
              >${SVG_ICONS.edit}</button>
              <button
                type="button"
                class="btn-project-entry-icon is-delete"
                onclick="event.stopPropagation(); deleteRecurringEntry('${escapeHtml(item.id)}', '${escapeHtml(entry.id)}')"
                title="${escapeHtml(t('btn_delete'))}"
                aria-label="${escapeHtml(t('btn_delete'))}"
              >${SVG_ICONS.close}</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function openRecurringModal(editId = null) {
  triggerHaptic(10);
  state.editingRecurringId = editId;

  const existing = editId
    ? (state.recurringItems || []).find((i) => String(i.id) === String(editId))
    : null;

  populateRecurringCategoryGrid(existing?.category || 'Housing');

  if (elements.recurringModalTitle) {
    elements.recurringModalTitle.textContent = existing
      ? existing.title || t('recurring_modal_edit_title')
      : t('recurring_modal_title');
  }
  if (elements.recurringTitleInput) {
    elements.recurringTitleInput.value = existing ? existing.title : '';
  }
  if (elements.recurringDescInput) {
    elements.recurringDescInput.value = existing
      ? existing.description || ''
      : '';
  }

  if (existing) {
    elements.recurringDetailStats?.classList.remove('hidden');
    elements.recurringHistorySection?.classList.remove('hidden');
    renderRecurringDetailHistory(existing);
  } else {
    elements.recurringDetailStats?.classList.add('hidden');
    elements.recurringHistorySection?.classList.add('hidden');
  }

  elements.recurringModal?.classList.remove('hidden');
  if (!existing) {
    setTimeout(() => elements.recurringTitleInput?.focus(), 60);
  }
}

function closeRecurringModal() {
  state.editingRecurringId = null;
  elements.recurringModal?.classList.add('hidden');
}

function saveRecurringItem() {
  const title = (elements.recurringTitleInput?.value || '').trim();
  const description = (elements.recurringDescInput?.value || '').trim();
  const category = elements.recurringCategorySelect?.value || 'Housing';

  if (!title) {
    showToast(t('recurring_title_required'), true);
    return;
  }

  const list = [...(state.recurringItems || [])];
  if (state.editingRecurringId) {
    const idx = list.findIndex(
      (i) => String(i.id) === String(state.editingRecurringId),
    );
    if (idx !== -1) {
      list[idx] = {
        ...list[idx],
        title,
        description,
        category,
        updated_at: new Date().toISOString(),
      };
    }
  } else {
    list.unshift({
      id: `rec_${Date.now()}`,
      kind: 'recurring',
      title,
      description,
      category,
      entries: [],
      updated_at: new Date().toISOString(),
    });
  }

  saveRecurringItems(list);
  closeRecurringModal();
  renderRecurringItems();
  if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
  showToast(t('recurring_saved_toast'));
}

function deleteRecurringItem(id) {
  const target = (state.recurringItems || []).find(
    (item) => String(item.id) === String(id),
  );
  if (!target) return;

  showConfirmModal({
    title: t('recurring_delete_title'),
    subtitle: target.title || '',
    desc: t('recurring_delete_desc'),
    confirmText: t('btn_confirm_delete'),
    danger: true,
    onConfirm: () => {
      triggerHaptic(10);
      const deletedKey = `ledger_deleted_recurring_${state.user?.id || 'guest'}`;
      addDeletedId(deletedKey, id);

      const list = (state.recurringItems || []).filter(
        (item) => String(item.id) !== String(id),
      );
      saveRecurringItems(list);
      if (String(state.editingRecurringId) === String(id)) {
        closeRecurringModal();
      }
      renderRecurringItems();
      if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
      showToast(t('recurring_deleted_toast'));
    },
  });
}

function openRecurringLogModal(recurringId) {
  const item = (state.recurringItems || []).find(
    (i) => String(i.id) === String(recurringId),
  );
  if (!item) return;

  openCreateModal();
  state.activeRecurringLogId = String(item.id);
  const isZh = state.lang === 'zh';

  if (typeof setEntryType === 'function') {
    setEntryType('expense');
  }
  const typeSwitch = elements.createEntryModal?.querySelector(
    '.create-type-switch',
  );
  typeSwitch?.classList.add('hidden');
  elements.entryDestinationWrap?.classList.add('hidden');

  if (elements.createModalTitle) {
    elements.createModalTitle.textContent = isZh
      ? `周期记账 · ${item.title}`
      : `Log Recurring · ${item.title}`;
  }
  if (elements.createModalSubtitle) {
    elements.createModalSubtitle.textContent = isZh
      ? `分类已固定为「${getCategoryDisplayLabel(item.category)}」`
      : `Category locked to ${getCategoryDisplayLabel(item.category)}`;
  }

  if (elements.selectCategory) {
    elements.selectCategory.value = item.category;
  }
  if (elements.categoryGridContainer) {
    elements.categoryGridContainer
      .querySelectorAll('.cat-grid-btn')
      .forEach((btn) => {
        const isTarget = btn.getAttribute('data-cat-val') === item.category;
        btn.classList.toggle('active', isTarget);
        btn.classList.toggle('is-locked-disabled', !isTarget);
      });
  }
}

function attachRecordToRecurringItem(recurringId, record) {
  if (!recurringId || !record) return;
  const newEntry = {
    id: `re_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    record_id: record.id ? String(record.id) : '',
    amount: Number((parseFloat(record.amount) || 0).toFixed(2)),
    category: record.category || 'Housing',
    account_name: record.account_name || 'Cash',
    date:
      normalizeRecordDateYMD(record.date) ||
      record.date ||
      getLocalDateString(),
    note: String(record.note || '').trim(),
    image_url: record.image_url || null,
    created_at: new Date().toISOString(),
  };

  const list = (state.recurringItems || []).map((item) => {
    if (String(item.id) !== String(recurringId)) return item;
    return {
      ...item,
      entries: [newEntry, ...normalizeRecurringEntries(item.entries)],
      updated_at: new Date().toISOString(),
    };
  });
  saveRecurringItems(list);
}

function matchesRecurringEntry(entry, recordId, snapshot = null) {
  if (!entry) return false;
  if (
    recordId &&
    entry.record_id &&
    String(entry.record_id) === String(recordId)
  ) {
    return true;
  }
  if (!snapshot) return false;
  const snapDate = normalizeRecordDateYMD(snapshot.date) || snapshot.date || '';
  return (
    entry.date === snapDate &&
    Math.abs(Number(entry.amount || 0) - Number(snapshot.amount || 0)) <
      0.005 &&
    entry.category === snapshot.category &&
    (entry.account_name || 'Cash') === (snapshot.account_name || 'Cash')
  );
}

function reconcileRecurringRecordId(recurringId, tempRecord) {
  if (!recurringId || !tempRecord || !Array.isArray(state.records)) return;
  const normDate =
    normalizeRecordDateYMD(tempRecord.date) || tempRecord.date || '';
  const real = state.records.find(
    (r) =>
      r &&
      !String(r.id).startsWith('temp-') &&
      (normalizeRecordDateYMD(r.date) || r.date) === normDate &&
      Math.abs(Number(r.amount || 0) - Number(tempRecord.amount || 0)) <
        0.005 &&
      r.category === tempRecord.category &&
      (r.account_name || 'Cash') === (tempRecord.account_name || 'Cash'),
  );
  if (!real) return;
  const nextList = (state.recurringItems || []).map((item) => {
    if (String(item.id) !== String(recurringId)) return item;
    let updated = false;
    const nextEntries = normalizeRecurringEntries(item.entries).map((e) => {
      if (String(e.record_id) === String(tempRecord.id)) {
        updated = true;
        return { ...e, record_id: String(real.id) };
      }
      return e;
    });
    return updated ? { ...item, entries: nextEntries } : item;
  });
  saveRecurringItems(nextList);
}
window.reconcileRecurringRecordId = reconcileRecurringRecordId;

function findLinkedLedgerRecord(entry) {
  if (!entry || !Array.isArray(state.records)) return null;
  return (
    state.records.find(
      (r) =>
        r &&
        (entry.record_id
          ? String(r.id) === String(entry.record_id)
          : false) ||
        (r.type === 'expense' && matchesRecurringEntry(entry, r.id, r)),
    ) || null
  );
}

function editRecurringEntry(recurringId, entryId) {
  const item = (state.recurringItems || []).find(
    (i) => String(i.id) === String(recurringId),
  );
  if (!item) return;
  const entry = normalizeRecurringEntries(item.entries).find(
    (e) => String(e.id) === String(entryId),
  );
  if (!entry) return;

  const linked = findLinkedLedgerRecord(entry);
  if (linked && typeof openEditRecordModal === 'function') {
    closeRecurringModal();
    openEditRecordModal(linked.id);
  } else {
    showToast(t('recurring_linked_missing_toast'), true);
  }
}

async function deleteRecurringEntry(recurringId, entryId) {
  const item = (state.recurringItems || []).find(
    (i) => String(i.id) === String(recurringId),
  );
  if (!item) return;
  const entry = normalizeRecurringEntries(item.entries).find(
    (e) => String(e.id) === String(entryId),
  );
  if (!entry) return;

  const sym = state.currency || 'RM';
  showConfirmModal({
    title: t('recurring_entry_delete_title'),
    subtitle: `${entry.note || item.title} · -${sym} ${formatNumber(entry.amount)}`,
    desc: t('recurring_entry_delete_desc'),
    confirmText: t('btn_confirm_delete'),
    danger: true,
    onConfirm: async () => {
      triggerHaptic(10);
      const linked = findLinkedLedgerRecord(entry);

      const nextList = (state.recurringItems || []).map((rec) => {
        if (String(rec.id) !== String(recurringId)) return rec;
        return {
          ...rec,
          entries: normalizeRecurringEntries(rec.entries).filter(
            (e) => String(e.id) !== String(entryId),
          ),
          updated_at: new Date().toISOString(),
        };
      });
      saveRecurringItems(nextList);

      if (linked) {
        state.records = (state.records || []).filter(
          (r) => String(r.id) !== String(linked.id),
        );
        try {
          await LedgerStore.records.remove(linked.id);
        } catch (e) {}
        if (typeof renderTable === 'function') renderTable();
        if (typeof calculateLocalSummaryMetrics === 'function') {
          calculateLocalSummaryMetrics();
        }
      }

      const updatedItem = (state.recurringItems || []).find(
        (i) => String(i.id) === String(recurringId),
      );
      if (updatedItem) renderRecurringDetailHistory(updatedItem);
      renderRecurringItems();
      if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
      showToast(t('recurring_entry_deleted_toast'));
    },
  });
}

function unlinkRecordFromRecurringItems(recordId, recordObj) {
  if (
    !Array.isArray(state.recurringItems) ||
    state.recurringItems.length === 0
  ) {
    return;
  }
  const normDate =
    normalizeRecordDateYMD(recordObj?.date) || recordObj?.date || '';
  let changed = false;

  const nextList = state.recurringItems.map((item) => {
    const entries = normalizeRecurringEntries(item.entries);
    const matchIdx = entries.findIndex((e) =>
      matchesRecurringEntry(e, recordId, recordObj),
    );
    if (matchIdx === -1) return item;
    const nextEntries = [...entries];
    nextEntries.splice(matchIdx, 1);
    changed = true;
    return {
      ...item,
      entries: nextEntries,
      updated_at: new Date().toISOString(),
    };
  });

  if (changed) {
    saveRecurringItems(nextList);
    renderRecurringItems();
    if (state.editingRecurringId) {
      const active = state.recurringItems.find(
        (i) => String(i.id) === String(state.editingRecurringId),
      );
      if (active) renderRecurringDetailHistory(active);
    }
  }
}

function syncUpdatedRecordToRecurringItems(
  recordId,
  updatedPayload,
  previousSnapshot = null,
) {
  if (
    !Array.isArray(state.recurringItems) ||
    state.recurringItems.length === 0
  ) {
    return;
  }

  let changed = false;
  const nextList = state.recurringItems.map((item) => {
    const entries = normalizeRecurringEntries(item.entries);
    let itemChanged = false;
    const updatedEntries = entries.map((e) => {
      if (matchesRecurringEntry(e, recordId, previousSnapshot)) {
        changed = true;
        itemChanged = true;
        return {
          ...e,
          record_id: String(recordId),
          amount: Number(
            (parseFloat(updatedPayload.amount) || e.amount).toFixed(2),
          ),
          account_name: updatedPayload.account_name || e.account_name,
          date:
            normalizeRecordDateYMD(updatedPayload.date) ||
            updatedPayload.date ||
            e.date,
          note: String(updatedPayload.note || '').trim(),
          image_url:
            updatedPayload.image_url !== undefined
              ? updatedPayload.image_url
              : e.image_url,
        };
      }
      return e;
    });
    return itemChanged
      ? {
          ...item,
          entries: updatedEntries,
          updated_at: new Date().toISOString(),
        }
      : item;
  });

  if (changed) {
    saveRecurringItems(nextList);
    renderRecurringItems();
  }
}

function renderRecurringItems() {
  if (!elements.recurringList) return;
  if (
    !Array.isArray(state.recurringItems) ||
    state.recurringItems.length === 0
  ) {
    loadRecurringItems();
  }

  const list = state.recurringItems || [];
  const sym = state.currency || 'RM';
  const monthKey = getRecurringCurrentMonthKey();
  const loggedTotal = getActiveRecurringTotal();

  if (elements.recurringMonthlyTotalVal) {
    elements.recurringMonthlyTotalVal.textContent = `${sym} ${formatNumber(loggedTotal)}`;
  }

  if (list.length === 0) {
    elements.recurringList.innerHTML = `
      <div class="empty-state-card" style="text-align: center; padding: 36px 16px; background: var(--bg-surface); border: 1px dashed var(--border-card); border-radius: 16px;">
        <div class="empty-icon-wrap" style="display: inline-flex; align-items: center; justify-content: center; width: 48px; height: 48px; border-radius: 50%; background: var(--brand-cyan-subtle); color: var(--brand-cyan); margin-bottom: 12px;">
          ${SVG_ICONS.repeat}
        </div>
        <h4 style="font-weight: 700; color: var(--text-primary); margin: 0 0 6px 0;">${escapeHtml(t('recurring_empty_title'))}</h4>
        <p style="font-size: 0.78rem; color: var(--text-muted); margin: 0;">${escapeHtml(t('recurring_empty_desc'))}</p>
      </div>
    `;
    return;
  }

  elements.recurringList.innerHTML = list
    .map((item) => {
      const isZh = state.lang === 'zh';
      const monthTotal = getRecurringItemMonthTotal(item, monthKey);
      const entries = normalizeRecurringEntries(item.entries);
      const latestEntry = entries[0] || null;
      const catIcon = getCategoryIcon(item.category);
      const catLabel = getCategoryDisplayLabel(item.category);
      const catBadge = `<span class="project-badge-timeframe">${escapeHtml(catLabel)}</span>`;
      const statusPill =
        monthTotal > 0
          ? `<span class="project-status-badge status-active">${escapeHtml(t('recurring_status_logged'))}</span>`
          : `<span class="project-status-badge status-completed">${escapeHtml(t('recurring_status_pending'))}</span>`;
      const tapHint = t('recurring_card_hint');

      let metaEquation = '';
      if (latestEntry) {
        const accLabel = getAccountDisplayLabel(latestEntry.account_name);
        metaEquation = isZh
          ? `最近：${latestEntry.date} · ${accLabel} · -${sym} ${formatNumber(latestEntry.amount)}`
          : `Latest: ${latestEntry.date} · ${accLabel} · -${sym} ${formatNumber(latestEntry.amount)}`;
      } else if (item.description) {
        metaEquation = item.description;
      } else {
        metaEquation = isZh ? '暂无历史记录' : 'No records yet';
      }

      return `
        <div
          class="project-card is-clickable"
          data-recurring-id="${escapeHtml(item.id)}"
          tabindex="0"
          role="button"
          aria-label="${escapeHtml(item.title)}"
          onclick="openRecurringModal('${escapeHtml(item.id)}')"
          onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openRecurringModal('${escapeHtml(item.id)}');}"
        >
          <div class="project-card-header">
            <div class="project-title-group">
              <div class="project-icon-badge">${catIcon}</div>
              <div>
                <h4 class="project-name-text">${escapeHtml(item.title)}</h4>
                <div class="project-card-top-badges" style="margin-top: 4px; flex-wrap: wrap;">
                  ${statusPill}
                  ${catBadge}
                </div>
              </div>
            </div>
            <div class="project-card-header-actions">
              <span class="recurring-card-amount mono-amount">${escapeHtml(sym)} ${formatNumber(monthTotal)}</span>
              <button
                type="button"
                class="btn-card-edit-icon"
                onclick="event.stopPropagation(); openRecurringModal('${escapeHtml(item.id)}')"
                title="${escapeHtml(t('btn_edit'))}"
                aria-label="${escapeHtml(t('btn_edit'))}"
              >${SVG_ICONS.edit}</button>
              <button
                type="button"
                class="btn-del"
                onclick="event.stopPropagation(); deleteRecurringItem('${escapeHtml(item.id)}')"
                title="${escapeHtml(t('btn_delete'))}"
                aria-label="${escapeHtml(t('btn_delete'))}"
              >${SVG_ICONS.trash}</button>
            </div>
          </div>

          <div class="project-math-equation">${escapeHtml(metaEquation)}</div>

          <div class="project-card-footer-meta">
            <span class="project-card-hint">${escapeHtml(tapHint)}</span>
            <div class="project-card-actions recurring-card-actions" style="margin-top: 0;">
              <button
                type="button"
                class="btn-card-action btn-action-settle"
                onclick="event.stopPropagation(); openRecurringLogModal('${escapeHtml(item.id)}')"
              >
                ${escapeHtml(t('recurring_action_log'))}
              </button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

window.openRecurringModal = openRecurringModal;
window.closeRecurringModal = closeRecurringModal;
window.deleteRecurringItem = deleteRecurringItem;
window.openRecurringLogModal = openRecurringLogModal;
window.attachRecordToRecurringItem = attachRecordToRecurringItem;
window.unlinkRecordFromRecurringItems = unlinkRecordFromRecurringItems;
window.syncUpdatedRecordToRecurringItems = syncUpdatedRecordToRecurringItems;
window.editRecurringEntry = editRecurringEntry;
window.deleteRecurringEntry = deleteRecurringEntry;
