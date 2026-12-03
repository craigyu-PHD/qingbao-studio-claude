import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { KeyRound, ShieldCheck, Sparkles, Check, ClipboardPaste, ExternalLink, Loader2, X, ArrowRight, ArrowLeft, Gauge } from "lucide-react";
import { listModels, saveProviders } from "../lib/host-bridge.mjs";

// 每百萬 token 價格（美元，輸入／輸出），僅供選擇參考；實際以 Anthropic 帳單為準。
const PRICES = {
  "claude-fable-5-2": [8, 40], "claude-fable-5-1": [10, 50], "claude-fable-5": [10, 50],
  "claude-opus-5-5": [4, 20], "claude-opus-5": [5, 25], "claude-opus-4-8": [5, 25], "claude-opus-4-7": [5, 25], "claude-opus-4-6": [5, 25],
  "claude-sonnet-5-5": [2, 10], "claude-sonnet-5": [2, 10], "claude-sonnet-4-6": [3, 15],
  "claude-haiku-5-5": [0.1, 0.5], "claude-haiku-4-5": [1, 5],
};
const EFFORT = {
  low: ["低", "最快、最省錢；適合簡單整理"],
  medium: ["中", "速度與品質均衡"],
  high: ["高", "思考較深入；建議用於撰稿與檢核"],
  xhigh: ["很高", "更深入，費時與費用增加"],
  max: ["最高", "最深入，也最慢、最貴"],
};
const SLOTS = [
  { id: "claude", label: "主力模型", hint: "找主題、規劃大綱、撰寫全文與品質檢核都先用它。", prefer: ["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"], effort: "high" },
  { id: "claudesonnet", label: "備援模型", hint: "主力模型忙碌或額度受限時自動接手；也用來讀取來源原文。", prefer: ["claude-sonnet-5-5", "claude-sonnet-5", "claude-opus-5-5"], effort: "medium" },
];
const KEY_PATTERN = /^sk-ant-[A-Za-z0-9_-]{20,}$/;
const price = id => PRICES[id] ? `每百萬 token：輸入 $${PRICES[id][0]}／輸出 $${PRICES[id][1]}` : "價格依 Anthropic 官網";

/**
 * 防呆設定精靈：①貼上金鑰（自動檢查）→②選模型與強度→③設定 PIN 並儲存。
 * mode="full"：首次或更換金鑰；mode="models"：金鑰已解鎖，只調整模型與強度。
 */
export default function KeySetupWizard({ mode = "full", current, onDone, onClose, onForgetDevice }) {
  const [step, setStep] = useState(mode === "models" ? 2 : 1);
  const [key, setKey] = useState("");
  const [checking, setChecking] = useState(false);
  const [models, setModels] = useState([]);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState({});
  const [pin, setPin] = useState(""), [pin2, setPin2] = useState(""), [agree, setAgree] = useState(false), [remember, setRemember] = useState(true);
  const [saving, setSaving] = useState(false);
  const keyInput = useRef(null);

  const cleanKey = key.replace(/\s+/g, "");
  const keyLooksRight = KEY_PATTERN.test(cleanKey);

  useEffect(() => { if (step === 1) keyInput.current?.focus(); }, [step]);
  useEffect(() => { if (mode === "models") verify(""); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!onClose) return; const esc = e => { if (e.key === "Escape") onClose(); }; addEventListener("keydown", esc); return () => removeEventListener("keydown", esc); }, [onClose]);

  function pickDefaults(list) {
    const ids = list.map(m => m.id);
    const next = {};
    for (const slot of SLOTS) {
      const saved = current?.providers?.find(p => p.id === slot.id);
      const model = saved?.model && ids.includes(saved.model) ? saved.model : slot.prefer.find(id => ids.includes(id)) || ids[0];
      const levels = list.find(m => m.id === model)?.efforts || [];
      const effort = saved?.effort && levels.includes(saved.effort) ? saved.effort : levels.includes(slot.effort) ? slot.effort : levels[0] || "";
      next[slot.id] = { model, effort };
    }
    setChoice(next);
  }

  async function verify(k = cleanKey) {
    setChecking(true); setError("");
    try {
      const { models: list } = await listModels(k);
      const usable = list.filter(m => /^claude-/.test(m.id)).sort((a, b) => String(b.created).localeCompare(String(a.created)));
      if (!usable.length) throw Error("這把金鑰目前沒有可用的 Claude 模型，請到 Anthropic Console 確認帳戶狀態。");
      setModels(usable); pickDefaults(usable); setStep(2);
    } catch (e) { setError(e.message); }
    finally { setChecking(false); }
  }

  async function pasteFromClipboard() {
    try { const text = await navigator.clipboard.readText(); setKey(text.trim()); setError(""); }
    catch { setError("瀏覽器不允許讀取剪貼簿，請在欄位中長按或按 ⌘V 貼上。"); }
  }

  const pinProblem = pin.length && pin.length < 6 ? "PIN 碼至少 6 個字元。" : pin2 && pin !== pin2 ? "兩次輸入的 PIN 碼不一樣。" : "";
  const pinOk = remember ? (!pin || (pin.length >= 6 && pin === pin2)) : pin.length >= 6 && pin === pin2;
  const canSave = mode === "models" ? !saving : pinOk && agree && !saving;

  async function save() {
    setSaving(true); setError("");
    try {
      const models = Object.fromEntries(SLOTS.map(s => [s.id, choice[s.id].model]));
      const effort = Object.fromEntries(SLOTS.filter(s => choice[s.id].effort).map(s => [s.id, choice[s.id].effort]));
      const enabled = { claude: true, claudesonnet: true };
      const saved = mode === "models"
        ? await saveProviders({}, true, { models, effort, enabled })
        : await saveProviders({ claude: cleanKey }, true, { ...(pin ? { pin } : {}), remember, models, effort, enabled });
      setStep(4);
      onDone?.(saved);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }

  const stepNames = mode === "models" ? ["選擇模型與強度"] : ["貼上金鑰", "選擇模型與強度", "保存方式"];
  const visibleStep = mode === "models" ? 1 : Math.min(step, 3);

  // 以 portal 掛到 body，避免被工作台的工具列或卡片疊層蓋住（手機版尤其明顯）。
  return createPortal(
    <div className="wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="wizard-title">
      <div className="wizard-card">
        <div className="wizard-glow" aria-hidden="true"/>
        <header className="wizard-head">
          <span className="wizard-badge"><KeyRound size={18}/></span>
          <div>
            <h2 id="wizard-title">{mode === "models" ? "模型與強度設定" : "連接你的 Claude"}</h2>
            <p>{mode === "models" ? "選擇這把金鑰可用的模型，以及每次思考的強度。" : "只要三步，之後就能直接找主題、寫稿。"}</p>
          </div>
          {onClose && step !== 4 && <button className="wizard-close" aria-label="關閉" onClick={onClose}><X size={18}/></button>}
        </header>

        {step !== 4 && <ol className="wizard-steps">
          {stepNames.map((name, i) => <li key={name} data-state={i + 1 < visibleStep ? "done" : i + 1 === visibleStep ? "current" : "wait"}><i>{i + 1 < visibleStep ? <Check size={13}/> : i + 1}</i><span>{name}</span></li>)}
        </ol>}

        {step === 1 && <section className="wizard-body">
          <label className="wizard-label" htmlFor="claude-key">把 Anthropic API 金鑰貼在這裡</label>
          <div className={`wizard-key ${cleanKey ? (keyLooksRight ? "ok" : "bad") : ""}`}>
            <input id="claude-key" ref={keyInput} type="password" autoComplete="off" spellCheck="false" inputMode="text" placeholder="sk-ant-api03-…（整串貼上）" value={key} onChange={e => { setKey(e.target.value); setError(""); }} onKeyDown={e => { if (e.key === "Enter" && keyLooksRight) verify(); }}/>
            <button type="button" className="wizard-paste" onClick={pasteFromClipboard}><ClipboardPaste size={16}/>貼上</button>
          </div>
          <p className="wizard-check">{!cleanKey ? "金鑰以 sk-ant- 開頭，前後多複製的空白會自動去除。" : keyLooksRight ? "✓ 格式正確，按「檢查金鑰」確認可以使用。" : "✗ 格式不對：應以 sk-ant- 開頭，請整串重新複製。"}</p>
          <details className="wizard-help">
            <summary>還沒有金鑰？怎麼取得</summary>
            <ol>
              <li>開啟 <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Anthropic Console 金鑰頁 <ExternalLink size={12}/></a>，登入你的帳號。</li>
              <li>按「Create Key」，名稱填「青報寫作室」。</li>
              <li>複製出現的那一整串（只會顯示一次），回到這裡貼上。</li>
              <li>建議到 Console 的「Limits」設定每月支出上限。</li>
            </ol>
          </details>
          {error && <p className="wizard-error" role="alert">{error}</p>}
          <footer className="wizard-actions">
            <span className="wizard-secure"><ShieldCheck size={15}/>金鑰只送往 Anthropic，不會上傳 GitHub</span>
            <button type="button" className="wizard-primary" disabled={!keyLooksRight || checking} onClick={() => verify()}>{checking ? <><Loader2 size={16} className="spin"/>檢查中…</> : <>檢查金鑰<ArrowRight size={16}/></>}</button>
          </footer>
        </section>}

        {step === 2 && <section className="wizard-body">
          {checking && <p className="wizard-check"><Loader2 size={15} className="spin"/>正在讀取這把金鑰可用的模型…</p>}
          {!checking && models.length > 0 && <>
            <p className="wizard-ok"><Check size={16}/>金鑰有效，可使用 {models.length} 個 Claude 模型。</p>
            {SLOTS.map(slot => {
              const sel = choice[slot.id] || {};
              const levels = models.find(m => m.id === sel.model)?.efforts || [];
              return <div className="wizard-slot" key={slot.id}>
                <div className="wizard-slot-head"><b>{slot.label}</b><span>{slot.hint}</span></div>
                <select aria-label={`${slot.label}選擇`} value={sel.model || ""} onChange={e => { const m = models.find(x => x.id === e.target.value); const lv = m?.efforts || []; setChoice(c => ({ ...c, [slot.id]: { model: e.target.value, effort: lv.includes(c[slot.id]?.effort) ? c[slot.id].effort : lv.includes("medium") ? "medium" : lv[0] || "" } })); }}>
                  {models.map(m => <option key={m.id} value={m.id}>{m.name}（{m.id}）</option>)}
                </select>
                <p className="wizard-price">{price(sel.model)}</p>
                <div className="wizard-effort" role="radiogroup" aria-label={`${slot.label}強度`}>
                  <Gauge size={15} aria-hidden="true"/>
                  {levels.length ? levels.map(lv => <button type="button" role="radio" aria-checked={sel.effort === lv} key={lv} className={sel.effort === lv ? "on" : ""} title={EFFORT[lv][1]} onClick={() => setChoice(c => ({ ...c, [slot.id]: { ...c[slot.id], effort: lv } }))}>{EFFORT[lv][0]}</button>) : <span className="wizard-muted">此模型不支援強度調整</span>}
                </div>
                {sel.effort && <p className="wizard-muted">強度「{EFFORT[sel.effort][0]}」：{EFFORT[sel.effort][1]}</p>}
              </div>;
            })}
          </>}
          {error && <p className="wizard-error" role="alert">{error}</p>}
          <footer className="wizard-actions">
            {mode === "full" ? <button type="button" className="wizard-ghost" onClick={() => setStep(1)}><ArrowLeft size={16}/>上一步</button> : current?.remembered && onForgetDevice ? <button type="button" className="wizard-ghost" onClick={() => { if (confirm(current?.pinProtected ? "忘記這台裝置後，下次需輸入 PIN 才能使用。確定？" : "忘記這台裝置後，需要重新貼上金鑰。確定？")) onForgetDevice(); }}>忘記這台裝置</button> : <span/>}
            {mode === "full"
              ? <button type="button" className="wizard-primary" disabled={!models.length} onClick={() => setStep(3)}>下一步<ArrowRight size={16}/></button>
              : <button type="button" className="wizard-primary" disabled={!models.length || !canSave} onClick={save}>{saving ? <><Loader2 size={16} className="spin"/>儲存中…</> : <>儲存設定<Check size={16}/></>}</button>}
          </footer>
        </section>}

        {step === 3 && <section className="wizard-body">
          <label className={`remember-card ${remember ? "on" : ""}`}>
            <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)}/>
            <span><b>記住這台裝置（建議用於自己的電腦）</b>
              <small>金鑰用這台瀏覽器內部產生、無法匯出的加密鑰匙保存。之後打開網址就能直接寫作，不用輸入任何密碼。別台電腦需另外設定一次。</small></span>
          </label>
          <details className="wizard-help" open={!remember}>
            <summary>{remember ? "另外設一組 PIN 碼（選用）" : "設定 PIN 碼（必填）"}</summary>
            <p className="wizard-muted">{remember ? "有 PIN 可在「忘記這台裝置」後不必重貼金鑰。" : "金鑰會用 PIN 加密保存；每次打開網站輸入 PIN 才能使用。"}</p>
            <input id="claude-pin" className="wizard-input" type="password" autoComplete="new-password" placeholder="至少 6 個字元，建議英文加數字" value={pin} onChange={e => setPin(e.target.value)}/>
            <input className="wizard-input" type="password" autoComplete="new-password" aria-label="再輸入一次 PIN 碼" placeholder="再輸入一次 PIN 碼" value={pin2} onChange={e => setPin2(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && canSave) save(); }}/>
          </details>
          {pinProblem && <p className="wizard-error">{pinProblem}</p>}
          <label className="wizard-agree"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)}/>我了解：使用量依我的 Anthropic 帳號計費。</label>
          {error && <p className="wizard-error" role="alert">{error}</p>}
          <footer className="wizard-actions">
            <button type="button" className="wizard-ghost" onClick={() => setStep(2)}><ArrowLeft size={16}/>上一步</button>
            <button type="button" className="wizard-primary" disabled={!canSave} onClick={save}>{saving ? <><Loader2 size={16} className="spin"/>加密儲存中…</> : <>完成設定<Check size={16}/></>}</button>
          </footer>
        </section>}

        {step === 4 && <section className="wizard-body wizard-done">
          <span className="wizard-done-mark"><Sparkles size={28}/></span>
          <h3>設定完成</h3>
          <p>{mode === "models" ? "新的模型與強度已生效，下一個任務開始使用。" : remember ? "已記住這台裝置，下次打開直接可用。現在可以按左側「找主題」開始寫作。" : "金鑰已用 PIN 加密存在這台裝置。現在可以按左側「找主題」開始寫作。"}</p>
          <button type="button" className="wizard-primary" onClick={onClose}>開始使用<ArrowRight size={16}/></button>
        </section>}
      </div>
    </div>,
    document.body,
  );
}
