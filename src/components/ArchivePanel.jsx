import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Cloud, CloudUpload, ExternalLink, Loader2, X, ArrowLeft, Copy, RefreshCw, FileText, ShieldCheck, Check, Search, LogOut, Layers, CalendarDays, Newspaper } from "lucide-react";
import { ensureDriveFolders, ZONE_FOLDER, PROJECT_FOLDER, prepareDrive, requestDriveToken, driveConnected, driveReady, disconnectDrive, saveToDrive, listDriveArticles, readDriveArticle } from "../browser/google-drive.mjs";

const SAVED = "qingbao-drive-saved-v1";
const signature = doc => `${doc.title}\u0000${doc.body}`;
const readSaved = () => { try { return JSON.parse(localStorage.getItem(SAVED) || "{}") || {}; } catch { return {}; } };

/** 全文寫好後自動存到 Google 雲端硬碟：生成結束 4 秒後；手動修改停手 60 秒後。權杖過期時改提示「點此重新連接」。 */
export function useArchiveAutosave({ enabled, doc, busy, model, column, toMarkdown }) {
  const [status, setStatus] = useState({ state: "idle" });
  const wasBusy = useRef(busy), saveRef = useRef(null);
  useEffect(() => { if (enabled) prepareDrive(); }, [enabled]);
  async function saveNow(force = false) {
    if (!doc.title?.trim() || !doc.body?.trim()) throw Error("文章需要標題與正文才能存到雲端。");
    const sig = signature(doc), saved = readSaved();
    if (!force && saved[doc.id]?.sig === sig) return saved[doc.id];
    if (!driveReady()) { setStatus({ state: "auth" }); throw Error("Google 連線已過期，請點「連接 Google」。"); }
    setStatus({ state: "saving" });
    try {
      const out = await saveToDrive(doc, await toMarkdown(doc), { column, model });
      const record = { sig, at: new Date().toISOString(), url: out.url };
      localStorage.setItem(SAVED, JSON.stringify({ ...readSaved(), [doc.id]: record }));
      setStatus({ state: "saved", at: record.at, url: out.url });
      return record;
    } catch (e) { setStatus(e.auth ? { state: "auth" } : { state: "error", message: e.message }); throw e; }
  }
  saveRef.current = saveNow;
  useEffect(() => { const prev = readSaved()[doc.id]; setStatus(prev ? { state: "saved", at: prev.at, url: prev.url } : { state: "idle" }); }, [doc.id]);
  useEffect(() => {
    const justFinished = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (!enabled || !driveConnected() || busy || !doc.title?.trim() || !doc.body?.trim()) return;
    if (readSaved()[doc.id]?.sig === signature(doc)) return;
    const t = setTimeout(() => saveRef.current?.().catch(() => {}), justFinished ? 4000 : 60000);
    return () => clearTimeout(t);
  }, [enabled, busy, doc.id, doc.title, doc.body]);
  return { status, saveNow, pending: () => readSaved()[doc.id]?.sig !== signature(doc) };
}

const GROUPS = [["all", "全部", Layers], ["month", "依月份", CalendarDays], ["column", "依專欄", Newspaper]];

export default function ArchivePanel({ doc, autosave, onClose }) {
  const [connected, setConnected] = useState(driveConnected() && driveReady());
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [info, setInfo] = useState("");
  const [articles, setArticles] = useState(null), [query, setQuery] = useState(""), [group, setGroup] = useState("all");
  const [open, setOpen] = useState(null);
  useEffect(() => { prepareDrive(); }, []);
  useEffect(() => { if (connected && !articles) load(); }, [connected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const esc = e => { if (e.key === "Escape") open ? setOpen(null) : onClose(); }; addEventListener("keydown", esc); return () => removeEventListener("keydown", esc); }, [open, onClose]);

  async function load() {
    setBusy(true); setError("");
    try { setArticles(await listDriveArticles()); } catch (e) { if (e.auth) setConnected(false); setError(e.message); }
    finally { setBusy(false); }
  }
  function connect() {
    setError(""); setInfo("");
    // 同步呼叫：先開授權視窗，再處理後續（iOS Safari 才不會擋）。
    requestDriveToken().then(async () => {
      await ensureDriveFolders();
      setConnected(true); setInfo(`已連接 Google 雲端硬碟，並建立資料夾「${ZONE_FOLDER}／${PROJECT_FOLDER}」，文章會存在這裡。`);
      if (autosave.pending() && doc?.title?.trim() && doc?.body?.trim()) await autosave.saveNow().catch(() => {});
    }).catch(e => setError(e.message));
  }
  async function openArticle(a) {
    setOpen({ ...a, loading: true }); setError("");
    try { setOpen({ ...a, text: await readDriveArticle(a.id) }); }
    catch (e) { setOpen(null); setError(e.message); if (e.auth) setConnected(false); }
  }
  async function saveCurrent() {
    setError(""); setInfo("");
    try { await autosave.saveNow(true); setInfo("目前文章已存到 Google 雲端硬碟。"); setArticles(null); load(); }
    catch (e) { setError(e.message); if (/過期|連接/.test(e.message)) setConnected(false); }
  }

  const term = query.trim();
  const shown = (articles || []).filter(a => !term || a.title.includes(term) || a.date.includes(term) || a.column.includes(term));
  const groups = group === "all" ? [["全部文章", shown]] : Object.entries(shown.reduce((acc, a) => { const k = group === "month" ? `${a.date.slice(0, 4)} 年 ${Number(a.date.slice(5, 7))} 月` : a.column; (acc[k] ||= []).push(a); return acc; }, {}));
  const canSaveDoc = doc?.title?.trim() && doc?.body?.trim();
  const s = autosave.status;

  return createPortal(
    <div className="wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="archive-title" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="wizard-card archive-card">
        <header className="wizard-head">
          <span className="wizard-badge"><Cloud size={18}/></span>
          <div>
            <h2 id="archive-title">文章紀錄</h2>
            <p>自動存到 Google 雲端硬碟「{ZONE_FOLDER}／{PROJECT_FOLDER}」，每篇一份 Google 文件</p>
          </div>
          <button className="wizard-close" aria-label="關閉" onClick={onClose}><X size={18}/></button>
        </header>

        {!connected && <section className="wizard-body archive-connect">
          <div className="archive-hero"><Cloud size={34}/></div>
          <h3>{driveConnected() ? "重新連接 Google 雲端硬碟" : "連接 Google 雲端硬碟"}</h3>
          <p className="wizard-muted">{driveConnected() ? "為了安全，Google 授權約 1 小時後會過期，點一下即可續用；尚未存的文章會立刻補存。" : "按下按鈕後，在 Google 視窗選擇你的帳號並允許。這個網站只能看到它自己建立的文件，碰不到你雲端硬碟裡的其他檔案。"}</p>
          {!driveConnected() && <p className="archive-note">第一次會看到「Google 尚未驗證這個應用程式」：這是因為這是你自己建立的私人應用程式，請按「繼續」。</p>}
          {error && <p className="wizard-error" role="alert">{error}</p>}
          <button type="button" className="wizard-primary archive-google" onClick={connect}><img src="https://www.gstatic.com/images/branding/product/1x/drive_2020q4_48dp.png" alt="" width="20" height="20"/>{driveConnected() ? "重新連接 Google" : "連接 Google 雲端硬碟"}</button>
          <span className="wizard-secure"><ShieldCheck size={15}/>權限僅限「本網站建立的檔案」</span>
        </section>}

        {connected && !open && <section className="wizard-body">
          <div className="archive-current">
            <div><b>目前文章</b><span>{canSaveDoc ? doc.title : "尚未有標題與正文"}</span>
              <small>{s.state === "saving" ? "存檔中…" : s.state === "saved" ? `已存檔 ${new Date(s.at).toLocaleString("zh-TW", { hour12: false })}` : s.state === "error" ? `存檔失敗：${s.message}` : "全文完成後會自動存檔"}</small></div>
            <button type="button" className="wizard-primary" disabled={!canSaveDoc || s.state === "saving"} onClick={saveCurrent}><CloudUpload size={16}/>立即存檔</button>
          </div>
          <div className="archive-tabs" role="tablist" aria-label="文章分組方式">
            {GROUPS.map(([id, label, Icon]) => <button key={id} type="button" role="tab" aria-selected={group === id} className={group === id ? "on" : ""} onClick={() => setGroup(id)}><Icon size={15}/>{label}</button>)}
          </div>
          <div className="archive-bar">
            <label className="archive-search"><Search size={15}/><input placeholder="搜尋標題、日期或專欄" value={query} onChange={e => setQuery(e.target.value)}/></label>
            <button type="button" className="wizard-ghost" onClick={load} disabled={busy} title="重新整理"><RefreshCw size={15} className={busy ? "spin" : ""}/></button>
            <button type="button" className="wizard-ghost" onClick={() => { disconnectDrive(); setConnected(false); setArticles(null); }} title="中斷 Google 連線"><LogOut size={15}/></button>
          </div>
          {info && <p className="wizard-ok"><Check size={16}/>{info}</p>}
          {error && <p className="wizard-error" role="alert">{error}</p>}
          {!articles && busy && <p className="wizard-check"><Loader2 size={15} className="spin"/>正在讀取雲端硬碟上的文章…</p>}
          {articles && !shown.length && <p className="wizard-muted archive-empty"><FileText size={16}/>{articles.length ? "沒有符合搜尋的文章。" : "還沒有存檔的文章。寫好第一篇後會自動出現在這裡。"}</p>}
          <div className="archive-list">
            {groups.map(([name, items]) => <div key={name} className="archive-month">
              <h4>{name}<span>{items.length} 篇</span></h4>
              {items.map(a => <button type="button" key={a.id} className="archive-item" onClick={() => openArticle(a)}>
                <span className="archive-date">{a.date.slice(5).replace("-", "/")}</span>
                <span className="archive-title">{a.title}</span>
                {group !== "column" && <span className="archive-tag">{a.column}</span>}
                <FileText size={15} aria-hidden="true"/>
              </button>)}
            </div>)}
          </div>
        </section>}

        {connected && open && <section className="wizard-body">
          <div className="archive-bar">
            <button type="button" className="wizard-ghost" onClick={() => setOpen(null)}><ArrowLeft size={16}/>返回列表</button>
            <span/>
            {open.text && <button type="button" className="wizard-ghost" onClick={() => navigator.clipboard?.writeText(open.text).then(() => setInfo("已複製全文。"))}><Copy size={15}/>複製</button>}
            <a className="wizard-ghost" href={open.url} target="_blank" rel="noreferrer"><ExternalLink size={15}/>用 Google 文件開啟</a>
          </div>
          {info && <p className="wizard-ok"><Check size={16}/>{info}</p>}
          <article className="archive-reader">{open.loading ? <p className="wizard-check"><Loader2 size={15} className="spin"/>讀取中…</p> : (open.text || "").split(/\n\s*\n|\r?\n/).filter(x => x.trim()).map((p, i) => i === 0 ? <h2 key={i}>{p.trim()}</h2> : <p key={i}>{p.trim()}</p>)}</article>
        </section>}
      </div>
    </div>,
    document.body,
  );
}
