import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Cloud, CloudUpload, Github, ExternalLink, Loader2, X, ArrowLeft, ClipboardPaste, Copy, RefreshCw, Settings2, FileText, ShieldCheck, Check, Search } from "lucide-react";
import { verifyArchive, saveProviders, listArchive, readArchive, saveToArchive } from "../lib/host-bridge.mjs";

const TOKEN = /^(github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{30,})$/;
const SAVED = "qingbao-archive-saved-v1";
const guessOwner = () => (/^([a-z0-9-]+)\.github\.io$/i.exec(globalThis.location?.hostname || "") || [])[1] || "";
const signature = doc => `${doc.title}\u0000${doc.body}`;
const readSaved = () => { try { return JSON.parse(localStorage.getItem(SAVED) || "{}") || {}; } catch { return {}; } };

/** 全文寫好後自動存到 GitHub：生成剛結束 4 秒後存；手動修改則停手 60 秒後存。 */
export function useArchiveAutosave({ ready, doc, busy, model, toMarkdown }) {
  const [status, setStatus] = useState({ state: "idle" });
  const wasBusy = useRef(busy);
  const saveRef = useRef(null);
  async function saveNow(force = false) {
    if (!doc.title?.trim() || !doc.body?.trim()) throw Error("文章需要標題與正文才能存到雲端。");
    const sig = signature(doc), saved = readSaved();
    if (!force && saved[doc.id]?.sig === sig) return saved[doc.id];
    setStatus({ state: "saving" });
    try {
      const out = await saveToArchive(doc, toMarkdown(doc), model);
      const record = { sig, at: new Date().toISOString(), url: out.url, path: out.path };
      localStorage.setItem(SAVED, JSON.stringify({ ...readSaved(), [doc.id]: record }));
      setStatus({ state: "saved", at: record.at, url: out.url });
      return record;
    } catch (e) { setStatus({ state: "error", message: e.message }); throw e; }
  }
  saveRef.current = saveNow;
  useEffect(() => {
    const prev = readSaved()[doc.id];
    setStatus(prev ? { state: "saved", at: prev.at, url: prev.url } : { state: "idle" });
  }, [doc.id]);
  useEffect(() => {
    const justFinished = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (!ready || busy || !doc.title?.trim() || !doc.body?.trim()) return;
    if (readSaved()[doc.id]?.sig === signature(doc)) return;
    const t = setTimeout(() => saveRef.current?.().catch(() => {}), justFinished ? 4000 : 60000);
    return () => clearTimeout(t);
  }, [ready, busy, doc.id, doc.title, doc.body]);
  return { status, saveNow };
}

function renderMarkdown(md) {
  return md.split(/\n{2,}/).map((block, i) => {
    const h = /^(#{1,3})\s+(.*)$/.exec(block.trim());
    if (h) return React.createElement(`h${h[1].length + 1}`, { key: i }, h[2]);
    return <p key={i}>{block.trim()}</p>;
  });
}

export default function ArchivePanel({ github, doc, autosave, onConfigured, onClose }) {
  const ready = github?.ready;
  const [view, setView] = useState(ready ? "list" : "setup");
  const [repo, setRepo] = useState(github?.repo || (guessOwner() ? `${guessOwner()}/qingbao-articles` : ""));
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [info, setInfo] = useState("");
  const [articles, setArticles] = useState(null), [query, setQuery] = useState("");
  const [open, setOpen] = useState(null);
  const cleanToken = token.replace(/\s+/g, "");

  async function load() {
    setBusy(true); setError("");
    try { setArticles((await listArchive()).articles); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (view === "list" && !articles) load(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const esc = e => { if (e.key === "Escape") open ? setOpen(null) : onClose(); }; addEventListener("keydown", esc); return () => removeEventListener("keydown", esc); }, [open, onClose]);

  async function connect() {
    setBusy(true); setError(""); setInfo("");
    try {
      const r = await verifyArchive(cleanToken, repo.trim());
      const saved = await saveProviders({}, true, { github: { token: cleanToken, repo: r.repo } });
      onConfigured?.(saved);
      setToken(""); setRepo(r.repo);
      setInfo(r.private ? "已連接私人儲存庫，之後每篇文章寫好會自動存檔。" : "已連接，但這個儲存庫是「公開」的：任何人都看得到你的文章，建議到 GitHub 改成 Private。");
      setArticles(null); setView("list");
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function openArticle(a) {
    setOpen({ ...a, loading: true }); setError("");
    try { setOpen({ ...a, markdown: (await readArchive(a.path)).markdown }); }
    catch (e) { setOpen(null); setError(e.message); }
  }
  async function saveCurrent() {
    setError(""); setInfo("");
    try { await autosave.saveNow(true); setInfo("目前文章已存到 GitHub。"); setArticles(null); load(); }
    catch (e) { setError(e.message); }
  }
  async function paste() { try { setToken((await navigator.clipboard.readText()).trim()); } catch { setError("瀏覽器不允許讀取剪貼簿，請在欄位中按 ⌘V 貼上。"); } }

  const shown = (articles || []).filter(a => !query.trim() || a.title.includes(query.trim()) || a.date.includes(query.trim()));
  const months = shown.reduce((acc, a) => { const k = a.date.slice(0, 7) || "其他"; (acc[k] ||= []).push(a); return acc; }, {});
  const canSaveDoc = doc?.title?.trim() && doc?.body?.trim();

  return createPortal(
    <div className="wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="archive-title" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="wizard-card archive-card">
        <div className="wizard-glow" aria-hidden="true"/>
        <header className="wizard-head">
          <span className="wizard-badge"><Cloud size={18}/></span>
          <div>
            <h2 id="archive-title">{view === "setup" ? "連接 GitHub 雲端存檔" : "文章紀錄"}</h2>
            <p>{view === "setup" ? "每篇文章寫好後，自動存進你的私人 GitHub 儲存庫。" : `存放在 ${github?.repo || repo}（每篇一個 Markdown 檔）`}</p>
          </div>
          <button className="wizard-close" aria-label="關閉" onClick={onClose}><X size={18}/></button>
        </header>

        {view === "setup" && <section className="wizard-body">
          <ol className="archive-steps">
            <li>先確認 GitHub 上已有私人儲存庫 <b>{repo || "帳號/qingbao-articles"}</b>（已幫你建立好）。</li>
            <li>開啟 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">GitHub 建立權杖頁 <ExternalLink size={12}/></a>：
              <ul>
                <li>Token name 填「青報寫作室存檔」，Expiration 選 1 年。</li>
                <li>Repository access 選 <b>Only select repositories</b>，只勾 <b>qingbao-articles</b>。</li>
                <li>Permissions → Repository permissions → <b>Contents</b> 改成 <b>Read and write</b>。</li>
                <li>按最下方 Generate token，複製 <code>github_pat_</code> 開頭的整串。</li>
              </ul>
            </li>
            <li>回到這裡貼上，按「連接並儲存」。</li>
          </ol>
          <label className="wizard-label" htmlFor="archive-repo">儲存庫（帳號/名稱）</label>
          <input id="archive-repo" className="wizard-input" value={repo} onChange={e => setRepo(e.target.value)} placeholder="帳號/qingbao-articles" spellCheck="false" autoComplete="off"/>
          <label className="wizard-label" htmlFor="archive-token">GitHub 權杖</label>
          <div className={`wizard-key ${cleanToken ? (TOKEN.test(cleanToken) ? "ok" : "bad") : ""}`}>
            <input id="archive-token" type="password" autoComplete="off" spellCheck="false" placeholder="github_pat_…（整串貼上）" value={token} onChange={e => { setToken(e.target.value); setError(""); }} onKeyDown={e => { if (e.key === "Enter" && TOKEN.test(cleanToken)) connect(); }}/>
            <button type="button" className="wizard-paste" onClick={paste}><ClipboardPaste size={16}/>貼上</button>
          </div>
          {error && <p className="wizard-error" role="alert">{error}</p>}
          <footer className="wizard-actions">
            {ready ? <button type="button" className="wizard-ghost" onClick={() => setView("list")}><ArrowLeft size={16}/>返回紀錄</button> : <span className="wizard-secure"><ShieldCheck size={15}/>權杖與 Claude 金鑰一起加密存在這台裝置</span>}
            <button type="button" className="wizard-primary" disabled={!TOKEN.test(cleanToken) || !repo.trim() || busy} onClick={connect}>{busy ? <><Loader2 size={16} className="spin"/>檢查中…</> : <>連接並儲存<Check size={16}/></>}</button>
          </footer>
        </section>}

        {view === "list" && !open && <section className="wizard-body">
          <div className="archive-bar">
            <label className="archive-search"><Search size={15}/><input placeholder="搜尋標題或日期" value={query} onChange={e => setQuery(e.target.value)}/></label>
            <button type="button" className="wizard-ghost" onClick={load} disabled={busy} title="重新整理"><RefreshCw size={15} className={busy ? "spin" : ""}/></button>
            <button type="button" className="wizard-ghost" onClick={() => setView("setup")} title="雲端存檔設定"><Settings2 size={15}/></button>
          </div>
          <div className="archive-current">
            <div><b>目前文章</b><span>{canSaveDoc ? doc.title : "尚未有標題與正文"}</span>
              <small>{autosave.status.state === "saving" ? "存檔中…" : autosave.status.state === "saved" ? `已存檔 ${new Date(autosave.status.at).toLocaleString("zh-TW", { hour12: false })}` : autosave.status.state === "error" ? `存檔失敗：${autosave.status.message}` : "全文完成後會自動存檔"}</small></div>
            <button type="button" className="wizard-primary" disabled={!canSaveDoc || autosave.status.state === "saving"} onClick={saveCurrent}><CloudUpload size={16}/>立即存檔</button>
          </div>
          {info && <p className="wizard-ok"><Check size={16}/>{info}</p>}
          {error && <p className="wizard-error" role="alert">{error}</p>}
          {!articles && busy && <p className="wizard-check"><Loader2 size={15} className="spin"/>正在讀取 GitHub 上的文章…</p>}
          {articles && !articles.length && <p className="wizard-muted archive-empty"><FileText size={16}/>還沒有存檔的文章。寫好第一篇後會自動出現在這裡。</p>}
          <div className="archive-list">
            {Object.entries(months).map(([month, items]) => <div key={month} className="archive-month">
              <h4>{month.replace("-", " 年 ")} 月<span>{items.length} 篇</span></h4>
              {items.map(a => <button type="button" key={a.path} className="archive-item" onClick={() => openArticle(a)}>
                <span className="archive-date">{a.date.slice(5).replace("-", "/")}</span>
                <span className="archive-title">{a.title}</span>
                <FileText size={15} aria-hidden="true"/>
              </button>)}
            </div>)}
          </div>
        </section>}

        {view === "list" && open && <section className="wizard-body">
          <div className="archive-bar">
            <button type="button" className="wizard-ghost" onClick={() => setOpen(null)}><ArrowLeft size={16}/>返回列表</button>
            <span/>
            {open.markdown && <button type="button" className="wizard-ghost" onClick={() => navigator.clipboard?.writeText(open.markdown).then(() => setInfo("已複製全文。"))}><Copy size={15}/>複製</button>}
            <a className="wizard-ghost" href={open.url} target="_blank" rel="noreferrer"><Github size={15}/>在 GitHub 開啟</a>
          </div>
          {info && <p className="wizard-ok"><Check size={16}/>{info}</p>}
          <article className="archive-reader">{open.loading ? <p className="wizard-check"><Loader2 size={15} className="spin"/>讀取中…</p> : renderMarkdown(open.markdown || "")}</article>
        </section>}
      </div>
    </div>,
    document.body,
  );
}
