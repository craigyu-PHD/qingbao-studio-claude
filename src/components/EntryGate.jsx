import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LockKeyhole, Loader2, ArrowRight } from "lucide-react";
import { unlockProviders, saveProviders } from "../lib/host-bridge.mjs";
import { driveConnected, requestDriveToken, prepareDrive } from "../browser/google-drive.mjs";

/**
 * 進站 PIN 認證：整頁不透明遮罩，輸入正確 PIN 才看得到工作台與文章紀錄。
 * mode="unlock"：一般進站；mode="set"：舊版「記住裝置」使用者補設 PIN。
 */
export default function EntryGate({ mode = "unlock", onPass, onReset }) {
  const [pin, setPin] = useState(""), [pin2, setPin2] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [shake, setShake] = useState(false);
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); prepareDrive(); }, []);
  const setting = mode === "set";
  const ok = setting ? pin.length >= 6 && pin === pin2 : pin.length > 0;

  async function submit(e) {
    e?.preventDefault();
    if (!ok || busy) return;
    // 進站同時續接 Google 雲端硬碟（必須在點擊當下同步開授權視窗）；失敗不影響進站。
    if (driveConnected()) requestDriveToken().catch(() => {});
    setBusy(true); setError("");
    try {
      const result = setting ? await saveProviders({}, true, { pin, remember: false }) : await unlockProviders(pin);
      setPin(""); setPin2(""); onPass(result);
    } catch (err) {
      setError(err.message); setShake(true); setTimeout(() => setShake(false), 450);
      input.current?.select();
    } finally { setBusy(false); }
  }

  return createPortal(
    <div className="gate-backdrop wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="gate-title">
      <form className={`wizard-card gate-card ${shake ? "gate-shake" : ""}`} onSubmit={submit}>
        <div className="wizard-glow" aria-hidden="true"/>
        <span className="wizard-badge"><LockKeyhole size={24}/></span>
        <h2 id="gate-title">{setting ? "設定進站 PIN 碼" : "青報寫作室"}</h2>
        <p>{setting ? "為保護你的文章，之後每次進入都需要輸入這組 PIN。" : "請輸入 PIN 碼進入你的寫作室"}</p>
        <input ref={input} className="wizard-input" type="password" inputMode="text" autoComplete={setting ? "new-password" : "current-password"} aria-label="PIN 碼" placeholder={setting ? "至少 6 個字元" : "PIN 碼"} value={pin} onChange={e => { setPin(e.target.value); setError(""); }}/>
        {setting && <input className="wizard-input" style={{ marginTop: 8 }} type="password" autoComplete="new-password" aria-label="再輸入一次 PIN 碼" placeholder="再輸入一次" value={pin2} onChange={e => setPin2(e.target.value)}/>}
        {setting && pin2 && pin !== pin2 && <p className="wizard-error">兩次輸入的 PIN 碼不一樣。</p>}
        {error && <p className="wizard-error" role="alert">{error}</p>}
        <button type="submit" className="wizard-primary" disabled={!ok || busy}>{busy ? <><Loader2 size={16} className="spin"/>{setting ? "加密中…" : "驗證中…"}</> : <>{setting ? "設定並進入" : "進入"}<ArrowRight size={16}/></>}</button>
        {!setting && onReset && <p className="gate-links">忘記 PIN？<button type="button" onClick={() => { if (confirm("重新設定需要再貼一次 Claude 金鑰與 GitHub 權杖；你的文章仍在 GitHub，不會遺失。確定？")) onReset(); }}>清除並重新設定</button></p>}
      </form>
    </div>,
    document.body,
  );
}
