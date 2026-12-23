function createSurveyLogic(options) {
  'use strict';
  const {state, storageKey, columns, mapRow, render, showToast} = options;
  const now = options.now || Date.now;
  const iso = () => new Date(now()).toISOString();
  const text = value => String(value ?? '').trim();
  const record = v => v && typeof v === 'object' && !Array.isArray(v);
  const safe = k => k && !['__proto__','prototype','constructor'].includes(k);
  const batchFor = b => text(b) || 'B202612-W3';
  const copy = obj => JSON.parse(JSON.stringify(obj));
  const tell = msg => { if (typeof showToast === 'function') showToast(msg); };
  const getAgent = options.getAgent || (lead => lead.agent ?? '');
  const setAgent = options.setAgent || ((lead, agent) => { lead.agent = agent; });
  const leadById = id => state.leads.find(x => String(x.id) === String(id));

  function phoneKey(phone) {
    const local = text(phone).replace(/[\s.\-()]/g, '').replace(/^\+?84(?:0)?/, '0');
    return /^0[1-9]\d{8,9}$/.test(local) ? local : '';
  }
  const keyOf = row => phoneKey(row.phone) + ':' + batchFor(row.batch).toUpperCase();

  function cleanLocks(locks) {
    const live = Object.create(null);
    for (const [key, lock] of Object.entries(record(locks) ? locks : {})) {
      if (safe(key) && record(lock) && text(lock.agentId) &&
          Number.isFinite(lock.expiresAt) && lock.expiresAt > now()) live[key] = lock;
    }
    return live;
  }

  function migrate() {
    if (!Array.isArray(state.leads)) state.leads = [];
    state.leads = state.leads.filter(record);
    for (const lead of state.leads) {
      lead.answers ??= {};
      lead.notes ??= '';
    }
    for (const key of ['answers','notes','agentWeights']) {
      if (!record(state[key])) state[key] = {};
    }
    if (!Array.isArray(state.extraAgents)) state.extraAgents = [];
    state.locks = cleanLocks(state.locks);
    state.assignmentHistory = Array.isArray(state.assignmentHistory)
      ? state.assignmentHistory.filter(record).slice(-500) : [];
  }

  const storage = () => options.storage ?? window.localStorage;
  let invalidSnapshot = false;
  function loadState() {
    if (storageKey) {
      try {
        const raw = storage().getItem(storageKey);
        if (raw != null) {
          const saved = JSON.parse(raw);
          if (!record(saved) || (saved.leads != null && (!Array.isArray(saved.leads) || !saved.leads.every(record))))
            throw new Error('Invalid survey state');
          for (const [key,value] of Object.entries(saved)) if (safe(key)) state[key] = value;
        }
        invalidSnapshot = false;
      } catch {
        invalidSnapshot = true;
        tell('Không đọc được dữ liệu đã lưu. Bản cũ sẽ được giữ nguyên.');
      }
    }
    migrate();
    return state;
  }
  function saveState() {
    state.locks = cleanLocks(state.locks);
    state.assignmentHistory = state.assignmentHistory.slice(-500);
    if (!storageKey || invalidSnapshot) return false;
    const write = () => storage().setItem(storageKey, JSON.stringify(state));
    try { write(); return true; }
    catch (err) {
      if (err?.name === 'QuotaExceededError' || err?.code === 22) {
        const history = state.assignmentHistory;
        state.assignmentHistory = history.slice(Math.ceil(history.length / 2));
        try { write(); return true; }
        catch { state.assignmentHistory = history; }
      }
      tell('Chưa lưu được dữ liệu. Hãy xuất bản sao trước khi đóng trang.');
      return false;
    }
  }

  function acquireLeadLock(leadId, agentId, ttlMs = 300000) {
    const id = text(leadId), agent = text(agentId);
    state.locks = cleanLocks(state.locks);
    if (!safe(id) || !leadById(id) || !agent || !Number.isFinite(ttlMs) || ttlMs <= 0) return false;
    if (state.locks[id] && text(state.locks[id].agentId) !== agent) return false;
    state.locks[id] = {agentId, expiresAt: now() + ttlMs};
    saveState();
    return true;
  }
  function releaseLeadLock(leadId, agentId) {
    state.locks = cleanLocks(state.locks);
    const lock = state.locks[text(leadId)];
    if (!lock || (agentId != null && text(lock.agentId) !== text(agentId))) return false;
    delete state.locks[text(leadId)];
    saveState();
    return true;
  }
  const blocked = (id, agent) => {
    const lock = state.locks[text(id)];
    return lock && lock.expiresAt > now() && text(lock.agentId) !== text(agent);
  };

  function computeQuickAssignPlan(ids, agents) {
    state.locks = cleanLocks(state.locks);
    const pool = [...new Set(agents.map(text).filter(Boolean))];
    if (!pool.length) return [];
    const weights = pool.map(agent => {
      const weight = Number(state.agentWeights[agent]);
      return Number.isFinite(weight) && weight > 0 ? weight : 1;
    });
    const total = weights.reduce((sum,w) => sum + w, 0);
    const mode = weights.every(w => w === weights[0]) ? 'round-robin' : 'weighted';
    const scores = pool.map(() => 0), plan = [];
    const leads = new Map(state.leads.map(l => [String(l.id), l]));
    for (const id of new Set(ids.map(text))) {
      const lead = leads.get(id);
      if (!lead || state.locks[id]) continue;
      let best = 0;
      for (let i = 0; i < pool.length; i++) {
        scores[i] += weights[i];
        if (scores[i] > scores[best]) best = i;
      }
      scores[best] -= total;
      plan.push({leadId:lead.id, fromAgent:getAgent(lead), toAgent:pool[best], mode});
    }
    return plan;
  }
  function applyPlan(plan) {
    state.locks = cleanLocks(state.locks);
    const leads = new Map(state.leads.map(l => [String(l.id),l]));
    let changed = 0, skipped = 0;
    for (const item of plan) {
      const lead = leads.get(String(item.leadId));
      if (!lead || text(getAgent(lead)) !== text(item.fromAgent) ||
          blocked(lead.id,item.toAgent) || (item.mode !== 'manual' && state.locks[lead.id])) {
        skipped++;
        continue;
      }
      const fromAgent = getAgent(lead), toAgent = text(item.toAgent);
      if (text(fromAgent) === toAgent) continue;
      setAgent(lead,toAgent);
      state.assignmentHistory.push({leadId:lead.id,fromAgent,toAgent,mode:item.mode,timestamp:iso()});
      changed++;
    }
    const saved = changed ? saveState() : null;
    if (changed) render?.();
    return {changed, skipped, saved};
  }
  function confirmQuickAssign(plan) {
    const result = applyPlan(plan);
    if (result.saved !== false) tell('Đã gán ' + result.changed + '. Bỏ qua ' + result.skipped + '.');
    return result;
  }
  function updateLeadAgent(leadId, toAgent) {
    const lead = leadById(leadId);
    if (!lead) return false;
    const result = applyPlan([{leadId,fromAgent:getAgent(lead),toAgent,mode:'manual'}]);
    if (result.skipped) tell('Khách hàng đang được Agent khác xử lý.');
    return result.skipped === 0;
  }

  // Read quoted CSV/TSV without splitting commas or line breaks inside a cell.
  const getColumns=()=>typeof columns==='function'?columns():columns;
  function parseRows(raw, expected=getColumns()?.length||8) {
    const input = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    function parse(separator) {
      const rows = [];
      let row = [], cell = '', quoted = false, closed = false;
      for (let i=0; i<=input.length; i++) {
        const ch = input[i] ?? '\n';
        if (quoted) {
          if (ch !== '"') cell += ch;
          else if (input[i+1] === '"') { cell += '"'; i++; }
          else { quoted = false; closed = true; }
        } else if (ch === separator || ch === '\n') {
          row.push(cell.trim()); cell = ''; closed = false;
          if (ch === '\n') {
            if (row.some(Boolean)) rows.push(row);
            row = [];
          }
        } else if (ch === '"' && !cell.trim() && !closed) {
          quoted = true; cell = '';
        } else if (closed && ch.trim()) return null;
        else cell += ch;
      }
      return quoted ? null : rows;
    }
    let best = [], score = -1;
    for (const separator of ['\t',',',';']) {
      const rows = parse(separator);
      if (!rows) continue;
      const valid = rows.filter(row => row.length === expected).length;
      if (valid > score) { best = rows; score = valid; }
      if (valid && valid === rows.length) break;
    }
    return best;
  }
  function mapCells(cells, keys) {
    if (cells.length !== (keys?.length || 8)) return null;
    if (mapRow) return mapRow(cells);
    if (!Array.isArray(keys) || new Set(keys).size !== keys.length ||
        !keys.includes('phone') || !keys.every(k => typeof k === 'string' && safe(k))) {
      throw new Error('Cần xác định đúng thứ tự các cột trước khi nhập.');
    }
    return Object.fromEntries(keys.map((key,i) => [key, text(cells[i])]));
  }

  function merge(data, settings, sync) {
    const raw = record(data) ? data.leads ?? data.rows ?? data.values : data;
    const rows = typeof raw === 'string' ? parseRows(raw) : raw;
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('Không có dữ liệu hợp lệ.');
    let keys = settings.columns || getColumns(), offset = 0;
    const allowed=typeof options.allowedFields==='function'?options.allowedFields():options.allowedFields;
    if (Array.isArray(rows[0]) && rows[0].length === (keys?.length||8)) {
      const header = rows[0].map(v=>options.headerKey?.(text(v))||text(v));
      if (settings.hasHeader === true || (settings.hasHeader !== false && (header.includes('phone') || header.some(h=>/^(sđt|số điện thoại)$/iu.test(h))))) {
        offset = 1;
        if (header.includes('phone') && (!keys || keys.every(k => header.includes(k)))) keys = header;
      }
    }
    state.locks = cleanLocks(state.locks);
    const byPhone = new Map(state.leads.map(l => [keyOf(l),l]));
    const ids = new Set(state.leads.map(l => String(l.id)));
    const seen = new Set(), pending = [];
    const stats = {added:0, updated:0, duplicates:0, invalid:0, locked:0};
    for (let i=offset;i<rows.length;i++) {
      let row = Array.isArray(rows[i]) ? mapCells(rows[i],keys) : rows[i];
      if (sync && options.headerKey && record(row) && !Object.hasOwn(row,'phone')) {
        row=Object.fromEntries(Object.entries(row).map(([k,v])=>[options.headerKey(k)||k,v]));
      }
      if (!record(row) || !['string','number'].includes(typeof row.phone) || !phoneKey(row.phone)) { stats.invalid++; continue; }
      const batch = batchFor(text(row.batch) || data.batch);
      const key = keyOf({phone:row.phone,batch});
      const old = byPhone.get(key);
      if (seen.has(key) || (old && !sync)) { stats.duplicates++; continue; }
      seen.add(key);
      if (old && state.locks[old.id]) { stats.locked++; continue; }
      const lead = old ? {...old} : {answers:{},notes:''};
      for (const [k,v] of Object.entries(row)) {
        if (!safe(k) || ['id','answers','phone','batch','name','agent'].includes(k)) continue;
        if (allowed && !allowed.includes(k)) continue;
        if (old && (v == null || v === '' || ['status','completed','completedAt','notes'].includes(k))) continue;
        lead[k] = v;
      }
      lead.phone = old?.phone || text(row.phone);
      lead.name = text(row.name) || old?.name || 'anh/chị';
      lead.batch = batch;
      if (!old) {
        const wanted = text(row.id);
        lead.id = safe(wanted) && !ids.has(wanted) ? wanted : (options.makeId || (() => crypto.randomUUID()))();
        if (!safe(text(lead.id)) || ids.has(String(lead.id))) { stats.invalid++; continue; }
        ids.add(String(lead.id));
        if (row.agent != null) setAgent(lead, text(row.agent));
      }
      const previous = state.answers[lead.id];
      const hasAnswers = Object.keys(previous ?? {}).length || Object.keys(lead.answers ?? {}).length;
      const replaceAnswers = sync && (record(row.answers) || Array.isArray(row.answers))
        && (settings.overwriteAnswers === true || !hasAnswers);
      if (replaceAnswers) lead.answers = copy(row.answers);
      pending.push({old,lead,replaceAnswers});
    }
    for (const {old,lead,replaceAnswers} of pending) {
      if (replaceAnswers && Object.hasOwn(state.answers,lead.id)) state.answers[lead.id] = copy(lead.answers);
      if (old) { Object.assign(old,lead); stats.updated++; }
      else {
        state.leads.push(lead); stats.added++;
        if (getAgent(lead))state.assignmentHistory.push({leadId:lead.id,fromAgent:'',toAgent:getAgent(lead),mode:sync?'sync':'import',timestamp:iso()});
      }
    }
    if (pending.length) {
      stats.saved = saveState();
      render?.();
    }
    tell('Thêm ' + stats.added + ', cập nhật ' + stats.updated + ', trùng ' + stats.duplicates +
      ', lỗi ' + stats.invalid + ', đang khóa ' + stats.locked + '.' +
      (stats.saved === false ? ' Chưa lưu được vào trình duyệt.' : ''));
    return {ok:true,...stats};
  }
  function importRows(data,settings,sync) {
    try { return merge(data,settings,sync); }
    catch (err) {
      const message = err.message?.startsWith('Cần xác định') ? err.message : 'Không thể đọc dữ liệu khảo sát. Hãy kiểm tra mẫu cột hiện tại.';
      tell(message);
      return {ok:false,error:message};
    }
  }
  const processImportRawData = (raw, opts={}) => importRows(raw,opts,false);
  const importPayload = (payload, opts={}) => importRows(payload,opts,true);
  function exportPayload() {
    const leads = state.leads.map(lead => {
      const item = {...lead};
      if (Object.hasOwn(state.answers,lead.id) && Object.keys(state.answers[lead.id] ?? {}).length) item.answers = state.answers[lead.id];
      if (Object.hasOwn(state.notes,lead.id)) item.notes = state.notes[lead.id];
      return item;
    });
    return copy({batch:batchFor(state.batch),exportedAt:iso(),leads,
      locks:cleanLocks(state.locks),history:state.assignmentHistory.slice(-500)});
  }

  async function webhook(url, token, method, settings) {
    const controller = new AbortController();
    const delay = settings.timeoutMs > 0 ? settings.timeoutMs : 8000;
    const timer = setTimeout(() => controller.abort(), delay);
    try {
      const endpoint = new URL(url);
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password)
        throw new Error('Invalid endpoint');
      const headers = {Accept:'application/json'};
      if (token) headers.Authorization = 'Bearer ' + token;
      const init = {method,headers,signal:controller.signal,credentials:'omit',redirect:'error',cache:'no-store'};
      if (method === 'POST') {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(exportPayload());
      }
      const response = await (options.fetch || fetch)(endpoint.href,init);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      if (method === 'GET') return importPayload(await response.json(),settings);
      return {ok:true,status:response.status};
    } catch {
      const error = controller.signal.aborted ? 'Đồng bộ quá thời gian chờ.' : 'Không thể đồng bộ dữ liệu khảo sát.';
      tell(error);
      return {ok:false,error};
    } finally { clearTimeout(timer); }
  }
  const SurveySync = {
    exportPayload, importPayload,
    pushWebhook: (url,token,opts={}) => webhook(url,token,'POST',opts),
    pullWebhook: (url,token,opts={}) => webhook(url,token,'GET',opts)
  };
  migrate();
  if (typeof window !== 'undefined') window.SurveySync = SurveySync;
  return {loadState,saveState,parseRows,processImportRawData,computeQuickAssignPlan,confirmQuickAssign,
    updateLeadAgent,acquireLeadLock,releaseLeadLock,SurveySync};
}
if (typeof module !== 'undefined' && module.exports) module.exports = createSurveyLogic;
