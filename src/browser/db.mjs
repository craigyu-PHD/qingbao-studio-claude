// 以 localStorage 模擬原本機版 SQLite 的少數固定 SQL；只支援 workspace／activity／jobs 實際用到的語句。
const KEY = "qingbao-claude-db-v1";

export function browserDatabase(storage = globalThis.localStorage) {
  let state;
  try { state = JSON.parse(storage?.getItem(KEY) || "null"); } catch { state = null; }
  state ||= { workspaces: {}, activity: {}, jobs: {} };
  const HEAVY = ["grounding", "qualityOriginals", "qualityFailures", "researchOutput", "outlineCandidate", "outlineFormatCandidate", "qualityCandidate", "rejectedCheckpoint", "sectionRepair"];
  const slim = j => {
    if (!["complete", "cancelled"].includes(j.status)) return j;
    try { const d = JSON.parse(j.data); for (const k of HEAVY) delete d[k]; return { ...j, data: JSON.stringify(d) }; } catch { return j; }
  };
  const byAge = () => Object.values(state.jobs).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const persist = () => {
    for (const j of Object.values(state.jobs)) state.jobs[j.id] = slim(j);
    for (let attempt = 0; ; attempt++) {
      try { storage?.setItem(KEY, JSON.stringify(state)); return; }
      catch {
        // 空間不足時先丟最舊的任務紀錄（稿件本身保留），仍不足才回報。
        const old = byAge().slice(1).pop();
        if (!old || attempt > 10) throw Error("瀏覽器儲存空間已滿，請先下載完整備份並清理舊稿。");
        delete state.jobs[old.id];
      }
    }
  };
  const actKey = (owner, doc) => `${owner}\u0000${doc}`;

  function exec(sql, args) {
    const s = sql.replace(/\s+/g, " ").trim();
    // qingbao_workspaces
    if (s === "SELECT revision, data FROM qingbao_workspaces WHERE owner = ?") { const r = state.workspaces[args[0]]; return { row: r ? { revision: r.revision, data: r.data } : null }; }
    if (s === "SELECT data FROM qingbao_workspaces WHERE owner=?") { const r = state.workspaces[args[0]]; return { row: r ? { data: r.data } : null }; }
    if (s.startsWith("SELECT revision FROM qingbao_workspaces WHERE owner=? AND json_extract(data, '$.pending.id')=?")) {
      const r = state.workspaces[args[0]]; let pid = null; try { pid = JSON.parse(r?.data || "{}").pending?.id; } catch {}
      return { row: r && pid === args[1] ? { revision: r.revision } : null };
    }
    if (s.startsWith("INSERT INTO qingbao_workspaces")) {
      if (state.workspaces[args[0]]) return { changes: 0 };
      state.workspaces[args[0]] = { revision: 1, data: args[1], updated_at: args[2] }; persist(); return { changes: 1 };
    }
    if (s.startsWith("UPDATE qingbao_workspaces SET revision = revision + 1")) {
      const [data, at, owner, prev] = args, r = state.workspaces[owner];
      if (!r || r.revision !== prev) return { changes: 0 };
      state.workspaces[owner] = { revision: prev + 1, data, updated_at: at }; persist(); return { changes: 1 };
    }
    // qingbao_activity
    if (s === "SELECT version,data FROM qingbao_activity WHERE owner=? AND document_id=?") { return { row: state.activity[actKey(args[0], args[1])] || null }; }
    if (s.startsWith("INSERT INTO qingbao_activity")) {
      const k = actKey(args[0], args[1]);
      if (state.activity[k]) return { changes: 0 };
      state.activity[k] = { version: 1, data: args[2] }; persist(); return { changes: 1 };
    }
    if (s.startsWith("UPDATE qingbao_activity SET version=version+1")) {
      const [data, owner, doc, prev] = args, k = actKey(owner, doc), r = state.activity[k];
      if (!r || r.version !== prev) return { changes: 0 };
      state.activity[k] = { version: prev + 1, data }; persist(); return { changes: 1 };
    }
    // local_jobs
    if (s === "SELECT data FROM local_jobs WHERE id=? OR task_id=?") { const j = Object.values(state.jobs).find(x => x.id === args[0] || x.task_id === args[1]); return { row: j ? { data: j.data } : null }; }
    if (s === "SELECT data FROM local_jobs ORDER BY updated_at DESC LIMIT 1") { const j = Object.values(state.jobs).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]; return { row: j ? { data: j.data } : null }; }
    if (s.startsWith("INSERT INTO local_jobs")) {
      const [id, task_id, status, data, updated_at] = args;
      state.jobs[id] = { id, task_id, status, data, updated_at };
      // 只保留最近 5 筆任務紀錄，避免佔滿儲存空間。
      for (const old of byAge().slice(5)) delete state.jobs[old.id];
      persist(); return { changes: 1 };
    }
    if (s.startsWith("UPDATE local_jobs SET status='paused'")) {
      let n = 0;
      for (const j of Object.values(state.jobs)) if (j.status === "running") {
        const data = JSON.parse(j.data); data.status = "paused"; data.error = "網頁重新載入，任務已暫停；請按繼續任務。";
        j.status = "paused"; j.data = JSON.stringify(data); n++;
      }
      if (n) persist(); return { changes: n };
    }
    throw Error(`瀏覽器儲存層不支援此查詢：${s.slice(0, 80)}`);
  }

  const prepare = sql => ({ bind: (...args) => ({ first: async () => exec(sql, args).row || null, run: async () => ({ meta: { changes: exec(sql, args).changes || 0 } }) }) });
  const sqlite = { prepare: sql => ({ get: (...args) => exec(sql, args).row || undefined, run: (...args) => ({ changes: exec(sql, args).changes || 0 }) }) };
  return { prepare, sqlite, close() {}, exportState: () => JSON.parse(JSON.stringify(state)) };
}
