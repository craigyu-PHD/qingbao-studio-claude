import React, { useEffect, useRef, useState } from "react";
import { getHostIdentity, setHostIdentity, resetHostSession, readRecovery, SESSION_EXPIRED_EVENT } from "./lib/host-bridge.mjs";
const intelligenceMark = "icons/qingbao-mark-v15.png";
import "./CloudLogin.css";

// This browser-only list contains successful account names, never credentials or a site-wide directory.
export function readRememberedAccounts(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage.getItem("qingbao-remembered-accounts-v1") || "[]");
    const seenGoogle = new Set();
    return Array.isArray(value) ? value.filter(a => a && typeof a.displayName === "string" && (a.method === "google" ? typeof a.id === "string" && a.id.length <= 128 : typeof a.username === "string" && a.username.length <= 64)).slice(0, 8).map(a => a.method === "google" ? { method: "google", id: /^member:[a-f0-9]{32}$/.test(a.id) ? a.id.slice(7) : a.id, displayName: a.displayName.slice(0, 80) } : { username: a.username, displayName: a.displayName.slice(0, 80) }).filter(a => {
      if (a.method !== "google") return true;
      if (seenGoogle.has(a.id)) return false;
      seenGoogle.add(a.id); return true;
    }) : [];
  } catch { return []; }
}
export function rememberAccount(user, fallback = "", storage = globalThis.localStorage) {
  if (user?.role === "guest") return null;
  const username = user?.username || fallback;
  const googleId = user?.accountId || user?.id;
  const account = user?.authMethod === "google" && googleId ? { method: "google", id: googleId, displayName: user.displayName || "Google 帳號" } : username ? { username, displayName: user?.displayName || username } : null;
  if (!account) return null;
  const googleAliases = new Set([googleId, user?.id, `member:${googleId}`]);
  const next = [account, ...readRememberedAccounts(storage).filter(a => account.method === "google" ? a.method !== "google" || !googleAliases.has(a.id) : a.username !== username)].slice(0, 8);
  try { storage.setItem("qingbao-remembered-accounts-v1", JSON.stringify(next)); } catch { return null; }
  return next;
}

// These overlays keep the mounted manuscript inert while offering an accessible modal entry.
export function bindLoginDialogFocus(dialog, dismiss) {
  if (!dialog) return;
  const owner = dialog.ownerDocument;
  const previous = owner.activeElement;
  const focusable = () => [...dialog.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')]
    .filter(element => !element.disabled && element.tabIndex >= 0 && element.getClientRects().length);
  dialog.focus();
  const onKeyDown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === "Tab") {
      const controls = focusable(), first = controls[0], last = controls.at(-1);
      if (!first) { event.preventDefault(); dialog.focus(); }
      else if (!controls.includes(owner.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
      else if (event.shiftKey && owner.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && owner.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
  dialog.addEventListener("keydown", onKeyDown);
  return () => {
    dialog.removeEventListener("keydown", onKeyDown);
    if (previous?.isConnected && !previous.closest?.("[inert]")) previous.focus?.();
  };
}
export default function CloudLogin({ children }) {
  const [identity, setIdentity] = useState(null);
  const [quota, setQuota] = useState(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [privateOpen, setPrivateOpen] = useState(false);
  const [error, setError] = useState("");
  const [switching, setSwitching] = useState(false);
  const [mode, setMode] = useState("password");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [authMethods, setAuthMethods] = useState(null);
  const [remembered, setRemembered] = useState(() => readRememberedAccounts());
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountNotice, setAccountNotice] = useState("");
  const [ownerAccount, setOwnerAccount] = useState(null);
  const operation = useRef(false);
  const dialogRef = useRef(null);
  const dismissDialog = useRef(null);
  const recovering = !!identity && !switching;
  function returnToWorkspace() {
    if (busy || operation.current) return;
    setSwitching(false); setAuthenticated(true); setError(""); setPassword("");
  }
  function closeAccountSettings() {
    if (busy || operation.current) return;
    setAccountOpen(false); setPassword(""); setPasswordConfirmation("");
  }
  dismissDialog.current = () => { if (accountOpen) closeAccountSettings(); else if (switching) returnToWorkspace(); };
  useEffect(() => {
    if (!authenticated || accountOpen) return bindLoginDialogFocus(dialogRef.current, () => dismissDialog.current?.());
  }, [authenticated, accountOpen]);
  function acceptSession(session, allowChange = false, successfulUsername = "") {
    if (!session.authenticated || !session.user?.id || !["owner", "guest", "member"].includes(session.user.role)) throw Error("登入未完成，請稍後重試。");
    const previous = getHostIdentity();
    if (previous && previous.id !== session.user.id && !allowChange) throw Error("登入身分已變更。目前修改已保留，請先恢復原入口。");
    setHostIdentity(session.user);
    setAuthMethods(session.authMethods || authMethods);
    const next = rememberAccount(session.user, successfulUsername);
    if (next) setRemembered(next);
    setIdentity(session.user);
    setQuota(session.quota || null);
    setAuthenticated(true);
    setSwitching(false);
    setCode("");
    setShowCode(false);
    setPassword(""); setMode("password");
    if (previous?.id === session.user.id) window.dispatchEvent(new Event("qingbao-session-restored"));
  }
  useEffect(() => {
    let active = true;
    const returnedFromLogin = event => {
      if (event.persisted) { operation.current = false; setBusy(false); }
    };
    const expired = () => {
      setAccountOpen(false); setPassword(""); setMode("password");
      setAuthenticated(false);
      setError("登入已失效，請重新登入；目前稿件與未儲存修改已保留。");
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    window.addEventListener("pageshow", returnedFromLogin);
    fetch("/api/session", { credentials: "same-origin" }).then(async response => {
      if (!response.ok) throw Error("無法確認登入狀態，請稍後重試。");
      const session = await response.json();
      if (active) {
        setAuthMethods(session.authMethods || null);
        if (session.authenticated) acceptSession(session, true);
        else if (new URLSearchParams(window.location?.search || "").get("authError")) setError("Google 登入未完成，請重試或使用帳號登入。");
      }
    }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; window.removeEventListener(SESSION_EXPIRED_EVENT, expired); window.removeEventListener("pageshow", returnedFromLogin); };
  }, []);
  async function login(mode, event) {
    event?.preventDefault();
    if (busy || operation.current || (mode === "owner" && !code.trim())) return;
    if (recovering && (mode === "register" || (mode === "guest" ? identity.role !== "guest" : mode === "owner" ? identity.role !== "owner" : identity.role === "guest"))) {
      setError("請恢復原登入身分；目前稿件與未儲存修改已保留。");
      return;
    }
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/session", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(mode === "guest" ? { mode: "guest" } : mode === "owner" ? { code } : { mode, username: username.trim(), password }), ...(recovering ? { expectedIdentity: identity.id } : {}) }),
      });
      const result = await response.json();
      if (!response.ok || !result.authenticated) throw Error(result.error || "登入未完成，請核對存取碼。");
      acceptSession(result, switching || !identity, ["password", "register"].includes(mode) ? username.trim() : "");
    } catch (e) {
      setError(e instanceof TypeError ? "無法連接網路服務，請確認連線後重試。" : e.message);
    } finally { operation.current = false; setBusy(false); }
  }
  async function downloadRecovery() {
    try {
      const raw = readRecovery(localStorage, identity, true);
      if (!raw) throw Error("目前沒有瀏覽器未儲存副本；請保持此頁開啟並恢復原入口。");
      const { downloadBlob } = await import("./lib/export.mjs");
      downloadBlob(new Blob([raw], { type: "application/json" }), "青報_未儲存副本.json");
    } catch (e) { setError(e.message); }
  }
  function googleStartURL() { return `/api/auth/google/start${recovering ? `?expectedIdentity=${encodeURIComponent(identity.id)}` : ""}`; }
  function startGoogle() {
    if (busy || operation.current) return;
    operation.current = true;
    setBusy(true);
    try { window.location.assign(googleStartURL()); }
    catch { operation.current = false; setBusy(false); setError("無法開啟 Google 登入，請稍後重試。"); }
  }
  async function refreshSession() {
    const expectedIdentity = getHostIdentity()?.id;
    const response = await fetch("/api/session", { credentials: "same-origin" });
    const session = await response.json();
    if (getHostIdentity()?.id !== expectedIdentity) return null;
    if (!response.ok || !session.authenticated || session.user?.id !== expectedIdentity) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      throw Error("登入已失效，請重新登入；目前稿件與未儲存修改已保留。");
    }
    setQuota(session.quota || null);
    return session.quota || null;
  }
  async function saveAccount(event) {
    event.preventDefault();
    if (busy || operation.current) return;
    if (password !== passwordConfirmation) { setAccountNotice("兩次密碼輸入不一致，請重新確認。"); return; }
    operation.current = true;
    setBusy(true); setAccountNotice("");
    try {
      const session = await fetch("/api/session", { credentials: "same-origin" }).then(r => r.json());
      if (!session.authenticated || session.user?.id !== identity?.id || session.user.role !== "owner") throw Error("請恢復原私人稿庫登入後再設定帳號。");
      const response = await fetch("/api/auth/account", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf-token": session.csrfToken }, body: JSON.stringify({ username: username.trim(), password }) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "帳號設定未完成。");
      const next = rememberAccount(result.account || { username, displayName: username }, username);
      if (next) setRemembered(next);
      setOwnerAccount(result.account || null); setPassword(""); setPasswordConfirmation(""); setAccountNotice("帳號已綁定原私人稿庫，可使用此帳號與新密碼登入。");
    } catch (e) { setAccountNotice(e.message); }
    finally { operation.current = false; setBusy(false); }
  }
  async function linkGoogle() {
    if (busy || operation.current) return;
    operation.current = true;
    setBusy(true); setAccountNotice("");
    try {
      const session = await fetch("/api/session", { credentials: "same-origin" }).then(r => r.json());
      if (!session.authenticated || session.user?.id !== identity?.id || session.user.role !== "owner") throw Error("請恢復原私人稿庫登入後再綁定。");
      const response = await fetch("/api/auth/google/start", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf-token": session.csrfToken }, body: JSON.stringify({ intent: "link-owner" }) });
      const result = await response.json();
      if (!response.ok || !result.url) throw Error(result.error || "Google 綁定未完成。");
      window.location.assign(result.url);
    } catch(e) { operation.current = false; setAccountNotice(e.message); setBusy(false); }
  }
  async function openAccountSettings() {
    setUsername(identity?.username || ""); setPasswordConfirmation(""); setPassword(""); setAccountNotice(""); setOwnerAccount(null); setAccountOpen(true);
    const expectedIdentity = identity?.id;
    try {
      const response = await fetch("/api/auth/account", { credentials: "same-origin" });
      const result = await response.json();
      if (getHostIdentity()?.id !== expectedIdentity) return;
      if (!response.ok) throw Error(result.error || "無法讀取帳號狀態。");
      setOwnerAccount(result.account || null);
    } catch(e) { if (getHostIdentity()?.id === expectedIdentity) setAccountNotice(e.message); }
  }
  // Studio calls this only after its draft flush succeeds.
  async function onSessionExit(action) {
    if (action === "switch") {
      setSwitching(true);
      setAuthenticated(false);
      setError("");
      setCode(""); setPassword(""); setUsername("");
      setPrivateOpen(false); setMode("password");
      return;
    }
    const session = await fetch("/api/session", { credentials: "same-origin" }).then(r => r.json());
    if (!session.authenticated || session.user?.id !== identity?.id) throw Error("尚未確認目前登入身分，稿件已保留。");
    const response = await fetch("/api/session", { method: "DELETE", credentials: "same-origin", headers: { "x-csrf-token": session.csrfToken } });
    if (!response.ok) throw Error("登出未完成，稿件已保留，請稍後重試。");
    setHostIdentity(null);
    resetHostSession();
    setIdentity(null); setPassword(""); setUsername(""); setAccountOpen(false);
    setQuota(null);
    setAuthenticated(false);
    setSwitching(false);
    setCode("");
    setShowCode(false);
    setError("");
  }
  return <>
    {identity && <div key={identity.id} inert={!authenticated || accountOpen}>{children({ identity, quota, refreshSession, onSessionExit, onAccountSettings: openAccountSettings })}</div>}
    {authenticated && accountOpen && <div className="cloud-login-overlay"><section ref={dialogRef} tabIndex={-1} className="cloud-login-card" role="dialog" aria-modal="true" aria-labelledby="cloud-account-title" aria-busy={busy}><h1 id="cloud-account-title">私人稿庫帳號設定</h1><p>{identity?.authMethod === "legacy" ? "目前保留原私人稿庫登入。設定帳號或綁定 Google 前，請先登出並使用原管理員存取碼重新登入。" : identity?.authMethod === "google" ? "目前以 Google 登入原私人稿庫。若要設定帳號與密碼，請先登出並使用原管理員存取碼重新登入。" : identity?.authMethod === "password" ? "帳號已綁定原私人稿庫，可另外綁定 Google 帳號。" : "設定帳號與新密碼，綁定目前原私人稿庫。"}</p>{ownerAccount && <p className="cloud-account-status">帳號：<strong>{ownerAccount.username}</strong><br/>已綁定原私人稿庫</p>}{(!identity?.authMethod || identity.authMethod === "code") && <form onSubmit={saveAccount}><label htmlFor="account-username">帳號</label><input id="account-username" autoComplete="username" value={username} disabled={busy} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}" title="3至64字元，可用英文字母、數字、點、底線及連字號"/><label htmlFor="account-password">新密碼（至少12字元）</label><input id="account-password" type="password" autoComplete="new-password" value={password} disabled={busy} onChange={e => setPassword(e.target.value)} required minLength={12} maxLength={128}/><label htmlFor="account-password-confirm">再次輸入新密碼</label><input id="account-password-confirm" type="password" autoComplete="new-password" value={passwordConfirmation} disabled={busy} onChange={e => setPasswordConfirmation(e.target.value)} required minLength={12} maxLength={128}/><button className="cloud-login-primary" type="submit" disabled={busy || (identity?.authMethod && identity.authMethod !== "code")}>儲存帳號設定</button></form>}{authMethods?.google?.available && ["code", "password"].includes(identity?.authMethod) && <button className="cloud-login-google" disabled={busy} onClick={linkGoogle}>綁定 Google 帳號</button>}{accountNotice && <p role="status">{accountNotice}</p>}<button className="cloud-login-return" disabled={busy} onClick={closeAccountSettings}>返回寫作室</button></section></div>}
    {!authenticated && <div className="cloud-login-overlay">
      <section ref={dialogRef} tabIndex={-1} className="cloud-login-card" role="dialog" aria-modal="true" aria-labelledby="cloud-login-title" aria-busy={busy || checking}>
        <div className="cloud-login-brand"><img src={intelligenceMark} alt="" /><div><strong>青報寫作室</strong><span>QINGBAO WRITING STUDIO</span></div></div>
        <span className="cloud-login-label">研究・撰稿・內容審閱</span>
        <h1 id="cloud-login-title">{identity && !switching ? "繼續你的寫作" : "從一個想法，開始成稿"}</h1>
        <p className="cloud-login-note">{recovering ? "重新登入原帳號，繼續目前稿件" : "登入保存你的稿件，或以訪客身分開始"}</p>
        {checking ? <p role="status">正在確認登入狀態…</p> : <>
          {(!recovering || identity.role !== "guest") && <>
            {!recovering && <div className="cloud-login-tabs" role="group" aria-label="帳號入口"><button type="button" aria-pressed={mode === "password"} className={mode === "password" ? "active" : ""} onClick={() => { setMode("password"); setPassword(""); }} disabled={busy}>登入</button><button type="button" aria-pressed={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => { setMode("register"); setPassword(""); }} disabled={busy}>建立帳號</button></div>}
            <form className="cloud-login-account" onSubmit={e => login(mode, e)}>
              {mode === "password" && remembered.length > 0 && <div className="cloud-login-remembered" aria-label="此瀏覽器曾登入的帳號">{remembered.map(account => <button type="button" key={account.username || account.id} disabled={busy || (account.method === "google" && !authMethods?.google?.available)} onClick={() => { if (account.method === "google") { startGoogle(); return; } setUsername(account.username); setPassword(""); }}>{account.displayName || account.username}<small>{account.method === "google" ? "Google 帳號" : account.displayName && account.displayName !== account.username ? account.username : null}</small></button>)}</div>}
              <label htmlFor="cloud-username">帳號</label><input id="cloud-username" name="username" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}" title="3至64字元，可用英文字母、數字、點、底線及連字號" disabled={busy}/>

              <label htmlFor="cloud-password">{mode === "register" ? "密碼（至少12字元）" : "密碼"}</label><input id="cloud-password" name="password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} required minLength={mode === "register" ? 12 : undefined} maxLength={128} disabled={busy}/>
              <button className="cloud-login-primary" type="submit" disabled={busy}>{busy ? mode === "register" ? "正在建立…" : "正在登入…" : mode === "register" ? "建立帳號並開始" : "登入寫作室"}<span aria-hidden="true">↗</span></button>
            </form>
            {authMethods?.google?.available && <a className="cloud-login-google" href={busy ? undefined : googleStartURL()} aria-disabled={busy || undefined} tabIndex={busy ? -1 : undefined} onClick={event => { event.preventDefault(); startGoogle(); }}>使用 Google 帳號登入</a>}
          </>}
          {(!recovering || identity.role === "guest") && <button className="cloud-login-guest" type="button" disabled={busy} onClick={() => login("guest")}>{busy ? "正在開啟…" : recovering ? "恢復訪客入口" : "以訪客身分開始"}<span aria-hidden="true">↗</span></button>}
          {(!recovering || identity.role === "owner") && <details className="cloud-login-private" open={privateOpen} onToggle={e => setPrivateOpen(e.currentTarget.open)}>
            <summary>私人稿庫</summary>
            <form onSubmit={e => login("owner", e)} autoComplete="off">
              <label htmlFor="cloud-access-code">管理員存取碼</label>
              <div className="cloud-login-code"><input id="cloud-access-code" name="administrator-access-code" type={showCode ? "text" : "password"} autoComplete="off" value={code} onChange={e => setCode(e.target.value)} disabled={busy} required /><button type="button" className="cloud-login-reveal" aria-label={showCode ? "隱藏管理員存取碼" : "顯示管理員存取碼"} aria-pressed={showCode} disabled={busy} onClick={() => setShowCode(value => !value)}>{showCode ? "隱藏" : "顯示"}</button></div>
              <button className="cloud-login-owner" type="submit" disabled={busy || !code.trim()}>開啟私人稿庫</button>
            </form>
          </details>}
          {recovering && <button className="cloud-login-return" type="button" disabled={busy} onClick={downloadRecovery}>下載未儲存副本</button>}
          {switching && <button className="cloud-login-return" type="button" disabled={busy} onClick={returnToWorkspace}>返回目前稿件</button>}
          {error && <p className="cloud-login-error" role="alert">{error}</p>}
        </>}
      </section>
    </div>}
  </>;
}
