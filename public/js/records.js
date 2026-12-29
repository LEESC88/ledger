/* MonetaX Engine - Transactions CRUD, Pickers, Receipt Compression & Lightbox */

/**
 * Open & Close Create / Edit Transaction Modal
 */
function openCreateModal() {
  triggerHaptic(10);
  state.editingRecordId = null;
  state.activeRecurringLogId = null;
  closeProfileDropdown();

  const typeSwitch = elements.createEntryModal?.querySelector(
    '.create-type-switch',
  );
  typeSwitch?.classList.remove('hidden');

  // Reset Modal Header and Button
  if (elements.createModalTitle) {
    elements.createModalTitle.textContent = t('create_modal_title');
  }
  if (elements.createModalSubtitle) {
    elements.createModalSubtitle.textContent = t('create_modal_sub');
  }
  if (elements.submitBtnText) {
    elements.submitBtnText.textContent = t('commit_btn');
  }

  // Clear Form Fields
  if (elements.inputAmount) {
    elements.inputAmount.value = '';
    elements.inputAmount.removeAttribute('aria-invalid');
    elements.inputAmount.removeAttribute('aria-describedby');
  }
  const amountErrEl = document.getElementById('amountValidationError');
  if (amountErrEl) {
    amountErrEl.textContent = '';
    amountErrEl.classList.add('hidden');
  }
  if (elements.inputNote) elements.inputNote.value = '';
  const mainCustomCatInput = document.getElementById('mainCustomCategoryInput');
  if (mainCustomCatInput) mainCustomCatInput.value = '';
  if (elements.inputDate) {
    elements.inputDate.value = getLocalDateString();
  }

  // Reset Advanced Toggles & Drawers
  if (elements.toggleSplitBillBtn)
    elements.toggleSplitBillBtn.classList.remove('active');
  elements.splitBillDrawer?.classList.add('hidden');
  elements.splitCalcFormula?.classList.add('hidden');
  elements.splitOverSumWarn?.classList.add('hidden');
  if (elements.splitMyShareInput) elements.splitMyShareInput.value = '';
  if (elements.splitFriendsList) elements.splitFriendsList.innerHTML = '';
  if (typeof clearPendingReceipt === 'function') {
    clearPendingReceipt();
  }
  if (typeof setEntryMoreOptionsExpanded === 'function') {
    setEntryMoreOptionsExpanded(false);
  }

  renderCategoryGrid(state.currentType);
  renderAccountPicker();
  if (typeof setEntryDestination === 'function') {
    setEntryDestination('daily');
  }
  elements.entryDestinationWrap?.classList.toggle(
    'hidden',
    state.currentType !== 'expense',
  );
  elements.createEntryModal?.classList.remove('hidden');
  pushModalHistoryState();
  setTimeout(() => {
    elements.inputAmount?.focus();
  }, 60);
}

function openEditRecordModal(id) {
  triggerHaptic(10);
  const record = state.records.find((r) => String(r.id) === String(id));
  if (!record) return;

  state.activeRecurringLogId = null;
  elements.createEntryModal
    ?.querySelector('.create-type-switch')
    ?.classList.remove('hidden');

  state.editingRecordId = record.id;
  closeProfileDropdown();

  // 1. Update Title and Button for Editing
  if (elements.createModalTitle) {
    elements.createModalTitle.textContent = t('edit_modal_title');
  }
  if (elements.createModalSubtitle) {
    elements.createModalSubtitle.textContent = t('edit_modal_sub');
  }
  if (elements.submitBtnText) {
    elements.submitBtnText.textContent = t('save_changes_btn');
  }

  // 2. Pre-fill Transaction Type
  setEntryType(record.type || 'expense');

  // 3. Pre-fill Amount
  if (elements.inputAmount) {
    elements.inputAmount.value = record.amount;
  }

  // 4. Pre-fill Category & Re-render Grid (supports "Other Expense - sub" / "Other Income - sub")
  const catParts =
    typeof window.LedgerDomain?.parseCategoryParts === 'function'
      ? window.LedgerDomain.parseCategoryParts(record.category)
      : { base: record.category || '', sub: '' };
  if (elements.selectCategory) {
    elements.selectCategory.value = catParts.base;
  }
  renderCategoryGrid(record.type || 'expense');
  if (elements.categoryGridContainer) {
    elements.categoryGridContainer
      .querySelectorAll('.cat-grid-btn')
      .forEach((b) => {
        b.classList.toggle(
          'active',
          b.getAttribute('data-cat-val') === catParts.base,
        );
      });
  }
  if (typeof syncCustomSubCategoryUI === 'function') {
    syncCustomSubCategoryUI('main', catParts.base, catParts.sub);
  }

  // 5. Pre-fill Payment Account
  state.selectedAccount = record.account_name || 'Cash';
  if (elements.selectedAccountInput) {
    elements.selectedAccountInput.value = state.selectedAccount;
  }
  renderAccountPicker();

  // 6. Pre-fill Date & Note
  if (elements.inputDate) {
    elements.inputDate.value = record.date;
  }
  if (elements.inputNote) {
    elements.inputNote.value = formatRecordCleanNote(record.note || '');
  }

  // 7. Hide Split Drawer & Destination Selector during basic edit for clarity
  if (elements.toggleSplitBillBtn)
    elements.toggleSplitBillBtn.classList.remove('active');
  elements.splitBillDrawer?.classList.add('hidden');
  elements.entryDestinationWrap?.classList.add('hidden');
  state.entryDestination = 'daily';

  // 7b. Pre-fill Receipt Photo Preview if attached (skip archived placeholders)
  if (typeof clearPendingReceipt === 'function') {
    clearPendingReceipt();
  }
  if (typeof setEntryMoreOptionsExpanded === 'function') {
    setEntryMoreOptionsExpanded(false);
  }
  if (
    record.image_url &&
    record.image_url !== 'archived' &&
    !record.image_archived
  ) {
    const existingUrls = parseReceiptImageUrls(record.image_url);
    if (existingUrls.length > 0) {
      const perKb =
        existingUrls.length > 0 && record.image_size_kb
          ? Math.round(record.image_size_kb / existingUrls.length)
          : 0;
      state.pendingReceiptItems = existingUrls.map((url) => ({
        url,
        sizeKb: perKb,
      }));
      syncPendingReceiptFromItems();
      renderPendingReceiptStrip();
      if (typeof setEntryMoreOptionsExpanded === 'function') {
        setEntryMoreOptionsExpanded(true);
      }
    }
  } else if (typeof setEntryMoreOptionsExpanded === 'function') {
    setEntryMoreOptionsExpanded(false);
  }

  // 8. Open Sheet + show Duplicate-for-Today helper button
  const dupBtn = document.getElementById('duplicateTodayBtn');
  const dupText = document.getElementById('duplicateTodayBtnText');
  if (dupBtn) {
    dupBtn.classList.remove('hidden');
    if (dupText) {
      dupText.textContent = state.lang === 'zh' ? '再记一笔' : 'Repeat Today';
    }
  }
  elements.createEntryModal?.classList.remove('hidden');
  pushModalHistoryState();
  setTimeout(() => {
    elements.inputAmount?.focus();
    elements.inputAmount?.select();
  }, 60);
}
window.openEditRecordModal = openEditRecordModal;

function closeCreateModal(fromPopState = false) {
  elements.createEntryModal?.classList.add('hidden');
  document.getElementById('duplicateTodayBtn')?.classList.add('hidden');
  state.editingRecordId = null;
  state.activeRecurringLogId = null;
  elements.createEntryModal
    ?.querySelector('.create-type-switch')
    ?.classList.remove('hidden');
  elements.categoryGridContainer
    ?.querySelectorAll('.cat-grid-btn.is-locked-disabled')
    .forEach((btn) => btn.classList.remove('is-locked-disabled'));

  if (typeof clearPendingReceipt === 'function') {
    clearPendingReceipt();
  }
  if (typeof setEntryMoreOptionsExpanded === 'function') {
    setEntryMoreOptionsExpanded(false);
  }
  if (elements.createSheetDialog) {
    elements.createSheetDialog.style.transform = '';
  }
  popModalHistoryIfCleared(fromPopState === true);
}

/**
 * Native Bottom Sheet Pull-Down Drag Gesture & Dismissal
 */
function initBottomSheetGestures() {
  const dialog = elements.createSheetDialog;
  const overlay = elements.createEntryModal;
  if (!dialog || !overlay) return;

  let startY = 0;
  let currentDeltaY = 0;
  let isDragging = false;

  const onTouchStart = (e) => {
    const formEl = dialog.querySelector('.create-sheet-form');
    if (dialog.scrollTop > 0 || (formEl && formEl.scrollTop > 0)) return;
    startY = e.touches[0].clientY;
    currentDeltaY = 0;
    isDragging = true;
    dialog.style.transition = 'none';
  };

  const onTouchMove = (e) => {
    if (!isDragging) return;
    const currentY = e.touches[0].clientY;
    const deltaY = currentY - startY;

    if (deltaY > 0) {
      currentDeltaY = deltaY;
      dialog.style.transform = `translateY(${deltaY}px)`;
      if (e.cancelable) e.preventDefault();
    } else {
      currentDeltaY = 0;
      dialog.style.transform = '';
    }
  };

  const onTouchEnd = () => {
    if (!isDragging) return;
    isDragging = false;
    dialog.style.transition = 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)';

    if (currentDeltaY > 80) {
      triggerHaptic(10);
      dialog.style.transform = 'translateY(100%)';
      setTimeout(() => {
        closeCreateModal();
        dialog.style.transform = '';
        dialog.style.transition = '';
      }, 200);
    } else {
      dialog.style.transform = '';
      setTimeout(() => {
        dialog.style.transition = '';
      }, 200);
    }
  };

  const dragHandle = elements.createSheetDragHandle;
  if (dragHandle) {
    dragHandle.addEventListener('touchstart', onTouchStart, { passive: true });
    dragHandle.addEventListener('touchmove', onTouchMove, { passive: false });
    dragHandle.addEventListener('touchend', onTouchEnd);
  }

  const header = dialog.querySelector('.create-sheet-header');
  if (header) {
    header.addEventListener('touchstart', onTouchStart, { passive: true });
    header.addEventListener('touchmove', onTouchMove, { passive: false });
    header.addEventListener('touchend', onTouchEnd);
  }
}

/**
 * Render Visual Category Grid inside Create Modal
 */
function renderCategoryGrid(type) {
  const baseList = CATEGORIES[type] || [];
  if (!elements.selectCategory) return;

  // Pin Top-4 most frequently used expense categories to the front (F10)
  let list = baseList;
  if (type === 'expense' && Array.isArray(state.records) && state.records.length > 0) {
    const freqMap = new Map();
    state.records.forEach((r) => {
      if (r && r.type !== 'income' && r.category) {
        const baseCat =
          typeof window.LedgerDomain?.getBaseCategory === 'function'
            ? window.LedgerDomain.getBaseCategory(r.category)
            : r.category;
        freqMap.set(baseCat, (freqMap.get(baseCat) || 0) + 1);
      }
    });
    const top4 = baseList
      .filter((cat) => (freqMap.get(cat) || 0) > 0)
      .sort((a, b) => (freqMap.get(b) || 0) - (freqMap.get(a) || 0))
      .slice(0, 4);
    if (top4.length > 0) {
      const topSet = new Set(top4);
      list = [...top4, ...baseList.filter((cat) => !topSet.has(cat))];
    }
  }

  const currentVal = elements.selectCategory.value;
  elements.selectCategory.innerHTML = list
    .map((cat) => `<option value="${cat}">${cat}</option>`)
    .join('');

  const selectedCat = list.includes(currentVal) ? currentVal : list[0];
  elements.selectCategory.value = selectedCat;

  if (!elements.categoryGridContainer) return;

  elements.categoryGridContainer.innerHTML = list
    .map((cat) => {
      const isSelected = cat === selectedCat;
      const icon = getCategoryIcon(cat);
      const label = getCategoryDisplayLabel(cat);
      return `
        <button type="button" class="cat-grid-btn ${isSelected ? 'active' : ''}" data-cat-val="${escapeHtml(cat)}">
          <span class="cat-grid-icon">${icon}</span>
          <span class="cat-grid-label">${escapeHtml(label)}</span>
        </button>
      `;
    })
    .join('');

  elements.categoryGridContainer
    .querySelectorAll('.cat-grid-btn')
    .forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.getAttribute('data-cat-val');
        if (chosen && elements.selectCategory) {
          elements.selectCategory.value = chosen;
        }
        elements.categoryGridContainer
          .querySelectorAll('.cat-grid-btn')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (typeof syncCustomSubCategoryUI === 'function') {
          syncCustomSubCategoryUI('main', chosen);
        }
      });
    });

  if (typeof syncCustomSubCategoryUI === 'function') {
    syncCustomSubCategoryUI('main', selectedCat);
  }
}

/**
 * Render Visual Account / Payment Method Chips inside Create Modal
 */
function renderAccountPicker() {
  if (!elements.accountSelectorGrid) return;
  const currentAcc = state.selectedAccount || 'Cash';
  elements.accountSelectorGrid.innerHTML = DEFAULT_ACCOUNTS.map((acc) => {
    const isSelected = acc.name === currentAcc;
    const label = getAccountDisplayLabel(acc.name);
    return `
      <button type="button" class="account-chip-btn ${isSelected ? 'active' : ''}" data-account="${escapeHtml(acc.name)}">
        <span class="account-chip-icon">${acc.icon}</span>
        <span class="account-chip-name">${escapeHtml(label)}</span>
      </button>
    `;
  }).join('');

  elements.accountSelectorGrid
    .querySelectorAll('.account-chip-btn')
    .forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.getAttribute('data-account');
        if (chosen) {
          state.selectedAccount = chosen;
          if (elements.selectedAccountInput) {
            elements.selectedAccountInput.value = chosen;
          }
        }
        elements.accountSelectorGrid
          .querySelectorAll('.account-chip-btn')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
}

/**
 * Switch Active Entry Type (Expense vs Income)
 */
function setEntryType(type) {
  state.currentType = type;
  const mainCustomCatInput = document.getElementById('mainCustomCategoryInput');
  if (mainCustomCatInput) mainCustomCatInput.value = '';
  if (type === 'expense') {
    elements.btnTypeExpense?.classList.add('active');
    elements.btnTypeIncome?.classList.remove('active');
  } else {
    elements.btnTypeIncome?.classList.add('active');
    elements.btnTypeExpense?.classList.remove('active');
  }
  const showDestSwitch = type === 'expense' && !state.editingRecordId;
  elements.entryDestinationWrap?.classList.toggle('hidden', !showDestSwitch);
  if (!showDestSwitch && typeof setEntryDestination === 'function') {
    setEntryDestination('daily');
  }
  const canShowSplit =
    type === 'expense' &&
    !state.editingRecordId &&
    state.entryDestination !== 'fund';
  elements.toggleSplitBillBtn?.classList.toggle('hidden', !canShowSplit);
  if (!canShowSplit) {
    elements.toggleSplitBillBtn?.classList.remove('active');
    elements.splitBillDrawer?.classList.add('hidden');
  }
  renderCategoryGrid(type);
}

function renderEntryFundCardsPicker() {
  const container = elements.entryFundCardsGrid;
  if (!container) return;

  const isZh = state.lang === 'zh';
  const sym = state.currency || 'RM';
  const activeFunds = (state.projects || []).filter(
    (p) => p.status === 'active',
  );

  if (activeFunds.length === 0) {
    state.selectedEntryFundId = null;
    container.innerHTML = `
      <div class="entry-fund-empty-hint" style="grid-column: 1 / -1;">
        <span>${isZh ? '暂无进行中的专款卡片' : 'No active dedicated funds'}</span>
        <button type="button" class="btn-modal-secondary" onclick="closeCreateModal(); switchAppPage('projects'); openNewProjectModal();">
          ${t('btn_new_project')}
        </button>
      </div>
    `;
    return;
  }

  if (
    !state.selectedEntryFundId ||
    !activeFunds.some((f) => String(f.id) === String(state.selectedEntryFundId))
  ) {
    state.selectedEntryFundId = String(activeFunds[0].id);
  }

  container.innerHTML = activeFunds
    .map((fund) => {
      const isSelected = String(fund.id) === String(state.selectedEntryFundId);
      const target = parseFloat(fund.target_amount) || 0;
      const spent = getProjectSpentAmount(fund);
      const outcome = formatProjectOutcomeSummary(target, spent, false);
      const tf = formatProjectTimeframeBadge(fund);
      return `
        <button
          type="button"
          class="entry-fund-card-btn ${isSelected ? 'active' : ''}"
          data-entry-fund-id="${fund.id}"
        >
          <span class="entry-fund-card-name"><span class="inline-svg-icon">${SVG_ICONS.target}</span><span>${escapeHtml(fund.title)}</span></span>
          <span class="entry-fund-card-meta ${outcome.isOverBudget ? 'is-over-budget' : ''}">
            ${outcome.label} ${sym} ${outcome.absAmount} · ${tf.text}
          </span>
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('.entry-fund-card-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chosenId = btn.getAttribute('data-entry-fund-id');
      if (chosenId) {
        state.selectedEntryFundId = chosenId;
      }
      container
        .querySelectorAll('.entry-fund-card-btn')
        .forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
}

function setEntryDestination(dest) {
  const targetDest = dest === 'fund' ? 'fund' : 'daily';
  state.entryDestination = targetDest;
  const isFund = targetDest === 'fund';

  elements.btnDestDaily?.classList.toggle('active', !isFund);
  elements.btnDestFund?.classList.toggle('active', isFund);
  elements.entryFundTargetPicker?.classList.toggle('hidden', !isFund);

  if (isFund) {
    elements.toggleSplitBillBtn?.classList.remove('active');
    elements.toggleSplitBillBtn?.classList.add('hidden');
    elements.splitBillDrawer?.classList.add('hidden');
    renderEntryFundCardsPicker();
  } else {
    elements.toggleSplitBillBtn?.classList.remove('hidden');
  }
}

/**
 * Open Receipt Lightbox by Record ID
 */
function openReceiptLightboxByRecordId(recordId) {
  const record = state.records.find((r) => String(r.id) === String(recordId));
  if (!record) return;
  if (record.image_archived || record.image_url === 'archived') {
    showToast(t('receipt_archived_toast'));
    return;
  }
  if (!record.image_url) return;

  const sym = state.currency || 'RM';
  const catLabel = getCategoryDisplayLabel(record.category);
  const titleText = `${catLabel} · ${sym} ${formatNumber(record.amount)}`;
  const cleanNote = formatRecordCleanNote(record.note);
  const subText = `${record.date}${cleanNote && cleanNote !== '—' ? ' · ' + cleanNote : ''}`;
  if (typeof openReceiptLightbox === 'function') {
    openReceiptLightbox(record.image_url, titleText, subText);
  }
}
window.openReceiptLightboxByRecordId = openReceiptLightboxByRecordId;

/**
 * Render a single ledger record table row (HTML string)
 */
function renderRecordRowHtml(record, sym, showFlatDate = false) {
  const isIncome = record.type === 'income';
  const sign = isIncome ? `+ ${sym} ` : `− ${sym} `;
  const amountClass = isIncome ? 'amount-income' : 'amount-expense';
  const isDraft = record.isDraft || String(record.id).startsWith('draft-');
  const draftBadge = isDraft
    ? `<span class="tag-draft" title="Pending sync"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polyline></svg></span>`
    : '';
  const catIcon = getCategoryIcon(record.category);
  const catLabel = getCategoryDisplayLabel(record.category);
  const accMeta = getAccountMeta(record.account_name);
  const accLabel = getAccountDisplayLabel(record.account_name);

  let receiptBadgeHtml = '';
  if (record.image_archived || record.image_url === 'archived') {
    receiptBadgeHtml = `<button type="button" class="badge-receipt-archived" onclick="event.stopPropagation(); openReceiptLightboxByRecordId('${record.id}')" title="${escapeHtml(t('receipt_archived_toast'))}" aria-label="${escapeHtml(t('receipt_archived_toast'))}">${SVG_ICONS.archive}<span>${escapeHtml(t('receipt_archived_tag'))}</span></button>`;
  } else if (record.image_url) {
    const imgCount = parseReceiptImageUrls(record.image_url).length;
    const countHtml =
      imgCount > 1
        ? `<span class="receipt-count-badge">×${imgCount}</span>`
        : '';
    receiptBadgeHtml = `<button type="button" class="badge-receipt-photo" onclick="event.stopPropagation(); openReceiptLightboxByRecordId('${record.id}')" title="${escapeHtml(t('view_receipt'))}" aria-label="${escapeHtml(t('view_receipt'))}">${SVG_ICONS.receipt}${countHtml}</button>`;
  }

  const editTooltip =
    state.lang === 'zh' ? '点击编辑账单' : 'Click to edit transaction';

  return `
    <tr data-id="${record.id}" tabindex="0" class="record-row ${isDraft ? 'row-draft' : ''} ${showFlatDate ? 'flat-sort-row' : ''}" onclick="openEditRecordModal('${record.id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openEditRecordModal('${record.id}');}" title="${editTooltip}">
      <td class="col-date">${escapeHtml(record.date)}${draftBadge}</td>
      <td class="col-category">
        <span class="category-tag">
          <span>${catIcon}</span>
          ${escapeHtml(catLabel)}
        </span>
      </td>
      <td class="col-account">
        <span class="account-pill-badge" title="${escapeHtml(accLabel)}">
          <span class="account-pill-icon">${accMeta.icon}</span>
          <span>${escapeHtml(accLabel)}</span>
        </span>
      </td>
      <td class="col-note" title="${escapeHtml(record.note || '')}">
        ${renderRecordSourceBadgeHtml(record)}${escapeHtml(formatRecordCleanNote(record.note))}${receiptBadgeHtml}
      </td>
      <td class="col-amount text-right ${amountClass}">
        ${sign}${formatNumber(record.amount)}
      </td>
      <td class="col-actions text-center" onclick="event.stopPropagation()">
        <button type="button" class="btn-del" onclick="event.stopPropagation(); handleDelete('${record.id}')" title="Delete" aria-label="Delete">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
      </td>
    </tr>
  `;
}

/**
 * Format a Date object into local 'YYYY-MM-DD' string without UTC timezone offset.
 *
 * @param {Date} [d=new Date()] - The Date instance to format
 * @returns {string} Formatted local date string 'YYYY-MM-DD'
 */
function getLocalDateString(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Format a YYYY-MM-DD date string into a localized human-readable date
 * e.g., "10月26日 周日" or "Sun, Oct 26"
 */
function formatDisplayDate(dateStr) {
  if (!dateStr) return '';
  try {
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10);
      const day = parseInt(parts[2], 10);
      const d = new Date(year, month - 1, day);
      if (state.lang === 'zh') {
        const weekdays = [
          '周日',
          '周一',
          '周二',
          '周三',
          '周四',
          '周五',
          '周六',
        ];
        return `${month}月${day}日 ${weekdays[d.getDay()]}`;
      } else {
        const months = [
          'Jan',
          'Feb',
          'Mar',
          'Apr',
          'May',
          'Jun',
          'Jul',
          'Aug',
          'Sep',
          'Oct',
          'Nov',
          'Dec',
        ];
        const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        return `${weekdays[d.getDay()]}, ${months[month - 1]} ${day}`;
      }
    }
  } catch (e) {}
  return dateStr;
}

/**
 * Transform an array of transaction records into an array of date-grouped
 * objects sorted by date in descending order (newest date first).
 *
 * @param {Array<Object>} records - Array of transaction record objects
 * @returns {Array<Object>} Array of date-grouped objects
 */
function groupRecordsByDate(records) {
  if (!records || records.length === 0) return [];

  const now = new Date();
  const today = getLocalDateString(now);
  const yesterdayDate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  );
  const yesterday = getLocalDateString(yesterdayDate);

  const groupsMap = new Map();
  for (const record of records) {
    if (!record.date) continue;
    const normDate = normalizeRecordDateYMD(record.date) || record.date;
    if (!groupsMap.has(normDate)) {
      let relative = '';
      if (normDate === today) {
        relative = state.lang === 'zh' ? '今天' : 'Today';
      } else if (normDate === yesterday) {
        relative = state.lang === 'zh' ? '昨天' : 'Yesterday';
      }
      groupsMap.set(normDate, {
        date: normDate,
        relativeLabel: relative,
        totalExpense: 0,
        totalIncome: 0,
        records: [],
      });
    }

    const group = groupsMap.get(normDate);
    if (record.type === 'expense') {
      group.totalExpense += Number(record.amount || 0);
    } else if (record.type === 'income') {
      group.totalIncome += Number(record.amount || 0);
    }
    group.records.push(record);
  }
  const sortedGroups = Array.from(groupsMap.values()).sort((a, b) =>
    b.date.localeCompare(a.date),
  );
  return sortedGroups;
}

/**
 * Populate #categoryFilterSelect dynamically based on categories that actually exist
 * in the current month + type scope (no empty/unused categories).
 */
function updateDynamicCategoryFilterOptions(scopedRecords) {
  const select = elements.categoryFilterSelect;
  if (!select) return;

  const totalsByCategory = new Map();
  for (const r of scopedRecords) {
    const baseCat =
      typeof window.LedgerDomain?.getBaseCategory === 'function'
        ? window.LedgerDomain.getBaseCategory(r.category) || 'Other'
        : r.category || 'Other';
    totalsByCategory.set(
      baseCat,
      (totalsByCategory.get(baseCat) || 0) + Number(r.amount || 0),
    );
  }

  const sortedCategories = Array.from(totalsByCategory.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cat]) => cat);

  if (
    state.selectedCategoryFilter !== 'all' &&
    !totalsByCategory.has(state.selectedCategoryFilter)
  ) {
    state.selectedCategoryFilter = 'all';
  }

  const allLabel = t('filter_all_categories');
  const optionsHtml = [
    `<option value="all">${escapeHtml(allLabel)}</option>`,
    ...sortedCategories.map(
      (cat) =>
        `<option value="${escapeHtml(cat)}">${escapeHtml(getCategoryDisplayLabel(cat))}</option>`,
    ),
  ].join('');

  select.innerHTML = optionsHtml;
  select.value = state.selectedCategoryFilter || 'all';
}

/**
 * Cycle transaction sort mode: date_desc -> amount_desc -> amount_asc -> date_desc
 */
function cycleRecordSortMode() {
  triggerHaptic(8);
  const order = ['date_desc', 'amount_desc', 'amount_asc'];
  const idx = order.indexOf(state.recordSortMode || 'date_desc');
  state.recordSortMode = order[(idx + 1) % order.length];
  updateRecordSortButtonUI();
  renderTable();
}

function updateRecordSortButtonUI() {
  const btn = elements.recordSortBtn;
  if (!btn) return;
  const mode = state.recordSortMode || 'date_desc';
  btn.setAttribute('data-sort-mode', mode);
  btn.classList.toggle('active', mode !== 'date_desc');

  const labelEl = btn.querySelector('.sort-btn-label');
  const iconEl = btn.querySelector('.sort-btn-icon');

  if (mode === 'amount_desc') {
    btn.title = t('sort_amount_desc');
    if (iconEl) {
      iconEl.innerHTML =
        '<line x1="4" y1="6" x2="15" y2="6"></line><line x1="4" y1="12" x2="12" y2="12"></line><line x1="4" y1="18" x2="9" y2="18"></line><polyline points="15 15 18 18 21 15"></polyline><line x1="18" y1="6" x2="18" y2="18"></line>';
    }
    if (labelEl) {
      labelEl.textContent = t('sort_short_desc');
      labelEl.classList.remove('hidden');
    }
  } else if (mode === 'amount_asc') {
    btn.title = t('sort_amount_asc');
    if (iconEl) {
      iconEl.innerHTML =
        '<line x1="4" y1="6" x2="9" y2="6"></line><line x1="4" y1="12" x2="12" y2="12"></line><line x1="4" y1="18" x2="15" y2="18"></line><polyline points="15 9 18 6 21 9"></polyline><line x1="18" y1="6" x2="18" y2="18"></line>';
    }
    if (labelEl) {
      labelEl.textContent = t('sort_short_asc');
      labelEl.classList.remove('hidden');
    }
  } else {
    btn.title = t('sort_default');
    if (iconEl) {
      iconEl.innerHTML =
        '<line x1="4" y1="6" x2="20" y2="6"></line><line x1="7" y1="12" x2="17" y2="12"></line><line x1="10" y1="18" x2="14" y2="18"></line>';
    }
    if (labelEl) {
      labelEl.textContent = '';
      labelEl.classList.add('hidden');
    }
  }
}

/**
 * Render Audit Ledger Table
 */
function renderTable() {
  if (typeof updateExpenseMomBadge === 'function') {
    updateExpenseMomBadge();
  }
  if (!elements.recordsTbody) return;
  let filtered = state.records;

  if (state.currentMonth !== 'all') {
    filtered = filtered.filter(
      (r) => r.date && r.date.startsWith(state.currentMonth),
    );
  }

  if (state.currentFilter !== 'all') {
    filtered = filtered.filter((r) => r.type === state.currentFilter);
  }

  updateDynamicCategoryFilterOptions(filtered);
  updateRecordSortButtonUI();

  if (state.selectedCategoryFilter && state.selectedCategoryFilter !== 'all') {
    filtered = filtered.filter((r) => {
      const baseCat =
        typeof window.LedgerDomain?.getBaseCategory === 'function'
          ? window.LedgerDomain.getBaseCategory(r.category) || 'Other'
          : r.category || 'Other';
      return baseCat === state.selectedCategoryFilter;
    });
  }

  if (state.selectedAccountFilter && state.selectedAccountFilter !== 'all') {
    filtered = filtered.filter(
      (r) => (r.account_name || 'Cash') === state.selectedAccountFilter,
    );
  }

  if (state.searchQuery) {
    const q = state.searchQuery.toLowerCase().trim();
    filtered = filtered.filter((r) => {
      const catEn = (r.category || '').toLowerCase();
      const catLocal = getCategoryDisplayLabel(r.category).toLowerCase();
      const noteStr = (r.note || '').toLowerCase();
      const accStr = (r.account_name || 'Cash').toLowerCase();
      const accLocal = getAccountDisplayLabel(r.account_name).toLowerCase();
      return (
        catEn.includes(q) ||
        catLocal.includes(q) ||
        noteStr.includes(q) ||
        accStr.includes(q) ||
        accLocal.includes(q)
      );
    });
  }

  if (elements.searchResultCount) {
    if (state.searchQuery) {
      elements.searchResultCount.textContent = `${filtered.length}`;
      elements.searchResultCount.classList.remove('hidden');
      elements.clearSearchBtn?.classList.remove('hidden');
    } else {
      elements.searchResultCount.classList.add('hidden');
      elements.clearSearchBtn?.classList.add('hidden');
    }
  }

  if (filtered.length === 0) {
    elements.recordsTbody.innerHTML = '';
    const isFiltered = Boolean(
      state.searchQuery ||
      (state.selectedAccountFilter && state.selectedAccountFilter !== 'all') ||
      (state.selectedCategoryFilter && state.selectedCategoryFilter !== 'all'),
    );
    const emptyTextEl = elements.emptyState?.querySelector('.empty-text');
    if (emptyTextEl) {
      emptyTextEl.textContent = isFiltered
        ? state.lang === 'zh'
          ? '未找到匹配的账单'
          : 'No matching records found'
        : t('empty_records');
    }
    elements.emptyCreateBtn?.classList.toggle('hidden', isFiltered);

    elements.emptyState?.classList.remove('hidden');
    return;
  }

  elements.emptyState?.classList.add('hidden');
  const sym = state.currency;
  const sortMode = state.recordSortMode || 'date_desc';

  if (sortMode === 'amount_desc' || sortMode === 'amount_asc') {
    const sortedFlat = [...filtered].sort((a, b) => {
      const diff = Number(b.amount || 0) - Number(a.amount || 0);
      if (diff !== 0) return sortMode === 'amount_desc' ? diff : -diff;
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
    elements.recordsTbody.innerHTML = sortedFlat
      .map((record) => renderRecordRowHtml(record, sym, true))
      .join('');
    return;
  }

  const dateGroups = groupRecordsByDate(filtered);
  if (Array.isArray(dateGroups) && dateGroups.length > 0) {
    elements.recordsTbody.innerHTML = dateGroups
      .map((group) => {
        const formattedDate = formatDisplayDate(group.date);
        const relativeTag = group.relativeLabel
          ? `<span class="timeline-relative-tag ${group.relativeLabel === 'Today' || group.relativeLabel === '今天' ? 'tag-today' : group.relativeLabel === 'Yesterday' || group.relativeLabel === '昨天' ? 'tag-yesterday' : ''}">${escapeHtml(group.relativeLabel)}</span>`
          : '';
        const expSum =
          group.totalExpense > 0
            ? `<span class="timeline-sum timeline-sum-expense">−${sym} ${formatNumber(group.totalExpense)}</span>`
            : '';
        const incSum =
          group.totalIncome > 0
            ? `<span class="timeline-sum timeline-sum-income">+${sym} ${formatNumber(group.totalIncome)}</span>`
            : '';

        const headerRow = `
          <tr class="timeline-date-row">
            <td colspan="6" class="timeline-date-cell">
              <div class="timeline-date-inner">
                <div class="timeline-date-left">
                  <span class="timeline-calendar-icon">${SVG_ICONS.calendar}</span>
                  <span class="timeline-date-title">${escapeHtml(formattedDate)}</span>
                  ${relativeTag}
                </div>
                <div class="timeline-date-right">
                  ${expSum}
                  ${incSum}
                </div>
              </div>
            </td>
          </tr>
        `;

        const recordRows = (group.records || [])
          .map((record) => renderRecordRowHtml(record, sym))
          .join('');
        return headerRow + recordRows;
      })
      .join('');
  } else {
    // Fallback: render flat rows if groupRecordsByDate is not yet implemented or returned empty
    elements.recordsTbody.innerHTML = filtered
      .map((record) => renderRecordRowHtml(record, sym))
      .join('');
  }
}

/**
 * Execute Transaction Update in local state, offline queue and Supabase cloud.
 */
async function executeRecordUpdate(editingId, updatedPayload) {
  const record = state.records.find((r) => String(r.id) === String(editingId));
  if (!record)
    throw new Error(
      state.lang === 'zh' ? '未找到对应账单记录' : 'Record not found',
    );
  const previousImageUrl = record.image_url || null;
  const previousNote = record.note || '';
  const previousRecordSnapshot = {
    date: normalizeRecordDateYMD(record.date) || record.date || '',
    amount: Number(record.amount || 0),
    category: record.category,
    account_name: record.account_name || 'Cash',
  };

  const tagRegex = new RegExp(
    '^(\\[(?:🎯|👥|专款:|专款\\s*·\\s*|Fund\\s*·\\s*|AA分摊:|代垫:)[^\\]]+\\])\\s*',
  );
  const tagMatch = previousNote.match(tagRegex);
  if (tagMatch) {
    const rawNewNote = (updatedPayload.note || '').trim();
    const cleanNewNote =
      rawNewNote === '—' || rawNewNote === '-' ? '' : rawNewNote;
    if (!cleanNewNote.startsWith(tagMatch[1])) {
      updatedPayload.note = cleanNewNote
        ? `${tagMatch[1]} ${cleanNewNote}`
        : tagMatch[1];
    }
  }
  if (
    updatedPayload.image_url &&
    hasPendingDataImage(updatedPayload.image_url) &&
    typeof uploadReceiptToCloud === 'function'
  ) {
    updatedPayload.image_url = await uploadReceiptToCloud(
      updatedPayload.image_url,
    );
  }

  if (
    previousImageUrl &&
    previousImageUrl !== updatedPayload.image_url &&
    typeof deleteReceiptFromCloud === 'function'
  ) {
    const prevUrls = parseReceiptImageUrls(previousImageUrl);
    const nextUrlSet = new Set(parseReceiptImageUrls(updatedPayload.image_url));
    const removedUrls = prevUrls.filter((u) => !nextUrlSet.has(u));
    if (removedUrls.length > 0) {
      deleteReceiptFromCloud(removedUrls).catch(() => {});
    }
  }

  record.type = updatedPayload.type;
  record.amount = updatedPayload.amount;
  record.category = updatedPayload.category;
  record.account_name = updatedPayload.account_name;
  record.date = updatedPayload.date;
  record.note = updatedPayload.note || '';
  // Reset archived flag when a new receipt photo is attached; otherwise preserve it
  const nextImageUrl =
    updatedPayload.image_url !== undefined ? updatedPayload.image_url : null;
  const nextImageArchived = nextImageUrl
    ? false
    : Boolean(record.image_archived);
  record.image_url = nextImageUrl;
  record.image_size_kb = updatedPayload.image_size_kb || 0;
  record.image_archived = nextImageArchived;
  updatedPayload.image_archived = nextImageArchived;

  if (typeof window.syncLedgerRecordToProject === 'function') {
    window.syncLedgerRecordToProject(record, 'update');
  }

  try {
    const receiptMapKey = getLocalReceiptMapKey();
    const localReceipts = JSON.parse(
      localStorage.getItem(receiptMapKey) || '{}',
    );
    const normDate =
      normalizeRecordDateYMD(updatedPayload.date) || updatedPayload.date || '';
    const fallbackKey = `${normDate}_${updatedPayload.type}_${Number(updatedPayload.amount)}_${updatedPayload.category}`;
    if (record.image_url) {
      const entry = {
        image_url: record.image_url,
        image_size_kb: record.image_size_kb,
        image_archived: false,
      };
      localReceipts[String(editingId)] = entry;
      localReceipts[fallbackKey] = entry;
    } else if (nextImageArchived) {
      const entry = {
        image_url: null,
        image_size_kb: 0,
        image_archived: true,
      };
      localReceipts[String(editingId)] = entry;
      localReceipts[fallbackKey] = entry;
    } else {
      delete localReceipts[String(editingId)];
      delete localReceipts[fallbackKey];
    }
    localStorage.setItem(receiptMapKey, JSON.stringify(localReceipts));
  } catch (e) {}

  if (String(editingId).startsWith('draft-')) {
    let queue = getOfflineQueue();
    const qIdx = queue.findIndex(
      (item) => String(item.id) === String(editingId),
    );
    if (qIdx !== -1) {
      // Merge edits into nested payload so syncOfflineDrafts() uploads latest values
      queue[qIdx] = {
        ...queue[qIdx],
        payload: {
          ...(queue[qIdx].payload || {}),
          ...updatedPayload,
          note: updatedPayload.note || undefined,
        },
      };
      saveOfflineQueue(queue);
    }
  }

  await LedgerStore.records.update(
    editingId,
    updatedPayload,
    nextImageArchived,
  );

  renderTable();
  calculateLocalSummaryMetrics();
  if (typeof syncUpdatedRecordToRecurringItems === 'function') {
    syncUpdatedRecordToRecurringItems(
      editingId,
      updatedPayload,
      previousRecordSnapshot,
    );
  }
  renderBudgetTracker();
  updateDailySpendingTrend();
  loadAccounts();
  if (typeof checkTwoYearReceiptRetention === 'function') {
    checkTwoYearReceiptRetention();
  }
  return { success: true };
}

/**
 * Handle Form Submission (Post Transaction or Save Edit)
 */
let isSubmittingRecord = false;

function parseAmountInputValue(rawVal) {
  if (typeof window.LedgerDomain?.evaluateAmountExpression === 'function') {
    const res = window.LedgerDomain.evaluateAmountExpression(rawVal);
    return res && res.valid ? res.value : NaN;
  }
  return parseFloat(rawVal);
}
window.parseAmountInputValue = parseAmountInputValue;

function updateAmountCalcPreview(inputEl, previewEl) {
  if (!inputEl || !previewEl) return;
  const raw = String(inputEl.value || '').trim();
  if (
    !raw ||
    typeof window.LedgerDomain?.evaluateAmountExpression !== 'function'
  ) {
    previewEl.classList.add('hidden');
    previewEl.classList.remove('is-invalid');
    previewEl.textContent = '';
    return;
  }
  const res = window.LedgerDomain.evaluateAmountExpression(raw);
  if (!res.isExpression) {
    previewEl.classList.add('hidden');
    previewEl.classList.remove('is-invalid');
    previewEl.textContent = '';
    return;
  }
  previewEl.classList.remove('hidden');
  if (res.valid) {
    previewEl.classList.remove('is-invalid');
    const sym = state.currency || 'RM';
    previewEl.textContent = `= ${sym} ${formatNumber(res.value)}`;
  } else {
    previewEl.classList.add('is-invalid');
    previewEl.textContent = state.lang === 'zh' ? '算式未完成' : 'Incomplete';
  }
}

function initAmountCalcBars() {
  document.querySelectorAll('.amount-calc-bar').forEach((bar) => {
    const targetId = bar.dataset.calcTarget;
    const inputEl = targetId ? document.getElementById(targetId) : null;
    const previewEl = bar.querySelector('.amount-calc-preview');
    if (!inputEl) return;

    inputEl.addEventListener('input', () => {
      updateAmountCalcPreview(inputEl, previewEl);
    });

    bar.querySelectorAll('.amount-calc-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof triggerHaptic === 'function') triggerHaptic(8);
        const op = btn.dataset.calcOp;
        const cur = String(inputEl.value || '').trim();
        if (op === '=') {
          if (
            typeof window.LedgerDomain?.evaluateAmountExpression === 'function'
          ) {
            const res = window.LedgerDomain.evaluateAmountExpression(cur);
            if (res.valid) {
              inputEl.value = res.value.toFixed(2);
              inputEl.dispatchEvent(new Event('input', { bubbles: true }));
              updateAmountCalcPreview(inputEl, previewEl);
            } else if (cur) {
              showToast(
                state.lang === 'zh'
                  ? '请输入完整有效的加减算式'
                  : 'Invalid expression',
                true,
              );
            }
          }
          inputEl.focus();
          return;
        }

        if (!cur) {
          inputEl.focus();
          return;
        }
        if (/[+-]$/.test(cur)) {
          inputEl.value = `${cur.slice(0, -1).trim()} ${op} `;
        } else {
          inputEl.value = `${cur} ${op} `;
        }
        updateAmountCalcPreview(inputEl, previewEl);
        inputEl.focus();
      });
    });
  });
}
window.initAmountCalcBars = initAmountCalcBars;

async function handleRecordSubmit(e) {
  e.preventDefault();
  if (isSubmittingRecord) return;
  const recurringLogId = state.activeRecurringLogId;

  const amount = parseAmountInputValue(elements.inputAmount.value);
  const rawBaseCat = elements.selectCategory.value;
  const customSubVal =
    document.getElementById('mainCustomCategoryInput')?.value || '';
  const category =
    typeof window.LedgerDomain?.formatCategoryKey === 'function'
      ? window.LedgerDomain.formatCategoryKey(rawBaseCat, customSubVal)
      : rawBaseCat;
  const date = elements.inputDate.value;
  const note = elements.inputNote.value.trim() || undefined;

  const amountErrEl = document.getElementById('amountValidationError');
  const clearInlineAmountErr = () => {
    elements.inputAmount?.removeAttribute('aria-invalid');
    elements.inputAmount?.removeAttribute('aria-describedby');
    if (amountErrEl) {
      amountErrEl.textContent = '';
      amountErrEl.classList.add('hidden');
    }
  };

  if (!amount || amount <= 0) {
    const msg =
      state.lang === 'zh'
        ? '请输入大于 0 的金额'
        : 'Please enter an amount greater than 0';
    if (elements.inputAmount) {
      elements.inputAmount.setAttribute('aria-invalid', 'true');
      elements.inputAmount.setAttribute(
        'aria-describedby',
        'amountValidationError',
      );
      elements.inputAmount.focus();
    }
    if (amountErrEl) {
      amountErrEl.textContent = msg;
      amountErrEl.classList.remove('hidden');
    }
    showToast(msg, true);
    return;
  }
  clearInlineAmountErr();

  if (!date) {
    showToast(
      state.lang === 'zh' ? '请选择有效日期' : 'Please select a valid date',
      true,
    );
    return;
  }

  const account_name =
    elements.selectedAccountInput?.value || state.selectedAccount || 'Cash';

  const submitDraftId =
    typeof generateStableDraftId === 'function'
      ? generateStableDraftId()
      : `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const payload = {
    type: state.currentType,
    amount,
    category,
    account_name,
    date,
    ...(note ? { note } : {}),
    image_url: state.pendingReceiptDataUrl || null,
    image_size_kb: state.pendingReceiptSizeKb || 0,
  };

  // Branch: Handle Edit Transaction
  if (state.editingRecordId) {
    isSubmittingRecord = true;
    try {
      elements.submitBtn.disabled = true;
      elements.submitBtn.style.opacity = '0.7';

      await executeRecordUpdate(state.editingRecordId, payload);

      closeCreateModal();
      showToast(t('transaction_updated_toast'));
    } catch (err) {
      showToast(err.message || 'Update failed', true);
    } finally {
      isSubmittingRecord = false;
      elements.submitBtn.disabled = false;
      elements.submitBtn.style.opacity = '1';
    }
    return;
  }

  // Branch: Expense logged directly into a Dedicated Project Fund (Plan 1: kept strictly separate from daily records)
  if (state.currentType === 'expense' && state.entryDestination === 'fund') {
    const isZh = state.lang === 'zh';
    const targetFund = (state.projects || []).find(
      (p) =>
        p.status === 'active' &&
        String(p.id) === String(state.selectedEntryFundId),
    );
    if (!targetFund) {
      showToast(
        isZh
          ? '请先选择或创建一个进行中的专款对象'
          : 'Please select or create an active dedicated fund first',
        true,
      );
      return;
    }

    isSubmittingRecord = true;
    try {
      elements.submitBtn.disabled = true;
      elements.submitBtn.style.opacity = '0.7';
      let nextImageUrl = payload.image_url || null;
      const nextImageSizeKb = payload.image_size_kb || 0;
      if (
        nextImageUrl &&
        hasPendingDataImage(nextImageUrl) &&
        typeof uploadReceiptToCloud === 'function'
      ) {
        nextImageUrl = await uploadReceiptToCloud(nextImageUrl);
      }

      const entries = normalizeProjectEntries(targetFund.entries);
      if (
        entries.length === 0 &&
        (parseFloat(targetFund.spent_amount) || 0) > 0
      ) {
        entries.push({
          id: 'pentry_legacy_' + Date.now(),
          title: isZh ? '历史已用金额' : 'Previous Spent Balance',
          category: 'Other Expense',
          account_name: 'Cash',
          amount: Number((parseFloat(targetFund.spent_amount) || 0).toFixed(2)),
          date: getLocalDateString(),
          created_at: targetFund.created_at || new Date().toISOString(),
        });
      }

      const newFundEntry = {
        id:
          'pentry_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        record_id: '',
        title: (payload.note || '').trim(),
        category: payload.category || 'Other Expense',
        account_name: payload.account_name || 'Cash',
        amount: Number((parseFloat(payload.amount) || 0).toFixed(2)),
        date: payload.date || getLocalDateString(),
        image_url: nextImageUrl,
        image_size_kb: nextImageSizeKb,
        created_at: new Date().toISOString(),
      };
      entries.unshift(newFundEntry);

      targetFund.entries = entries;
      targetFund.spent_amount = getProjectSpentAmount(targetFund);

      saveProjects(state.projects);
      renderSinkingFunds();
      renderBudgetTracker();
      closeCreateModal();
      triggerHaptic(15);
      showToast(
        isZh
          ? `已记入专款【${targetFund.title}】`
          : `Added to "${targetFund.title}"`,
      );
      if (typeof window.syncProjectEntryToLedger === 'function') {
        await window.syncProjectEntryToLedger(
          targetFund,
          newFundEntry,
          'create',
        );
      }
      await syncProjectChangeToCloud(targetFund);
    } catch (err) {
      showToast(err.message || 'Save failed', true);
    } finally {
      isSubmittingRecord = false;
      elements.submitBtn.disabled = false;
      elements.submitBtn.style.opacity = '1';
    }
    return;
  }

  const attachOfflineRecurringIfNeeded = (draftRecord) => {
    if (
      recurringLogId &&
      draftRecord &&
      typeof attachRecordToRecurringItem === 'function'
    ) {
      attachRecordToRecurringItem(recurringLogId, draftRecord);
      state.activeRecurringLogId = null;
      if (typeof renderRecurringItems === 'function') renderRecurringItems();
      if (typeof renderBudgetTracker === 'function') renderBudgetTracker();
    }
  };

  if (!navigator.onLine) {
    isSubmittingRecord = true;
    try {
      if (elements.submitBtn) {
        elements.submitBtn.disabled = true;
        elements.submitBtn.style.opacity = '0.7';
      }
      const draftRecord = saveOfflineRecord({
        ...payload,
        _draftId: submitDraftId,
      });
      attachOfflineRecurringIfNeeded(draftRecord);
    } finally {
      isSubmittingRecord = false;
      if (elements.submitBtn) {
        elements.submitBtn.disabled = false;
        elements.submitBtn.style.opacity = '1';
      }
    }
    return;
  }

  isSubmittingRecord = true;
  try {
    elements.submitBtn.disabled = true;
    elements.submitBtn.style.opacity = '0.7';

    const userId = state.user?.id;
    // Check Split Bill Association
    const isSplitActive =
      elements.toggleSplitBillBtn?.classList.contains('active');

    let finalAmount = payload.amount;
    let finalNote = payload.note || '';

    if (isSplitActive) {
      // Collect friend rows first so we can validate against total paid amount
      const friendRows =
        elements.splitFriendsList?.querySelectorAll('.split-friend-row') || [];
      const friends = [];
      let rawFriendsSum = 0;
      let hasUnnamedAmountRow = false;
      friendRows.forEach((row) => {
        const name = (
          row.querySelector('.friend-name-input')?.value || ''
        ).trim();
        const amt =
          parseFloat(row.querySelector('.friend-amount-input')?.value) || 0;
        if (!name && amt > 0) {
          hasUnnamedAmountRow = true;
          return;
        }
        if (name && amt > 0) {
          rawFriendsSum += amt;
          friends.push({ name, amount: Number(amt.toFixed(2)), paid: false });
        }
      });

      if (hasUnnamedAmountRow) {
        showToast(
          state.lang === 'zh'
            ? '请填写分摊对象的名称'
            : 'Please enter a name for each split amount',
          true,
        );
        return;
      }
      if (friends.length === 0) {
        showToast(
          state.lang === 'zh'
            ? '请至少填写一位有效分摊对象及金额'
            : 'Please add at least one valid split party',
          true,
        );
        return;
      }

      if (rawFriendsSum > payload.amount + 0.001) {
        showToast(t('split_over_sum_warn'), true);
        return;
      }

      const rawMyShare = parseFloat(elements.splitMyShareInput?.value);
      const myShare = Number.isNaN(rawMyShare)
        ? Math.max(0, Number((payload.amount - rawFriendsSum).toFixed(2)))
        : Math.max(0, Number(rawMyShare.toFixed(2)));
      finalAmount = myShare;
      finalNote =
        `[AA分摊: 总付 ${state.currency || 'RM'} ${payload.amount}] ${finalNote}`.trim();

      if (friends.length > 0) {
        const claim = {
          id: 'claim_' + Date.now(),
          title: payload.category + ' ' + (payload.note || '聚餐分摊'),
          total_amount: payload.amount,
          my_share: myShare,
          friends: friends,
          date: payload.date,
          status: 'active',
          created_at: new Date().toISOString(),
        };
        const claims = state.claims || [];
        claims.unshift(claim);
        saveClaims(claims);

        // Sync claim to Supabase Cloud & backend API
        await LedgerStore.claims.upsert(claim, { apiMethod: 'POST' });

        // Pure advance payment (personal share = 0): do not insert a 0-amount expense record
        if (finalAmount <= 0) {
          state.pendingReceiptDataUrl = null;
          state.pendingReceiptSizeKb = 0;
          if (elements.inputAmount) elements.inputAmount.value = '';
          if (elements.inputNote) elements.inputNote.value = '';
          updateMonthFilterDropdown(state.records);
          renderClaims();
          closeCreateModal();
          triggerHaptic(15);
          showToast(
            state.lang === 'zh'
              ? `已生成全额代垫账单 ${state.currency} ${formatNumber(amount)}`
              : `Advance claim recorded (${state.currency} ${formatNumber(amount)})`,
          );
          return;
        }
      }
    }

    payload.amount = finalAmount;
    payload.note = finalNote;

    const originalImageUrl = payload.image_url || null;
    const hasLocalPhotos =
      Boolean(originalImageUrl) &&
      typeof hasPendingDataImage === 'function' &&
      hasPendingDataImage(originalImageUrl);

    // Text-first persistence: strip inline base64 so the transaction lands immediately without blocking on photo uploads
    const cloudSafePayload = {
      ...payload,
      image_url:
        hasLocalPhotos &&
        typeof window.LedgerDomain?.stripInlineDataImages === 'function'
          ? window.LedgerDomain.stripInlineDataImages(originalImageUrl)
          : payload.image_url || null,
    };

    const normDate = normalizeRecordDateYMD(payload.date) || payload.date || '';
    const fallbackKey = `${normDate}_${payload.type}_${Number(payload.amount)}_${payload.category}`;
    const tempId = `temp-${Date.now()}`;

    // Temporary local bridge ONLY while inline base64 photos are still uploading
    if (hasLocalPhotos) {
      try {
        const receiptMapKey = getLocalReceiptMapKey();
        const localReceipts = JSON.parse(
          localStorage.getItem(receiptMapKey) || '{}',
        );
        localReceipts[fallbackKey] = {
          image_url: originalImageUrl,
          image_size_kb: payload.image_size_kb || 0,
        };
        localStorage.setItem(receiptMapKey, JSON.stringify(localReceipts));
      } catch (e) {}
    }

    // 0ms true optimistic insert: update UI immediately without waiting on network
    const optimisticRecord = {
      id: tempId,
      type: payload.type,
      amount: payload.amount,
      category: payload.category,
      account_name: payload.account_name || 'Cash',
      date: normDate,
      note: payload.note,
      image_url: originalImageUrl,
      image_size_kb: payload.image_size_kb || 0,
    };

    state.pendingReceiptDataUrl = null;
    state.pendingReceiptSizeKb = 0;
    state.records = [optimisticRecord, ...(state.records || [])];

    if (recurringLogId && typeof attachRecordToRecurringItem === 'function') {
      attachRecordToRecurringItem(recurringLogId, optimisticRecord);
      state.activeRecurringLogId = null;
    }

    triggerHaptic(15);
    elements.inputAmount.value = '';
    elements.inputNote.value = '';
    closeCreateModal();
    showToast(
      state.lang === 'zh'
        ? `已记账 ${state.currency} ${formatNumber(amount)}`
        : `Recorded ${state.currency} ${formatNumber(amount)}`,
    );

    // Render ONLY the active page synchronously; mark off-screen views dirty for lazy render
    updateMonthFilterDropdown(state.records);
    calculateLocalSummaryMetrics();
    if (state.activePage === 'ledger') {
      renderTable();
      renderStreakAndBadges();
    } else if (state.activePage === 'projects') {
      renderClaims();
      renderSinkingFunds();
      if (typeof renderRecurringItems === 'function') renderRecurringItems();
    } else if (state.activePage === 'settings') {
      updateAccountModalData();
    }
    if (typeof markViewsDirty === 'function') {
      markViewsDirty(['ledger', 'analytics', 'projects', 'settings']);
    }

    // Background cloud persistence + concurrent photo upload (never blocks modal close)
    const submitUserKey = state.user?.id || 'guest';
    const photoPayloadSnapshot = { ...cloudSafePayload };
    (async () => {
      try {
        const createdRow = await LedgerStore.records.create(cloudSafePayload);
        const createdRealId =
          createdRow && typeof createdRow === 'object'
            ? createdRow.id || createdRow.data?.id || null
            : null;

        if (createdRealId) {
          const liveRec = (state.records || []).find(
            (r) => String(r.id) === String(tempId),
          );
          if (liveRec) {
            liveRec.id = createdRealId;
            if (createdRow.created_at) {
              liveRec.created_at = createdRow.created_at;
            }
          }
          optimisticRecord.id = createdRealId;
          try {
            const serverOnly = (state.records || []).filter((r) => !r.isDraft);
            localStorage.setItem(
              `ledger_cached_records_${submitUserKey}`,
              JSON.stringify(serverOnly),
            );
          } catch (e) {}
          if (state.activePage === 'ledger') {
            renderTable();
          }
        }

        if (
          recurringLogId &&
          typeof reconcileRecurringRecordId === 'function'
        ) {
          reconcileRecurringRecordId(recurringLogId, optimisticRecord);
        }

        // Upload photos concurrently in background; clean localReceipts on full success or enqueue retry on partial failure
        if (hasLocalPhotos && typeof uploadReceiptToCloud === 'function') {
          const uploadedSerialized =
            await uploadReceiptToCloud(originalImageUrl);
          const part =
            typeof window.LedgerDomain?.partitionImageUrls === 'function'
              ? window.LedgerDomain.partitionImageUrls(uploadedSerialized)
              : {
                  hasPending: String(uploadedSerialized || '').includes(
                    'data:image/',
                  ),
                };
          const cloudOnly =
            typeof window.LedgerDomain?.stripInlineDataImages === 'function'
              ? window.LedgerDomain.stripInlineDataImages(uploadedSerialized)
              : uploadedSerialized;

          const targetId = createdRealId || optimisticRecord.id || null;
          if (targetId && !String(targetId).startsWith('temp-') && cloudOnly) {
            await LedgerStore.records
              .update(
                targetId,
                {
                  ...photoPayloadSnapshot,
                  image_url: cloudOnly,
                },
                false,
              )
              .catch(() => {});
          }

          const liveRec = (state.records || []).find(
            (r) =>
              String(r.id) === String(targetId) ||
              String(r.id) === String(tempId),
          );
          if (liveRec) {
            liveRec.image_url = uploadedSerialized;
            if (state.activePage === 'ledger') {
              renderTable();
            } else if (typeof markViewsDirty === 'function') {
              markViewsDirty(['ledger']);
            }
          }

          if (
            !part.hasPending &&
            typeof cleanupLocalReceiptCache === 'function'
          ) {
            cleanupLocalReceiptCache(targetId, fallbackKey);
          } else if (
            part.hasPending &&
            targetId &&
            !String(targetId).startsWith('temp-') &&
            typeof enqueuePendingPhotoUpload === 'function'
          ) {
            enqueuePendingPhotoUpload({
              entityType: 'record',
              entityId: targetId,
              imageUrls: uploadedSerialized,
              imageSizeKb: photoPayloadSnapshot.image_size_kb || 0,
              recordPayload: photoPayloadSnapshot,
            });
            showToast(t('receipt_partial_offline_toast'));
          }
        }
      } catch (bgErr) {
        if (
          !navigator.onLine ||
          bgErr?.name === 'TypeError' ||
          bgErr?.message?.includes('fetch') ||
          bgErr?.message?.includes('Failed to fetch') ||
          bgErr?.message?.includes('NetworkError')
        ) {
          // Replace optimistic temp record with persisted offline draft so there are no duplicates
          state.records = (state.records || []).filter(
            (r) => String(r.id) !== String(tempId),
          );
          const draftRecord = saveOfflineRecord({
            ...payload,
            _draftId: submitDraftId,
          });
          if (draftRecord) {
            attachOfflineRecurringIfNeeded(draftRecord);
          } else {
            calculateLocalSummaryMetrics();
            if (state.activePage === 'ledger') renderTable();
          }
        } else {
          state.records = (state.records || []).filter(
            (r) => String(r.id) !== String(tempId),
          );
          calculateLocalSummaryMetrics();
          if (state.activePage === 'ledger') renderTable();
          showToast(bgErr?.message || 'Save failed', true);
        }
      }
    })();
  } catch (err) {
    if (
      !navigator.onLine ||
      err.name === 'TypeError' ||
      err.message?.includes('fetch') ||
      err.message?.includes('Failed to fetch') ||
      err.message?.includes('NetworkError')
    ) {
      const draftRecord = saveOfflineRecord({
        ...payload,
        _draftId: submitDraftId,
      });
      attachOfflineRecurringIfNeeded(draftRecord);
      triggerHaptic(15);
    } else {
      showToast(err.message, true);
    }
  } finally {
    isSubmittingRecord = false;
    elements.submitBtn.disabled = false;
    elements.submitBtn.style.opacity = '1';
  }
}

/**
 * Toggle Collapsible Home Search & Filter Bar + Active Filter Dot
 */
function duplicateEditingRecordForToday() {
  if (!state.editingRecordId) return;
  triggerHaptic(12);
  state.editingRecordId = null;
  document.getElementById('duplicateTodayBtn')?.classList.add('hidden');
  if (elements.inputDate) {
    elements.inputDate.value = getLocalDateString(new Date());
  }
  if (elements.createModalTitle) {
    elements.createModalTitle.textContent = t('create_modal_title');
  }
  if (elements.createModalSubtitle) {
    elements.createModalSubtitle.textContent = t('create_modal_sub');
  }
  const submitSpan = elements.submitBtn?.querySelector('span');
  if (submitSpan) {
    submitSpan.textContent = t('commit_btn');
  }
  if (typeof clearPendingReceipt === 'function') {
    clearPendingReceipt();
  }
  showToast(
    state.lang === 'zh'
      ? '已复用为今日新账单，确认后点保存'
      : 'Copied as new entry for today — tap Save',
  );
}
window.duplicateEditingRecordForToday = duplicateEditingRecordForToday;

function renderQuickSearchChips() {
  const container = document.getElementById('quickSearchChips');
  if (!container) return;
  if (typeof window.LedgerDomain?.extractTopSearchKeywords !== 'function') {
    container.classList.add('hidden');
    return;
  }
  const keywords = window.LedgerDomain.extractTopSearchKeywords(
    state.records || [],
    4,
    60,
    getLocalDateString(new Date()),
  );
  if (keywords.length === 0) {
    container.innerHTML = '';
    container.classList.add('hidden');
    return;
  }
  const activeQ = (elements.searchInput?.value || '').trim();
  container.classList.remove('hidden');
  container.innerHTML = keywords
    .map((kw) => {
      const active = activeQ === kw ? 'is-active' : '';
      return `<button type="button" class="quick-search-chip ${active}" data-kw="${escapeHtml(kw)}">${escapeHtml(kw)}</button>`;
    })
    .join('');
  if (!container.dataset.delegated) {
    container.dataset.delegated = '1';
    container.addEventListener('click', (evt) => {
      const btn = evt.target.closest('.quick-search-chip');
      if (!btn) return;
      applyQuickSearchKeyword(btn.dataset.kw || '');
    });
  }
}

window.applyQuickSearchKeyword = function (kw) {
  if (!elements.searchInput) return;
  const nextVal = elements.searchInput.value.trim() === kw ? '' : kw;
  elements.searchInput.value = nextVal;
  state.searchQuery = nextVal;
  updateLedgerFilterActiveDot();
  renderQuickSearchChips();
  renderTable();
};

function updateExpenseMomBadge() {
  const badge = document.getElementById('expenseMomBadge');
  if (!badge) return;
  if (typeof window.LedgerDomain?.computeMonthOverMonthDelta !== 'function') {
    badge.classList.add('hidden');
    return;
  }
  const monthKey =
    state.currentMonth === 'all' ? 'all' : state.currentMonth || getCurrentMonthKey();
  const res = window.LedgerDomain.computeMonthOverMonthDelta(
    state.records || [],
    monthKey,
  );
  if (!res) {
    badge.classList.add('hidden');
    return;
  }
  const sign = res.deltaPercent > 0 ? '+' : '';
  const prefix = state.lang === 'zh' ? '较上月 ' : 'MoM ';
  badge.textContent = `${prefix}${sign}${res.deltaPercent}%`;
  badge.className = `kpi-mom-badge ${
    res.direction === 'up'
      ? 'is-up'
      : res.direction === 'down'
        ? 'is-down'
        : 'is-flat'
  }`;
}
window.updateExpenseMomBadge = updateExpenseMomBadge;

function toggleLedgerFilterBar(forceOpen = null) {
  const bar = document.getElementById('ledgerSearchBar');
  const btn = document.getElementById('toggleLedgerFilterBtn');
  if (!bar) return;
  const shouldOpen =
    forceOpen !== null
      ? Boolean(forceOpen)
      : bar.classList.contains('is-collapsed');
  bar.classList.toggle('is-collapsed', !shouldOpen);
  if (btn) {
    btn.classList.toggle('is-open', shouldOpen);
    btn.setAttribute('aria-expanded', String(shouldOpen));
  }
  if (shouldOpen) {
    renderQuickSearchChips();
    setTimeout(() => elements.searchInput?.focus(), 60);
  }
}
window.toggleLedgerFilterBar = toggleLedgerFilterBar;

function updateLedgerFilterActiveDot() {
  const dot = document.getElementById('ledgerFilterActiveDot');
  if (!dot) return;
  const hasSearch = Boolean((elements.searchInput?.value || '').trim());
  const hasAcc =
    elements.accountFilterSelect &&
    elements.accountFilterSelect.value !== 'all';
  const hasCat =
    elements.categoryFilterSelect &&
    elements.categoryFilterSelect.value !== 'all';
  dot.classList.toggle('hidden', !(hasSearch || hasAcc || hasCat));
}
window.updateLedgerFilterActiveDot = updateLedgerFilterActiveDot;

function setEntryMoreOptionsExpanded(expanded) {
  const body = document.getElementById('entryMoreOptionsBody');
  const btn = document.getElementById('toggleEntryMoreOptionsBtn');
  if (!body) return;
  const isOpen = Boolean(expanded);
  body.classList.toggle('hidden', !isOpen);
  if (btn) btn.setAttribute('aria-expanded', String(isOpen));
}
window.setEntryMoreOptionsExpanded = setEntryMoreOptionsExpanded;

/**
 * Delete Record Action (Confirm Modal + 4-Second Instant Undo Safety Net)
 */
window.handleDelete = function (id) {
  const isDraft = String(id).startsWith('draft-');
  const recordToDelete = state.records.find((r) => String(r.id) === String(id));
  const descText = recordToDelete
    ? `${recordToDelete.date} · ${getCategoryDisplayLabel(recordToDelete.category)} · ${state.currency || 'RM'} ${formatNumber(recordToDelete.amount)}`
    : '';

  showConfirmModal({
    title: state.lang === 'zh' ? '删除账单明细' : 'Delete Transaction',
    subtitle: descText,
    desc:
      state.lang === 'zh'
        ? '确定要删除这条账单记录吗？删除后将同步更新当月支出统计。'
        : 'Are you sure you want to delete this transaction?',
    confirmText: state.lang === 'zh' ? '确认删除' : 'Delete',
    danger: true,
    onConfirm: async () => {
      triggerHaptic(12);

      if (isDraft) {
        let queue = getOfflineQueue();
        queue = queue.filter((item) => String(item.id) !== String(id));
        saveOfflineQueue(queue);

        state.records = state.records.filter(
          (r) => String(r.id) !== String(id),
        );
        if (
          recordToDelete &&
          typeof window.syncLedgerRecordToProject === 'function'
        ) {
          window.syncLedgerRecordToProject(recordToDelete, 'delete');
        }
        renderTable();
        calculateLocalSummaryMetrics();
        updateAccountModalData();
        loadAccounts();
        renderStreakAndBadges();
        showToast(state.lang === 'zh' ? '已删除离线记录' : 'Draft removed');
        return;
      }

      // Snapshot local state for 4-second instant Undo safety net (coordinated via core.js scheduleUndoableDelete)
      const previousRecords = [...state.records];
      const previousProjectsSnapshot = JSON.stringify(state.projects || []);
      const previousRecurringSnapshot = JSON.stringify(
        state.recurringItems || [],
      );
      const userKey = state.user?.id || 'guest';
      const cacheKey = `ledger_cached_records_${userKey}`;
      const receiptMapKey = getLocalReceiptMapKey();
      const previousReceiptMapRaw = localStorage.getItem(receiptMapKey);

      if (recordToDelete?.image_url) {
        try {
          const localReceipts = JSON.parse(previousReceiptMapRaw || '{}');
          const normDate =
            normalizeRecordDateYMD(recordToDelete.date) ||
            recordToDelete.date ||
            '';
          const fallbackKey = `${normDate}_${recordToDelete.type}_${Number(recordToDelete.amount)}_${recordToDelete.category}`;
          delete localReceipts[String(id)];
          delete localReceipts[fallbackKey];
          localStorage.setItem(receiptMapKey, JSON.stringify(localReceipts));
        } catch (e) {}
      }

      state.records = state.records.filter((r) => String(r.id) !== String(id));
      let affectedFundId = null;
      if (
        recordToDelete &&
        typeof window.syncLedgerRecordToProject === 'function'
      ) {
        const affectedFund = window.syncLedgerRecordToProject(
          recordToDelete,
          'delete',
          { skipCloudSync: true },
        );
        affectedFundId = affectedFund?.id || null;
      }
      try {
        const serverOnly = state.records.filter((r) => !r.isDraft);
        localStorage.setItem(cacheKey, JSON.stringify(serverOnly));
      } catch (e) {}
      updateMonthFilterDropdown(state.records);
      if (typeof unlinkRecordFromRecurringItems === 'function') {
        unlinkRecordFromRecurringItems(id, recordToDelete);
      }
      renderTable();
      calculateLocalSummaryMetrics();
      renderBudgetTracker();
      updateAccountModalData();
      loadAccounts();
      renderStreakAndBadges();

      const commitCloudDelete = async () => {
        if (
          recordToDelete?.image_url &&
          typeof deleteReceiptFromCloud === 'function'
        ) {
          deleteReceiptFromCloud(recordToDelete.image_url).catch(() => {});
        }
        if (affectedFundId) {
          if (typeof saveProjects === 'function') {
            saveProjects(state.projects, true);
          }
          const liveFund = (state.projects || []).find(
            (p) => String(p.id) === String(affectedFundId),
          );
          if (liveFund && typeof syncProjectChangeToCloud === 'function') {
            syncProjectChangeToCloud(liveFund).catch(() => {});
          }
        }
        try {
          await LedgerStore.records.remove(id);
          await Promise.all([
            loadRecords(),
            loadSummary(),
            fetchProjectsFromBackend(),
            fetchClaimsFromBackend(),
          ]);
        } catch (err) {
          state.records = previousRecords;
          renderTable();
          calculateLocalSummaryMetrics();
          showToast(err.message, true);
        }
      };

      const undoDelete = () => {
        state.records = previousRecords;
        try {
          const serverOnly = state.records.filter((r) => !r.isDraft);
          localStorage.setItem(cacheKey, JSON.stringify(serverOnly));
          if (previousReceiptMapRaw !== null) {
            localStorage.setItem(receiptMapKey, previousReceiptMapRaw);
          }
          const restoredProjects = JSON.parse(previousProjectsSnapshot);
          if (
            Array.isArray(restoredProjects) &&
            typeof saveProjects === 'function'
          ) {
            saveProjects(restoredProjects, false);
          }
          const restoredRecurring = JSON.parse(previousRecurringSnapshot);
          if (
            Array.isArray(restoredRecurring) &&
            typeof saveRecurringItems === 'function'
          ) {
            saveRecurringItems(restoredRecurring, false);
          }
        } catch (e) {}

        updateMonthFilterDropdown(state.records);
        renderTable();
        calculateLocalSummaryMetrics();
        renderBudgetTracker();
        if (typeof renderSinkingFunds === 'function') renderSinkingFunds();
        if (typeof renderRecurringItems === 'function') renderRecurringItems();
        updateAccountModalData();
        loadAccounts();
        renderStreakAndBadges();
      };

      if (typeof window.scheduleUndoableDelete === 'function') {
        window.scheduleUndoableDelete({
          message: state.lang === 'zh' ? '已删除账单' : 'Transaction deleted',
          undoMessage:
            state.lang === 'zh'
              ? '已撤销删除，账单已还原'
              : 'Delete undone; record restored',
          onUndo: undoDelete,
          onCommit: commitCloudDelete,
        });
      } else {
        showToast(state.lang === 'zh' ? '已删除账单' : 'Transaction deleted');
        await commitCloudDelete();
      }
    },
  });
};

// ============================================================================
// Module: Receipt & Purchase Photo Compression, Preview & Lightbox (Phase 1)
// ============================================================================

/**
 * Compress a receipt/purchase image client-side using ObjectURL + HTML5 Canvas to WebP (with JPEG fallback).
 */
async function compressReceiptImage(file, maxDimension = 1080, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image'));
    };
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      let dataUrl = canvas.toDataURL('image/webp', quality);
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
      const approxBytes = Math.round((dataUrl.length * 3) / 4);
      const sizeKb = Math.max(1, Math.round(approxBytes / 1024));
      resolve({ dataUrl, sizeKb, width, height });
    };
    img.src = objectUrl;
  });
}

const MAX_RECEIPT_IMAGES = 5;

function parseReceiptImageUrls(raw) {
  if (typeof window.LedgerDomain?.parseImageUrls === 'function') {
    return window.LedgerDomain.parseImageUrls(raw);
  }
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [trimmed];
}
window.parseReceiptImageUrls = parseReceiptImageUrls;

function serializeReceiptImageUrls(urls) {
  if (typeof window.LedgerDomain?.serializeImageUrls === 'function') {
    return window.LedgerDomain.serializeImageUrls(urls, MAX_RECEIPT_IMAGES);
  }
  const clean = (Array.isArray(urls) ? urls : [])
    .filter(Boolean)
    .slice(0, MAX_RECEIPT_IMAGES);
  if (clean.length === 0) return null;
  if (clean.length === 1) return clean[0];
  return JSON.stringify(clean);
}
window.serializeReceiptImageUrls = serializeReceiptImageUrls;

function hasPendingDataImage(raw) {
  return parseReceiptImageUrls(raw).some((u) =>
    String(u).startsWith('data:image/'),
  );
}
window.hasPendingDataImage = hasPendingDataImage;

function createReceiptStripController({
  itemsKey,
  dataUrlKey,
  sizeKbKey,
  stripId,
  addBtnId,
  getPreviewImg,
  getPreviewMeta,
  getDrawer,
  getTriggerBtn,
  getFileInput,
}) {
  const syncFromItems = () => {
    const items = Array.isArray(state[itemsKey])
      ? state[itemsKey].slice(0, MAX_RECEIPT_IMAGES)
      : [];
    state[itemsKey] = items;
    state[dataUrlKey] = serializeReceiptImageUrls(
      items.map((item) => item.url),
    );
    state[sizeKbKey] = items.reduce(
      (sum, item) => sum + (Number(item.sizeKb) || 0),
      0,
    );
    const previewImg = getPreviewImg?.();
    if (previewImg) previewImg.src = items[0]?.url || '';
  };

  const renderStrip = () => {
    const items = Array.isArray(state[itemsKey]) ? state[itemsKey] : [];
    const strip = document.getElementById(stripId);
    const drawer = getDrawer?.();
    const triggerBtn = getTriggerBtn?.();
    const metaEl = getPreviewMeta?.();

    if (items.length === 0) {
      if (strip) strip.innerHTML = '';
      drawer?.classList.add('hidden');
      triggerBtn?.classList.remove('active');
      return;
    }

    if (metaEl) {
      const totalKb = state[sizeKbKey] || 0;
      const countLabel =
        state.lang === 'zh'
          ? `${items.length} / ${MAX_RECEIPT_IMAGES} 张`
          : `${items.length} / ${MAX_RECEIPT_IMAGES}`;
      metaEl.textContent =
        totalKb > 0
          ? `${countLabel} · WebP · ~${totalKb} KB`
          : `${countLabel} · WebP`;
    }

    if (strip) {
      const urls = items.map((item) => item.url);
      const cardsHtml = items
        .map(
          (item, idx) => `
          <div class="receipt-thumb-card" data-thumb-idx="${idx}">
            <img src="${escapeHtml(item.url)}" alt="Receipt ${idx + 1}" />
            <button type="button" class="receipt-thumb-remove" data-remove-idx="${idx}" aria-label="Remove photo ${idx + 1}">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>
        `,
        )
        .join('');
      const addBtnHtml =
        items.length < MAX_RECEIPT_IMAGES
          ? `<button type="button" class="receipt-thumb-add" id="${addBtnId}" aria-label="Add more photos">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
          </button>`
          : '';
      strip.innerHTML = cardsHtml + addBtnHtml;

      strip.querySelectorAll('.receipt-thumb-card').forEach((card) => {
        card.addEventListener('click', () => {
          const idx = Number(card.dataset.thumbIdx) || 0;
          openReceiptLightbox(urls, t('view_receipt'), '', idx);
        });
      });
      strip.querySelectorAll('.receipt-thumb-remove').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          removeAt(Number(btn.dataset.removeIdx));
        });
      });
      document.getElementById(addBtnId)?.addEventListener('click', () => {
        getFileInput?.()?.click();
      });
    }

    drawer?.classList.remove('hidden');
    triggerBtn?.classList.add('active');
  };

  const removeAt = (index) => {
    if (!Array.isArray(state[itemsKey])) return;
    state[itemsKey].splice(index, 1);
    syncFromItems();
    renderStrip();
    triggerHaptic(8);
  };

  const handleFilesSelected = async (e) => {
    const files = Array.from(e.target?.files || []);
    if (files.length === 0) return;

    const existing = Array.isArray(state[itemsKey]) ? [...state[itemsKey]] : [];
    const remainingSlots = MAX_RECEIPT_IMAGES - existing.length;
    if (remainingSlots <= 0) {
      showToast(t('receipt_max_limit_toast'), true);
      if (e.target) e.target.value = '';
      return;
    }

    const imageFiles = files.filter(
      (f) => f && f.type && f.type.startsWith('image/'),
    );
    if (imageFiles.length === 0) {
      showToast(
        state.lang === 'zh'
          ? '请选择有效的图片'
          : 'Please select a valid image',
        true,
      );
      if (e.target) e.target.value = '';
      return;
    }

    if (imageFiles.length > remainingSlots) {
      showToast(t('receipt_max_limit_toast'), true);
    }
    const batch = imageFiles.slice(0, remainingSlots);

    try {
      for (const file of batch) {
        const { dataUrl, sizeKb } = await compressReceiptImage(file);
        existing.push({ url: dataUrl, sizeKb });
        // Store HD copy (max 2400px, quality 0.92) locally in IndexedDB for sharp viewing/download
        if (window.LocalHdPhotoVault?.put) {
          compressReceiptImage(file, 2400, 0.92)
            .then(({ dataUrl: hdDataUrl }) => {
              const hdBlob =
                typeof dataUrlToBlob === 'function'
                  ? dataUrlToBlob(hdDataUrl)
                  : null;
              if (hdBlob) {
                window.LocalHdPhotoVault.put(dataUrl, hdBlob).catch(() => {});
              }
            })
            .catch(() => {});
        }
      }
      state[itemsKey] = existing;
      syncFromItems();
      renderStrip();
      triggerHaptic(10);
    } catch (err) {
      showToast(err.message || 'Image compression failed', true);
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  const clear = (withHaptic = false) => {
    state[itemsKey] = [];
    state[dataUrlKey] = null;
    state[sizeKbKey] = 0;
    const fileInput = getFileInput?.();
    if (fileInput) fileInput.value = '';
    const previewImg = getPreviewImg?.();
    if (previewImg) previewImg.src = '';
    const strip = document.getElementById(stripId);
    if (strip) strip.innerHTML = '';
    getDrawer?.()?.classList.add('hidden');
    getTriggerBtn?.()?.classList.remove('active');
    if (withHaptic) triggerHaptic(8);
  };

  return { syncFromItems, renderStrip, removeAt, handleFilesSelected, clear };
}
window.createReceiptStripController = createReceiptStripController;

const mainReceiptStripCtrl = createReceiptStripController({
  itemsKey: 'pendingReceiptItems',
  dataUrlKey: 'pendingReceiptDataUrl',
  sizeKbKey: 'pendingReceiptSizeKb',
  stripId: 'receiptThumbStrip',
  addBtnId: 'receiptStripAddBtn',
  getPreviewImg: () => elements.receiptPreviewImg,
  getPreviewMeta: () => elements.receiptPreviewMeta,
  getDrawer: () => elements.receiptPreviewDrawer,
  getTriggerBtn: () => elements.triggerReceiptUploadBtn,
  getFileInput: () => elements.receiptFileInput,
});

function syncPendingReceiptFromItems() {
  mainReceiptStripCtrl.syncFromItems();
}

function renderPendingReceiptStrip() {
  mainReceiptStripCtrl.renderStrip();
}

function handleReceiptFileSelected(e) {
  return mainReceiptStripCtrl.handleFilesSelected(e);
}

function clearPendingReceipt() {
  mainReceiptStripCtrl.clear(true);
}

let receiptZoomState = {
  scale: 1,
  panX: 0,
  panY: 0,
  isDragging: false,
  startX: 0,
  startY: 0,
  initialPinchDist: 0,
  initialPinchScale: 1,
  moved: false,
};

function setReceiptLightboxZoom(scale, panX = 0, panY = 0) {
  const clampedScale = Math.min(4, Math.max(1, Number(scale) || 1));
  if (clampedScale <= 1.01) {
    receiptZoomState.scale = 1;
    receiptZoomState.panX = 0;
    receiptZoomState.panY = 0;
  } else {
    receiptZoomState.scale = clampedScale;
    const maxPan = (clampedScale - 1) * 260;
    receiptZoomState.panX = Math.max(-maxPan, Math.min(maxPan, panX));
    receiptZoomState.panY = Math.max(-maxPan, Math.min(maxPan, panY));
  }
  if (elements.receiptLightboxImg) {
    elements.receiptLightboxImg.style.transform = `translate(${receiptZoomState.panX}px, ${receiptZoomState.panY}px) scale(${receiptZoomState.scale})`;
    elements.receiptLightboxImg.classList.toggle(
      'is-zoomed',
      receiptZoomState.scale > 1.01,
    );
  }
  if (elements.zoomResetReceiptBtn) {
    elements.zoomResetReceiptBtn.textContent = `${Math.round(receiptZoomState.scale * 100)}%`;
  }
}

function initReceiptLightboxZoomGestures() {
  const img = elements.receiptLightboxImg;
  const frame = elements.receiptLightboxFrame;
  if (!img || !frame) return;

  elements.zoomInReceiptBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerHaptic(6);
    setReceiptLightboxZoom(
      receiptZoomState.scale + 0.5,
      receiptZoomState.panX,
      receiptZoomState.panY,
    );
  });

  elements.zoomOutReceiptBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerHaptic(6);
    setReceiptLightboxZoom(
      receiptZoomState.scale - 0.5,
      receiptZoomState.panX,
      receiptZoomState.panY,
    );
  });

  elements.zoomResetReceiptBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerHaptic(6);
    setReceiptLightboxZoom(1, 0, 0);
  });

  // Wheel zoom on desktop
  frame.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.25 : -0.25;
      setReceiptLightboxZoom(
        receiptZoomState.scale + delta,
        receiptZoomState.panX,
        receiptZoomState.panY,
      );
    },
    { passive: false },
  );

  // Mouse drag to pan & click to toggle zoom
  img.addEventListener('mousedown', (e) => {
    e.preventDefault();
    receiptZoomState.moved = false;
    if (receiptZoomState.scale <= 1.01) return;
    receiptZoomState.isDragging = true;
    receiptZoomState.startX = e.clientX - receiptZoomState.panX;
    receiptZoomState.startY = e.clientY - receiptZoomState.panY;
    img.classList.add('is-dragging');
  });

  window.addEventListener('mousemove', (e) => {
    if (!receiptZoomState.isDragging) return;
    const dx = e.clientX - receiptZoomState.startX;
    const dy = e.clientY - receiptZoomState.startY;
    if (
      Math.abs(dx - receiptZoomState.panX) > 3 ||
      Math.abs(dy - receiptZoomState.panY) > 3
    ) {
      receiptZoomState.moved = true;
    }
    setReceiptLightboxZoom(receiptZoomState.scale, dx, dy);
  });

  window.addEventListener('mouseup', () => {
    if (receiptZoomState.isDragging) {
      receiptZoomState.isDragging = false;
      img.classList.remove('is-dragging');
    }
  });

  img.addEventListener('click', (e) => {
    e.stopPropagation();
    if (receiptZoomState.moved) {
      receiptZoomState.moved = false;
      return;
    }
    triggerHaptic(6);
    if (receiptZoomState.scale > 1.05) {
      setReceiptLightboxZoom(1, 0, 0);
    } else {
      setReceiptLightboxZoom(2.25, 0, 0);
    }
  });

  // Touch pinch-to-zoom & single-finger pan on mobile
  frame.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        receiptZoomState.isDragging = false;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        receiptZoomState.initialPinchDist = Math.hypot(dx, dy);
        receiptZoomState.initialPinchScale = receiptZoomState.scale;
      } else if (e.touches.length === 1 && receiptZoomState.scale > 1.01) {
        receiptZoomState.isDragging = true;
        receiptZoomState.moved = false;
        receiptZoomState.startX = e.touches[0].clientX - receiptZoomState.panX;
        receiptZoomState.startY = e.touches[0].clientY - receiptZoomState.panY;
        img.classList.add('is-dragging');
      }
    },
    { passive: false },
  );

  frame.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 2 && receiptZoomState.initialPinchDist > 0) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const newScale =
          receiptZoomState.initialPinchScale *
          (dist / receiptZoomState.initialPinchDist);
        setReceiptLightboxZoom(
          newScale,
          receiptZoomState.panX,
          receiptZoomState.panY,
        );
      } else if (e.touches.length === 1 && receiptZoomState.isDragging) {
        e.preventDefault();
        const dx = e.touches[0].clientX - receiptZoomState.startX;
        const dy = e.touches[0].clientY - receiptZoomState.startY;
        if (
          Math.abs(dx - receiptZoomState.panX) > 4 ||
          Math.abs(dy - receiptZoomState.panY) > 4
        ) {
          receiptZoomState.moved = true;
        }
        setReceiptLightboxZoom(receiptZoomState.scale, dx, dy);
      }
    },
    { passive: false },
  );

  let swipeStartX = 0;
  let swipeStartY = 0;
  frame.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 1 && receiptZoomState.scale <= 1.01) {
        swipeStartX = e.touches[0].clientX;
        swipeStartY = e.touches[0].clientY;
      } else {
        swipeStartX = 0;
      }
    },
    { passive: true },
  );

  frame.addEventListener('touchend', (e) => {
    if (
      swipeStartX &&
      receiptZoomState.scale <= 1.01 &&
      lightboxGalleryUrls.length > 1 &&
      e.changedTouches &&
      e.changedTouches.length === 1
    ) {
      const dx = e.changedTouches[0].clientX - swipeStartX;
      const dy = e.changedTouches[0].clientY - swipeStartY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        stepReceiptLightbox(dx < 0 ? 1 : -1);
      }
    }
    swipeStartX = 0;
    receiptZoomState.isDragging = false;
    receiptZoomState.initialPinchDist = 0;
    img.classList.remove('is-dragging');
  });

  document
    .getElementById('prevReceiptLightboxBtn')
    ?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepReceiptLightbox(-1);
    });
  document
    .getElementById('nextReceiptLightboxBtn')
    ?.addEventListener('click', (e) => {
      e.stopPropagation();
      stepReceiptLightbox(1);
    });
  window.addEventListener('keydown', (e) => {
    if (
      !elements.receiptLightboxModal ||
      elements.receiptLightboxModal.classList.contains('hidden') ||
      lightboxGalleryUrls.length <= 1
    ) {
      return;
    }
    if (e.key === 'ArrowLeft') stepReceiptLightbox(-1);
    else if (e.key === 'ArrowRight') stepReceiptLightbox(1);
  });
}

let lightboxGalleryUrls = [];
let lightboxGalleryIndex = 0;
let activeLightboxObjectUrl = null;
let lightboxLoadSeq = 0;

function revokeActiveLightboxObjectUrl() {
  if (activeLightboxObjectUrl) {
    try {
      URL.revokeObjectURL(activeLightboxObjectUrl);
    } catch (e) {}
    activeLightboxObjectUrl = null;
  }
}

function renderLightboxGalleryFrame() {
  const total = lightboxGalleryUrls.length;
  if (total === 0) return;
  const idx = ((lightboxGalleryIndex % total) + total) % total;
  lightboxGalleryIndex = idx;
  setReceiptLightboxZoom(1, 0, 0);
  revokeActiveLightboxObjectUrl();

  const currentUrl = lightboxGalleryUrls[idx];
  const hdBadge = document.getElementById('receiptLightboxHdBadge');
  hdBadge?.classList.add('hidden');
  if (elements.receiptLightboxImg) {
    elements.receiptLightboxImg.src = currentUrl;
  }

  // Upgrade seamlessly to local HD Blob copy if present in IndexedDB
  const mySeq = ++lightboxLoadSeq;
  if (currentUrl && window.LocalHdPhotoVault?.get) {
    window.LocalHdPhotoVault.get(currentUrl)
      .then((entry) => {
        if (mySeq !== lightboxLoadSeq) return;
        if (entry?.blob && elements.receiptLightboxImg) {
          const objUrl = URL.createObjectURL(entry.blob);
          activeLightboxObjectUrl = objUrl;
          elements.receiptLightboxImg.src = objUrl;
          hdBadge?.classList.remove('hidden');
        }
      })
      .catch(() => {});
  }

  const prevBtn = document.getElementById('prevReceiptLightboxBtn');
  const nextBtn = document.getElementById('nextReceiptLightboxBtn');
  const counterEl = document.getElementById('receiptLightboxCounter');
  const isMulti = total > 1;
  prevBtn?.classList.toggle('hidden', !isMulti);
  nextBtn?.classList.toggle('hidden', !isMulti);
  if (counterEl) {
    counterEl.classList.toggle('hidden', !isMulti);
    counterEl.textContent = `${idx + 1} / ${total}`;
  }
}

function stepReceiptLightbox(delta) {
  if (lightboxGalleryUrls.length <= 1) return;
  lightboxGalleryIndex += delta;
  triggerHaptic(8);
  renderLightboxGalleryFrame();
}

/**
 * Open full-screen receipt lightbox modal (supports single URL, JSON array string, or URL array).
 */
function openReceiptLightbox(
  urlsOrSingle,
  titleText = '',
  subText = '',
  startIndex = 0,
) {
  const urls = parseReceiptImageUrls(urlsOrSingle);
  if (urls.length === 0 || !elements.receiptLightboxModal) return;
  triggerHaptic(10);
  lightboxGalleryUrls = urls;
  lightboxGalleryIndex = Math.max(
    0,
    Math.min(Number(startIndex) || 0, urls.length - 1),
  );
  renderLightboxGalleryFrame();
  if (elements.receiptLightboxTitle) {
    elements.receiptLightboxTitle.textContent = titleText || t('view_receipt');
  }
  if (elements.receiptLightboxSub) {
    elements.receiptLightboxSub.textContent = subText || '';
  }
  elements.receiptLightboxModal.classList.remove('hidden');
  pushModalHistoryState();
}

/**
 * Close full-screen receipt lightbox modal.
 */
function closeReceiptLightbox(fromPopState = false) {
  triggerHaptic(10);
  lightboxLoadSeq++;
  revokeActiveLightboxObjectUrl();
  document.getElementById('receiptLightboxHdBadge')?.classList.add('hidden');
  setReceiptLightboxZoom(1, 0, 0);
  lightboxGalleryUrls = [];
  lightboxGalleryIndex = 0;
  elements.receiptLightboxModal?.classList.add('hidden');
  popModalHistoryIfCleared(fromPopState === true);
}

// ============================================================================
// Module: Receipt Cloud Storage Sync (Phase 2 — Supabase Storage & SQLite)
// ============================================================================

/**
 * Convert a Base64 DataURL string into a binary Blob for Supabase Storage upload.
 */
function dataUrlToBlob(dataUrl) {
  const [header, base64Data] = dataUrl.split(',');
  const mimeMatch = header.match(/:(.*?);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/webp';
  const byteChars = atob(base64Data);
  const byteArray = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) {
    byteArray[i] = byteChars.charCodeAt(i);
  }
  return new Blob([byteArray], { type: mimeType });
}

function getReceiptExtFromMime(mime) {
  const lower = String(mime || '').toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return '.jpg';
  return '.webp';
}

/**
 * Remove temporary Base64 entries from localReceipts once all photos have
 * succeeded uploading to cloud storage, preventing localStorage bloat.
 */
function cleanupLocalReceiptCache(recordId, fallbackKey) {
  try {
    const receiptMapKey = getLocalReceiptMapKey();
    const raw = localStorage.getItem(receiptMapKey);
    if (!raw) return;
    const localReceipts = JSON.parse(raw);
    let changed = false;
    if (
      recordId &&
      Object.prototype.hasOwnProperty.call(localReceipts, String(recordId))
    ) {
      delete localReceipts[String(recordId)];
      changed = true;
    }
    if (
      fallbackKey &&
      Object.prototype.hasOwnProperty.call(localReceipts, fallbackKey)
    ) {
      delete localReceipts[fallbackKey];
      changed = true;
    }
    if (changed) {
      localStorage.setItem(receiptMapKey, JSON.stringify(localReceipts));
    }
  } catch (e) {}
}

async function uploadSingleReceiptDataUrl(dataUrl) {
  if (!dataUrl || !String(dataUrl).startsWith('data:image/')) return dataUrl;
  const userId = state.user?.id;
  if (!supabaseClient || !userId || !navigator.onLine) {
    return dataUrl;
  }
  const blob = dataUrlToBlob(dataUrl);
  const contentType = blob.type || 'image/webp';
  const ext = getReceiptExtFromMime(contentType);
  const yearMonth = new Date().toISOString().slice(0, 7);

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const rand = Math.random().toString(36).slice(2, 7);
      const filePath = `${userId}/${yearMonth}/${Date.now()}_${rand}${ext}`;
      const { error: uploadError } = await supabaseClient.storage
        .from('receipt-images')
        .upload(filePath, blob, { contentType, upsert: false });
      if (!uploadError) {
        const { data } = supabaseClient.storage
          .from('receipt-images')
          .getPublicUrl(filePath);
        const publicUrl = data?.publicUrl || dataUrl;
        if (
          publicUrl !== dataUrl &&
          typeof window !== 'undefined' &&
          window.LocalHdPhotoVault?.rebind
        ) {
          window.LocalHdPhotoVault.rebind(dataUrl, publicUrl).catch(() => {});
        }
        return publicUrl;
      }
      console.warn(`[ReceiptUpload] attempt ${attempt} failed:`, uploadError);
      if (attempt < maxAttempts) {
        const errMsg = String(
          uploadError.message || uploadError.statusCode || '',
        );
        if (/jwt|401|403|unauthorized|expired/i.test(errMsg)) {
          await supabaseClient.auth.refreshSession().catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    } catch (err) {
      console.warn(`[ReceiptUpload] attempt ${attempt} exception:`, err);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    }
  }
  return dataUrl;
}

/**
 * Upload one or more compressed receipt images to Supabase Storage bucket `receipt-images`.
 * Runs concurrently via Promise.all so multi-image uploads finish in parallel.
 */
async function uploadReceiptToCloud(rawUrlOrJson) {
  const urls = parseReceiptImageUrls(rawUrlOrJson);
  if (urls.length === 0) return rawUrlOrJson || null;
  const results = await Promise.all(
    urls.map((itemUrl) =>
      String(itemUrl).startsWith('data:image/')
        ? uploadSingleReceiptDataUrl(itemUrl)
        : Promise.resolve(itemUrl),
    ),
  );
  return serializeReceiptImageUrls(results);
}

/**
 * Remove one or more receipt image files from Supabase Storage bucket `receipt-images`.
 */
async function deleteReceiptFromCloud(rawUrlOrJson) {
  if (!rawUrlOrJson) return;
  const urls = parseReceiptImageUrls(rawUrlOrJson);
  if (typeof window !== 'undefined' && window.LocalHdPhotoVault?.remove) {
    urls.forEach((u) => {
      window.LocalHdPhotoVault.remove(u).catch(() => {});
    });
  }
  if (!supabaseClient || !state.user?.id) return;
  const marker = '/receipt-images/';
  const paths = [];
  for (const imageUrl of urls) {
    const idx = String(imageUrl).indexOf(marker);
    if (idx === -1) continue;
    const storagePath = decodeURIComponent(
      String(imageUrl)
        .slice(idx + marker.length)
        .split('?')[0],
    );
    if (storagePath.startsWith(`${state.user.id}/`)) {
      paths.push(storagePath);
    }
  }
  if (paths.length === 0) return;
  try {
    await supabaseClient.storage.from('receipt-images').remove(paths);
  } catch (err) {
    // Ignore cloud storage deletion errors
  }
}
