/* MonetaX Engine - Deep LedgerStore Module (Ports & Adapters Persistence Layer) */

/**
 * ============================================================================
 * LedgerStore — 统一客户端持久化、离线队列与双轨传输门面 (Stage 1)
 *
 * 架构分层：
 *   UI Modules (projects.js / claims.js / records.js)
 *       └──▶ LedgerStore (本文件对外唯一门面)
 *                ├── LocalVault       (localStorage 分区读写 & 墓碑管理)
 *                ├── SupabaseAdapter  (Supabase PostgreSQL RLS 传输适配器)
 *                └── LocalApiAdapter  (NestJS /api/* REST 传输适配器)
 * ============================================================================
 */

const LocalVault = {
  getUserKey(prefix, userId = state.user?.id) {
    return `${prefix}_${userId || 'guest'}`;
  },

  readJson(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  },

  writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.error('LocalVault writeJson failed:', key, e);
      return false;
    }
  },
};

function normalizeProjectAmounts(snapshot) {
  const targetAmount = Number(
    (parseFloat(snapshot.target_amount) || 0).toFixed(2),
  );
  const spentAmount =
    typeof getProjectSpentAmount === 'function'
      ? getProjectSpentAmount(snapshot)
      : Number((parseFloat(snapshot.spent_amount) || 0).toFixed(2));
  return { targetAmount, spentAmount };
}

async function runWithImageColumnFallback(primaryOp, fallbackOp) {
  let { error } = await primaryOp();
  if (error && error.message?.includes('image_')) {
    ({ error } = await fallbackOp());
  }
  if (error) throw new Error(error.message);
  return true;
}

/**
 * Adapter 1: Supabase Cloud (PostgreSQL + RLS)
 */
const SupabaseAdapter = {
  name: 'supabase',

  isAvailable() {
    return Boolean(
      typeof supabaseClient !== 'undefined' && supabaseClient && state.user?.id,
    );
  },

  async upsertProject(snapshot, extraFields = {}) {
    if (!this.isAvailable()) return false;
    try {
      const { targetAmount, spentAmount } = normalizeProjectAmounts(snapshot);
      const { error } = await supabaseClient.from('projects').upsert({
        id: snapshot.id,
        user_id: state.user.id,
        title: snapshot.title,
        icon: 'target',
        target_amount: targetAmount,
        spent_amount: spentAmount,
        mode:
          snapshot.mode ||
          (snapshot.include_in_budget ? 'budget_deduct' : 'extra'),
        month: snapshot.month || getCurrentMonthKey(),
        status: snapshot.status || 'active',
        include_in_budget: Boolean(snapshot.include_in_budget),
        timeframe_type: snapshot.timeframe_type || 'indefinite',
        start_date: snapshot.start_date || null,
        deadline: snapshot.deadline || null,
        entries: snapshot.entries || [],
        updated_at: new Date().toISOString(),
        ...extraFields,
      });
      return !error;
    } catch (e) {
      return false;
    }
  },

  async deleteProject(fundId) {
    if (!this.isAvailable()) return false;
    try {
      const { error } = await supabaseClient
        .from('projects')
        .delete()
        .eq('id', fundId)
        .eq('user_id', state.user.id);
      return !error;
    } catch (e) {
      return false;
    }
  },

  async upsertClaim(claim) {
    if (!this.isAvailable()) return false;
    try {
      const { error } = await supabaseClient.from('claims').upsert({
        id: claim.id,
        user_id: state.user.id,
        title: claim.title,
        total_amount: claim.total_amount,
        my_share: claim.my_share,
        friends: claim.friends || [],
        status: claim.status || 'active',
        date: claim.date || getLocalDateString(),
        updated_at: new Date().toISOString(),
      });
      return !error;
    } catch (e) {
      return false;
    }
  },

  async deleteClaim(claimId) {
    if (!this.isAvailable()) return false;
    try {
      const { error } = await supabaseClient
        .from('claims')
        .delete()
        .eq('id', claimId)
        .eq('user_id', state.user.id);
      return !error;
    } catch (e) {
      return false;
    }
  },

  async createRecord(payload) {
    if (!this.isAvailable()) return false;
    const baseInsert = {
      user_id: state.user.id,
      type: payload.type,
      amount: payload.amount,
      category: payload.category,
      account_name: payload.account_name,
      date: payload.date,
      note: payload.note || null,
    };
    return runWithImageColumnFallback(
      () =>
        supabaseClient
          .from('records')
          .insert({
            ...baseInsert,
            image_url: payload.image_url || null,
            image_size_kb: payload.image_size_kb || 0,
          })
          .select()
          .single(),
      () => supabaseClient.from('records').insert(baseInsert).select().single(),
    );
  },

  async updateRecord(id, updatedPayload, nextImageArchived = false) {
    if (!this.isAvailable()) return false;
    const baseUpdate = {
      type: updatedPayload.type,
      amount: updatedPayload.amount,
      category: updatedPayload.category,
      account_name: updatedPayload.account_name,
      date: updatedPayload.date,
      note: updatedPayload.note || null,
    };
    return runWithImageColumnFallback(
      () =>
        supabaseClient
          .from('records')
          .update({
            ...baseUpdate,
            image_url: updatedPayload.image_url || null,
            image_size_kb: updatedPayload.image_size_kb || 0,
            image_archived: nextImageArchived,
          })
          .eq('id', id)
          .eq('user_id', state.user.id),
      () =>
        supabaseClient
          .from('records')
          .update(baseUpdate)
          .eq('id', id)
          .eq('user_id', state.user.id),
    );
  },

  async deleteRecord(id) {
    if (!this.isAvailable()) return false;
    const { error } = await supabaseClient
      .from('records')
      .delete()
      .eq('id', id)
      .eq('user_id', state.user.id);
    if (error) throw new Error(error.message);
    return true;
  },

  async setBudget(month, amount) {
    if (!this.isAvailable()) return false;
    const rowsToUpsert = [{ user_id: state.user.id, month, amount }];
    if (month !== 'default') {
      rowsToUpsert.push({ user_id: state.user.id, month: 'default', amount });
    }
    const { error } = await supabaseClient
      .from('budgets')
      .upsert(rowsToUpsert, { onConflict: 'user_id,month' });
    return !error;
  },

  async listRecords() {
    if (!this.isAvailable()) return null;
    const { data, error } = await supabaseClient
      .from('records')
      .select('*')
      .eq('user_id', state.user.id)
      .order('date', { ascending: false })
      .order('id', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  },

  async listProjects() {
    if (!this.isAvailable()) return null;
    const { data, error } = await supabaseClient
      .from('projects')
      .select('*')
      .eq('user_id', state.user.id)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  },

  async listClaims() {
    if (!this.isAvailable()) return null;
    const { data, error } = await supabaseClient
      .from('claims')
      .select('*')
      .eq('user_id', state.user.id)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  },
};

/**
 * Adapter 2: Local NestJS REST API (/api/*)
 */
const LocalApiAdapter = {
  name: 'local-api',

  isAvailable() {
    return true;
  },

  async upsertProject(snapshot, _extraFields = {}, options = {}) {
    try {
      const isPost = options.apiMethod === 'POST';
      const url = isPost ? '/api/projects' : `/api/projects/${snapshot.id}`;
      const { targetAmount, spentAmount } = normalizeProjectAmounts(snapshot);
      const body = {
        ...(isPost
          ? { id: snapshot.id, mode: snapshot.mode, month: snapshot.month }
          : {}),
        title: snapshot.title,
        targetAmount,
        spentAmount,
        status: snapshot.status || 'active',
        includeInBudget: Boolean(snapshot.include_in_budget),
        timeframeType: snapshot.timeframe_type || 'indefinite',
        startDate: snapshot.start_date || undefined,
        deadline: snapshot.deadline ?? null,
        entries: snapshot.entries || [],
      };
      const res = await fetch(url, {
        method: isPost ? 'POST' : 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  },

  async deleteProject(fundId) {
    try {
      const res = await fetch(`/api/projects/${fundId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      return res.ok || res.status === 404;
    } catch (e) {
      return false;
    }
  },

  async upsertClaim(claim, options = {}) {
    try {
      const isPost = options.apiMethod === 'POST';
      const url =
        options.apiPath || (isPost ? '/api/claims' : `/api/claims/${claim.id}`);
      const body =
        options.apiBody !== undefined && options.apiBody !== null
          ? options.apiBody
          : {
              ...(isPost ? { id: claim.id } : {}),
              title: claim.title,
              totalAmount: claim.total_amount,
              myShare: claim.my_share,
              friends: claim.friends || [],
              status: claim.status || 'active',
              date: claim.date || getLocalDateString(),
            };
      const res = await fetch(url, {
        method: options.apiMethod || 'PATCH',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  },

  async deleteClaim(claimId) {
    try {
      const res = await fetch(`/api/claims/${claimId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      return res.ok || res.status === 404;
    } catch (e) {
      return false;
    }
  },

  async createRecord(payload) {
    const res = await fetch('/api/records', {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const msg = Array.isArray(errorData.message)
        ? errorData.message.join(', ')
        : errorData.message || 'Transaction failed';
      throw new Error(msg);
    }
    return true;
  },

  async updateRecord(id, updatedPayload) {
    const res = await fetch(`/api/records/${id}`, {
      method: 'PATCH',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(updatedPayload),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || 'Local record update failed');
    }
    return true;
  },

  async deleteRecord(id) {
    const res = await fetch(`/api/records/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error('Failed to delete transaction');
    return true;
  },

  async setBudget(month, amount) {
    const res = await fetch('/api/budgets', {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ month, amount }),
    });
    return res.ok;
  },

  async listRecords() {
    const res = await fetch('/api/records', { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('Failed to load records');
    return res.json();
  },

  async listProjects() {
    const res = await fetch('/api/projects', { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('Failed to load projects');
    return res.json();
  },

  async listClaims() {
    const res = await fetch('/api/claims', { headers: getAuthHeaders() });
    if (!res.ok) throw new Error('Failed to load claims');
    return res.json();
  },
};

// Pluggable Transport Adapter Seam (可替换，方便 Vitest 注入 MemoryAdapter 测试)
let activeAdapters = [SupabaseAdapter, LocalApiAdapter];

function setLedgerAdapters(customAdapters) {
  if (Array.isArray(customAdapters) && customAdapters.length > 0) {
    activeAdapters = customAdapters;
  }
}

function getLedgerAdapters() {
  return activeAdapters;
}

const ADAPTER_DISPATCH = {
  'project:upsert': (adapter, payload, opts) =>
    adapter.upsertProject?.(payload, opts.extraFields || {}, opts),
  'project:delete': (adapter, payload, opts) =>
    adapter.deleteProject?.(payload.id, opts),
  'claim:upsert': (adapter, payload, opts) =>
    adapter.upsertClaim?.(payload, opts),
  'claim:delete': (adapter, payload, opts) =>
    adapter.deleteClaim?.(payload.id, opts),
};

async function syncEntityThroughAdapters(
  entityType,
  action,
  payload,
  options = {},
) {
  const { fromQueue = false } = options;
  const entityId = payload?.id;
  if (!entityId) return false;

  if (!navigator.onLine) {
    if (!fromQueue) enqueueMetaSync(entityType, action, payload);
    return false;
  }

  const dispatch = ADAPTER_DISPATCH[`${entityType}:${action}`];
  if (!dispatch) return false;

  let primaryOk = false;
  let anyOk = false;
  let hasSupabase = false;
  for (const adapter of getLedgerAdapters()) {
    if (adapter.name === 'supabase' && adapter.isAvailable?.()) {
      hasSupabase = true;
    }
    const ok = await dispatch(adapter, payload, options);
    if (ok) {
      anyOk = true;
      if (adapter.name === 'supabase') primaryOk = true;
    }
  }
  const synced = hasSupabase ? primaryOk : anyOk;
  if (synced) {
    removeMetaSync(entityType, entityId);
    return true;
  }
  if (!fromQueue) enqueueMetaSync(entityType, action, payload);
  return false;
}

function getPrimaryRecordAdapter() {
  const adapters = getLedgerAdapters();
  return (
    adapters.find(
      (a) => a.isAvailable?.() && typeof a.createRecord === 'function',
    ) || adapters[0]
  );
}

const LedgerStore = {
  vault: LocalVault,
  setAdapters: setLedgerAdapters,
  getAdapters: getLedgerAdapters,

  records: {
    async list() {
      const adapter = getPrimaryRecordAdapter();
      if (typeof adapter?.listRecords !== 'function') return [];
      return (await adapter.listRecords()) || [];
    },

    async create(payload) {
      const adapter = getPrimaryRecordAdapter();
      return adapter.createRecord(payload);
    },

    async update(id, updatedPayload, nextImageArchived = false) {
      if (String(id).startsWith('draft-')) return true;
      const adapter = getPrimaryRecordAdapter();
      return adapter.updateRecord(id, updatedPayload, nextImageArchived);
    },

    async remove(id) {
      const adapter = getPrimaryRecordAdapter();
      return adapter.deleteRecord(id);
    },
  },

  projects: {
    async list() {
      const adapter = getPrimaryRecordAdapter();
      if (typeof adapter?.listProjects !== 'function') return [];
      return (await adapter.listProjects()) || [];
    },

    async upsert(fund, extraFields = {}, options = {}) {
      if (!fund || !fund.id) return false;
      const cleanEntries =
        typeof normalizeProjectEntries === 'function'
          ? normalizeProjectEntries(fund.entries)
          : Array.isArray(fund.entries)
            ? fund.entries
            : [];
      const snapshot = {
        ...fund,
        ...extraFields,
        status: extraFields.status || fund.status || 'active',
        entries: cleanEntries,
      };
      return syncEntityThroughAdapters('project', 'upsert', snapshot, {
        ...options,
        extraFields,
      });
    },

    async remove(fundId, options = {}) {
      if (!fundId) return false;
      return syncEntityThroughAdapters(
        'project',
        'delete',
        { id: fundId },
        options,
      );
    },
  },

  claims: {
    async list() {
      const adapter = getPrimaryRecordAdapter();
      if (typeof adapter?.listClaims !== 'function') return [];
      return (await adapter.listClaims()) || [];
    },

    async upsert(claim, options = {}) {
      if (!claim || !claim.id) return false;
      return syncEntityThroughAdapters('claim', 'upsert', claim, options);
    },

    async remove(claimId, options = {}) {
      if (!claimId) return false;
      return syncEntityThroughAdapters(
        'claim',
        'delete',
        { id: claimId },
        options,
      );
    },
  },

  budgets: {
    async set(month, amount) {
      const adapter = getPrimaryRecordAdapter();
      if (typeof adapter?.setBudget !== 'function') return false;
      return adapter.setBudget(month, amount);
    },
  },

  recurring: {
    list() {
      const userKey = state.user?.id || 'guest';
      try {
        const raw = localStorage.getItem(`ledger_recurring_${userKey}`);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((i) => i && i.id) : [];
      } catch (e) {
        return [];
      }
    },
    async saveAll(items, syncCloudMeta = true) {
      const userKey = state.user?.id || 'guest';
      const dirtyKey = `ledger_recurring_dirty_${userKey}`;
      localStorage.setItem(
        `ledger_recurring_${userKey}`,
        JSON.stringify(items),
      );
      if (syncCloudMeta) {
        localStorage.setItem(dirtyKey, '1');
        if (state.user?.id && typeof syncUserProfileToCloud === 'function') {
          try {
            const ok = await syncUserProfileToCloud({
              ledger_recurring_items: items,
            });
            if (ok !== false) localStorage.removeItem(dirtyKey);
          } catch (e) {
            console.error('Failed to sync recurring items to cloud:', e);
          }
        }
      } else {
        localStorage.removeItem(dirtyKey);
      }
      return true;
    },
  },
};

window.LedgerStore = LedgerStore;
