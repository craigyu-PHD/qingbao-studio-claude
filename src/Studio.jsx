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
} from "lucide-react";
import AppearanceMenu, { useAppearance } from "./components/AppearanceMenu.jsx";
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
} from "./lib/collaboration.mjs";
import A4Editor from "./components/A4Editor.jsx";
import { useResizableWorkspace } from "./lib/useResizableWorkspace.jsx";
import { cloud, browserMode, getProviders, saveProviders, testProviderConnection, saveLocalExport, unlockProviders, lockProviders } from "./lib/host-bridge.mjs";
import InlinePlan from "./components/InlinePlan.jsx";
import KeySetupWizard from "./components/KeySetupWizard.jsx";
import ArchivePanel, { useArchiveAutosave } from "./components/ArchivePanel.jsx";
import LiveActivity from "./components/LiveActivity.jsx";
import EntryGate from "./components/EntryGate.jsx";
import { subscribeLive } from "./lib/live-feed.mjs";
import { exportSignature } from "./lib/export-contract.mjs";
import ProviderRelayPanel, { ProviderSettingsEntry } from "./components/ProviderRelayPanel.jsx";
import { normalizeProviderOrder, reorderProvider, providerSaveDraft } from "./lib/provider-order.mjs";
const intelligenceMark = "icons/qingbao-mark-v13.png";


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
  return <div className="job-status-details" role="status"><h3>{presentation.label}</h3><p>{presentation.detail}</p><dl><div><dt>任務</dt><dd>{task ? ({research:"研究候選主題",outline:"正式題目與大綱",draft:"撰寫全文",quality:"品質檢核",revise:"精修正文",discuss:"主題對話"}[task.action] || task.action) : "目前沒有執行中的任務"}</dd></div><div><dt>模型</dt><dd>{presentation.modelLabel || "尚未指定"}</dd></div>{presentation.attempt > 0 && <div><dt>嘗試</dt><dd>第 {presentation.attempt} 次</dd></div>}{presentation.deadlineAt && <div><dt>本次執行期限</dt><dd>{clock(presentation.deadlineAt)}</dd></div>}{quotaDetail && <div><dt>免費額度</dt><dd>{quotaDetail}</dd></div>}</dl>{presentation.recoveryLabel && <p>續跑或重試請使用主題對話下方的「{presentation.recoveryLabel}」。</p>}{presentation.active && <p>正在等待伺服器結果；你可以在上方進度列停止本次任務。</p>}</div>;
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
  const layout = useResizableWorkspace();
  const taskRef = useRef(null);
  const feedRef = useRef(null),
    followFeed = useRef(true);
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
    [activePanel, setActivePanel] = useState(null),
    [fontScale, setFontScale] = useState(() => {
      try {
        const n = Number(localStorage.getItem("qingbao-font-scale-v8"));
        return n >= 0.7 && n <= 2 ? n : 1;
      } catch {
        return 1;
      }
    });
  const appearance = useAppearance();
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
    if (["compose", "draft", "revise"].includes(task.action)) setActivePanel("editor");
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
  useEffect(() => {
    if (followFeed.current && feedRef.current)
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [events.at(-1)?.id]);
  useEffect(() => {
    if (!browserMode || !task) return;
    return subscribeLive(() => { if (followFeed.current && feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight; });
  }, [task?.id]);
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
    setActivePanel(null); setModal(""); layout.reset();
    setNotice("已清空重來；上一稿已保存，可按「復原上一稿」。");
  });
  return (
    <div
      className={"studio v9 workbench-continuous " + (motion ? "motion-on" : "motion-off") + (fontScale >= 1.3 ? " large-type" : "")}
      style={{ "--ui-scale": fontScale }}
      data-theme={theme}
      data-accent={appearance.accent}
      data-surface={appearance.surface}
      data-top={topCollapsed ? "collapsed" : "open"}
      onPointerMove={(e) => {
        const panel = e.target.closest?.(".workspace-layout > .panel, .workflow-step");
        if (!panel) return;
        const r = panel.getBoundingClientRect();
        panel.style.setProperty("--mx", `${e.clientX - r.left}px`);
        panel.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
      data-focused={activePanel || "overview"}
      data-resizing={layout.dragging}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !modal && !confirm)
          setActivePanel(null);
      }}
    >
      <div className="aurora" aria-hidden="true"><i/><i/><i/></div>
      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src={intelligenceMark} alt="青報寫作室圖示"/>
          <strong>青報寫作室</strong>
          <span className="version-dot">{cloud ? "網路版" : browserMode ? "Claude 版" : "本機版"}</span>
        </div>
        <button className="document-switch" onClick={() => setModal("library")}>
          <FolderOpen size={15} />
          <span>{d.title || "未命名稿件"}</span>
          <ChevronRight size={13} />
        </button>
        <div className="top-tools">
          {browserMode && <button className="key-chip" onClick={() => setModal(providerSnapshot.current?.keySealed ? "models" : "setup")} title="金鑰、模型與強度設定">
            <span className={`key-dot ${providerSnapshot.current?.keySealed ? (keyLocked ? "locked" : "ready") : "missing"}`} aria-hidden="true"/>
            {providerSnapshot.current?.keySealed ? (keyLocked ? "金鑰已上鎖" : `${(providers.find(p => p.id === "claude")?.model || "").replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/-(\d+)$/, " $1").replace(/^\w/, c => c.toUpperCase())} · 強度${({low:"低",medium:"中",high:"高",xhigh:"很高",max:"最高"})[providers.find(p => p.id === "claude")?.effort] || "—"}`) : "設定金鑰"}
          </button>}
          {browserMode && providerSnapshot.current?.keySealed && !keyLocked && <button className="lock-button" onClick={lockNow} disabled={!!task} title={task ? "任務執行中無法上鎖" : "立即上鎖，需再輸入 PIN 才能進入"}><Lock size={13}/>上鎖</button>}
          {browserMode && <button className={`archive-chip ${archive.status.state}`} onClick={() => setModal("archive")} title="文章紀錄與 Google 雲端硬碟存檔">
            <Cloud size={14} aria-hidden="true"/>
            {archive.status.state === "saving" ? "存檔中…" : archive.status.state === "saved" ? "已存雲端" : archive.status.state === "auth" ? "點此重新連接 Google" : archive.status.state === "error" ? "存檔失敗" : "文章紀錄"}
          </button>}
          {cloud && identity && <button className="overview-button cloud-identity-button" title={guest ? quotaDetail : "私人稿庫"} onClick={() => openSessionPanel("identity")}>{anonymous ? `訪客 · ${quotaLabel}` : identity.role === "owner" ? "私人稿庫" : identity.displayName || "我的帳號"}</button>}
          {cloud && identity && <button className="overview-button cloud-logout-button" disabled={busy || !state.ready} onClick={logout}>登出</button>}
          <div className="font-controls" role="group" aria-label="統一字級">
            <button
              title="縮小所有文字"
              aria-label="縮小字級"
              disabled={fontScale <= 0.7}
              onClick={() =>
                setFontScale((n) =>
                  Math.max(0.7, Math.round((n - 0.1) * 10) / 10),
                )
              }
            >
              A−
            </button>
            <button
              title="還原字級"
              aria-label="還原字級"
              onClick={() => setFontScale(1)}
            >
              {Math.round(fontScale * 100)}%
            </button>
            <button
              title="放大所有文字"
              aria-label="放大字級"
              disabled={fontScale >= 2}
              onClick={() =>
                setFontScale((n) =>
                  Math.min(2, Math.round((n + 0.1) * 10) / 10),
                )
              }
            >
              A＋
            </button>
          </div>
          <button
            className="overview-button"
            onClick={() => setModal("task-status")}
            aria-label="查看任務狀態"
          >
            <Activity size={13} />
            任務狀態
          </button>
          <button className="restart-button" onClick={clearWorkspace} disabled={busy || !state.ready || state.saveState === "blocked"} title="保存上一稿、停止本次任務並開始空白新稿"><RefreshCw size={13}/>清空重來</button>
          {previousDraft && <button className="undo-restart" disabled={!canEdit || busy} onClick={() => act(async () => {await state.flush();state.selectDoc(previousDraft);setPreviousDraft(null);setNotice("已復原上一稿。");})}>復原上一稿</button>}
          <span className={"connection " + (connected ? "online" : "")}>
            <i />
            {cloud || browserMode ? (connected ? "已就緒" : "啟動中") : (connected ? "本機已連接" : "連接本機中")}
          </span>
          <span className="sync">
            {state.saveState === "saved"
              ? state.cloud
                ? "已儲存"
                : "已儲存"
              : state.saveState === "saving"
                ? "儲存中"
                : state.saveState === "blocked"
                  ? "儲存受阻"
                  : "連接中"}
          </span>
          <IconButton
            icon={theme === "dark" ? Sun : Moon}
            label={theme === "dark" ? "切換明亮模式" : "切換暗黑模式"}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          />
          {browserMode && <AppearanceMenu theme={theme} setTheme={setTheme} {...appearance}/>}
          <button type="button" className="collapse-top" aria-expanded={!topCollapsed} title={topCollapsed ? "展開寫作步驟與研究範圍" : "收合寫作步驟與研究範圍，讓對話區更高"} onClick={() => setTopCollapsed(v => !v)}>{topCollapsed ? <ChevronsDown size={15}/> : <ChevronsUp size={15}/>}<span>{topCollapsed ? "展開" : "收合"}</span></button>
          <IconButton
            icon={Settings2}
            label="工具與設定"
            onClick={() => openSessionPanel("settings")}
          />
          <Button
            icon={FileDown}
            disabled={!d.body.trim() || !d.title.trim()}
            onClick={() => setModal("export")}
          >
            匯出
          </Button>
        </div>
      </header>
      <div className="workflow-shell" data-collapsed={topCollapsed} inert={topCollapsed}><div>
      <nav className="workflow-bar" aria-label="寫作進度">
        {[
          ["主題", flow.selected, "找題、選定候選題"],
          ["大綱", flow.planned, "四小標八段，核准"],
          ["全文", flow.drafted, "撰寫八個段落"],
          ["檢核", flow.reviewed, "查證與品質評分"],
        ].map(([label, done, hint], i) => (
          <span key={label} aria-current={i === currentStep ? "step" : undefined} data-state={done ? "done" : i === currentStep ? "current" : "wait"} className={"workflow-step step-arrow " + (done ? "complete done " : "") + (i === currentStep ? "current" : !done ? "wait" : "")}>
            <i>{done ? <Check size={11} /> : i + 1}</i>
            <b>{label}</b>
            <small className="step-hint">{done ? "已完成" : i === currentStep ? hint : hint}</small>
          </span>
        ))}
        <section className="research-scope scope-inline" aria-label="本篇研究範圍">
          <span className="scope-label" title={d.column === "兩岸論壇" ? "兩岸事件・政策與制度分析" : "國際關係・戰略與全球治理"}><BookOpen size={14}/><strong>研究範圍</strong></span>
          <fieldset disabled={!canEdit || busy}>
            <div className="column-tabs" role="group" aria-label="選擇專欄">{["兩岸論壇", "國際瞭望"].map(column => <button key={column} aria-pressed={d.column === column} onClick={() => patch({column})}>{column}</button>)}</div>
            <div className="period-options" role="group" aria-label="研究期間">{[7,14,30,90,180,365].map(days => <button key={days} aria-pressed={w.days === days} onClick={() => pw({days})}>{days}天</button>)}</div>
          </fieldset>
        </section>
      </nav>
      </div></div>
      <div className="activity-row">
        {topCollapsed && <span className="mini-steps" aria-label="寫作進度">{["主題","大綱","全文","檢核"].map((label, i) => <b key={label} data-state={[flow.selected, flow.planned, flow.drafted, flow.reviewed][i] ? "done" : i === currentStep ? "current" : "wait"}>{i + 1} {label}</b>)}</span>}
        <div className="activity-marquee" aria-label="搜尋與證據跑馬燈">
          <button
            className="evidence-backup"
            onClick={() => setModal("evidence")}
          >
            來源 {sources.length}
          </button>
          <strong className={presentation.moving ? "marquee-running" : ""}>
            {notice || state.storageError || statusText}
          </strong>
          <div className="marquee-window" tabIndex={0}>
            <div className="marquee-track" data-moving={presentation.moving} style={{ "--marquee-duration": Math.max(30, Math.round((String(presentation.detail || "").length + (latest?.queries || []).join("").length + (latest?.sources || []).reduce((n, x) => n + String(x.title || x.url || "").length + 8, 0)) * 0.3)) + "s" }}>
              <span>{presentation.detail}</span>
              {(latest?.queries || []).map((q, i) => (
                <span key={i}>已查詢：{q}</span>
              ))}
              {(latest?.sources || []).map((s, i) => (
                <a
                  key={s.url}
                  href={safeUrl(s.url) || undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  已回報來源：{s.title}
                </a>
              ))}
            </div>
          </div>
          {task && (
            <>
              <span className="elapsed-time">
                {presentation.elapsedSeconds}{" "}
                秒
              </span>
              {!currentJob && activeDelivery?.status === "failed" && (
                <button onClick={() => act(state.retryDelivery)}>
                  重試
                </button>
              )}
              <IconButton
                icon={Square}
                label={stopBusy ? "正在停止任務" : presentation.active ? "停止本次任務" : "結束此任務"}
                disabled={stopBusy || !presentation.canStop}
                onClick={async () => {
                  setStopBusy(true); setNotice("");
                  try { await state.cancelTask(); } catch (e) { setNotice(e.message); }
                  finally { setStopBusy(false); }
                }}
              />
            </>
          )}
        </div>
        <button className="reset-layout" onClick={layout.reset}>
          還原版面
        </button>
      </div>
      {(state.saveState === "blocked" || state.conflict) && (
        <div className="workspace-alert" role="alert">
          <span>
            {state.conflict
              ? "稿件有較新版本，未儲存修改已保留。"
              : state.storageError || notice}
          </span>
          {state.saveState === "blocked" && (
            <>
              <button onClick={() => backup(true)}>下載副本</button>
              <button
                onClick={() =>
                  setConfirm({
                    title: "載入最新版本",
                    message: "請先下載未儲存副本，再載入最新版本。",
                    onConfirm: () => state.reload(),
                  })
                }
              >
                載入最新
              </button>
            </>
          )}
        </div>
      )}
      <main
        className="workspace-layout"
        aria-label="同頁協作工作台"
        ref={layout.ref}
        style={layout.style}
      >
        <section
          className="panel chat-panel"
          aria-label="主題對話工作區"
          style={layout.panelStyle("chat")}
          {...panelFocus("chat")}
        >
          <PanelTitle icon={MessageCircle} kicker="步驟 1 · 找題" title="主題對話" onReset={() => layout.resetPanel("chat")}>
            <button type="button" className="panel-reset" title={layout.chatFocused ? "還原三欄" : "放大對話區"} onClick={layout.toggleChatFocus}>{layout.chatFocused ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}<span>{layout.chatFocused ? "還原" : "放大"}</span></button>
            <IconButton
              icon={RefreshCw}
              label="更新協作動態"
              disabled={busy}
              onClick={() => act(() => state.refresh())}
            />
          </PanelTitle>
          <div
            className="chat-feed scroll-area"
            ref={feedRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              followFeed.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 45;
            }}
            aria-label="主題對話紀錄"
            tabIndex={0}
          >
            {!conversation.length && (
              <div className="chat-empty">
                <span className="assistant-symbol">
                  <Sparkles size={20} />
                </span>
                <b>想寫什麼，一起找切角</b>
                <p>
                  《青年日報》〈{d.column}
                  〉。五個候選、一題推薦。先調整大綱，再寫全文。
                </p>
                <div className="chat-suggestions">
                  {[`幫我找近 ${w.days} 天適合〈${d.column}〉的五個候選主題`, d.column === "兩岸論壇" ? "最近兩岸有哪些值得評論的政策變化？" : "最近國際局勢有哪些值得評論的新發展？", "我想寫國防與社會韌性，可以從哪些切角切入？"].map(t => <button type="button" key={t} disabled={!canEdit || busy} onClick={() => setCommand(t)}>{t}</button>)}
                </div>

              </div>
            )}
            {conversation.map((e) => (
              <article
                key={e.id}
                className={
                  "chat-message " +
                  (e.kind === "queued"
                    ? "user"
                    : e.kind === "progress"
                      ? "work-event"
                      : "assistant")
                }
              >
                <div>
                  <b>
                    {e.kind === "queued"
                      ? "你"
                      : e.kind === "progress"
                        ? taskNames[e.stage]
                        : e.kind === "cancelled"
                          ? "已取消"
                          : "AI 編輯"}
                  </b>
                  <time>{clock(e.at)}</time>
                </div>
                <p>{conversationSummary(e.summary)}</p>
              </article>
            ))}
            {task && browserMode && presentation.active && <LiveActivity stage={statusText} detail={latest ? conversationSummary(latest.summary) : ""}/>}
            {task && !(browserMode && presentation.active) && (
              <div className="chat-working" role="status">
                <Activity size={13} />
                <div>
                  <b>{statusText}</b>
                  <p>{presentation.detail}</p>
                  <small>
                    已經過{" "}
                    {presentation.elapsedSeconds ?? 0}{" "}
                    秒 ·{" "}
                    {presentation.active ? (latest ? `上次回報 ${lastReportAge} 秒前` : "尚未回報進度") : currentJob?.status === "cancelled" ? "已停止" : ["paused", "failed"].includes(currentJob?.status) ? "已暫停" : "本次執行已結束"}
                  </small>
                </div>
              </div>
            )}
            {delivery &&
              !events.some((e) => e.taskId === delivery.taskId) &&
              delivery.status === "sending" && (
                <article className="chat-message user">
                  <b>你 · 傳送中</b>
                  <p>{delivery.text}</p>
                </article>
              )}
            {state.clarification && (
              <article className="chat-message assistant">
                <b>需要你補充</b>
                <p>{state.clarification.summary}</p>
                {state.clarification.questions.map((q, i) => (
                  <p key={i}>{q}</p>
                ))}
              </article>
            )}
          </div>
          <form
            className="chat-composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (command.trim()) run("discuss", command);
            }}
          >
            {!guest && browserMode && keyLocked && <div className="connection-help"><span>Claude 金鑰已上鎖。</span><Button type="button" variant="primary" onClick={() => setGate("unlock")}>輸入 PIN 解鎖</Button></div>}
            {!guest && !providers.some(p => p.configured) && <div className="connection-help">{browserMode ? <><span>還沒連接 Claude。</span><Button type="button" variant="primary" onClick={() => setModal("setup")}>設定金鑰</Button></> : <span>請由「工具與設定 → 管理接力」設定免費雲端金鑰。</span>}</div>}
            {paused && <JobRecovery presentation={presentation} busy={busy || stopBusy} checkpointDetail={pausedDraftDetail} onRetry={() => act(state.retryTask)} onResume={() => act(state.resumeTask)}/>}
            <textarea
              aria-label="給 AI 的指令"
              value={command}
              disabled={cloud && !state.ready}
              maxLength={6000}
              rows={2}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={cloud && !state.ready ? "正在載入你的稿庫…" : "輸入訊息，例如：幫我找近一個月台海的切角…（Enter 送出，Shift+Enter 換行）"}
              onInput={(e) => { const el = e.currentTarget; el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 220) + "px"; }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey && !e.nativeEvent.isComposing &&
                  command.trim() &&
                  !busy &&
                  !task
                ) {
                  e.preventDefault();
                  run("discuss", command);
                }
              }}
            />
            <div>
              <button
                type="button"
                disabled={!canEdit || busy}
                onClick={() => run("research", command)}
              >
                <Search size={12} />
                找主題
              </button>
              <span>{task ? statusText : busy ? "正在送出" : "Enter 送出"}</span>
              <button
                className="send-button"
                type="submit"
                aria-label="送出指令"
                disabled={!canEdit || busy || !command.trim()}
              >
                <Send size={14} />
              </button>
            </div>
          </form>
          {layout.panelSeparator("chat")}
        </section>
        {layout.separator(0)}
        <section
          className="panel outline-panel"
          aria-label="論證大綱工作區"
          style={layout.panelStyle("outline")}
          {...panelFocus("outline")}
        >
          <PanelTitle icon={Layers3} kicker="步驟 2 · 選題與大綱" title="主題與大綱" onReset={() => layout.resetPanel("outline")}>
            <span className="count-pill">{planDoc.outline.length}/8</span>

          </PanelTitle>
          <div className="outline-content scroll-area" tabIndex={0}>
            <CandidateTopics research={research} selectedIndex={chosenIndex} disabled={!canEdit || busy || !connected} onChoose={chooseTopic}/>
            {!research?.topics?.length && (
              <p className="stream-empty">
                在左側按「找主題」，預設提供五個方向。
              </p>
            )}
            {(d.topic || d.outline.length || d.body.trim()) ? <InlinePlan doc={d} preview={planPreview ? planDoc : null} previewLabel={repairPreview ? "待修復規劃 · 尚未核准；已保存的大綱與原稿保留。" : undefined} disabled={!canEdit} canRewrite={canReplan} onChange={patch} onRewrite={rewritePlan} onConfirmTopic={approveTopic} selected={flow.selected}/> : <div className="planning-welcome"><Layers3 size={26}/><b>先找題，再一起規劃</b><p>選用候選題後，保留選定事件，AI 會一起設計正式題目、文章方向、四個小標與八段規劃，供你修改與核准。</p><div><span>選題</span><ChevronRight size={12}/><span>微調</span><ChevronRight size={12}/><span>確認</span></div></div>}
          </div>
          <footer className="panel-foot plan-next-action">
            <span className={flow.planned ? "approved" : ""}>{repairPreview ? "待修復規劃 · 尚未核准" : planPreview ? "大綱預覽 · 尚未核准" : flow.planned ? "作者已核准大綱" : d.outline.length === 8 ? "待你修改並核准" : "四個小標題 · 八段"}</span>
            {task ? null
              : flow.planned ? <button className="start-draft-button" disabled={!connected || !canEdit || busy} onClick={startDraft}>{d.body ? "重新撰寫全文" : "開始撰寫全文"} <Sparkles size={12}/></button>
              : d.outline.length === 8 ? <button disabled={!canEdit || busy} onClick={approveOutline}><Check size={12}/>核准大綱</button>
              : <button disabled={!canReplan} onClick={() => rewritePlan("請規劃四個小標題，各兩段；逐段列出內容、依據與方向，由系統比對命題及來源。")}>產生大綱 <Sparkles size={12}/></button>}
          </footer>
          {layout.panelSeparator("outline")}
        </section>
        {layout.separator(1)}
        <section
          className="panel editor-panel"
          aria-label="撰寫全文工作區"
          style={layout.panelStyle("editor")}
          {...panelFocus("editor")}
        >
          <PanelTitle icon={PenLine} kicker="步驟 3–4 · 全文與檢核" title="撰寫全文" onReset={() => layout.resetPanel("editor")}>
            <span className="word-count">
              {countWords(preview?.body ?? d.body)} 字 ·{" "}
              {paragraphs(preview?.body ?? d.body).length} 段
            </span>
            <IconButton
              icon={History}
              label="正文版本"
              onClick={() => setModal("history")}
            />

          </PanelTitle>
          <A4Editor
            editPlanFields={false}
            doc={d}
            preview={preview ? {...preview, sectionHeadings:preview.sectionHeadings ?? d.sectionHeadings} : null}
            disabled={!canEdit}
            onChange={patch}
            onSelection={setSelection}
          />
          {selection && (
            <form
              className="selection-bar"
              onSubmit={(e) => {
                e.preventDefault();
                if (revisionText.trim()) submitSelection();
              }}
            >
              <div>
                <b>已圈選 {countWords(selection.text)} 字</b>
                <span>{selection.text.slice(0, 65)}</span>
                <IconButton
                  type="button"
                  icon={X}
                  label="取消圈選"
                  onClick={() => setSelection(null)}
                />
              </div>
              <label>
                <input
                  aria-label="圈選修訂要求"
                  placeholder="例如：縮短這段，保留原有論點"
                  maxLength={6000}
                  value={revisionText}
                  onChange={(e) => setRevisionText(e.target.value)}
                />
                <button
                  disabled={
                    !connected || !canEdit || busy || !revisionText.trim()
                  }
                >
                  修訂選取 <Sparkles size={13} />
                </button>
              </label>
            </form>
          )}
          <footer className="editor-footer">
            <span>
              {preview
                ? "已收到部分草稿，等待完整回填"
                : selection
                  ? "僅修改圈選範圍"
                  : task
                    ? "協作期間暫停編輯"
                    : d.body && !flow.planned
                      ? "待審草稿 · 可圈選修訂或手動編輯"
                      : "直接編輯文字 · 圈選交給 AI 修訂"}
            </span>
            <button onClick={() => setModal("quality")}>
              <ShieldCheck size={14} />
              品質檢核 {w.quality ? flow.quality.current ? `${flow.quality.total}/100${flow.quality.readyForSubmission ? "" : " · 未通過"}` : "· 需重檢" : ""}
            </button>
          </footer>
          {layout.panelSeparator("editor")}
        </section>
      </main>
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
                <article className="evidence-card" key={s.id || s.url}>
                  <header className="evidence-heading">
                    <span className="source-glyph">{i + 1}</span>
                    <div>
                      <b>{s.title || "未命名來源"}</b>
                      <small>
                        {s.publisher || "原始資料"}
                        {s.date ? ` · ${s.date}` : ""} ·{" "}
                        {s.status === "verified"
                          ? "已核對"
                          : s.status === "conflict"
                            ? "有矛盾"
                            : "待核對"}
                      </small>
                    </div>
                  </header>
                  <p>{s.excerpt || "尚未回報原文摘錄。"}</p>
                  <div className="evidence-actions">
                    <a
                      href={safeUrl(s.url) || undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      閱讀原文 <ArrowUpRight size={12} />
                    </a>
                  </div>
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
      {modal === "library" && (
        <Dialog title="我的稿件" onClose={() => setModal("")}>
          <div className="library-list">
            {library.documents.map((x) => (
              <button
                key={x.id}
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
      {modal === "quality" && (
        <Dialog title="文章品質與交付檢查" wide onClose={() => setModal("")}>
          <QualityReviewPanel doc={d} result={w.quality?.result} quality={flow.quality} report={report}
            disabled={!connected || !canEdit || busy || !flow.planned || !d.body}
            onReview={() => act(async () => {
              await state.flush();
              const current = state.getCurrentDoc();
              if (!workflowStatus(current).drafted) {
                patch({ collaboration: { ...(current.collaboration || emptyWorkflow()), draftFor: planSignature(current) } }, current.id);
                await state.flush();
              }
              await state.runTask("quality", "請檢核目前全文，逐段核對命題、原文來源、事件日期與分析方向，列出配分依據及修訂建議。");
            })}
            onRevise={feedback => act(async () => {
              await state.runTask("revise", feedback);
              setActivePanel("editor");
              setModal("");
            })}/>
        </Dialog>
      )}
      {modal === "export" && (
        <Dialog title="匯出與定稿" onClose={() => setModal("")}>
          {!cloud && !browserMode && <Field label="儲存資料夾" hint="輸入既有資料夾路徑；~/Desktop 是桌面。可從 Finder 複製路徑。同名檔案會另存新檔。"><input aria-label="儲存資料夾" value={exportDir} onChange={e => setExportDir(e.target.value)} placeholder="~/Desktop"/></Field>}
          {cloud && <p>文件由瀏覽器下載或選擇儲存位置；先同步目前稿件，再產生匯出文件。</p>}
          <h3>{d.title}</h3>
          <p>
            {d.column} · {countWords(d.body)} 字 · {paragraphs(d.body).length}{" "}
            段
          </p>
          <div className="dialog-actions">
            <Button icon={FileDown} disabled={busy || (!cloud && !browserMode && !exportDir.trim())} onClick={() => exportLocal("md")}>儲存 MD</Button>
            <Button icon={FileDown} disabled={busy || (!cloud && !browserMode && !exportDir.trim())} onClick={() => exportLocal("word","review")}>儲存審閱 Word</Button>
            <Button
              disabled={!flow.reviewed || flow.accepted || !canEdit}
              onClick={() =>
                setConfirm({
                  title: "確認最終稿",
                  message:
                    "我已閱讀全文並核對關鍵來源，接受目前稿件。後續修改會使這次確認失效。",
                  onConfirm: () => pw({ finalAccepted: articleSignature(d) }),
                })
              }
            >
              {flow.accepted ? "已確認最終稿" : "確認最終稿"}
            </Button>
            <Button
              variant="primary"
              icon={FileDown}
              disabled={!flow.accepted || busy || (!cloud && !browserMode && !exportDir.trim())}
              onClick={() => exportLocal("word","submission")}
            >
              儲存投稿 Word
            </Button>
          </div>
          {!flow.reviewed && (
            <Notice>
              審閱版可隨時匯出。投稿版需完成大綱核准、品質審閱與作者確認。
            </Notice>
          )}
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
      {(modal === "setup" || modal === "models") && <KeySetupWizard mode={modal === "models" ? "models" : "full"} current={providerSnapshot.current} onDone={saved => { applyProviderConfig(saved); }} onClose={() => setModal("")}/>}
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
          <ProviderSettingsEntry readonly={guest} onOpen={() => openSessionPanel("providers")}/>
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
              <p>
                右上 A− / A＋調整對話、大綱、正文與彈出框；不改 Word 輸出字級。
              </p>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <b>介面字型</b>
              <p>使用目前系統繁體中文字型，正文與介面一致。</p>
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
