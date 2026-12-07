import React, { useEffect, useState, useRef } from "react";
import {
  Search,
  Layers3,
  PenLine,
  Send,
  Check,
  FolderOpen,
  FileDown,
  ArrowUpRight,
  X,
  ShieldCheck,
  Sparkles,
  History,
  Upload,
  Download,
  Settings2,
  Activity,
  Pause,
  Play,
  RefreshCw,
  MessageCircle,
  Square,
  BookOpen,
  Sun,
  Moon,
  ChevronRight,
  CircleCheck,
  FileText,
  Cloud,
  Lock,
  RotateCcw,
  Maximize2,
  Minimize2,
  ChevronsUp,
  ChevronsDown,
  KeyRound,
  LayoutGrid,
  PanelRightClose,
  PanelRightOpen,
  TriangleAlert,
  CircleAlert,
  Loader2,
  Plus,
  Undo2,
  PackageCheck,
  Wand2,
  Eraser,
  Feather,
  ListChecks,
  ArrowRight,
  Trash2,
  BookmarkCheck,
} from "lucide-react";
import AppearanceMenu, { useAppearance, FONTS } from "./components/AppearanceMenu.jsx";
import {
  defaultResearchRequest,
  conversationSummary,
} from "./lib/interaction.mjs";
import { jobPresentation } from "./lib/job-presentation.mjs";
import { useWorkspace } from "./lib/useWorkspace.jsx";
import { Button, Field, Dialog, Notice, Confirm } from "./components/UI.jsx";
import QualityReviewPanel from "./components/QualityReviewPanel.jsx";
import {
  makeDoc,
  uid,
  countWords,
  paragraphs,
  submission,
  snapshot,
  fingerprint,
  parseBackup,
  safeUrl,
  outlineTemplate,
} from "./lib/core.mjs";
import {
  emptyWorkflow,
  briefSignature,
  topicSignature,
  planSignature,
  articleSignature,
  workflowStatus,
} from "./lib/workflow-state.mjs";
import {
  researchData,
  topicDocument,
  AUTHOR,
  inspectPlanningTitle,
} from "./lib/collaboration.mjs";
import { lintEditorial, lintSummary } from "./lib/editorial-standard.mjs";
/** 候選卡片上的青年日報查重狀態。 */
const duplicateLabel = dup => {
  const n = String(dup?.urls || "").split("\n").filter(Boolean).length;
  const note = dup?.note && dup.risk !== "pending" ? `；${dup.note}` : "";
  return dup?.risk === "high" ? `青年日報已寫過同一事件（${n} 篇）${note}`
    : dup?.risk === "medium" ? `青年日報有相近題材（${n} 篇）${note}`
    : dup?.risk === "low" ? `青年日報查重：未見同一事件的評論${note}`
    : /已關閉青年日報查重/.test(dup?.note || "") ? "未查重（已關閉青年日報查重）；投稿前請自行搜尋確認"
    : /模型判定重複/.test(dup?.note || "") ? "青年日報可能寫過相近題材，但沒有取得可核對的網址；投稿前請自行搜尋確認"
    : "青年日報查重：尚未完成，投稿前請自行搜尋確認";
};
import A4Editor from "./components/A4Editor.jsx";
import { duplicateCheckEnabled, setDuplicateCheck } from "./browser/duplicate-pref.mjs";
import { cloud, browserMode, getProviders, saveProviders, testProviderConnection, saveLocalExport, unlockProviders, lockProviders } from "./lib/host-bridge.mjs";
import InlinePlan from "./components/InlinePlan.jsx";
import KeySetupWizard from "./components/KeySetupWizard.jsx";
import ArchivePanel, { useArchiveAutosave } from "./components/ArchivePanel.jsx";
import LiveActivity, { WritingProgress } from "./components/LiveActivity.jsx";
import EntryGate from "./components/EntryGate.jsx";
import BrandMark from "./components/BrandMark.jsx";
import Mascot from "./components/Mascot.jsx";
import WorkScene from "./components/WorkScene.jsx";
import { subscribeLive } from "./lib/live-feed.mjs";
import { exportSignature } from "./lib/export-contract.mjs";
import ProviderRelayPanel, { ProviderSettingsEntry } from "./components/ProviderRelayPanel.jsx";
import { normalizeProviderOrder, reorderProvider, providerSaveDraft } from "./lib/provider-order.mjs";


const fresh = () => ({ ...makeDoc(), collaboration: emptyWorkflow() });
const taskNames = {
  searching: "搜尋回報",
  sources: "已找到來源",
  outlining: "大綱回報",
  writing: "撰稿回報",
  checking: "核對回報",
  message: "AI 回覆",
};
const clock = (value) =>
  new Date(value).toLocaleTimeString("zh-TW", {
    hour: "2-digit",
    minute: "2-digit",
  });
const savedMotion = () => {
  try {
    return localStorage.getItem("qingbao-motion") !== "off";
  } catch {
    return true;
  }
};
function IconButton({ icon: Icon, label, ...props }) {
  return (
    <button className="icon-btn" title={label} aria-label={label} {...props}>
      <Icon size={16} />
    </button>
  );
}
function PanelTitle({ icon: Icon, kicker, title, children, onReset }) {
  return (
    <header className="panel-title">
      <div className="panel-name">
        <span className="panel-icon">
          <Icon size={17} />
        </span>
        <div>
          {kicker && <span className="panel-kicker">{kicker}</span>}
          <h2>{title}</h2>
        </div>
      </div>
      <div className="panel-actions">{children}{onReset && <button type="button" className="panel-reset" title="重設此方塊：還原大小與欄寬（也可雙擊分隔線）" aria-label={`重設${title}方塊大小`} onClick={onReset}><RotateCcw size={14}/><span>重設</span></button>}</div>
    </header>
  );
}
function Blank({ icon: Icon, title, children }) {
  return (
    <div className="panel-empty">
      <Icon size={24} />
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}

function WordLimitInput({ value, min, max, onCommit, onInvalid }) {
  const [input, setInput] = useState(String(value));
  const [error, setError] = useState("");
  useEffect(() => setInput(String(value)), [value]);
  const commit = () => {
    const next = Number(input);
    if (!input.trim() || !Number.isInteger(next) || next < min || next > max) {
      setInput(String(value));
      const message = `請輸入 ${min}–${max} 的整數；原設定已保留。`;
      setError(message);
      onInvalid(message);
      return;
    }
    if (next !== value) onCommit(next);
  };
  return <><input type="number" min={min} max={max} value={input}
    onChange={e => { setError(""); setInput(e.target.value); }} onBlur={commit}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    {error && <span className="field-hint" role="alert">{error}</span>}</>;
}


export function CandidateTopics({ research, selectedIndex = -1, disabled = false, onChoose }) {
  const topics = research?.topics || [];
  const selected = selectedIndex >= 0 && selectedIndex < topics.length;
  const topicButton = (topic, index) => <button key={index} type="button" disabled={disabled}
    className={"topic-option " + (selectedIndex === index ? "chosen " : "") + (research.recommendation?.index === index ? "recommended" : "")}
    onClick={() => onChoose(index)}>
    <span>{index + 1}</span><div><b>{research.recommendation?.index === index && <mark>推薦</mark>}{topic.title}</b><small>{topic.angle}</small><em>{selectedIndex === index ? "已選定" : "選用並規劃"}</em></div>{selectedIndex === index ? <Check size={14}/> : <ChevronRight size={14}/>}
  </button>;
  return <div className="topic-selection" aria-label="候選主題">
    <h3 className="topics-heading">{selected ? "已選主題" : "候選主題 · 選用後規劃"}{!selected && <span>{topics.length}</span>}</h3>
    {!selected && research?.recommendation && <div className="recommendation"><Sparkles size={15}/><div><b>建議選第 {research.recommendation.index + 1} 題</b><p>{research.recommendation.reason}</p></div></div>}
    {!!topics.length && (selected ? <>
      <div className="selected-topic"><b>{topics[selectedIndex].title}</b><span><Check size={12}/>已選定</span></div>
      <details className="topic-switcher"><summary>更換主題 <ChevronRight size={12}/></summary><div className="topic-options">{topics.map(topicButton)}</div></details>
    </> : <div className="topic-options">{topics.map(topicButton)}</div>)}
  </div>;
}

export function JobRecovery({ presentation, busy, checkpointDetail, onRetry, onResume }) {
  if (!presentation?.recoveryLabel || presentation.active || busy) return null;
  return <div className="connection-help task-recovery" role="status"><span>{presentation.detail}{checkpointDetail && <small>{checkpointDetail}</small>}</span><span className="recovery-action">{presentation.recoverable ? <button type="button" onClick={presentation.recoveryAction === "retry" ? onRetry : onResume}>{presentation.recoveryLabel}</button> : presentation.retryWait ? `等待 ${presentation.retryWait} 秒後可續跑` : "目前無法續跑"}</span></div>;
}
export function JobStatusDetails({ presentation, task, quotaDetail }) {
  return <div className="job-status-details" role="status"><h3>{presentation.label}</h3><p>{presentation.detail}</p><dl><div><dt>任務</dt><dd>{task ? ({research:"研究候選主題",outline:"正式題目與大綱",draft:"撰寫全文",quality:"品質檢核",revise:"精修正文",discuss:"主題對話"}[task.action] || task.action) : "目前沒有執行中的任務"}</dd></div><div><dt>模型</dt><dd>{presentation.modelLabel || "尚未指定"}</dd></div>{presentation.attempt > 0 && <div><dt>嘗試</dt><dd>第 {presentation.attempt} 次</dd></div>}{presentation.deadlineAt && <div><dt>本次執行期限</dt><dd>{clock(presentation.deadlineAt)}</dd></div>}{quotaDetail && <div><dt>免費額度</dt><dd>{quotaDetail}</dd></div>}</dl>{presentation.recoveryLabel && <p>續跑或重試請使用主題對話下方的「{presentation.recoveryLabel}」。</p>}{presentation.active && <p>正在等待模型結果；要中止請按問小青輸入框右邊的停止鈕。</p>}</div>;
}

function useGuestQuotaRefresh({ guest, ready, identityId, job, refreshSession, onError }) {
  const latest = useRef({ refreshSession, onError });
  latest.current = { refreshSession, onError };
  useEffect(() => {
    if (!guest || !ready) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) return latest.current.refreshSession?.();
    }).catch(error => { if (active) latest.current.onError(error.message); });
    return () => { active = false; };
  }, [guest, ready, identityId, job?.id, job?.status]);
}

export default function Studio({ identity, quota, refreshSession, onSessionExit, onAccountSettings } = {}) {
  const anonymous = cloud && identity?.role === "guest";
  const guest = cloud && identity?.role !== "owner";
  const quotaLabel = quota ? `今日剩 ${quota.remaining} 次` : "免費AI每日限額";
  const quotaDetail = quota ? `此帳號入口每日 ${quota.limit} 次；全站今日剩 ${quota.sharedRemaining}／${quota.sharedLimit} 項任務、${quota.sharedCallsRemaining}／${quota.sharedCallsLimit} 次模型呼叫。台北時間每日重設。` : "全站共用免費額度，台北時間每日重設。";
  function openSessionPanel(panel) {
    if (panel === "providers") resetProviderDraft();
    setModal(panel);
    if (guest) refreshSession?.().catch(error => setNotice(error.message));
  }
  const taskRef = useRef(null);
  const feedRef = useRef(null),
    followFeed = useRef(true),
    feedAutoTop = useRef(0); // 程式自己捲到的位置；只有使用者往上捲離這裡才停止跟隨
  const state = useWorkspace(),
    { doc: d, library, updateDoc: patch } = state;
  const [exportDir, setExportDir] = useState("~/Desktop");
  const [previousDraft, setPreviousDraft] = useState(null);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [providers, setProviders] = useState([]), [apiKeys, setApiKeys] = useState({}), [freeConfirmed, setFreeConfirmed] = useState(false);
  const [providerEnabled, setProviderEnabled] = useState({}), [providerAccounts, setProviderAccounts] = useState({});
  const [providerOrder, setProviderOrder] = useState([]), [providerRemoved, setProviderRemoved] = useState({}), [providerSaving, setProviderSaving] = useState(false), [providerError, setProviderError] = useState("");
  const providerSnapshot = useRef(null), providerOperation = useRef(false);
  const [providerTestingId, setProviderTestingId] = useState(""), [providerTestResults, setProviderTestResults] = useState({});
  const [keyPin, setKeyPin] = useState(""), [unlockPin, setUnlockPin] = useState(""), [unlockError, setUnlockError] = useState(""), [unlocking, setUnlocking] = useState(false), [keyLocked, setKeyLocked] = useState(false), [unlockRemember, setUnlockRemember] = useState(true), [archiveInfo, setArchiveInfo] = useState(null), [gate, setGate] = useState(browserMode ? "loading" : "");
  function applyProviderConfig(value) {
    providerSnapshot.current = value;
    setProviders(value.providers || []);
    setFreeConfirmed(value.freeTierConfirmed === true);
    setProviderEnabled(Object.fromEntries((value.providers || []).map(p => [p.id,p.enabled])));
    setProviderOrder(normalizeProviderOrder(value.order,value.providers || []));
    setApiKeys({}); setProviderAccounts({}); setProviderRemoved({}); setProviderError(""); setKeyPin("");
    setKeyLocked(browserMode && value.locked === true);
    setArchiveInfo(value.github || null);
    setGate(!browserMode || !value.keySealed ? "" : value.needsPin ? "set" : value.locked ? "unlock" : "");
    if (browserMode && value.keySealed === false) setModal(current => current || "setup");
  }
  async function submitUnlock(event) {
    event?.preventDefault();
    if (unlocking) return;
    setUnlocking(true); setUnlockError("");
    try { applyProviderConfig(await unlockProviders(unlockPin, unlockRemember)); setUnlockPin(""); setModal(""); setNotice(unlockRemember ? "金鑰已解鎖，並記住這台裝置：下次打開會自動可用。" : "金鑰已解鎖；關閉或重新整理網頁後會自動上鎖。"); }
    catch (error) { setUnlockError(error.message); }
    finally { setUnlocking(false); }
  }
  function resetProviderDraft() {
    if (providerSnapshot.current) applyProviderConfig(providerSnapshot.current);
  }
  async function persistProviderDraft() {
    if (guest || providerOperation.current) return;
    providerOperation.current = true; setProviderSaving(true); setProviderError("");
    try {
      const draft = providerSaveDraft({keys:apiKeys,accounts:providerAccounts,enabled:providerEnabled,order:normalizeProviderOrder(providerOrder,providers),removed:providerRemoved});
      const saved = await saveProviders(draft.keys,freeConfirmed,browserMode ? {...draft.options,pin:keyPin} : draft.options);
      applyProviderConfig(saved); setProviderTestResults({}); setModal("");
      setNotice(cloud ? "API接力順序與設定已儲存；未變更的金鑰及帳號資料保留。" : browserMode ? "Claude 設定已儲存在此瀏覽器。" : "API接力順序與設定已儲存在本機。");
    } catch (error) { setProviderError(error.message); }
    finally { providerOperation.current = false; setProviderSaving(false); }
  }
  async function probeProvider(id) {
    if (guest || providerOperation.current) return;
    providerOperation.current = true; setProviderTestingId(id); setProviderError("");
    try {
      const response = await testProviderConnection(id);
      setProviderTestResults(values => ({...values,[id]:response.test}));
    } catch (error) {
      setProviderTestResults(values => ({...values,[id]:{id,status:"unavailable",description:error.message}}));
    } finally { providerOperation.current = false; setProviderTestingId(""); }
  }
  useEffect(() => { getProviders().then(applyProviderConfig).catch(() => setGate("")); }, []);
  useEffect(() => {
    if (!browserMode) return;
    let last = Date.now();
    const mark = () => { last = Date.now(); };
    const evs = ["pointerdown", "keydown", "wheel", "touchstart"];
    evs.forEach(e => addEventListener(e, mark, { passive: true }));
    const t = setInterval(() => {
      const cfg = providerSnapshot.current;
      if (cfg?.keySealed && !cfg.locked && !taskRef.current && Date.now() - last > 30 * 60 * 1000) lockNow();
    }, 30000);
    return () => { evs.forEach(e => removeEventListener(e, mark)); clearInterval(t); };
  }, []);
  async function lockNow() { try { applyProviderConfig(await lockProviders()); } catch {} }
  async function resetDevice() {
    // 忘記 PIN：連同本機草稿一起清除，避免他人藉「重設」看到你的稿件；GitHub 上的文章不受影響。
    try { await saveProviders({ claude: "" }, false, {}); } catch {}
    for (const k of ["qingbao-claude-db-v1", "qingbao-claude-providers-v1", "qingbao-archive-paths-v1", "qingbao-archive-saved-v1"]) { try { localStorage.removeItem(k); } catch {} }
    try { indexedDB.deleteDatabase("qingbao-device-vault"); } catch {}
    location.reload();
  }
  const [modal, setModal] = useState(""),
    [confirm, setConfirm] = useState(null),
    [notice, setNotice] = useState(""),
    [command, setCommand] = useState(""),
    [busy, setBusy] = useState(false),
    [stopBusy, setStopBusy] = useState(false),
    [motion, setMotion] = useState(savedMotion),
    [now, setNow] = useState(Date.now()),
    [theme, setTheme] = useState(() => {
      try {
        // Claude 版預設深色工作室；v2 鍵讓舊的「light」紀錄不再蓋過新預設。
        // Claude 版預設明亮；v3 鍵讓先前存的「dark」不再蓋過新預設。
        return localStorage.getItem(browserMode ? "qingbao-theme-v3" : "qingbao-theme") || (!browserMode && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      } catch {
        return "light";
      }
    }),
    [selection, setSelection] = useState(null),
    [revisionText, setRevisionText] = useState(""),
    [stage, setStage] = useState(0),
    [mobileView, setMobileView] = useState("stage"),
    [copilotOpen, setCopilotOpen] = useState(() => { try { return localStorage.getItem("qingbao-copilot-v3") !== "closed"; } catch { return true; } }),
    [askMode, setAskMode] = useState("task"),
    [copilotW, setCopilotW] = useState(() => { try { const n = Number(localStorage.getItem("qingbao-copilot-w-v1")); return n >= 300 && n <= 900 ? n : 0; } catch { return 0; } }),
    [authorNotes, setAuthorNotes] = useState(() => { try { const v = JSON.parse(localStorage.getItem("qingbao-author-notes-v1") || "[]"); return Array.isArray(v) ? v.filter(x => typeof x === "string").slice(-12) : []; } catch { return []; } }),
    [polishText, setPolishText] = useState(""),
    [fontScale, setFontScale] = useState(() => {
      try {
        const n = Number(localStorage.getItem("qingbao-font-scale-v8"));
        return n >= 0.7 && n <= 2 ? n : 1;
      } catch {
        return 1;
      }
    });
  const appearance = useAppearance();
  const prevStage = useRef(0);
  useEffect(() => { prevStage.current = stage; }, [stage]);
  const [cheer, setCheer] = useState("");
  const [dupCheck, setDupCheck] = useState(duplicateCheckEnabled);
  // 舊流程以「目前面板」切換焦點；新版改成切換步驟。
  const setActivePanel = id => { if (id === "outline") setStage(1); else if (id === "editor") setStage(2); };
  useEffect(() => { try { localStorage.setItem("qingbao-copilot-v3", copilotOpen ? "open" : "closed"); } catch {} }, [copilotOpen]);
  useEffect(() => { try { copilotW ? localStorage.setItem("qingbao-copilot-w-v1", String(copilotW)) : localStorage.removeItem("qingbao-copilot-w-v1"); } catch {} }, [copilotW]);
  useEffect(() => { try { localStorage.setItem("qingbao-author-notes-v1", JSON.stringify(authorNotes)); } catch {} }, [authorNotes]);
  const [topCollapsed, setTopCollapsed] = useState(() => { try { return localStorage.getItem("qingbao-top-collapsed-v1") === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("qingbao-top-collapsed-v1", topCollapsed ? "1" : "0"); } catch {} }, [topCollapsed]);
  useGuestQuotaRefresh({ guest, ready: state.ready, identityId: identity?.id, job: state.job, refreshSession, onError: setNotice });
  useEffect(() => {
    try {
      localStorage.setItem("qingbao-font-scale-v8", String(fontScale));
    } catch {}
  }, [fontScale]);
  useEffect(() => {
    try {
      localStorage.setItem(browserMode ? "qingbao-theme-v3" : "qingbao-theme", theme);
    } catch {}
    document.documentElement.dataset.theme = theme; // 讓掛在 body 的精靈也跟著主題
  }, [theme]);
  const w = d.collaboration || emptyWorkflow(),
    report = submission(d),
    flow = workflowStatus(d, report.blocking.length),
    research = w.researchFor === briefSignature(d) ? researchData(d) : null;
  const events =
    state.activity?.documentId === d.id ? state.activity.events : [];
  const task = state.pending?.documentId === d.id ? state.pending : null;
  const latest = [...events]
    .reverse()
    .find((e) => e.taskId === task?.id && e.kind === "progress");
  const lastReportAge = latest
    ? Math.max(0, Math.floor((now - new Date(latest.at).getTime()) / 1000))
    : 0;
  const response =
    state.lastResponse?.documentId === d.id ? state.lastResponse : null;
  const canEdit = state.ready && state.saveState !== "blocked" && !task && !busy;
  taskRef.current = task;
  const archive = useArchiveAutosave({ enabled: browserMode && state.ready, doc: d, busy: !!task || busy, model: providers.find(p => p.id === "claude")?.model || "", column: d.column || "", toMarkdown: async doc => (await import("./lib/export.mjs")).toMarkdown(doc) });
  const pw = (values) =>
    patch((x) => ({
      collaboration: { ...(x.collaboration || emptyWorkflow()), ...values },
    }));
  useEffect(() => {
    if (!task) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [task?.id]);
  useEffect(() => {
    setCommand("");
    setSelection(null);
    setRevisionText("");
    setSelectedCandidate(null);
    setActivePanel(null);
    followFeed.current = true;
  }, [d.id]);
  // 對話自動捲到底：等版面真的長高之後才捲（ResizeObserver），新訊息與工作卡片不會被截在視窗外。
  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    const follow = () => { if (followFeed.current) { feed.scrollTop = feed.scrollHeight; feedAutoTop.current = feed.scrollTop; } };
    const ro = new ResizeObserver(follow);
    // 對話框本身變矮（任務中輸入區多出狀態列、停止鍵、復原卡）也要跟到底，否則工作卡片下半部會被擠出視窗。
    ro.observe(feed);
    for (const child of feed.children) ro.observe(child);
    const mo = new MutationObserver(() => { for (const child of feed.children) ro.observe(child); follow(); });
    mo.observe(feed, { childList: true });
    follow();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [copilotOpen, mobileView]);
  // 新任務開始時一定跟到底，讓工作卡片完整出現；之後使用者往上捲才停止跟隨。
  useEffect(() => {
    if (!task?.id) return;
    followFeed.current = true;
    const feed = feedRef.current;
    if (feed) { feed.scrollTop = feed.scrollHeight; feedAutoTop.current = feed.scrollTop; }
  }, [task?.id]);
  const stageDoc = useRef(null);
  useEffect(() => {
    // AI 開始做哪一步，畫面就跟到哪一步；換稿件時回到該稿件目前該做的步驟。使用者自己切換的步驟不會被拉走。
    const mapped = task ? { research: 0, outline: 1, draft: 2, compose: 2, revise: 2, quality: 3 }[task.action] : undefined;
    if (mapped !== undefined) { setStage(mapped); if (mapped !== 0) setMobileView("stage"); }
    else if (stageDoc.current !== d.id) setStage(d.body.trim() ? 2 : d.topic.trim() || d.outline.length ? 1 : 0);
    stageDoc.current = d.id;
  }, [d.id, task?.id]);
  async function act(fn) {
    setNotice("");
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      setNotice(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const run = (action, text = command) =>
    act(async () => {
      if (!connected)
        throw Error(
          cloud ? "網路服務尚未就緒，請確認連線或重新登入；你的指令已保留。" : "本機服務尚未就緒，請確認啟動視窗仍在執行；你的指令已保留。",
        );
      await state.runTask(
        action,
        action === "research" && !text.trim()
          ? defaultResearchRequest(d.column, w.days)
          : text,
      );
      setCommand("");
    });
  const chooseTopic = (index) => act(async () => {
    const changed = topicDocument(d, research, index, true);
    if (changed.id !== d.id) state.addDoc(changed); else patch(changed);
    setSelectedCandidate({ documentId: changed.id, researchResult: changed.collaboration?.researchResult, index });
    setActivePanel("outline");
    await state.runTask("outline", `我已選用第${index + 1}個主題「${research.topics[index].title}」。請提供可編輯的題目、文章方向、四個小標題與八段規劃；系統自行比對命題及原文來源。先讓我確認大綱，暫不產生全文。`);
  });
  const approveTopic = () => act(async () => {
    await state.flush();
    const current = state.getCurrentDoc();
    const workflow = current.collaboration || emptyWorkflow();
    if (!workflow.request.trim() || !current.topic.trim() || !current.conflict.trim() || !current.sources.some(s => s.status !== "excluded"))
      throw Error("請先選定具有來源的主題，並填寫事件與分析問題。");
    patch({ collaboration: { ...workflow, briefApproved: briefSignature(current), topicApproved: topicSignature(current) } }, current.id);
    await state.flush();
  });
  const approveOutline = () => {
    if (!flow.selected || !d.title.trim() || !d.thesis.trim() || d.sectionHeadings?.length !== 4 || d.sectionHeadings.some(x => !x.trim()) || d.outline.length !== 8 || d.outline.some(x => !x.note.trim()))
      return setNotice("請先確認題目與文章方向，完成四個小標題、各兩段的規劃。");
    setConfirm({
      title: "核准這份大綱",
      message: "正文將依目前題目、文章方向與八段安排撰寫。修改材料後需要重新核准。",
      label: "核准大綱",
      onConfirm: async () => {
        await state.flush();
        const current = state.getCurrentDoc();
        if (current.id !== d.id || !workflowStatus(current).selected || !current.title.trim() || !current.thesis.trim() || current.sectionHeadings?.length !== 4 || current.sectionHeadings.some(x => !x.trim()) || current.outline.length !== 8 || current.outline.some(x => !x.note.trim()))
          throw Error("題目或大綱已變更，請確認目前規劃後重新核准。");
        patch({ collaboration: { ...(current.collaboration || emptyWorkflow()), outlineApproved: planSignature(current), finalAccepted: "" } }, current.id);
        await state.flush();
        setNotice("大綱已核准，按「開始撰寫全文」繼續。");
      },
    });
  };
  const draftPrompt = "依作者目前修改並核准的大綱與來源撰寫全文，四個小標題、每大段兩個自然段，共八段；每完成一大段回報累積預覽。保留作者調整的方向，不代替作者定稿。";
  const startDraft = event => {
    event?.stopPropagation();
    setActivePanel("editor");
    if (d.body.trim()) {
      setConfirm({ title: "重新撰寫全文", message: "目前正文會保留在版本紀錄；新全文仍須由你審閱。", label: "重新撰寫", onConfirm: () => run("draft", draftPrompt) });
      return;
    }
    return run("draft", draftPrompt);
  };
  const rewritePlan = text => {
    if (task) {
      setConfirm({
        title: "取消目前寫作並重新規劃",
        message: "已保存的正文與來源會保留。取消這次任務後，系統依目前題目重新提出可編輯大綱，再由你核准。",
        label: "取消並重新規劃",
        onConfirm: async () => {
          await state.replaceTask("outline", text);
          setActivePanel("outline");
        },
      });
      return;
    }
    return run("outline", text);
  };
  function logout() {
    const exit = () => act(async () => { await state.flush(); await onSessionExit("logout"); setModal(""); });
    if (anonymous) setConfirm({ title: "結束訪客入口", message: "結束後再次進入會建立新的訪客稿庫，請先下載完整備份", label: "結束訪客入口", onConfirm: exit });
    else exit();
  }
  async function exportLocal(format, mode="review") {
    await act(async () => {
      const current = await state.flush();
      if (cloud || browserMode) {
        const { exportWord, exportMarkdown } = await import("./lib/export.mjs");
        const outcome = format === "md" ? await exportMarkdown(current) : await exportWord(current, mode);
        setNotice(outcome === "saved" ? "文件已由瀏覽器儲存。" : "文件已交由瀏覽器下載，請查看下載項目。");
        setModal("");
        return;
      }
      const result = await saveLocalExport({documentId:current.id,fingerprint:exportSignature(current),format,mode,directory:exportDir});
      setNotice(`已儲存：${result.path}`);
      setModal("");
    });
  }
  async function backup(rescue = false) {
    await act(async () => {
      const { downloadBlob } = await import("./lib/export.mjs");
      if (!rescue && state.saveState !== "blocked") await state.flush();
      const raw = rescue
        ? state.readRecovery()
        : JSON.stringify(state.getCurrentLibrary(), null, 2);
      if (!raw) throw Error("目前沒有緊急副本。");
      downloadBlob(
        new Blob([raw], { type: "application/json" }),
        rescue ? "青報_未儲存副本.json" : "青報寫作室_完整備份.json",
      );
    });
  }
  async function importFile(file, kind) {
    if (!file) return;
    await act(async () => {
      if (kind === "backup") {
        const data = parseBackup(await file.text());
        if (library.documents.length + data.documents.length > 100)
          throw Error("匯入後超過100篇。");
        const docs = data.documents.map((x) => ({
          ...x,
          id: uid(),
          collaboration: {
            ...(x.collaboration || emptyWorkflow()),
            briefApproved: "",
            topicApproved: "",
            outlineApproved: "",
            finalAccepted: "",
            quality: null,
          },
        }));
        state.setLibrary((p) => ({
          ...p,
          documents: [...docs, ...p.documents],
          activeId: docs[0].id,
        }));
      } else {
        const body = await (await import("./lib/export.mjs")).extractFile(file);
        setConfirm({
          title: "匯入正文",
          message: "會先保存目前正文，再匯入新文字。",
          onConfirm: () =>
            patch((x) => ({ body, history: snapshot(x, "匯入正文前") })),
        });
      }
    });
  }
  const sources = d.sources
    .filter((s) => s.status !== "excluded")
    .map((s) => ({ ...s }));
  for (const s of research?.sources || [])
    if (!sources.some((x) => x.url === s.url))
      sources.push({ ...s, status: "candidate" });
  for (const e of events)
    for (const s of e.sources || [])
      if (!sources.some((x) => x.url === s.url))
        sources.push({ ...s, status: "reported" });
      else {
        const found = sources.find((x) => x.url === s.url);
        if (!found.excerpt && s.excerpt)
          Object.assign(found, { excerpt: s.excerpt });
      }
  const connected = state.connected;
  const conversation = events;
  const progress = events.filter((e) => e.kind === "progress");
  const currentJob = state.job?.taskId === task?.id || (!task && events.some(e => e.taskId === state.job?.taskId)) ? state.job : null;
  const repairPreview = task?.action === "outline" && currentJob?.planningPreview?.status === "unvalidated" ? currentJob.planningPreview : null;
  const planPreview = repairPreview || (task
    ? [...events].reverse().find((e) => e.taskId === task.id && e.plan)?.plan
    : null);
  const planDoc = planPreview
    ? {
        ...d,
        ...planPreview,
        title: planPreview.titles?.[0] || d.title,
        thesis: planPreview.thesis,
        outline: planPreview.outline,
        claims: (planPreview.claims || []).map((c, i) => ({
          ...c,
          id: `preview-${i}`,
          sourceIds: (c.sourceUrls || [])
            .map((u) => d.sources.find((s) => s.url === u)?.id)
            .filter(Boolean),
        })),
      }
    : d;
  const preview = task
    ? [...events].reverse().find((e) => e.taskId === task.id && e.preview)
        ?.preview
    : null;
  const delivery = state.delivery?.documentId === d.id ? state.delivery : null;
  const activeDelivery = task && delivery?.taskId === task.id ? delivery : null;
  const presentation = jobPresentation({
    task,
    latest,
    now,
    delivery: activeDelivery,
    research,
    selected: flow.selected,
    hasPlan: d.outline.length === 8,
    planned: flow.planned,
    hasBody: !!d.body,
    clarification: state.clarification,
    job: currentJob,
  });
  const paused = !!task && ["paused", "failed"].includes(currentJob?.status);
  const canReplan = state.ready && state.saveState !== "blocked" && connected && !busy && flow.selected && !task;
  const groupsCompleted = Math.max(0, Math.min(4, Number(currentJob?.checkpoint?.sectionsCompleted) || 0));
  const pausedDraft = paused && ["draft", "compose"].includes(task.action);
  const checkpoint = currentJob?.checkpoint || {};
  const resumeGroup = checkpoint.resumeGroup || checkpoint.failedGroup || (groupsCompleted < 4 ? groupsCompleted + 1 : null);
  const pausedDraftDetail = pausedDraft ? `${["total-length", "draft-total-length"].includes(checkpoint.failureStage) ? "全文字數檢查暫停" : resumeGroup ? `第 ${resumeGroup} 大段暫停` : "全文檢查暫停"}；已保留 ${groupsCompleted} 組、${groupsCompleted * 2} 段。${resumeGroup ? `續跑將從第 ${resumeGroup} 大段繼續。` : "續跑將繼續全文檢查。"}` : "";
  const statusText = presentation.label;
  const currentStep = flow.reviewed ? 3 : flow.drafted ? 3 : flow.planned ? 2 : flow.selected ? 1 : 0;
  const chosenIndex = selectedCandidate?.documentId === d.id && selectedCandidate?.researchResult === w.researchResult ? selectedCandidate.index : (research?.topics || []).findIndex(t => t.event === d.topic);
  const submitSelection = () =>
    act(async () => {
      await state.runTask("revise", revisionText, selection);
      setSelection(null);
      setRevisionText("");
    });
  const panelFocus = (id) => ({
    "data-panel": id,
    onClick: () => setActivePanel(id),
    onFocusCapture: () => setActivePanel(id),
  });
  const clearWorkspace = () => act(async () => {
    const previous = d.id;
    await state.restartWorkspace();
    setPreviousDraft(previous);
    setCommand(""); setSelection(null); setRevisionText("");
    setModal("");
    setNotice("已清空重來；上一稿已保存，可按「復原上一稿」。");
  });
  // ===== 第十一版「編輯台」：一次只看目前步驟，右側常駐 AI 編輯 =====
  const shownBody = preview?.body ?? d.body;
  const words = countWords(shownBody), paraCount = paragraphs(shownBody).length;
  const wordsOk = words >= d.minWords && words <= d.maxWords;
  const hasBody = !!d.body.trim();
  const writing = !!task && ["draft", "compose", "revise"].includes(task.action);
  const titleCheck = inspectPlanningTitle(planDoc.title, d.column);
  const lint = hasBody ? lintEditorial(d.body, { column: d.column, taiwanMode: !!d.taiwanMode }) : [];
  const hardLint = lint.filter(i => i.hard);
  const outlineReady = !!d.title.trim() && !!d.thesis.trim() && d.sectionHeadings?.length === 4 && d.sectionHeadings.every(x => x.trim()) && d.outline.length === 8 && d.outline.every(x => x.note.trim());
  const planFilled = (planDoc.outline || []).filter(p => p.note?.trim()).length;
  const planReadonly = !canEdit || !!planPreview;
  const hasPlanArea = !!(d.topic.trim() || d.outline.length || hasBody || planPreview);
  const stageInfo = [
    ["選題", "寫下想評論的方向，小青會查近期新聞，提出五個候選主題。"],
    ["大綱", "題目、文章方向與四大段八小段都在這一頁；直接改字，改好按右下角核准。"],
    ["全文", "依核准的大綱撰寫並自動潤飾；可以直接改字，或圈選一段請小青修。"],
    ["交付", "系統逐項檢查，全部通過並由你確認最終稿後，即可下載投稿用 Word。"],
  ];
  const stageLock = [
    "",
    hasPlanArea ? "" : "請先在「選題」選定一個主題",
    hasBody || flow.planned || writing ? "" : "請先在「大綱」核准大綱",
    hasBody ? "" : "全文完成後才能交付",
  ];
  const stageDone = [flow.selected, flow.planned, flow.drafted, flow.accepted];
  const stageBusy = task ? { research: 0, outline: 1, draft: 2, compose: 2, revise: 2, quality: 3 }[task.action] : -1;
  const setPlan = value => { if (!planReadonly) patch(value); };
  const setHeading = (index, value) => { const next = [...(d.sectionHeadings || [])]; while (next.length <= index) next.push(""); next[index] = value; setPlan({ sectionHeadings: next }); };
  const setOutlineNote = (index, note) => { const next = d.outline.length ? [...d.outline] : outlineTemplate(); while (next.length <= index) next.push({ ...outlineTemplate()[next.length] }); next[index] = { ...next[index], note }; setPlan({ outline: next }); };
  const approveAndDraft = () => {
    if (!flow.selected) return setNotice("事件或分析問題改過了，請先按上方「確認修改後的事件」。");
    if (!outlineReady) return setNotice("還不能核准：請確認正式題目與文章方向都已填寫，四個小標題與八段規劃沒有空白。");
    const go = async () => {
      await state.flush();
      const current = state.getCurrentDoc();
      if (current.id !== d.id || !workflowStatus(current).selected) throw Error("題目或大綱已變更，請確認目前規劃後重新核准。");
      patch({ collaboration: { ...(current.collaboration || emptyWorkflow()), outlineApproved: planSignature(current), finalAccepted: "" } }, current.id);
      await state.flush();
      if (!connected) throw Error("大綱已核准；但目前連不上 Claude，請先設定或解鎖金鑰，再按「開始撰寫全文」。");
      setStage(2);
      await state.runTask("draft", draftPrompt);
    };
    if (hasBody) setConfirm({ title: "核准大綱並重新撰寫全文", message: "目前正文會保留在版本紀錄；新全文仍須由你審閱。", label: "核准並重寫", onConfirm: go });
    else if (!titleCheck.passed) setConfirm({ title: "題目還不合專欄規格", message: `${titleCheck.issues.map(i => i.message).join(" ")} 可以先照這個題目撰寫，但交付前仍須修正題目。`, label: "仍要撰寫", onConfirm: go });
    else act(go);
  };
  const runQuality = () => act(async () => {
    await state.flush();
    const current = state.getCurrentDoc();
    if (!workflowStatus(current).drafted) {
      patch({ collaboration: { ...(current.collaboration || emptyWorkflow()), draftFor: planSignature(current) } }, current.id);
      await state.flush();
    }
    await state.runTask("quality", "請檢核目前全文，逐段核對命題、原文來源、事件日期與分析方向，列出配分依據及修訂建議。");
  });
  const qualityReady = connected && canEdit && flow.planned && hasBody;
  const goDeliver = () => { setStage(3); if (qualityReady && !flow.quality.current) runQuality(); };
  const fixLint = () => act(async () => {
    setStage(2);
    await state.runTask("revise", `請依作者指紋與論事規格清除下列 AI 用語與版面問題，其餘內容、事實、來源與段落任務不變，修改後自行依七道門檻複查：${lintSummary(lint)}`);
  });
  // ===== 單一入口：右側輸入框依目前步驟把話交給對的任務 =====
  // 只記指示語氣的句子（「題目不要有冒號」「以後都用全形空格」）；問句不記。
  const NOTE_HINT = /(不要|不得|不能|不可|別再|避免|一定要|必須|務必|以後|之後都|每次|一律|規定)/;
  const NOTE_QUESTION = /[？?]\s*$|嗎|什麼|怎麼|為什麼|如何|是否|能不能|可不可以/;
  const syncNotes = notes => { if (JSON.stringify(notes) !== JSON.stringify(d.collaboration?.authorNotes || [])) pw({ authorNotes: notes }); };
  useEffect(() => { if (!task && state.ready && canEdit) syncNotes(authorNotes); }, [d.id, authorNotes, !!task, state.ready]);
  const composeAction = askMode === "ask" ? "discuss" : stage === 0 ? "research" : stage === 1 ? (flow.selected ? "outline" : "discuss") : hasBody ? "revise" : "discuss";
  const composeHint = {
    research: "寫下想評論的方向或貼上新聞連結，小青會查近期新聞、提出 5 個候選主題（留白直接送出也可以）",
    outline: "說說大綱想怎麼改，例如：第二大段改談成本與限制",
    revise: "說說全文想怎麼改，例如：第三段數據太多，改成拆解官方說法的矛盾",
    discuss: "想問什麼直接問；這不會啟動搜尋或改稿",
  }[composeAction];
  const sendCommand = () => {
    const text = command.trim();
    if (task || busy || !canEdit) return;
    if (!text && composeAction !== "research") return;
    if (text && text.length <= 300 && NOTE_HINT.test(text) && !NOTE_QUESTION.test(text) && !authorNotes.includes(text)) {
      const next = [...authorNotes, text].slice(-12);
      setAuthorNotes(next); syncNotes(next);
    }
    if (composeAction === "outline") return rewritePlan(`作者要求：${text}\n請依此調整題目、文章方向、四個小標與八段規劃；系統比對命題及原文來源，完成後交由作者修改並核准。`);
    return run(composeAction, text);
  };
  const discardDraft = () => setConfirm({
    title: "放棄這篇，開一篇新稿",
    message: (task ? "會先停止小青正在做的工作。" : "") + "目前這篇會留在「切換稿件」清單裡，之後想找回來仍可打開，也可以在清單裡刪除。",
    label: "放棄並開新稿",
    onConfirm: async () => { if (task) await state.cancelTask(); await clearWorkspace(); },
  });
  // 可拖曳的分欄：拖中間的把手調整右側「問小青」寬度；方向鍵微調、雙擊還原。
  const bodyRef = useRef(null);
  const clampW = w => { const total = bodyRef.current?.clientWidth || 1200; return Math.round(Math.max(300, Math.min(w, Math.min(900, total - 420)))); };
  const startResize = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget, right = bodyRef.current.getBoundingClientRect().right;
    el.setPointerCapture(e.pointerId);
    const move = ev => setCopilotW(clampW(right - ev.clientX - 14));
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  const keyResize = e => {
    const cur = copilotW || bodyRef.current?.querySelector(".dk-copilot")?.getBoundingClientRect().width || 400;
    if (e.key === "ArrowLeft") { e.preventDefault(); setCopilotW(clampW(cur + 24)); }
    if (e.key === "ArrowRight") { e.preventDefault(); setCopilotW(clampW(cur - 24)); }
    if (e.key === "Home" || e.key === "Enter") { e.preventDefault(); setCopilotW(0); }
  };
  const stopTask = async () => {
    setStopBusy(true); setNotice("");
    try { await state.cancelTask(); } catch (e) { setNotice(e.message); }
    finally { setStopBusy(false); }
  };
  // 一個步驟做完時，小青出來報告一聲，幾秒後自己收起。
  const lastAction = useRef("");
  useEffect(() => {
    if (task) { lastAction.current = task.action; return; }
    const a = lastAction.current; lastAction.current = "";
    const msg = a === "research" && research?.topics?.length ? "五個候選主題找好了，挑一個吧"
      : a === "outline" && d.outline.length === 8 ? "大綱排好了，請你過目"
      : ["draft", "compose"].includes(a) && hasBody ? "全文寫好了，也潤飾過一輪"
      : a === "revise" && hasBody ? "改好了，請看看"
      : a === "quality" && flow.quality.current ? (flow.quality.passed ? "查核通過，可以確認最終稿" : "查核完成，有幾處要處理") : "";
    if (!msg) return;
    setCheer(msg);
    const t = setTimeout(() => setCheer(""), 3200);
    return () => clearTimeout(t);
  }, [!!task]);
  useEffect(() => { if (state.clarification || paused) setCopilotOpen(true); }, [!!state.clarification, paused]);
  // 卡片上的游標光點：只更新滑過那張卡片的兩個 CSS 變數，不觸發重繪。
  const glow = e => { const el = e.target.closest?.(".dk-topic, .dk-card, .dk-col, .dk-flowline li"); if (!el) return; const r = el.getBoundingClientRect(); el.style.setProperty("--mx", `${e.clientX - r.left}px`); el.style.setProperty("--my", `${e.clientY - r.top}px`); };
  const stageDir = stage >= prevStage.current ? "fwd" : "back";
  const exportOff = busy || (!cloud && !browserMode && !exportDir.trim());
  const claudeProvider = providers.find(p => p.id === "claude");
  const keyState = providerSnapshot.current?.keySealed ? (keyLocked ? "locked" : "ready") : "missing";
  const checkIcon = s => s === "ok" ? <CircleCheck size={18}/> : s === "run" ? <Loader2 size={18} className="spin"/> : s === "bad" ? <CircleAlert size={18}/> : <TriangleAlert size={18}/>;
  const qualityState = task?.action === "quality" ? "run" : !flow.quality.current ? "warn" : flow.quality.passed ? "ok" : "bad";
  return (
    <div
      className={"studio v9 workbench-continuous desk " + (motion ? "motion-on" : "motion-off") + (fontScale >= 1.3 ? " large-type" : "")}
      style={{ "--ui-scale": fontScale }}
      data-theme={theme}
      data-accent={appearance.accent}
      data-surface={appearance.surface}
      data-stage={stage}
      onPointerMove={glow}
    >
      <aside className="dk-rail" aria-label="寫作步驟與工具">
        <div className="dk-brand"><BrandMark size={44}/><b>青報寫作室</b></div>
        <nav className="dk-steps" aria-label="寫作步驟">
          {stageInfo.map(([label], i) => (
            <button key={label} type="button" className="dk-step" aria-current={stage === i ? "step" : undefined}
              data-state={stageDone[i] ? "done" : "wait"} data-busy={stageBusy === i} disabled={!!stageLock[i]}
              title={stageLock[i] || `第 ${i + 1} 步：${label}${stageDone[i] ? "（已完成）" : ""}`} onClick={() => setStage(i)}>
              <i aria-hidden="true">{stageDone[i] && stage !== i ? <Check size={15} strokeWidth={3}/> : i + 1}</i><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="dk-rail-tools">
          <button type="button" onClick={() => setModal("library")} title={"稿件：" + (d.title || "未命名稿件")} aria-label="切換稿件"><FolderOpen size={17}/></button>
          <button type="button" onClick={clearWorkspace} disabled={busy || !state.ready || state.saveState === "blocked"} title="開新稿：目前這篇會先保存，可再復原" aria-label="開新稿"><Plus size={18}/></button>
          {browserMode && <button type="button" onClick={() => setModal(providerSnapshot.current?.keySealed ? "models" : "setup")} title={keyState === "missing" ? "設定金鑰" : keyState === "locked" ? "金鑰已上鎖" : `模型：${(claudeProvider?.model || "").replace(/^claude-/, "")}・強度${({low:"低",medium:"中",high:"高",xhigh:"很高",max:"最高"})[claudeProvider?.effort] || "—"}`} aria-label="金鑰、模型與強度設定"><KeyRound size={17}/><em className={`dk-dot ${keyState}`}/></button>}
          {browserMode && <button type="button" onClick={() => setModal("archive")} title={"文章紀錄・" + (archive.status.state === "saving" ? "存檔中…" : archive.status.state === "saved" ? "已存雲端" : archive.status.state === "auth" ? "點此重新連接 Google" : archive.status.state === "error" ? "存檔失敗" : "Google 雲端硬碟")} aria-label="文章紀錄與 Google 雲端硬碟存檔"><Cloud size={17}/>{archive.status.state !== "idle" && <em className={`dk-dot ${archive.status.state}`}/>}</button>}
          {browserMode && providerSnapshot.current?.keySealed && !keyLocked && <button type="button" onClick={lockNow} disabled={!!task} title={task ? "任務執行中無法上鎖" : "立即上鎖，需再輸入 PIN 才能進入"} aria-label="上鎖"><Lock size={17}/></button>}
          <button type="button" onClick={() => setModal("history")} title="正文版本紀錄" aria-label="正文版本紀錄"><History size={17}/></button>
          <AppearanceMenu theme={theme} setTheme={setTheme} {...appearance} fontScale={fontScale} setFontScale={setFontScale}/>
          <button type="button" onClick={() => openSessionPanel("settings")} title="工具與設定" aria-label="工具與設定"><Settings2 size={17}/></button>
        </div>
      </aside>
      <div className="dk-main">
        <header className="dk-bar">
          <div className="dk-title"><h1 data-n={`0${stage + 1}`}>{stageInfo[stage][0]}</h1><p>{stageInfo[stage][1]}</p></div>
          {stage !== 0 && <div className="dk-doc" title={d.title || d.topic || ""}><small>〈{d.column}〉</small><b>{d.title || d.topic || "未命名稿件"}</b></div>}
          {(hasPlanArea || !!research?.topics?.length || !!task) && <button type="button" className="dk-btn quiet dk-discard" disabled={busy || !state.ready || state.saveState === "blocked"} onClick={discardDraft} title="不想要這篇了：停止工作並開一篇新稿（原稿留在稿件清單）"><Trash2 size={15}/><span>放棄這篇</span></button>}
          <fieldset className="dk-scope" hidden={stage !== 0} disabled={!canEdit || busy} aria-label="本篇研究範圍">
            <div className="dk-seg" role="group" aria-label="選擇專欄">
              {["兩岸論壇", "國際瞭望"].map(c => <button key={c} type="button" aria-pressed={d.column === c} title={c === "兩岸論壇" ? "兩岸事件・政策與制度分析" : "國際關係・戰略與全球治理"} onClick={() => d.column !== c && patch({ column: c })}>{c}</button>)}
            </div>
            {d.column === "兩岸論壇" && <label className="dk-stance" title="預設為進階批判版：只剖析中共、不提臺灣或我國反應、結論停在制度診斷。勾選後本篇改為傳統心防型，可收束到我國因應與心防。"><input type="checkbox" checked={!!d.taiwanMode} onChange={e => patch({ taiwanMode: e.target.checked })} />傳統心防型</label>}
            {browserMode && <label className="dk-stance" title="選題後到《青年日報》查同一事件是否已寫過。每輪多一次網路搜尋呼叫（最多 5 次搜尋）；關閉可省這筆費用，候選卡片會標「未查重」。"><input type="checkbox" checked={dupCheck} onChange={e => { setDuplicateCheck(e.target.checked); setDupCheck(e.target.checked); }} />青年日報查重</label>}
            <select aria-label="研究期間" value={w.days} onChange={e => pw({ days: Number(e.target.value) })}>{[7,14,30,90,180,365].map(n => <option key={n} value={n}>近 {n} 天</option>)}</select>
          </fieldset>
          <div className="dk-status" data-state={task && presentation.active ? "busy" : paused || !connected ? "warn" : "idle"} role="status">
            <i/>
            <button type="button" title="查看任務狀態" onClick={() => setModal("task-status")}>{!connected && !task ? "尚未連上 Claude" : statusText}</button>
            {task && <time>{presentation.elapsedSeconds ?? 0} 秒</time>}
            {task && !currentJob && activeDelivery?.status === "failed" && <button type="button" className="dk-btn" onClick={() => act(state.retryDelivery)}>重試</button>}
          </div>
          <div className="dk-bar-actions">
            <button type="button" className="dk-askbtn" aria-pressed={copilotOpen} data-busy={!!task && presentation.active} title="問小青：換切角、改題目、改某一段，或看牠正在做什麼" onClick={() => { setCopilotOpen(v => !v); setMobileView("copilot"); }}><Mascot mode={task && presentation.active ? "walk" : "idle"} size={38}/><span>問小青</span></button>
            <button type="button" className="dk-btn" onClick={() => setModal("evidence")} title="查看這篇文章用到的全部來源"><BookOpen size={14}/><span>來源 {sources.length}</span></button>
            {previousDraft && <button type="button" className="dk-btn" disabled={!canEdit || busy} title="復原上一稿" onClick={() => act(async () => { await state.flush(); state.selectDoc(previousDraft); setPreviousDraft(null); setNotice("已復原上一稿。"); })}><Undo2 size={14}/><span>復原上一稿</span></button>}
            {cloud && identity && <button type="button" className="dk-btn" title={guest ? quotaDetail : "私人稿庫"} onClick={() => openSessionPanel("identity")}>{anonymous ? `訪客 · ${quotaLabel}` : identity.role === "owner" ? "私人稿庫" : identity.displayName || "我的帳號"}</button>}
            {cloud && identity && <button type="button" className="dk-btn" disabled={busy || !state.ready} onClick={logout}>登出</button>}
          </div>
        </header>
        {(state.saveState === "blocked" || state.conflict) && (
          <div className="dk-alert" role="alert">
            <span>{state.conflict ? "稿件有較新版本，未儲存修改已保留。" : state.storageError || notice}</span>
            {state.saveState === "blocked" && <>
              <button onClick={() => backup(true)}>下載副本</button>
              <button onClick={() => setConfirm({ title: "載入最新版本", message: "請先下載未儲存副本，再載入最新版本。", onConfirm: () => state.reload() })}>載入最新</button>
            </>}
          </div>
        )}
        {notice && state.saveState !== "blocked" && !state.conflict && <div className="dk-alert info" role="status"><span>{notice}</span><button type="button" aria-label="關閉訊息" onClick={() => setNotice("")}>知道了</button></div>}
        <div className="dk-tabbar" role="group" aria-label="切換稿台與 AI 編輯">
          <button type="button" aria-pressed={mobileView === "stage"} onClick={() => setMobileView("stage")}>{stageInfo[stage][0]}</button>
          <button type="button" aria-pressed={mobileView === "copilot"} onClick={() => { setMobileView("copilot"); setCopilotOpen(true); }}>問小青{task ? "・工作中" : ""}</button>
        </div>
        <div className="dk-body" ref={bodyRef} data-copilot={copilotOpen ? "open" : "closed"} data-mobile={mobileView} style={copilotW ? { "--copilot-w": `${copilotW}px` } : undefined}>
          <main className="dk-stage" data-dir={stageDir} aria-label={`${stageInfo[stage][0]}工作區`}>
            {stage === 0 && <div className="dk-view" key="s0">
              {research?.topics?.length ? <>
                {research.recommendation && chosenIndex < 0 && <div className="dk-reco"><Mascot mode="idle" size={46}/><span><b>小青建議選第 {research.recommendation.index + 1} 題　</b>{research.recommendation.reason}</span></div>}
                <div className="dk-topics dk-scroll" data-few={research.topics.length < 3} aria-label="候選主題" style={{ "--n": Math.min(5, research.topics.length) }}>
                  {research.topics.map((topic, index) => (
                    <button key={index} type="button" className="dk-topic" data-chosen={chosenIndex === index} data-pick={research.recommendation?.index === index} disabled={!canEdit || busy || !connected} onClick={() => chooseTopic(index)}>
                      <i>{index + 1}</i>
                      <div>
                        <h3>{topic.title}{research.recommendation?.index === index && <span className="dk-chip accent">小青首選</span>}{chosenIndex === index && <span className="dk-chip ok"><Check size={12}/>已選定</span>}</h3>
                        <p className="angle">{topic.angle}</p>
                        {topic.event && <p>{topic.eventDate ? `${topic.eventDate}　` : ""}{topic.event}</p>}
                        {(() => { const c = inspectPlanningTitle(topic.title, d.column); return c.passed ? null : <p className="dk-topic-note" data-tone="warn">題目格式未通過：{c.issues[0].message.replace("正式題目", "題目")}選用後會在大綱階段重新命題。</p>; })()}
                        <p className="dk-topic-note" data-tone={topic.duplicate?.risk || "pending"} title={topic.duplicate?.urls || ""}>{duplicateLabel(topic.duplicate)}</p>
                      </div>
                      <b>{chosenIndex === index ? "重新規劃" : "選這題"}<ArrowRight size={16}/></b>
                    </button>
                  ))}
                </div>
                <footer className="dk-foot">
                  <span className="grow">{chosenIndex >= 0 ? "已選定主題；想換題直接點另一張卡片，原本的稿件會另外保存。" : "點一張卡片就選定主題，接著自動規劃題目與大綱。"}</span>
                  <button type="button" className="dk-btn" disabled={!canEdit || busy} onClick={() => run("research", command)} title="都不滿意？先在右邊輸入框寫下想換的方向（可留白），再按這裡重新找"><RefreshCw size={14}/>重新找五個主題</button>
                  {hasPlanArea && <button type="button" className="dk-btn primary" onClick={() => setStage(1)}>前往大綱<ArrowRight size={15}/></button>}
                </footer>
              </> : stageBusy === 0 ? <>
                <WorkScene mode="read" title={`正在翻近 ${w.days} 天的新聞`} hint="小青會查新聞、比對來源，整理出五個候選主題。通常需要 1～2 分鐘，可以先去倒杯水。" fallback={presentation.detail} elapsed={presentation.elapsedSeconds ?? 0} canStop={presentation.canStop} stopBusy={stopBusy} onStop={stopTask}/>
              </> : <div className="dk-hero">
                <div className="dk-hero-main">
                                <h2>今天想評論<mark>什麼</mark>？</h2>
                <p>《青年日報》〈{d.column}〉・近 {w.days} 天。寫下方向，或留白直接找題。</p>
                <div className="dk-ask-hint">
                  <p>{copilotOpen ? "在右邊「問小青」的輸入框寫下方向或貼上新聞連結，按 Enter 送出；不寫也可以，直接按下面的按鈕。" : "打開右邊的「問小青」寫下方向；不寫也可以，直接按下面的按鈕。"}</p>
                  <button type="button" className="dk-btn primary" disabled={!canEdit || busy} onClick={() => run("research", command)}><Search size={16}/>{command.trim() ? "依我寫的方向找 5 個主題" : "直接找 5 個候選主題"}</button>
                </div>
                <div className="dk-ideas">
                  {(d.column === "兩岸論壇" ? ["共軍軍演與灰色地帶行動", "中共對臺認知作戰與統戰", "中共軍改與高層人事", "中共經濟困境與政策失靈"] : ["印太安全與同盟調整", "俄烏戰爭的戰場新變化", "中東局勢與航道安全", "科技管制與供應鏈"]).map(t => <button type="button" key={t} disabled={!canEdit || busy} onClick={() => { setCommand(t); setAskMode("task"); setCopilotOpen(true); requestAnimationFrame(() => document.querySelector(".dk-compose textarea")?.focus()); }}>{t}</button>)}
                </div>
                {library.documents.some(x => x.id !== d.id && (x.title || x.body.trim())) && <div className="dk-recent"><h4>接著寫之前的稿件</h4>
                  {library.documents.filter(x => x.id !== d.id && (x.title || x.body.trim())).slice(0, 4).map(x => <button type="button" key={x.id} disabled={!canEdit || busy} onClick={() => act(async () => { await state.flush(); state.selectDoc(x.id); await state.flush(); setPreviousDraft(null); })}><b>{x.title || "未命名稿件"}</b><span>〈{x.column}〉・{countWords(x.body)} 字</span><ArrowRight size={15}/></button>)}
                </div>}
                {!guest && browserMode && keyLocked && <button type="button" className="dk-btn" onClick={() => setGate("unlock")}><Lock size={14}/>金鑰已上鎖，輸入 PIN 解鎖</button>}
                {!guest && browserMode && !providers.some(p => p.configured) && <button type="button" className="dk-btn" onClick={() => setModal("setup")}><KeyRound size={14}/>還沒連接 Claude，先設定金鑰</button>}
                </div>
                <div className="dk-hero-art" aria-hidden="true"><Mascot mode="write" size={300}/><span>我是小青，幫你找題、排大綱、寫稿和查核。</span></div>
              </div>}
            </div>}
            {stage === 1 && <div className="dk-view" key="s1">
              {!hasPlanArea ? <div className="dk-empty"><Layers3 size={30}/><b>還沒有選定主題</b><p>先到「選題」選一個候選主題，AI 會接著規劃正式題目、文章方向、四個小標與八段安排。</p><button type="button" className="dk-btn primary" onClick={() => setStage(0)}>前往選題</button></div> : stageBusy === 1 && presentation.active && !planPreview && planFilled === 0 ? <WorkScene mode="plan" title="正在排題目與八段大綱" hint="依選定的主題設計正式題目、四個小標與八段安排。通常需要 1～2 分鐘，排好後請你過目、修改再核准。" fallback={presentation.detail} elapsed={presentation.elapsedSeconds ?? 0} canStop={presentation.canStop} stopBusy={stopBusy} onStop={stopTask}/> : <>
                <div className="dk-plan">
                  <div className="dk-plan-row head">
                    <label className="dk-f"><span>正式題目{planDoc.title?.trim() ? <em className={"dk-chip " + (titleCheck.passed ? "ok" : "warn")} title={titleCheck.issues.map(i => i.message).join(" ")}>{d.column === "兩岸論壇" ? `${titleCheck.structure.left}＋${titleCheck.structure.right} 字` : `${countWords(planDoc.title)} 字`}{titleCheck.passed ? "・合規" : "・待修正"}</em> : <em className="dk-chip">{stageBusy === 1 ? "AI 設計中" : "待填"}</em>}</span>
                      <input className="title" maxLength={500} disabled={planReadonly} value={planDoc.title || ""} placeholder={d.column === "兩岸論壇" ? "兩句各 6 或 7 字、須含「中」，以空格分隔" : "由 AI 與文章方向、四小標一起設計"} onChange={e => setPlan({ title: e.target.value })}/></label>
                    <label className="dk-f"><span>文章方向（核心判斷）</span>
                      <textarea maxLength={4000} disabled={planReadonly} value={planDoc.thesis || ""} placeholder="文章想說明什麼？證據允許判斷到哪裡？" onChange={e => setPlan({ thesis: e.target.value })}/></label>
                  </div>
                  <div className="dk-plan-row brief">
                    <label className="dk-f"><span>事件</span><textarea maxLength={4000} disabled={planReadonly} value={planDoc.topic || ""} placeholder="誰在何時做了什麼？" onChange={e => setPlan({ topic: e.target.value })}/></label>
                    <label className="dk-f"><span>事件日期</span><input type="date" disabled={planReadonly} value={planDoc.eventDate || ""} onChange={e => setPlan({ eventDate: e.target.value })}/></label>
                    <label className="dk-f"><span>分析問題</span><textarea maxLength={4000} disabled={planReadonly} value={planDoc.conflict || ""} placeholder="事件背後要釐清什麼？" onChange={e => setPlan({ conflict: e.target.value })}/></label>
                    <label className="dk-f"><span>設計概念</span><textarea maxLength={4000} disabled={planReadonly} value={planDoc.concepts || ""} placeholder="題目、小標與八段如何共同推進文章？" onChange={e => setPlan({ concepts: e.target.value })}/></label>
                  </div>
                  <div className="dk-board" aria-label="四大段八小段">
                    {["新聞破題與定性", "動機與矛盾解剖", "數據法理反證", "制度性診斷"].map((hint, g) => (
                      <article className="dk-col" key={g}>
                        <div className="dk-col-head"><i>{g + 1}</i><input aria-label={`第 ${g + 1} 組小標題`} maxLength={500} disabled={planReadonly} placeholder={`小標題 ${g + 1}`} value={(planDoc.sectionHeadings || [])[g] || ""} onChange={e => setHeading(g, e.target.value)}/><small>{hint}</small></div>
                        {[0, 1].map(o => { const index = g * 2 + o; return (
                          <label className="dk-para" key={index}><span>第 {index + 1} 段</span>
                            <textarea aria-label={`第 ${index + 1} 段規劃`} maxLength={5000} disabled={planReadonly} placeholder={stageBusy === 1 ? "規劃中…" : "本段要寫的內容與依據，以及如何推進文章。"} value={(planDoc.outline || [])[index]?.note || ""} onChange={e => setOutlineNote(index, e.target.value)}/></label>
                        ); })}
                      </article>
                    ))}
                  </div>
                </div>
                <footer className="dk-foot">
                  <span className="grow">
                    {planPreview ? <span className="dk-chip accent"><Loader2 size={11} className="spin"/>{repairPreview ? "待修復規劃・尚未核准" : "AI 規劃預覽中"}</span>
                      : flow.planned ? <span className="dk-chip ok"><Check size={11}/>大綱已核准</span>
                      : <span className={"dk-chip " + (planFilled === 8 ? "ok" : "warn")}>{planFilled}/8 段已規劃</span>}
                    {!planPreview && canEdit && !flow.selected && !!d.topic.trim() && <><span className="dk-chip warn">事件或分析問題已修改</span><button type="button" className="dk-btn" onClick={approveTopic}><Check size={14}/>確認修改後的事件</button></>}
                    {stageBusy === 1 && !planPreview && <span>正在設計題目與八段安排…</span>}
                  </span>
                  {!task && d.outline.length === 8 && <button type="button" className="dk-btn quiet" disabled={!canReplan} onClick={() => rewritePlan("請依目前題目、來源與文章方向，重新提出四個小標題、各兩段，共八段的寫作規劃；每段交代新增資訊、推進方式與依據。由系統比對命題及原文來源，完成後交由作者修改並核准。")}><RotateCcw size={14}/>重新規劃</button>}
                  {task ? null
                    : flow.planned ? <button type="button" className="dk-btn primary" disabled={!connected || !canEdit || busy} onClick={startDraft}><PenLine size={15}/>{hasBody ? "重新撰寫全文" : "開始撰寫全文"}</button>
                    : d.outline.length === 8 ? <button type="button" className="dk-btn primary" disabled={!canEdit || busy} onClick={approveAndDraft}><Check size={15}/>核准大綱並開始撰寫</button>
                    : <button type="button" className="dk-btn primary" disabled={!canReplan} onClick={() => rewritePlan("請規劃四個小標題，各兩段；逐段列出內容、依據與方向，由系統比對命題及來源。")}><Layers3 size={15}/>產生大綱</button>}
                  {!task && hasBody && <button type="button" className="dk-btn" onClick={() => setStage(2)}>看全文<ArrowRight size={14}/></button>}
                </footer>
              </>}
            </div>}
            {stage === 2 && <div className="dk-view" key="s2">
              {!hasBody && !preview && !writing ? <div className="dk-empty"><PenLine size={30}/><b>還沒有全文</b><p>{flow.planned ? "大綱已核准，按下面的按鈕就會分四大段撰寫，寫完自動用作者筆法潤飾並做初步檢核。" : "先在「大綱」核准題目與八段安排，才會開始撰寫。"}</p>{flow.planned ? <button type="button" className="dk-btn primary" disabled={!connected || !canEdit || busy} onClick={startDraft}><PenLine size={15}/>開始撰寫全文</button> : <button type="button" className="dk-btn primary" onClick={() => setStage(1)}>前往大綱</button>}</div> : writing && presentation.active && !hasBody && !preview ? <WorkScene mode="write" title="正在動筆寫第一大段" hint="全文分四大段撰寫，寫完會自動用作者筆法潤飾並做初步檢核。整篇約需 4～8 分鐘，寫好的段落會先出現在這裡。" fallback={presentation.detail} elapsed={presentation.elapsedSeconds ?? 0} canStop={presentation.canStop} stopBusy={stopBusy} onStop={stopTask}/> : <>
                {writing && presentation.active && <WritingProgress action={task.action} sections={groupsCompleted} stage={statusText}/>}
                <div className="dk-editor">
                  <A4Editor editPlanFields={false} doc={d} preview={preview ? { ...preview, sectionHeadings: preview.sectionHeadings ?? d.sectionHeadings } : null} disabled={!canEdit} onChange={patch} onSelection={setSelection}/>
                  {selection && (
                    <form className="selection-bar" onSubmit={e => { e.preventDefault(); if (revisionText.trim()) submitSelection(); }}>
                      <div><b>已圈選 {countWords(selection.text)} 字</b><span>{selection.text.slice(0, 65)}</span><IconButton type="button" icon={X} label="取消圈選" onClick={() => setSelection(null)}/></div>
                      <label>
                        <input aria-label="圈選修訂要求" placeholder="例如：縮短這段，保留原有論點" maxLength={6000} value={revisionText} onChange={e => setRevisionText(e.target.value)}/>
                        <button disabled={!connected || !canEdit || busy || !revisionText.trim()}>修訂選取 <PenLine size={13}/></button>
                      </label>
                    </form>
                  )}
                </div>
                <footer className="dk-foot">
                  <span className="grow">
                    <span className={"dk-chip " + (!words ? "" : wordsOk ? "ok" : "warn")} title={`目標 ${d.minWords}–${d.maxWords} 字`}>{words} 字</span>
                    <span className={"dk-chip " + (!paraCount ? "" : paraCount === 8 ? "ok" : "warn")}>{paraCount} 段</span>
                    {hasBody && !task && (lint.length ? <span className="dk-lint">{lint.slice(0, 3).map(i => <span key={i.label} className={"dk-chip " + (i.hard ? "bad" : "warn")} title={`出現：${i.sample}`}>{i.label}{i.count > 1 ? ` ×${i.count}` : ""}</span>)}{lint.length > 3 && <span className="dk-chip warn">另 {lint.length - 3} 項</span>}<button type="button" className="dk-btn" disabled={!connected || !canEdit || busy} onClick={fixLint} title="只清除這些用語，其餘內容不動"><Eraser size={14}/>一鍵清除</button></span> : <span className="dk-chip ok"><Check size={11}/>未檢出 AI 用語</span>)}
                    {preview ? <span>已收到部分草稿，等待完整回填</span> : task ? <span>處理期間暫停編輯</span> : !selection && hasBody ? <span>可直接改字；圈選文字可請小青修</span> : null}
                  </span>
                  <button type="button" className="dk-btn" disabled={!hasBody || !!task} onClick={() => setModal("polish")}><Feather size={14}/>潤飾修改</button>
                  <button type="button" className="dk-btn primary" disabled={!hasBody || !!task} onClick={goDeliver}><PackageCheck size={16}/>完成，前往交付</button>
                </footer>
              </>}
            </div>}
            {stage === 3 && <div className="dk-view" key="s3">
              {qualityState === "run" && presentation.active && <WorkScene compact mode="check" title="正在逐句核對來源" hint="逐段核對命題、來源與事件日期，再做九維評分。約需 2～4 分鐘。" fallback={presentation.detail} elapsed={presentation.elapsedSeconds ?? 0} canStop={presentation.canStop} stopBusy={stopBusy} onStop={stopTask}/>}
              <div className="dk-deliver dk-scroll">
                <section className="dk-card">
                  <h3><ListChecks size={19}/>交付前檢查</h3>
                  <p>品質把關由系統負責；紅色項目必須處理，橘色項目建議處理。</p>
                  <ul className="dk-checks">
                    <li data-s={flow.planned ? "ok" : "bad"}>{checkIcon(flow.planned ? "ok" : "bad")}<div><b>大綱已由你核准</b>{!flow.planned && <small>題目或大綱改過後需要重新核准。</small>}</div>{!flow.planned && <button type="button" className="dk-btn" onClick={() => setStage(1)}>前往大綱</button>}</li>
                    <li data-s={report.blocking.length ? "bad" : "ok"}>{checkIcon(report.blocking.length ? "bad" : "ok")}<div><b>版面規格：{words} 字・{paraCount} 段</b><small>{report.blocking.length ? report.blocking.slice(0, 4).map(i => i.message).join(" ") + (report.blocking.length > 4 ? ` 另有 ${report.blocking.length - 4} 項。` : "") : `題目、字數（${d.minWords}–${d.maxWords}）、段數與小標都符合〈${d.column}〉規格。`}</small></div>{!!report.blocking.length && <button type="button" className="dk-btn" onClick={() => setStage(2)}>回全文修改</button>}</li>
                    <li data-s={hardLint.length ? "bad" : lint.length ? "warn" : "ok"}>{checkIcon(hardLint.length ? "bad" : lint.length ? "warn" : "ok")}<div><b>AI 用語掃描</b><small>{lint.length ? lintSummary(lint) : "正文沒有罐頭導引詞、冒號、雙破折號、八股警鐘句與翻譯腔。"}</small></div>{!!lint.length && <button type="button" className="dk-btn" disabled={!connected || !canEdit || busy} onClick={fixLint}><Eraser size={14}/>一鍵清除</button>}</li>
                    <li data-s={sources.length >= 2 ? "ok" : "warn"}>{checkIcon(sources.length >= 2 ? "ok" : "warn")}<div><b>來源 {sources.length} 筆</b><small>可點開逐筆查看標題、發布機構與原文摘錄。</small></div><button type="button" className="dk-btn" onClick={() => setModal("evidence")}>查看來源</button></li>
                    <li data-s={qualityState}>{checkIcon(qualityState)}<div><b>逐句來源查核與九維評分{flow.quality.current ? `：${flow.quality.total} 分（門檻 ${flow.quality.threshold}）` : ""}</b><small>{qualityState === "run" ? "系統正在逐段核對命題、來源與事件日期，約需 2～4 分鐘。" : qualityState === "warn" ? (flow.planned ? "尚未查核，或正文改過需要重新查核。" : "大綱核准後才能查核。") : qualityState === "ok" ? "全部通過。" : "有未通過項目，請看報告並交給小青修訂。"}</small></div>
                      {qualityState === "warn" ? <button type="button" className="dk-btn" disabled={!qualityReady || busy} onClick={runQuality}><ShieldCheck size={14}/>開始查核</button> : qualityState !== "run" ? <button type="button" className="dk-btn" onClick={() => setModal("quality")}>看查核報告</button> : null}</li>
                    <li data-s={flow.accepted ? "ok" : "warn"}>{checkIcon(flow.accepted ? "ok" : "warn")}<div><b>作者確認最終稿</b><small>{flow.accepted ? "你已確認目前稿件；之後再修改會使這次確認失效。" : flow.reviewed ? "以上都通過了，請讀過全文後確認。" : "以上項目通過後才能確認。"}</small></div>
                      {!flow.accepted && <button type="button" className="dk-btn primary" disabled={!flow.reviewed || !canEdit} onClick={() => setConfirm({ title: "確認最終稿", message: "我已閱讀全文並核對關鍵來源，接受目前稿件。後續修改會使這次確認失效。", onConfirm: () => pw({ finalAccepted: articleSignature(d) }) })}><Check size={15}/>確認最終稿</button>}</li>
                  </ul>
                </section>
                <section className="dk-card">
                  <h3><FileDown size={19}/>下載</h3>
                  <p>{d.title || "未命名稿件"}・{d.column}</p>
                  <div className="dk-meter"><strong>{words}</strong><span>字／{paraCount} 段・目標 {d.minWords}–{d.maxWords} 字</span></div>
                  {!cloud && !browserMode && <Field label="儲存資料夾" hint="輸入既有資料夾路徑；~/Desktop 是桌面。可從 Finder 複製路徑。同名檔案會另存新檔。"><input aria-label="儲存資料夾" value={exportDir} onChange={e => setExportDir(e.target.value)} placeholder="~/Desktop"/></Field>}
                  <div className="dk-out">
                    <button type="button" className="dk-btn primary" disabled={!flow.accepted || exportOff} onClick={() => exportLocal("word", "submission")}><FileDown size={18}/><span>投稿用 Word<small>{flow.accepted ? "已確認最終稿，可以下載投稿。" : "左側檢查全部通過並確認最終稿後開放。"}</small></span></button>
                    <button type="button" className="dk-btn" disabled={!hasBody || !d.title.trim() || exportOff} onClick={() => exportLocal("word", "review")}><FileText size={18}/><span>審閱用 Word<small>隨時可下載，含檢查狀態，適合自己先看或給人過目。</small></span></button>
                    <button type="button" className="dk-btn" disabled={!hasBody || !d.title.trim() || exportOff} onClick={() => exportLocal("md")}><FileText size={18}/><span>Markdown 純文字<small>隨時可下載，方便貼到其他地方。</small></span></button>
                  </div>
                  <button type="button" className="dk-btn quiet" onClick={() => setStage(2)}><PenLine size={14}/>回全文繼續修改</button>
                </section>
              </div>
            </div>}
          </main>
          {copilotOpen && <div className="dk-split" role="separator" aria-orientation="vertical" aria-label="拖曳調整稿台與問小青的寬度（方向鍵微調，Enter 還原）" tabIndex={0} title="拖曳調整寬度・雙擊還原" onPointerDown={startResize} onKeyDown={keyResize} onDoubleClick={() => setCopilotW(0)}><i/></div>}
          {copilotOpen ? (
            <aside className="dk-copilot" data-open="true" aria-label="和小青對話">
              <header>
                <h2><Mascot mode={task && presentation.active ? "walk" : "idle"} size={40}/>問小青<small>你的編輯助理</small></h2>
                <button type="button" title="更新對話" aria-label="更新對話" disabled={busy} onClick={() => act(() => state.refresh())}><RefreshCw size={15}/></button>
                <button type="button" title="收起對話，把空間讓給稿台" aria-label="收起對話" onClick={() => setCopilotOpen(false)}><PanelRightClose size={16}/></button>
              </header>
              <div className="dk-feed" ref={feedRef} tabIndex={0} aria-label="對話紀錄" onScroll={e => {
                // 捲動事件晚一格才到：程式捲到底後內容若又長高，距底會暫時變大，不能因此停止跟隨。只有使用者往上捲才停，捲回底部再恢復。
                const el = e.currentTarget;
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 45) { followFeed.current = true; feedAutoTop.current = el.scrollTop; }
                else if (el.scrollTop < feedAutoTop.current - 4) followFeed.current = false;
              }}>
                {!conversation.length && !task && <p className="dk-feed-empty">有事就問小青。<br/>可以請牠換切角、改題目或改某一段；牠正在做什麼也會記在這裡。</p>}
                {conversation.map(e => (
                  <article key={e.id} className={"dk-msg " + (e.kind === "queued" ? "user" : e.kind === "progress" ? "work" : "ai")}>
                    <div><b>{e.kind === "queued" ? "你" : e.kind === "progress" ? taskNames[e.stage] : e.kind === "cancelled" ? "已取消" : "小青"}</b><time>{clock(e.at)}</time></div>
                    <p>{conversationSummary(e.summary)}</p>
                  </article>
                ))}
                {task && browserMode && presentation.active && <LiveActivity stage={statusText} action={task.action} detail={latest ? conversationSummary(latest.summary) : ""}/>}
                {task && !(browserMode && presentation.active) && (
                  <div className="dk-working" role="status"><Activity size={14}/><div><b>{statusText}</b><p>{presentation.detail}</p><small>已經過 {presentation.elapsedSeconds ?? 0} 秒 · {presentation.active ? (latest ? `上次回報 ${lastReportAge} 秒前` : "尚未回報進度") : currentJob?.status === "cancelled" ? "已停止" : ["paused", "failed"].includes(currentJob?.status) ? "已暫停" : "本次執行已結束"}</small></div></div>
                )}
                {delivery && !events.some(e => e.taskId === delivery.taskId) && delivery.status === "sending" && <article className="dk-msg user"><div><b>你 · 傳送中</b></div><p>{delivery.text}</p></article>}
                {state.clarification && <article className="dk-msg ai"><div><b>需要你補充</b></div><p>{state.clarification.summary}</p>{state.clarification.questions.map((q, i) => <p key={i}>{q}</p>)}</article>}
              </div>
              <form className="dk-compose" onSubmit={e => { e.preventDefault(); sendCommand(); }}>
                {!guest && browserMode && keyLocked && <div className="connection-help"><span>Claude 金鑰已上鎖。</span><Button type="button" variant="primary" onClick={() => setGate("unlock")}>輸入 PIN 解鎖</Button></div>}
                {!guest && !providers.some(p => p.configured) && <div className="connection-help">{browserMode ? <><span>還沒連接 Claude。</span><Button type="button" variant="primary" onClick={() => setModal("setup")}>設定金鑰</Button></> : <span>請由「工具與設定 → 管理接力」設定免費雲端金鑰。</span>}</div>}
                {paused && <JobRecovery presentation={presentation} busy={busy || stopBusy} checkpointDetail={pausedDraftDetail} onRetry={() => act(state.retryTask)} onResume={() => act(state.resumeTask)}/>}
                <div className="dk-mode" role="group" aria-label="這則訊息要做什麼">
                  <button type="button" aria-pressed={askMode === "task"} disabled={!!task} onClick={() => setAskMode("task")} title={["找候選主題", "修改大綱", "修改全文", "修改全文"][stage]}>{["請小青找題", stage === 1 && !flow.selected ? "請小青找題" : "請小青改大綱", hasBody ? "請小青改稿" : "請小青處理", hasBody ? "請小青改稿" : "請小青處理"][stage]}</button>
                  <button type="button" aria-pressed={askMode === "ask"} disabled={!!task} onClick={() => setAskMode("ask")} title="只回答問題，不搜尋、不改稿">只是問問題</button>
                </div>
                <div className="dk-compose-box" data-busy={!!task}>
                  <textarea aria-label="給小青的指令" value={command} disabled={cloud && !state.ready} maxLength={6000} rows={2}
                    placeholder={cloud && !state.ready ? "正在載入你的稿庫…" : task ? "小青正在工作；可以先打下一則，完成後再送出" : composeHint}
                    onChange={e => setCommand(e.target.value)}
                    onInput={e => { const el = e.currentTarget; el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 132) + "px"; }}
                    onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendCommand(); } }}/>
                  {task ? <button className="dk-send stop" type="button" aria-label="停止小青目前的工作" title={stopBusy ? "正在停止…" : "停止目前的工作（已完成的部分會保留）"} disabled={stopBusy || !presentation.canStop} onClick={stopTask}>{stopBusy ? <Loader2 size={16} className="spin"/> : <Square size={14} fill="currentColor"/>}</button>
                    : <button className="dk-send" type="submit" aria-label="送出" title="送出（Enter）" disabled={!canEdit || busy || (!command.trim() && composeAction !== "research")}><Send size={16}/></button>}
                </div>
                <div className="dk-compose-foot">
                  <small>{task ? (stopBusy ? "正在停止…" : `小青工作中・${presentation.elapsedSeconds ?? 0} 秒；按右邊方塊可停止`) : busy ? "正在送出…" : "Enter 送出・Shift＋Enter 換行"}</small>
                  {authorNotes.length > 0 && <button type="button" className="dk-notes-link" onClick={() => setModal("notes")} title="你在對話中交代過的要求；之後找題、排大綱、寫稿都會遵守"><BookmarkCheck size={14}/>記得 {authorNotes.length} 項要求</button>}
                </div>
              </form>
            </aside>
          ) : (
            null
          )}
        </div>
      </div>
      {cheer && <div className="dk-cheer" role="status" aria-live="polite"><Mascot mode="cheer" size={52}/><span>{cheer}</span></div>}
      {confirm && (
        <Confirm
          {...confirm}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            act(confirm.onConfirm);
            setConfirm(null);
          }}
        />
      )}
      {modal === "task-status" && <Dialog title="任務狀態" onClose={() => setModal("")}><JobStatusDetails presentation={presentation} task={task} quotaDetail={guest ? quotaDetail : ""}/></Dialog>}
      {cloud && modal === "identity" && <Dialog title={anonymous ? "訪客入口" : identity?.role === "owner" ? "私人稿庫" : "我的帳號"} onClose={() => setModal("")}>
        {guest && <><p>{anonymous ? "免密碼開始，免費AI每日限額；稿件各自保存" : "帳號稿件各自保存，免費AI每日限額"}</p><p className="guest-quota-detail"><strong>{quotaLabel}</strong><br/>{quotaDetail}</p></>}
        <div className="button-row">
          <Button disabled={busy} onClick={() => act(async () => { await state.flush(); await onSessionExit("switch"); setModal(""); })}>切換身分</Button>
          {guest && <Button disabled={busy} onClick={() => backup()}>下載完整備份</Button>}
          {identity?.role === "owner" && <Button disabled={busy} onClick={() => act(async () => { await state.flush(); setModal(""); onAccountSettings(); })}>帳號設定</Button>}
        </div>
      </Dialog>}
      {modal === "evidence" && (
        <Dialog title="來源備查" onClose={() => setModal("")}>
          <div className="backup-evidence">
            {" "}
            <div
              className="evidence-list scroll-area"
              tabIndex={0}
              aria-label="來源與摘錄"
            >
              {sources.map((s, i) => (
                <article className="dk-src" key={s.id || s.url}>
                  <i>{i + 1}</i>
                  <div>
                    <h3>{s.title || "未命名來源"}</h3>
                    <p className="meta"><b>{s.publisher || "原始資料"}</b>{s.date ? <span>{s.date}</span> : null}<span className={"dk-chip " + (s.status === "verified" ? "ok" : s.status === "conflict" ? "bad" : "warn")}>{s.status === "verified" ? "已核對" : s.status === "conflict" ? "有矛盾" : "待核對"}</span></p>
                    <blockquote>{s.excerpt || "尚未回報原文摘錄。"}</blockquote>
                  </div>
                  {safeUrl(s.url) && <a className="dk-btn" href={safeUrl(s.url)} target="_blank" rel="noopener noreferrer">閱讀原文<ArrowUpRight size={14}/></a>}
                </article>
              ))}
              {!sources.length && !progress.length && (
                <div className="compact-empty">
                  <Search size={22} />
                  <p>來源、摘錄與原文連結會直接列在這裡。</p>
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}
      {modal === "notes" && (
        <Dialog title="小青記得的要求" onClose={() => setModal("")}>
          <p className="dk-notes-intro">這些是你在對話中交代過的寫作要求。之後找題、排大綱、寫稿與修改都會帶入，與預設規範衝突時以這裡為準。不需要的可以刪掉。</p>
          <ul className="dk-notes">{authorNotes.map((n, i) => <li key={i}><span>{n}</span><button type="button" className="dk-btn quiet" onClick={() => setAuthorNotes(authorNotes.filter((_, k) => k !== i))}><X size={14}/>刪除</button></li>)}</ul>
          {!authorNotes.length && <p className="dk-notes-intro">目前沒有記住的要求。</p>}
        </Dialog>
      )}
      {modal === "library" && (
        <Dialog title="我的稿件" onClose={() => setModal("")}>
          <div className="library-list">
            {library.documents.map((x) => (
              <div className="library-row" key={x.id}>
              <button
                disabled={!canEdit}
                onClick={() =>
                  act(async () => {
                    await state.flush();
                    state.selectDoc(x.id);
                    await state.flush();
                    setPreviousDraft(null);
                    setModal("");
                  })
                }
              >
                <span>
                  <strong>{x.title || "未命名稿件"}</strong>
                  <small>
                    {x.column} · {countWords(x.body)} 字
                  </small>
                </span>
                <ArrowUpRight size={16} />
              </button>
              {x.id !== d.id && <button type="button" className="library-del" disabled={!canEdit} title="刪除這篇稿件" aria-label={`刪除〈${x.title || "未命名稿件"}〉`} onClick={() => setConfirm({ title: "刪除這篇稿件", message: `〈${x.title || "未命名稿件"}〉會從這台裝置的稿件清單刪除，無法復原；已存到 Google 雲端硬碟的版本不受影響。`, label: "刪除", danger: true, onConfirm: async () => { await state.flush(); state.setLibrary(p => ({ ...p, documents: p.documents.filter(y => y.id !== x.id) })); await state.flush(); if (previousDraft === x.id) setPreviousDraft(null); } })}><Trash2 size={16}/></button>}
              </div>
            ))}
          </div>
          <div className="dialog-actions">
            <Button icon={Download} disabled={busy || !state.ready} onClick={() => backup()}>
              完整備份
            </Button>
            {state.saveState === "blocked" && <Button disabled={busy} onClick={() => backup(true)}>緊急副本</Button>}
            <label className="btn upload-label">
              <Upload size={16} />
              匯入備份
              <input
                type="file"
                accept=".json"
                disabled={!canEdit}
                onChange={(e) => {
                  importFile(e.target.files[0], "backup");
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          {state.legacy && (
            <Button onClick={() => act(state.importLegacy)}>
              新增匯入舊版稿件
            </Button>
          )}
        </Dialog>
      )}
      {modal === "history" && (
        <Dialog title="正文版本" onClose={() => setModal("")}>
          {d.history.length ? (
            d.history.map((h) => (
              <article className="history-item" key={h.id}>
                <b>{h.label}</b>
                <small>{new Date(h.date).toLocaleString("zh-TW")}</small>
                <p>
                  {h.title} · {countWords(h.body)} 字
                </p>
                <Button
                  disabled={!canEdit}
                  onClick={() =>
                    setConfirm({
                      title: "恢復這份正文",
                      message: "目前正文會先保存為新快照。",
                      onConfirm: () => {
                        patch((x) => ({
                          title: h.title,
                          body: h.body,
                          sectionHeadings: h.sectionHeadings ?? x.sectionHeadings,
                          bodyFontSize: h.bodyFontSize ?? x.bodyFontSize,
                          history: snapshot(x, "恢復版本前"),
                        }));
                        setModal("");
                      },
                    })
                  }
                >
                  恢復
                </Button>
              </article>
            ))
          ) : (
            <p>AI 回填正文前，會自動保留原稿；恢復版本前也會留下目前正文。</p>
          )}
        </Dialog>
      )}
      {modal === "polish" && (
        <Dialog title="潤飾修改" onClose={() => setModal("")}>
          <p className="polish-lead">全文產出時已自動做過作者指紋潤飾與初步檢核。這裡告訴 AI 你還想怎麼改；原稿會先存入版本紀錄。</p>
          <div className="polish-chips">
            {["整體再精煉，刪掉空話與重複", "加強論證：補足因果機制與代價權衡", "語氣更冷靜客觀，去掉形容詞堆砌", "結論停在對中共體制的冷靜診斷", "句子長短交錯，同段複句多用分號"].map(t => <button type="button" key={t} onClick={() => setPolishText(v => v.trim() ? `${v.trim()}\n${t}` : t)}>{t}</button>)}
          </div>
          <textarea className="polish-input" rows={5} value={polishText} onChange={e => setPolishText(e.target.value)} placeholder="例如：第三段的數據太多，改成拆解官方說法的矛盾；標題再有力一點。"/>
          <div className="dialog-actions">
            <Button variant="ghost" icon={ShieldCheck} onClick={() => setModal("quality")}>進階：逐句來源查核</Button>
            <Button variant="primary" icon={Sparkles} disabled={!connected || !canEdit || busy || !polishText.trim()} onClick={() => act(async () => {
              await state.runTask("revise", `請依作者指紋與論事規格潤飾修改全文，修改後自行依七道門檻複查。作者意見：${polishText.trim()}`);
              setPolishText(""); setActivePanel("editor"); setModal("");
            })}>開始潤飾</Button>
          </div>
        </Dialog>
      )}
      {modal === "quality" && (
        <Dialog title="文章品質與交付檢查" wide onClose={() => setModal("")}>
          <QualityReviewPanel doc={d} result={w.quality?.result} quality={flow.quality} report={report}
            disabled={!connected || !canEdit || busy || !flow.planned || !d.body}
            onReview={runQuality}
            onRevise={feedback => act(async () => {
              await state.runTask("revise", feedback);
              setActivePanel("editor");
              setModal("");
            })}/>
        </Dialog>
      )}
      {modal === "providers" && <Dialog title={guest ? "免費模型狀態" : "API 接力管理"} wide onClose={() => { if (!providerOperation.current) { resetProviderDraft(); setModal(""); } }}>
        <div className="provider-summary"><b>{guest ? "共用免費模型" : "接力順序與配置"}</b><span>{guest ? `${quotaLabel}。${anonymous ? "訪客" : "帳號"}共用免費模型，無需設定金鑰。${quotaDetail}` : (cloud ? "金鑰由伺服器私密保管，不回傳至瀏覽器。" : browserMode ? "金鑰只存在這台裝置的瀏覽器，不會上傳 GitHub 或任何伺服器；只直接送往 Anthropic。" : "金鑰只留在本機。") + (browserMode ? "搜尋、原文取得與撰寫都使用你的 Claude API 額度。" : "搜尋與原文取得由公開資料通道處理，模型負責整理及撰寫。")}</span></div>
        <ProviderRelayPanel providers={providers} order={providerOrder} enabled={providerEnabled} keys={apiKeys} accounts={providerAccounts} removed={providerRemoved} readonly={guest} saving={providerSaving || !!providerTestingId}
          onTest={probeProvider} testingId={providerTestingId} testResults={providerTestResults} configVersion={providerSnapshot.current?.configVersion} hasUnsavedChanges={!!providerSnapshot.current && freeConfirmed !== providerSnapshot.current.freeTierConfirmed}
          onMove={(id,direction) => setProviderOrder(order => reorderProvider(normalizeProviderOrder(order,providers),id,direction))}
          onEnabled={(id,value) => setProviderEnabled(values => ({...values,[id]:value}))}
          onKey={(id,value) => { setApiKeys(values => ({...values,[id]:value})); if (value.trim()) setProviderRemoved(values => ({...values,[id]:false})); }}
          onAccount={(id,value) => setProviderAccounts(values => ({...values,[id]:value}))}
          onRemove={(id,value) => { setProviderRemoved(values => ({...values,[id]:value})); if (value) setApiKeys(values => ({...values,[id]:""})); }}/>
        {!guest && <><label className="free-confirm"><input type="checkbox" disabled={providerSaving || !!providerTestingId} checked={freeConfirmed} onChange={e => setFreeConfirmed(e.target.checked)}/>{browserMode ? "我了解：金鑰只存在此瀏覽器，使用量依我的 Anthropic 帳號計費（建議在 Console 設定每月上限）。" : "我確認帳號與所選模型有免費額度，未開啟超額付費計費。"}</label>
        {browserMode && Object.values(apiKeys).some(v => typeof v === "string" && v.trim()) && <Field label="設定 PIN 碼（加密金鑰用）" hint="金鑰會用這組 PIN 加密後才存進瀏覽器；每次開網頁需輸入 PIN 解鎖。至少 6 個字元，建議 8 個以上並混合英文與數字。忘記 PIN 只要重新貼上金鑰即可。"><input type="password" autoComplete="new-password" aria-label="設定 PIN 碼" value={keyPin} onChange={e => setKeyPin(e.target.value)} disabled={providerSaving}/></Field>}
        <Notice>{browserMode ? "三個 Claude 模型槽共用同一把 Anthropic API 金鑰：預設主力 Sonnet 5.5、備援 Opus 5.5，低成本槽預設關閉；模型可在右上模型狀態籤更換。可分別啟用、排序及測試；遇到額度或速率限制會保留進度並提供重試。" : "10 個雲端選項使用 Gemini、Groq、Cloudflare 與 OpenRouter 四個平台。同平台模型共用金鑰與免費額度；可分別啟用、排序及測試。額度用完會自動換平台接力，全部受限時保留進度並提供重試。"}</Notice>
        {providerError && <Notice type="danger">{providerError}</Notice>}
        <div className="dialog-actions"><Button disabled={providerSaving || !!providerTestingId} onClick={() => { resetProviderDraft(); setModal(""); }}>取消變更</Button><Button variant="primary" busy={providerSaving} disabled={!!providerTestingId || !freeConfirmed || providers.length===0 || (browserMode && Object.values(apiKeys).some(v => typeof v === "string" && v.trim()) && keyPin.length < 6)} onClick={persistProviderDraft}>儲存接力設定</Button></div></>}
      </Dialog>}
      {browserMode && gate === "loading" && <div className="gate-backdrop" aria-hidden="true"/>}
      {browserMode && (gate === "unlock" || gate === "set") && <EntryGate mode={gate} onReset={resetDevice} onPass={saved => { applyProviderConfig(saved); setModal(""); setNotice(gate === "set" ? "已設定進站 PIN；之後每次進入都需輸入。" : ""); }}/>}
      {modal === "archive" && <ArchivePanel doc={d} autosave={archive} onClose={() => setModal("")}/>}
      {(modal === "setup" || modal === "models") && <KeySetupWizard mode={modal === "models" ? "models" : "full"} current={providerSnapshot.current} onDone={saved => { applyProviderConfig(saved); }} onClose={() => setModal("")} onReplaceKey={modal === "models" ? () => setModal("setup") : undefined}/>}
      {modal === "unlock" && <Dialog title="輸入 PIN 碼解鎖金鑰" onClose={() => setModal("")}>
        <form onSubmit={submitUnlock}>
          <Field label="PIN 碼" hint="Claude API 金鑰以 PIN 加密保存在此瀏覽器。"><input type="password" autoComplete="current-password" aria-label="解鎖 PIN 碼" autoFocus value={unlockPin} onChange={e => setUnlockPin(e.target.value)} disabled={unlocking}/></Field>
          <label className="remember-row"><input type="checkbox" checked={unlockRemember} onChange={e => setUnlockRemember(e.target.checked)}/><span><b>記住這台裝置</b>，下次打開直接可用、不必再輸 PIN（公用電腦請勿勾選）</span></label>
          <p className="field-hint">忘記 PIN？<button type="button" className="link-button" onClick={() => setModal("setup")}>重新貼上金鑰設定</button></p>
          {unlockError && <Notice type="danger">{unlockError}</Notice>}
          <div className="dialog-actions"><Button type="button" disabled={unlocking} onClick={() => setModal("")}>稍後再說</Button><Button type="submit" variant="primary" busy={unlocking} disabled={!unlockPin}>解鎖</Button></div>
        </form>
      </Dialog>}
      {modal === "settings" && (
        <Dialog title="工具與設定" onClose={() => setModal("")}>
          {guest && <div className="setting-row"><div><b>{anonymous ? "訪客" : "帳號"} · {quotaLabel}</b><p>{quotaDetail}</p></div></div>}
          {browserMode
            ? <div className="setting-row"><div><b>模型、強度與連線測試</b><p>選擇主力與備援模型、調整思考強度，並直接測試能不能連上 Claude。</p></div><Button icon={Settings2} onClick={() => setModal(!providerSnapshot.current?.keySealed ? "setup" : keyLocked ? "unlock" : "models")}>開啟設定</Button></div>
            : <ProviderSettingsEntry readonly={guest} onOpen={() => openSessionPanel("providers")}/>}
          <div className="setting-row">
            <div>
              <b>動態效果</b>
              <p>微光、搜尋脈動與按鈕立體回饋</p>
            </div>
            <Button
              icon={motion ? Pause : Play}
              aria-pressed={motion}
              onClick={() => {
                setMotion(!motion);
                try {
                  localStorage.setItem("qingbao-motion", motion ? "off" : "on");
                } catch {}
              }}
            >
              {motion ? "關閉動態" : "開啟動態"}
            </Button>
          </div>
          <div className="setting-row">
            <div>
              <b>統一字級 · {Math.round(fontScale * 100)}%</b>
              <p>一起放大或縮小對話、大綱、正文與彈出視窗的字；不改 Word 輸出字級。</p>
            </div>
            <div className="choice-row" role="group" aria-label="統一字級">
              <button type="button" aria-label="縮小字級" disabled={fontScale <= 0.7} onClick={() => setFontScale(n => Math.max(0.7, Math.round((n - 0.1) * 10) / 10))}>A−</button>
              <button type="button" aria-label="還原成 100%" disabled={fontScale === 1} onClick={() => setFontScale(1)}>還原</button>
              <button type="button" aria-label="放大字級" disabled={fontScale >= 2} onClick={() => setFontScale(n => Math.min(2, Math.round((n + 0.1) * 10) / 10))}>A＋</button>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <b>介面字型</b>
              <p>整個工作台與正文都會換成選定的字型。</p>
            </div>
            <div className="choice-row" role="group" aria-label="介面字型">
              {FONTS.map(([id, label, stack]) => <button key={id} type="button" aria-pressed={appearance.font === id} style={{ fontFamily: stack }} onClick={() => appearance.setFont(id)}>{label}</button>)}
            </div>
          </div>
          <fieldset disabled={!canEdit}>
            <div className="form-grid">
              <Field label="最低字數">
                <WordLimitInput
                  min={100}
                  max={Math.min(15000, d.maxWords)}
                  value={d.minWords}
                  onCommit={minWords => patch({ minWords })}
                  onInvalid={setNotice}
                />
              </Field>
              <Field label="最高字數">
                <WordLimitInput
                  min={Math.max(100, d.minWords)}
                  max={20000}
                  value={d.maxWords}
                  onCommit={maxWords => patch({ maxWords })}
                  onInvalid={setNotice}
                />
              </Field>
            </div>
            <Field label="寫作品質模式">
              <div
                className="choice-row"
                role="group"
                aria-label="寫作品質模式"
              >
                {[
                  ["strict", "嚴格模式"],
                  ["balanced", "均衡模式"],
                ].map(([mode, label]) => (
                  <button
                    type="button"
                    key={mode}
                    aria-pressed={d.mode === mode}
                    onClick={() => patch({ mode })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Field>
            <label className="btn upload-label">
              <Upload size={16} />
              匯入 Word 或文字
              <input
                type="file"
                accept=".docx,.txt,.md"
                onChange={(e) => {
                  importFile(e.target.files[0], "article");
                  e.target.value = "";
                }}
              />
            </label>
          </fieldset>
          <section className="author-rules">
            <h3>作者規範 V4</h3>
            <p>{AUTHOR.metadata.core_formula}</p>
            <p>{AUTHOR.metadata.core_signature}</p>
          </section>
          <p className="muted">
            工作台顯示實際任務階段、使用的 API 及公開搜尋依據。供應商忙碌或額度不足時，會依已儲存順序接力；所有可用服務都無法使用時，會保存進度並明確提示暫停原因。
          </p>
        </Dialog>
      )}
    </div>
  );
}
