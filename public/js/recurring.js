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
    .map((item) => {
      const mode = item.mode === 'installment' ? 'installment' : 'regular';
      const targetTotal = Math.max(0, Number((parseFloat(item.target_total) || 0).toFixed(2)));
      const totalMonths = Math.max(0, parseInt(item.total_months, 10) || 0);
      const defaultAmount = Math.max(0, Number((parseFloat(item.default_amount) || 0).toFixed(2)));
      const defaultAccount = item.default_account || 'Cash';
      return {
        id: String(item.id),
        kind: 'recurring',
        title: String(item.title || '').trim(),
        description: String(item.description || '').trim(),
        category: item.category || 'Housing',
        mode,
        target_total: mode === 'installment' ? targetTotal : 0,
        total_months: mode === 'installment' ? totalMonths : 0,
        default_amount: defaultAmount,
        default_account: defaultAccount,
        entries: normalizeRecurringEntries(item.entries),
        updated_at: item.updated_at || new Date().toISOString(),
      };
    });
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

function getActiveRecurringTotal(monthScope = null) {
  if (
    !Array.isArray(state.recurringItems) ||
    state.recurringItems.length === 0
  ) {
    loadRecurringItems();
  }
  if (monthScope === 'all') {
    return Number(
      (state.recurringItems || [])
        .reduce((sum, item) => {
          const entries = normalizeRecurringEntries(item?.entries);
          return (
            sum + entries.reduce((acc, e) => acc + (Number(e.amount) || 0), 0)
          );
        }, 0)
        .toFixed(2),
    );
  }
  const monthKey = monthScope || getRecurringCurrentMonthKey();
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
  const parsed =
    typeof window.LedgerDomain?.parseCategoryParts === 'function'
      ? window.LedgerDomain.parseCategoryParts(selectedCategory)
      : { base: selectedCategory || '', sub: '' };
  const activeCat = parsed.base || firstCat;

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
          if (typeof syncCustomSubCategoryUI === 'function') {
            syncCustomSubCategoryUI('recurring', val);
          }
        });
      });
  }

  if (typeof syncCustomSubCategoryUI === 'function') {
    syncCustomSubCategoryUI('recurring', activeCat, parsed.sub);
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
      const imgCount =
        entry.image_url && typeof parseReceiptImageUrls === 'function'
          ? parseReceiptImageUrls(entry.image_url).length
          : entry.image_url
            ? 1
            : 0;
      const countHtml =
        imgCount > 1
          ? `<span class="receipt-count-badge">×${imgCount}</span>`
          : '';
      const receiptBadgeHtml =
        imgCount > 0
          ? `<span class="badge-receipt-photo" onclick="event.stopPropagation(); openRecurringEntryReceiptLightbox('${escapeHtml(item.id)}', '${escapeHtml(entry.id)}')" title="${escapeHtml(t('view_receipt'))}">${SVG_ICONS.receipt}${countHtml}</span>`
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

let activeRecurringModalMode = 'regular';
let recurringModeToggleBound = false;

function setRecurringModalMode(mode) {
  activeRecurringModalMode = mode === 'installment' ? 'installment' : 'regular';
  document.querySelectorAll('#recurringModeToggle .recurring-mode-btn').forEach((btn) => {
    btn.classList.toggle(
      'active',
      btn.dataset.recurringMode === activeRecurringModalMode,
    );
  });
  const targetRow = document.getElementById('recurringTargetTotalRow');
  targetRow?.classList.toggle('hidden', activeRecurringModalMode !== 'installment');
}

function syncInstallmentMonthChipHighlight(monthsVal) {
  const num = parseInt(monthsVal, 10) || 0;
  const presets = [6, 12, 24, 36];
  const isZh = state.lang === 'zh';
  document.querySelectorAll('#recurringMonthPresets .installment-month-chip').forEach((chip) => {
    const val = chip.dataset.months;
    if (val !== 'custom') {
      const n = Number(val);
      chip.textContent = isZh ? `${n} 个月` : `${n} mo`;
      chip.classList.toggle('active', num === n);
    } else {
      chip.classList.toggle('active', num > 0 && !presets.includes(num));
    }
  });
}

function autoSyncInstallmentAmounts() {
  if (activeRecurringModalMode !== 'installment') return;
  const targetInput = document.getElementById('recurringTargetTotalInput');
  const monthsInput = document.getElementById('recurringTotalMonthsInput');
  const defaultAmtInput = document.getElementById('recurringDefaultAmountInput');
  const target = parseFloat(targetInput?.value) || 0;
  const months = parseInt(monthsInput?.value, 10) || 0;
  const defaultAmt = parseFloat(defaultAmtInput?.value) || 0;
  if (months > 0 && target > 0 && !defaultAmt && defaultAmtInput) {
    defaultAmtInput.value = (target / months).toFixed(2);
  } else if (months > 0 && defaultAmt > 0 && !target && targetInput) {
    targetInput.value = (defaultAmt * months).toFixed(2);
  }
}

function bindRecurringModeToggleOnce() {
  if (recurringModeToggleBound) return;
  const toggle = document.getElementById('recurringModeToggle');
  if (!toggle) return;
  recurringModeToggleBound = true;
  toggle.querySelectorAll('.recurring-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      triggerHaptic(8);
      setRecurringModalMode(btn.dataset.recurringMode);
    });
  });

  const monthsInput = document.getElementById('recurringTotalMonthsInput');
  document
    .querySelectorAll('#recurringMonthPresets .installment-month-chip')
    .forEach((chip) => {
      chip.addEventListener('click', () => {
        triggerHaptic(8);
        const val = chip.dataset.months;
        if (val === 'custom') {
          syncInstallmentMonthChipHighlight(0);
          chip.classList.add('active');
          monthsInput?.focus();
          monthsInput?.select();
          return;
        }
        if (monthsInput) {
          monthsInput.value = val;
          syncInstallmentMonthChipHighlight(val);
          autoSyncInstallmentAmounts();
        }
      });
    });

  monthsInput?.addEventListener('input', () => {
    syncInstallmentMonthChipHighlight(monthsInput.value);
    autoSyncInstallmentAmounts();
  });
}

function openRecurringModal(editId = null) {
  triggerHaptic(10);
  bindRecurringModeToggleOnce();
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
  setRecurringModalMode(existing?.mode || 'regular');
  const targetInput = document.getElementById('recurringTargetTotalInput');
  if (targetInput) {
    targetInput.value =
      existing && Number(existing.target_total) > 0
        ? String(existing.target_total)
        : '';
  }
  const monthsInput = document.getElementById('recurringTotalMonthsInput');
  if (monthsInput) {
    monthsInput.value =
      existing && Number(existing.total_months) > 0
        ? String(existing.total_months)
        : '';
    syncInstallmentMonthChipHighlight(monthsInput.value);
  }
  const defaultAmtInput = document.getElementById('recurringDefaultAmountInput');
  if (defaultAmtInput) {
    defaultAmtInput.value =
      existing && Number(existing.default_amount) > 0
        ? String(existing.default_amount)
        : '';
  }
  const defaultAccSelect = document.getElementById('recurringDefaultAccountSelect');
  if (defaultAccSelect) {
    defaultAccSelect.value = existing?.default_account || 'Cash';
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
  const rawRecCat = elements.recurringCategorySelect?.value || 'Housing';
  const recCustomSub =
    document.getElementById('recurringCustomCategoryInput')?.value || '';
  const category =
    typeof window.LedgerDomain?.formatCategoryKey === 'function'
      ? window.LedgerDomain.formatCategoryKey(rawRecCat, recCustomSub)
      : rawRecCat;
  const mode = activeRecurringModalMode === 'installment' ? 'installment' : 'regular';
  const targetTotal = Math.max(
    0,
    Number((parseFloat(document.getElementById('recurringTargetTotalInput')?.value) || 0).toFixed(2)),
  );
  const totalMonths = Math.max(
    0,
    parseInt(document.getElementById('recurringTotalMonthsInput')?.value, 10) || 0,
  );
  const defaultAmount = Math.max(
    0,
    Number((parseFloat(document.getElementById('recurringDefaultAmountInput')?.value) || 0).toFixed(2)),
  );
  const defaultAccount =
    document.getElementById('recurringDefaultAccountSelect')?.value || 'Cash';

  if (!title) {
    showToast(t('recurring_title_required'), true);
    return;
  }
  if (mode === 'installment' && targetTotal <= 0) {
    showToast(t('recurring_target_required'), true);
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
        mode,
        target_total: mode === 'installment' ? targetTotal : 0,
        total_months: mode === 'installment' ? totalMonths : 0,
        default_amount: defaultAmount,
        default_account: defaultAccount,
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
      mode,
      target_total: mode === 'installment' ? targetTotal : 0,
      total_months: mode === 'installment' ? totalMonths : 0,
      default_amount: defaultAmount,
      default_account: defaultAccount,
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
      const prevRecurringSnapshot = JSON.stringify(state.recurringItems || []);
      const deletedKey = `ledger_deleted_recurring_${state.user?.id || 'guest'}`;
      addDeletedId(deletedKey, id);

      const list = (state.recurringItems || []).filter(
        (item) => String(item.id) !== String(id),
      );
      saveRecurringItems(list, false);
      if (String(state.editingRecurringId) === String(id)) {
        closeRecurringModal();
      }
      renderRecurringItems();
      if (typeof renderBudgetTracker === 'function') renderBudgetTracker();

      const commitDelete = () => {
        saveRecurringItems(state.recurringItems || [], true);
      };

      if (typeof window.scheduleUndoableDelete === 'function') {
        window.scheduleUndoableDelete({
          message: t('recurring_deleted_toast'),
          undoMessage:
            state.lang === 'zh'
              ? '已撤销删除，周期项目已还原'
              : 'Recurring item restored',
          onUndo: () => {
            if (typeof removeDeletedId === 'function') {
              removeDeletedId(deletedKey, id);
            }
            try {
              const restored = JSON.parse(prevRecurringSnapshot);
              if (Array.isArray(restored)) saveRecurringItems(restored, false);
            } catch (e) {}
            renderRecurringItems();
            if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
          },
          onCommit: commitDelete,
        });
        return;
      }

      commitDelete();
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

  const catParts =
    typeof window.LedgerDomain?.parseCategoryParts === 'function'
      ? window.LedgerDomain.parseCategoryParts(item.category)
      : { base: item.category || '', sub: '' };

  if (elements.selectCategory) {
    elements.selectCategory.value = catParts.base;
  }
  if (elements.categoryGridContainer) {
    elements.categoryGridContainer
      .querySelectorAll('.cat-grid-btn')
      .forEach((btn) => {
        const isTarget = btn.getAttribute('data-cat-val') === catParts.base;
        btn.classList.toggle('active', isTarget);
        btn.classList.toggle('is-locked-disabled', !isTarget);
      });
  }
  if (typeof syncCustomSubCategoryUI === 'function') {
    syncCustomSubCategoryUI('main', catParts.base, catParts.sub);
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
      const prevRecurringSnapshot = JSON.stringify(state.recurringItems || []);
      const prevRecordsSnapshot = [...(state.records || [])];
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
      saveRecurringItems(nextList, false);

      if (linked) {
        state.records = (state.records || []).filter(
          (r) => String(r.id) !== String(linked.id),
        );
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

      const commitDelete = async () => {
        saveRecurringItems(state.recurringItems || [], true);
        if (linked) {
          try {
            await LedgerStore.records.remove(linked.id);
          } catch (e) {}
        }
      };

      if (typeof window.scheduleUndoableDelete === 'function') {
        window.scheduleUndoableDelete({
          message: t('recurring_entry_deleted_toast'),
          undoMessage:
            state.lang === 'zh'
              ? '已撤销删除，周期记录已还原'
              : 'Recurring entry restored',
          onUndo: () => {
            try {
              const restored = JSON.parse(prevRecurringSnapshot);
              if (Array.isArray(restored)) saveRecurringItems(restored, false);
            } catch (e) {}
            state.records = prevRecordsSnapshot;
            if (typeof renderTable === 'function') renderTable();
            if (typeof calculateLocalSummaryMetrics === 'function') {
              calculateLocalSummaryMetrics();
            }
            const refreshed = (state.recurringItems || []).find(
              (i) => String(i.id) === String(recurringId),
            );
            if (refreshed) renderRecurringDetailHistory(refreshed);
            renderRecurringItems();
            if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
          },
          onCommit: commitDelete,
        });
        return;
      }

      await commitDelete();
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
      const isInstallment = item.mode === 'installment' && Number(item.target_total) > 0;
      const installmentProgress =
        isInstallment &&
        typeof window.LedgerDomain?.computeInstallmentProgress === 'function'
          ? window.LedgerDomain.computeInstallmentProgress(item)
          : {
              target: Number(item.target_total) || 0,
              paid: entries.reduce((sum, e) => sum + e.amount, 0),
              remaining: 0,
              progressPercent: 0,
              isSettled: false,
            };
      const statusPill = installmentProgress.isSettled
        ? `<span class="project-status-badge status-settled">${escapeHtml(t('recurring_status_settled'))}</span>`
        : monthTotal > 0
          ? `<span class="project-status-badge status-active">${escapeHtml(t('recurring_status_logged'))}</span>`
          : `<span class="project-status-badge status-completed">${escapeHtml(t('recurring_status_pending'))}</span>`;
      const modeBadge = isInstallment
        ? `<span class="project-badge-timeframe">${escapeHtml(
            installmentProgress.totalMonths > 0
              ? isZh
                ? `分期 · ${installmentProgress.totalMonths}个月`
                : `Installment · ${installmentProgress.totalMonths} mo`
              : t('recurring_mode_installment'),
          )}</span>`
        : '';
      const termSuffix =
        installmentProgress.totalMonths > 0
          ? isZh
            ? ` · ${installmentProgress.paidMonths}/${installmentProgress.totalMonths}期 (剩${installmentProgress.remainingMonths}个月)`
            : ` · ${installmentProgress.paidMonths}/${installmentProgress.totalMonths} mo (${installmentProgress.remainingMonths} left)`
          : '';
      const installmentBarHtml = isInstallment
        ? `
          <div class="installment-progress-wrap">
            <div class="installment-progress-meta">
              <span>${isZh ? '已还' : 'Paid'} ${escapeHtml(sym)} ${formatNumber(installmentProgress.paid)} / ${formatNumber(installmentProgress.target)}${escapeHtml(termSuffix)}</span>
              <strong>${installmentProgress.progressPercent}%</strong>
            </div>
            <div class="installment-progress-track">
              <div class="installment-progress-fill ${installmentProgress.isSettled ? 'is-settled' : ''}" style="width: ${Math.min(100, installmentProgress.progressPercent)}%;"></div>
            </div>
          </div>
        `
        : '';
      const defaultAmt = Number(item.default_amount) || 0;
      const quickLogBtnHtml =
        defaultAmt > 0 && !installmentProgress.isSettled
          ? `<button
              type="button"
              class="btn-card-action btn-quick-log"
              data-quick-log-id="${escapeHtml(item.id)}"
              onclick="event.stopPropagation(); quickLogRecurringItem('${escapeHtml(item.id)}')"
            >+ ${isZh ? '快捷记' : 'Quick'} ${escapeHtml(sym)} ${formatNumber(defaultAmt)}</button>`
          : '';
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

      const monthEntries = entries.filter((e) =>
        monthKey === 'all'
          ? true
          : String(e.date || '').startsWith(monthKey),
      );
      const usingAllFallback = monthEntries.length === 0 && entries.length > 0;
      const displayEntries = usingAllFallback ? entries : monthEntries;
      const isExpanded = Boolean(
        state.expandedRecurringIds &&
        state.expandedRecurringIds.has(String(item.id)),
      );
      const chevronSvg = `<svg class="card-month-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
      const pillLabel = usingAllFallback
        ? isZh
          ? `历史 ${displayEntries.length} 笔`
          : `${displayEntries.length} total`
        : isZh
          ? `当月 ${displayEntries.length} 笔`
          : `${displayEntries.length} in mo`;
      const metaRowHtml =
        displayEntries.length > 0
          ? `<button
              type="button"
              class="project-math-equation card-month-toggle ${isExpanded ? 'is-expanded' : ''}"
              aria-expanded="${isExpanded ? 'true' : 'false'}"
              onclick="event.stopPropagation(); toggleRecurringMonthEntries('${escapeHtml(item.id)}')"
            >
              <span class="card-month-toggle-text">${escapeHtml(metaEquation)}</span>
              <span class="card-month-toggle-meta">
                <span class="card-month-count-pill">${pillLabel}</span>
                ${chevronSvg}
              </span>
            </button>`
          : `<div class="project-math-equation">${escapeHtml(metaEquation)}</div>`;
      const inlineEntriesHtml =
        isExpanded && displayEntries.length > 0
          ? `<div class="card-inline-entries" onclick="event.stopPropagation()">
              ${displayEntries
                .map((e) => {
                  const displayDate = usingAllFallback
                    ? String(e.date || '')
                    : String(e.date || '').slice(5) || e.date || '';
                  const acc = getAccountDisplayLabel(e.account_name || 'Cash');
                  const label = e.note || item.title || '';
                  const receiptBtn = e.image_url
                    ? `<button type="button" class="card-inline-receipt-btn" onclick="event.stopPropagation(); openRecurringEntryReceiptLightbox('${escapeHtml(item.id)}', '${escapeHtml(e.id)}')" title="${escapeHtml(t('view_receipt'))}" aria-label="${escapeHtml(t('view_receipt'))}">${SVG_ICONS.receipt}</button>`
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
                  ${modeBadge}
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

          ${metaRowHtml}
          ${inlineEntriesHtml}
          ${installmentBarHtml}

          <div class="project-card-footer-meta">
            <span class="project-card-hint">${escapeHtml(tapHint)}</span>
            <div class="project-card-actions recurring-card-actions" style="margin-top: 0;">
              ${quickLogBtnHtml}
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

window.toggleRecurringMonthEntries = function (itemId) {
  if (!state.expandedRecurringIds) state.expandedRecurringIds = new Set();
  const key = String(itemId);
  if (state.expandedRecurringIds.has(key)) {
    state.expandedRecurringIds.delete(key);
  } else {
    state.expandedRecurringIds.add(key);
  }
  triggerHaptic(8);
  renderRecurringItems();
};

window.openRecurringEntryReceiptLightbox = function (itemId, entryId) {
  const item = (state.recurringItems || []).find(
    (i) => String(i.id) === String(itemId),
  );
  if (!item) return;
  const entry = (item.entries || []).find(
    (e) => String(e.id) === String(entryId),
  );
  if (!entry || !entry.image_url || typeof openReceiptLightbox !== 'function') {
    return;
  }
  const titleText = entry.note || item.title || t('view_receipt');
  openReceiptLightbox(entry.image_url, titleText, entry.date || '');
};

const quickLogBusyIds = new Set();

async function executeQuickLogRecurringItem(item) {
  const idKey = String(item.id);
  if (quickLogBusyIds.has(idKey)) return;
  quickLogBusyIds.add(idKey);
  const btn = document.querySelector(`[data-quick-log-id="${idKey}"]`);
  if (btn) btn.disabled = true;

  const amount = Number((parseFloat(item.default_amount) || 0).toFixed(2));
  const account_name = item.default_account || 'Cash';
  const category = item.category || 'Housing';
  const date = getLocalDateString();
  const payload = {
    type: 'expense',
    amount,
    category,
    account_name,
    date,
    note: item.title || undefined,
    image_url: null,
    image_size_kb: 0,
  };

  try {
    triggerHaptic(15);
    if (!navigator.onLine) {
      const draftRecord = saveOfflineRecord(payload);
      attachRecordToRecurringItem(item.id, draftRecord);
      renderRecurringItems();
      if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
      return;
    }

    await LedgerStore.records.create(payload);
    const optimisticRecord = {
      id: `temp-${Date.now()}`,
      type: 'expense',
      amount,
      category,
      account_name,
      date,
      note: item.title || '',
      image_url: null,
      image_size_kb: 0,
    };
    state.records = [optimisticRecord, ...(state.records || [])];
    attachRecordToRecurringItem(item.id, optimisticRecord);

    renderRecurringItems();
    if (typeof renderTable === 'function') renderTable();
    if (typeof calculateLocalSummaryMetrics === 'function') {
      calculateLocalSummaryMetrics();
    }
    if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
    if (typeof renderStreakAndBadges === 'function') renderStreakAndBadges();

    showToast(
      state.lang === 'zh'
        ? `已快捷记账 ${state.currency || 'RM'} ${formatNumber(amount)}`
        : `Quick logged ${state.currency || 'RM'} ${formatNumber(amount)}`,
    );

    await Promise.all([loadRecords(), loadSummary()]);
    if (typeof reconcileRecurringRecordId === 'function') {
      reconcileRecurringRecordId(item.id, optimisticRecord);
    }
  } catch (err) {
    if (
      !navigator.onLine ||
      err?.name === 'TypeError' ||
      err?.message?.includes('fetch') ||
      err?.message?.includes('NetworkError')
    ) {
      const draftRecord = saveOfflineRecord(payload);
      attachRecordToRecurringItem(item.id, draftRecord);
      renderRecurringItems();
      if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
    } else {
      showToast(err?.message || 'Quick log failed', true);
    }
  } finally {
    quickLogBusyIds.delete(idKey);
    const nextBtn = document.querySelector(`[data-quick-log-id="${idKey}"]`);
    if (nextBtn) nextBtn.disabled = false;
  }
}

window.quickLogRecurringItem = function (itemId) {
  const item = (state.recurringItems || []).find(
    (i) => String(i.id) === String(itemId),
  );
  if (!item || !(Number(item.default_amount) > 0)) return;
  if (quickLogBusyIds.has(String(item.id))) return;

  const currentMonth = getCurrentMonthKey();
  const alreadyLoggedThisMonth = getRecurringItemMonthTotal(item, currentMonth) > 0;
  if (alreadyLoggedThisMonth && typeof showConfirmModal === 'function') {
    showConfirmModal({
      title: t('recurring_quick_log_confirm_title'),
      subtitle: `${item.title} · ${state.currency || 'RM'} ${formatNumber(item.default_amount)}`,
      desc: t('recurring_quick_log_confirm_desc'),
      confirmText: state.lang === 'zh' ? '继续记账' : 'Log Again',
      onConfirm: () => {
        executeQuickLogRecurringItem(item);
      },
    });
    return;
  }

  executeQuickLogRecurringItem(item);
};

window.openRecurringModal = openRecurringModal;
window.closeRecurringModal = closeRecurringModal;
window.deleteRecurringItem = deleteRecurringItem;
window.openRecurringLogModal = openRecurringLogModal;
window.attachRecordToRecurringItem = attachRecordToRecurringItem;
window.unlinkRecordFromRecurringItems = unlinkRecordFromRecurringItems;
window.syncUpdatedRecordToRecurringItems = syncUpdatedRecordToRecurringItems;
window.editRecurringEntry = editRecurringEntry;
window.deleteRecurringEntry = deleteRecurringEntry;
