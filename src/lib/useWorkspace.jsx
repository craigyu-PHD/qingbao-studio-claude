import { useEffect, useRef, useState } from "react";
import {
  makeDoc,
  parseBackup,
  STORAGE_KEY,
  uid,
  fingerprint,
  emptyReview,
} from "./core.mjs";
import { isTopicRequest, preferredTopicCount } from "./interaction.mjs";
import { emptyWorkflow } from "./workflow-state.mjs";
import {
  cloud,
  getHostIdentity,
  recoveryStorageKey,
  recoveryStorageKeys,
  readRecovery,
  callTool,
  initializeHost,
  onToolResult,
  workspaceOf,
  sendTaskMessage,
  getJobs,
  cancelJob,
  resumeJob,
  getProviders,
  saveProviders,
  updateContext,
} from "./host-bridge.mjs";
import { refreshWorkspaceStatus, cancelPendingStatus, acceptJobSnapshot } from "./job-presentation.mjs";
const fresh = () => ({ ...makeDoc(), collaboration: emptyWorkflow() });
export function useWorkspace() {
  const [identity] = useState(() => getHostIdentity());
  const recoveryKey = recoveryStorageKey(identity);
  function clearRecovery() { for (const key of recoveryStorageKeys(identity)) localStorage.removeItem(key); }
  const [initial] = useState(() => {
    const d = fresh();
    return { schemaVersion: 1, activeId: d.id, documents: [d] };
  });
  const [library, setView] = useState(initial),
    [saveState, setSaveState] = useState("loading"),
    [error, setError] = useState(""),
    [connected, setConnected] = useState(false),
    [ready, setReady] = useState(false),
    [pending, setPending] = useState(null),
    [job, setJobValue] = useState(null),
    [activity, setActivity] = useState({ events: [] }),
    [lastResponse, setLastResponse] = useState(null),
    [clarification, setClarification] = useState(null),
    [delivery, setDelivery] = useState(null),
    [legacy, setLegacy] = useState(false),
    [conflict, setConflict] = useState(false);
  const live = useRef(initial),
    revision = useRef(-1),
    dirty = useRef(false),
    generation = useRef(0),
    saving = useRef(null),
    blocked = useRef(false),
    sessionBlocked = useRef(false),
    loaded = useRef(false),
    mounted = useRef(true),
    taskOperation = useRef(false),
    taskEpoch = useRef(0),
    activityVersions = useRef(new Map()),
    connectionError = useRef(""),
    pollActivity = useRef(false),
    reschedulePoll = useRef(null);
  const activePolling = (!!pending && (!job || job.taskId !== pending.id)) || !!job && !["complete", "cancelled", "paused", "failed"].includes(job.status);
  pollActivity.current = activePolling;
  function setJob(value) { setJobValue(previous => acceptJobSnapshot(previous, value)); }
  function getCurrentDoc() {
    return live.current.documents.find((d) => d.id === live.current.activeId) || live.current.documents[0];
  }
  function fail(e) {
    sessionBlocked.current = e.code === "CLOUD_SESSION_EXPIRED";
    blocked.current = true;
    setError(e.message);
    setSaveState("blocked");
  }
  function adoptActivity(w) {
    const documentId = w.library.activeId;
    if (
      w.activity &&
      w.activity.version >= (activityVersions.current.get(documentId) ?? -1)
    ) {
      activityVersions.current.set(documentId, w.activity.version);
      setActivity(previous => previous.documentId === documentId && previous.version === w.activity.version
        ? previous : { ...w.activity, documentId });
    }
    const nextResponse = w.lastResponse || null;
    setLastResponse(previous => JSON.stringify(previous) === JSON.stringify(nextResponse) ? previous : nextResponse);
  }
  function adopt(w, force = false) {
    if (w && w.revision >= revision.current) adoptActivity(w);
    if (!w || (!force && loaded.current && w.revision <= revision.current))
      return;
    if (!force && dirty.current && w.revision !== revision.current) {
      setConflict(true);
      blocked.current = true;
      setSaveState("blocked");
      return;
    }
    revision.current = w.revision;
    setPending(w.pending);
    setClarification(w.clarification);
    if (!dirty.current || force) {
      live.current = w.library;
      setView(w.library);
      dirty.current = false;
      setSaveState("saved");
    }
    loaded.current = true;
    setReady(true);
    updateContext(w);
  }
  async function reload(discardRecovery = true) {
    const result = await callTool("qingbao_get_workspace");
    const w = workspaceOf(result);
    if (!w) throw Error(cloud ? "網路服務未傳回完整工作台資料。" : "本機服務未傳回完整工作台資料。");
    blocked.current = false;
    setConflict(false);
    setError("");
    adopt(w, true);
    if (mounted.current) setConnected(true);
    try {
      if (discardRecovery) clearRecovery();
    } catch {}
  }
  async function flush() {
    if (saving.current) {
      await saving.current;
      if (dirty.current) return flush();
      return getCurrentDoc();
    }
    if (!dirty.current) return getCurrentDoc();
    if (blocked.current || !loaded.current) throw Error("請先處理儲存問題。");
    const value = live.current,
      seq = generation.current;
    setSaveState("saving");
    saving.current = (async () => {
      try {
        const result = await callTool("qingbao_save_workspace", {
            expectedRevision: revision.current,
            library: value,
          }),
          w = workspaceOf(result);
        if (!w) throw Error(cloud ? "網路服務未傳回儲存結果，請保留目前輸入。" : "本機服務未傳回儲存結果，請保留目前輸入。");
        revision.current = w.revision;
        setPending(w.pending);
        adoptActivity(w);
        setClarification(w.clarification);
        if (seq === generation.current) {
          dirty.current = false;
          setSaveState("saved");
          try {
            clearRecovery();
          } catch {}
        }
        updateContext(w);
      } catch (e) {
        fail(e);
        throw e;
      } finally {
        saving.current = null;
      }
    })();
    await saving.current;
    if (dirty.current) return flush();
    return getCurrentDoc();
  }
  function setLibrary(value) {
    if (!loaded.current || blocked.current)
      throw Error("工作台尚未就緒，請先處理儲存提示。");
    const next = typeof value === "function" ? value(live.current) : value;
    generation.current++;
    dirty.current = true;
    live.current = next;
    setView(next);
    setSaveState("saving");
    try {
      localStorage.setItem(recoveryKey, JSON.stringify(next));
    } catch {
      setError("無法保存瀏覽器緊急副本。請保持此頁開啟，確認稿件儲存完成。");
    }
  }
  async function refreshStatus() {
    try {
      await refreshWorkspaceStatus({
        readWorkspace: () => callTool("qingbao_refresh_workspace"), readJobs: getJobs,
        onJob: value => { if (mounted.current) setJob(value); },
        onWorkspace: result => {
          if (!mounted.current) return;
          const w = workspaceOf(result);
          if (!w) throw Error(cloud ? "網路服務未傳回完整工作台資料。" : "本機服務未傳回完整工作台資料。");
          if (dirty.current || saving.current || blocked.current) adoptActivity(w); else adopt(w);
        },
      });
      if (!mounted.current) return;
      setConnected(true);
      const resolvedError = connectionError.current;
      connectionError.current = "";
      if (resolvedError && !blocked.current) setError(previous => previous === resolvedError ? "" : previous);
    } catch (e) {
      if (mounted.current) {
        // A transport failure is recoverable; a save conflict still needs explicit resolution.
        if (!blocked.current) setError(e.message);
        if (["LOCAL_UNCONFIRMED", "CLOUD_UNCONFIRMED", "CLOUD_SESSION_EXPIRED"].includes(e.code)) {
          connectionError.current = e.message;
          setConnected(false);
        }
      }
      throw e;
    }
  }
  useEffect(() => {
    mounted.current = true;
    const off = onToolResult((result) => {
      const w = workspaceOf(result);
      if (w) {
        if (saving.current || dirty.current || blocked.current)
          adoptActivity(w);
        else adopt(w);
      }
    });
    (async () => {
      let healthOk = false;
      try {
        await initializeHost();
        healthOk = true;
        setConnected(true);
        if (!loaded.current) await reload(false);
        setJob((await getJobs()).current);
        try {
          setLegacy(!cloud && !!localStorage.getItem(STORAGE_KEY));
          const rescue = readRecovery(localStorage, identity);
          if (rescue) {
            fail(
              new Error(
                "找到上次未儲存的修改。請先從稿件選單下載緊急副本，再載入最新版本，最後可新增匯入副本。",
              ),
            );
          }
        } catch {}
      } catch (e) {
        if (mounted.current) {
          setConnected(healthOk);
          fail(e);
        }
      }
    })();
    let polling = false;
    const refresh = async () => {
      if (polling || !loaded.current || (cloud && document.visibilityState === "hidden")) return;
      try {
        polling = true;
        await refreshStatus();
      } catch {} finally {
        polling = false;
      }
    };
    let poll;
    function schedulePoll() {
      clearTimeout(poll);
      if (!mounted.current || document.visibilityState === "hidden") return;
      const delay = cloud ? (pollActivity.current ? 5000 : 60000) : (pollActivity.current ? 1000 : 15000);
      poll = setTimeout(() => refresh().finally(schedulePoll), delay);
    }
    function wakePoll() {
      clearTimeout(poll);
      if (document.visibilityState !== "hidden") refresh().finally(schedulePoll);
    }
    reschedulePoll.current = schedulePoll;
    schedulePoll();
    window.addEventListener("focus", wakePoll);
    document.addEventListener("visibilitychange", wakePoll);
    function authenticated() {
      initializeHost().then(() => {
        if (!mounted.current) return;
        setConnected(true);
        if (!loaded.current) { reload(false).catch(fail); return; }
        if (sessionBlocked.current || !blocked.current) {
          sessionBlocked.current = false;
          blocked.current = false;
          setError("");
          if (dirty.current) flush().catch(() => {});
          else setSaveState("saved");
        }
        refresh();
      }).catch(e => { if (mounted.current) setError(e.message); });
    }
    window.addEventListener("qingbao-session-restored", authenticated);
    function unload(e) {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", unload);
    return () => {
      mounted.current = false;
      off();
      clearTimeout(poll);
      reschedulePoll.current = null;
      window.removeEventListener("focus", wakePoll);
      document.removeEventListener("visibilitychange", wakePoll);
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("qingbao-session-restored", authenticated);
    };
  }, []);
  useEffect(() => {
    reschedulePoll.current?.();
  }, [activePolling]);
  useEffect(() => {
    if (!dirty.current || blocked.current) return;
    const timer = setTimeout(() => flush().catch(() => {}), 600);
    return () => clearTimeout(timer);
  }, [library]);
  const doc =
    library.documents.find((d) => d.id === library.activeId) ||
    library.documents[0];
  function updateDoc(patch, target = doc.id) {
    setLibrary((p) => ({
      ...p,
      documents: p.documents.map((d) => {
        if (d.id !== target) return d;
        const next = {
          ...d,
          ...(typeof patch === "function" ? patch(d) : patch),
          updatedAt: new Date().toISOString(),
        };
        if (fingerprint(next) !== fingerprint(d)) next.review = emptyReview();
        return next;
      }),
    }));
  }
  function addDoc(d = fresh()) {
    if (live.current.documents.length >= 100)
      throw Error("最多保留100篇稿件，請先備份並整理。");
    setLibrary((p) => ({
      ...p,
      activeId: d.id,
      documents: [d, ...p.documents],
    }));
  }
  async function prepareAndRunTask(action, feedback = "", selection) {
    if (!connected)
      throw Error(
        cloud ? "網路服務尚未連接，請確認網路或重新登入；目前稿件已保留。" : "本機服務尚未連接，請確認青報寫作室仍在執行並重新載入。",
      );
    const current = live.current.documents.find(
      (x) => x.id === live.current.activeId,
    );
    if (action === "discuss" && isTopicRequest(feedback)) action = "research";
    if (
      action !== "research" &&
      !current.collaboration?.request.trim() &&
      feedback.trim()
    ) {
      updateDoc({
        collaboration: {
          ...(current.collaboration || emptyWorkflow()),
          request: feedback.trim(),
        },
      });
    }
    setDelivery({
      documentId: current.id,
      text: feedback || "開始協作",
      status: "sending",
    });
    try {
      await flush();
      const r = await callTool("qingbao_prepare_task", {
        expectedRevision: revision.current,
        documentId: live.current.activeId,
        action,
        feedback,
        ...(action === "research"
          ? { topicCount: preferredTopicCount(feedback) }
          : {}),
        ...(selection ? { selection } : {}),
      });
      const w = workspaceOf(r);
      if (!w?.pending) throw Error(cloud ? "網路服務沒有建立工作，請更新狀態後再試。" : "本機服務沒有建立工作，請更新狀態後再試。");
      adopt(w);
      await deliver(w.pending, feedback);
    } catch (e) {
      setDelivery((p) =>
        p?.status === "unconfirmed" ? p : { ...p, status: "failed" },
      );
      throw e;
    }
  }
  async function runTask(action, feedback = "", selection) {
    if (taskOperation.current) throw Error("正在保存並啟動工作，請稍候。");
    taskOperation.current = true;
    try { return await prepareAndRunTask(action, feedback, selection); }
    finally { taskOperation.current = false; }
  }
  async function deliver(task, text = task.feedback) {
    const epoch = taskEpoch.current;
    setDelivery({
      documentId: task.documentId,
      taskId: task.id,
      text,
      status: "sending",
    });
    try {
      const response = await sendTaskMessage(task);
      if (epoch !== taskEpoch.current || !mounted.current) return;
      setJob(response.job);
      setDelivery({
        documentId: task.documentId,
        taskId: task.id,
        text,
        status: "sent",
      });
    } catch (error) {
      if (epoch !== taskEpoch.current || !mounted.current) return;
      const unconfirmed = !["LOCAL_REJECTED", "CLOUD_REJECTED", "CLOUD_SESSION_EXPIRED"].includes(error.code);
      setDelivery({
        documentId: task.documentId,
        taskId: task.id,
        text,
        status: unconfirmed ? "unconfirmed" : "failed",
      });
      if (error.code === "CLOUD_SESSION_EXPIRED") throw error;
      throw Error(
        unconfirmed
          ? (cloud ? "網路任務啟動結果尚未確認。請更新任務狀態，指令與原稿已保留。" : "本機任務啟動結果尚未確認。請更新任務狀態，指令與原稿已保留。")
          : (cloud ? "網路服務未接受任務。請確認 API 設定並重送；任務與原稿已保留。" : "本機服務未接受任務。請確認金鑰設定並重送；任務與原稿已保留。"),
      );
    }
  }

  async function retryDelivery() {
    if (!pending) throw Error("請重新送出問題。");
    if (delivery?.taskId !== pending.id || !["failed", "unconfirmed"].includes(delivery.status))
      throw Error("目前沒有可重送的任務。");
    await flush();
    const [workspaceResult, jobsResult] = await Promise.all([
      callTool("qingbao_refresh_workspace"),
      getJobs(),
    ]);
    setJob(jobsResult.current);
    if (jobsResult.current?.taskId === pending.id) {
      setDelivery({
        documentId: pending.documentId,
        taskId: pending.id,
        text: pending.feedback,
        status: "sent",
      });
      return jobsResult.current;
    }
    const w = workspaceOf(workspaceResult);
    if (!w) throw Error("尚未取得最新工作狀態，請稍後再試。");
    adopt(w);
    if (w.pending?.id !== pending.id)
      throw Error("任務已完成或取消，工作台已更新，不需要重送。");
    if (
      w.activity?.events?.some(
        (e) => e.taskId === pending.id && e.kind === "progress",
      )
    )
      throw Error("已收到任務進度，不能再次啟動；請更新任務狀態。");
    return deliver(w.pending);
  }

  async function cancelPending(current) {
    const result = await cancelPendingStatus({
      pending: current.pending, readJobs: getJobs, stopJob: cancelJob,
      readWorkspace: () => callTool("qingbao_refresh_workspace"),
      onJob: value => { if (mounted.current) setJob(value); },
    });
    const latest = workspaceOf(result);
    if (!latest) throw Error("無法確認取消後的工作台狀態。");
    if (latest.pending?.id === current.pending?.id) {
      return workspaceOf(
        await callTool("qingbao_cancel_task", {
          expectedRevision: latest.revision,
        }),
      );
    }
    return latest;
  }

  async function cancelTask() {
    taskEpoch.current++;
    await flush();
    // Cancel the known task first; a large manuscript response must not delay the stop request.
    if (pending) adopt(await cancelPending({ pending }));
    else await reload(false);
    setDelivery(null);
  }
  async function replaceTask(action, feedback = "", selection) {
    if (taskOperation.current) throw Error("正在保存並啟動工作，請稍候。");
    taskOperation.current = true;
    try {
      await flush();
      const current = workspaceOf(await callTool("qingbao_refresh_workspace"));
      if (!current) throw Error("尚未取得目前工作，沒有取消或重送指令。");
      const latest = current.pending ? await cancelPending(current) : current;
      if (!latest || latest.pending) throw Error("尚未確認舊工作已取消；目前大綱與段落已保留。");
      // A newer local edit must never be discarded by a cancellation response.
      if (dirty.current) throw Error("取消期間收到新修改。請等稿件儲存後，再重新產生大綱。");
      adopt(latest);
      return await prepareAndRunTask(action, feedback, selection);
    } finally { taskOperation.current = false; }
  }
  async function restartWorkspace() {
    if (live.current.documents.length >= 100)
      throw Error("稿庫已滿，請先備份整理；沒有清除原稿。");
    await flush();
    const current = workspaceOf(await callTool("qingbao_refresh_workspace"));
    if (!current)
      throw Error("未取得最新稿庫，沒有清除畫面。請更新狀態後再試。");
    if (current.pending) adopt(await cancelPending(current), true);
    else adopt(current, true);
    addDoc();
    await flush();
    setDelivery(null);
  }

  async function resumeTask(expectedStatus) {
    const current = (await getJobs()).current;
    setJob(current);
    if (!current || current.taskId !== pending?.id || !["paused", "failed"].includes(current.status) || current.canResume === false || (expectedStatus && current.status !== expectedStatus))
      throw Error("目前沒有可續跑或重試的任務，已更新執行狀態。");
    if (current.nextAttemptAt && Date.parse(current.nextAttemptAt) > Date.now()) throw Error("任務仍在冷卻期間，請等候顯示的時間後再試。");
    const response = await resumeJob(current.id);
    setJob(response.job);
    return response.job;
  }

  async function importLegacy() {
    if (cloud) throw Error("網路版請使用稿件選單匯入指定備份。");
    const old = parseBackup(localStorage.getItem(STORAGE_KEY) || "{}");
    if (old.documents.length + live.current.documents.length > 100)
      throw Error("匯入後超過100篇。");
    const docs = old.documents.map((d) => ({
      ...d,
      id: uid(),
      collaboration: {
        ...(d.collaboration || emptyWorkflow()),
        briefApproved: "",
        topicApproved: "",
        outlineApproved: "",
        finalAccepted: "",
        quality: null,
      },
    }));
    setLibrary((p) => ({
      ...p,
      documents: [...docs, ...p.documents],
      activeId: docs[0].id,
    }));
    await flush();
    setLegacy(false);
  }
  return {
    library,
    identity,
    readRecovery: () => readRecovery(localStorage, identity),
    doc,
    setLibrary,
    updateDoc,
    addDoc,
    selectDoc: (id) => setLibrary((p) => ({ ...p, activeId: id })),
    saveState,
    storageError: error,
    conflict,
    connected,
    cloud,
    ready,
    pending,
    job,
    resumeTask: () => resumeTask("paused"),
    retryTask: () => resumeTask("failed"),
    getProviders,
    saveProviders,
    getJobs,
    activity,
    lastResponse,
    clarification,
    legacy,
    delivery,
    retryDelivery,
    importLegacy,
    reload,
    refresh: refreshStatus,
    runTask,
    replaceTask,
    getCurrentDoc,
    getCurrentLibrary: () => live.current,
    restartWorkspace,
    cancelTask,
    flush,
  };
}
