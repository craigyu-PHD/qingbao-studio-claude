import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Palette, Check } from "lucide-react";

// 底色（明亮／米白紙張／霧藍／暗黑／墨黑）與強調色（九組）。值寫在 html 與工作台的 data-* 上，CSS 依此換色。
export const SURFACES = [
  ["light", "plain", "明亮", "#f3f5fa", "#ffffff"],
  ["light", "paper", "米白紙張", "#f4efe6", "#fffdf8"],
  ["light", "mist", "霧藍", "#e9eef6", "#f8fafd"],
  ["dark", "plain", "暗黑", "#060912", "#141b2e"],
  ["dark", "ink", "墨黑", "#000000", "#111111"],
];
// 字型：預設標楷體；本機沒有時改用 Google Fonts 的霞鶩文楷（同為楷書）。
export const FONTS = [
  ["kai", "標楷體", '"DFKai-SB", "BiauKai", "標楷體", "TW-Kai", "Kaiti TC", "LXGW WenKai TC", serif'],
  ["ming", "明體", '"PMingLiU", "Songti TC", "Noto Serif TC", serif'],
  ["hei", "黑體", '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif'],
];
// 版面密度：緊湊（預設，一頁放最多）、標準、寬鬆。
export const DENSITIES = [["compact", "緊湊"], ["cozy", "標準"], ["roomy", "寬鬆"]];
export const ACCENTS = [
  ["indigo", "靛藍", "#3b5bfd", "#8b5cf6"],
  ["ocean", "海洋", "#0284c7", "#06b6d4"],
  ["emerald", "翡翠", "#059669", "#14b8a6"],
  ["forest", "墨綠金", "#166534", "#ca8a04"],
  ["amber", "琥珀", "#d97706", "#ea580c"],
  ["crimson", "朱紅", "#c2410c", "#b91c1c"],
  ["rose", "玫瑰", "#e11d48", "#db2777"],
  ["violet", "紫羅蘭", "#7c3aed", "#c026d3"],
  ["graphite", "石墨", "#334155", "#64748b"],
];

function stored(key, fallback, allowed) {
  try { const v = localStorage.getItem(key); return allowed.includes(v) ? v : fallback; } catch { return fallback; }
}
/** 強調色與底色偏好（存在這台裝置）。 */
export function useAppearance() {
  const [accent, setAccent] = useState(() => stored("qingbao-accent-v1", "indigo", ACCENTS.map(a => a[0])));
  const [surface, setSurface] = useState(() => stored("qingbao-surface-v1", "plain", ["plain", "paper", "mist", "ink"]));
  const [font, setFont] = useState(() => stored("qingbao-font-v1", "kai", FONTS.map(f => f[0])));
  const [density, setDensity] = useState(() => stored("qingbao-density-v1", "compact", DENSITIES.map(x => x[0])));
  useEffect(() => {
    try { localStorage.setItem("qingbao-accent-v1", accent); localStorage.setItem("qingbao-surface-v1", surface); localStorage.setItem("qingbao-font-v1", font); localStorage.setItem("qingbao-density-v1", density); } catch {}
    Object.assign(document.documentElement.dataset, { accent, surface, font, density });
  }, [accent, surface, font, density]);
  return { accent, setAccent, surface, setSurface, font, setFont, density, setDensity };
}

export default function AppearanceMenu({ theme, setTheme, accent, setAccent, surface, setSurface, font = "kai", setFont, density = "compact", setDensity, fontScale = 1, setFontScale }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const box = useRef(null), pop = useRef(null);
  useEffect(() => {
    if (!open) return;
    const place = () => { const r = box.current?.getBoundingClientRect(); if (!r) return;
      // 按鈕在左下角（步驟軌）時往右上展開；在下半部時往上展開；其餘照舊往下。
      const low = r.top > innerHeight / 2, left = r.left < innerWidth / 2;
      setPos(low && left && innerWidth > 820 ? { left: r.right + 10, bottom: 10 } : low ? { right: Math.max(8, innerWidth - r.right), bottom: innerHeight - r.top + 8 } : { top: r.bottom + 8, right: Math.max(8, innerWidth - r.right) }); };
    place(); addEventListener("resize", place);
    const away = e => { if (!box.current?.contains(e.target) && !pop.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", away); addEventListener("keydown", esc);
    return () => { removeEventListener("resize", place); removeEventListener("pointerdown", away); removeEventListener("keydown", esc); };
  }, [open]);
  const current = ACCENTS.find(a => a[0] === accent) || ACCENTS[0];
  return <div className="appearance" ref={box}>
    <button type="button" className="appearance-trigger" aria-haspopup="dialog" aria-expanded={open} title="字型、字級與配色" onClick={() => setOpen(v => !v)}>
      <Palette size={16}/><i style={{ background: `linear-gradient(135deg, ${current[2]}, ${current[3]})` }}/>
    </button>
    {open && pos && createPortal(<div ref={pop} className="appearance-pop" role="dialog" aria-label="配色與底色" style={pos}>
      {setFont && <><b>字型</b>
      <div className="font-row font-family-row">
        {FONTS.map(([id, label, stack]) => <button key={id} type="button" aria-pressed={font === id} style={{ fontFamily: stack }} onClick={() => setFont(id)}>{label}</button>)}
      </div></>}
      {setFontScale && <><b>字級</b>
      <div className="font-row">
        <button type="button" aria-label="縮小字級" disabled={fontScale <= 0.7} onClick={() => setFontScale(n => Math.max(0.7, Math.round((n - 0.1) * 10) / 10))}>A−</button>
        <button type="button" aria-label="還原字級" onClick={() => setFontScale(1)}>{Math.round(fontScale * 100)}%</button>
        <button type="button" aria-label="放大字級" disabled={fontScale >= 2} onClick={() => setFontScale(n => Math.min(2, Math.round((n + 0.1) * 10) / 10))}>A＋</button>
      </div></>}
      {setDensity && <><b>版面密度</b>
      <div className="font-row density-row">
        {DENSITIES.map(([id, label]) => <button key={id} type="button" aria-pressed={density === id} onClick={() => setDensity(id)}>{label}</button>)}
      </div></>}
      <b>底色</b>
      <div className="surface-grid">
        {SURFACES.map(([mode, id, label, bg, card]) => {
          const active = theme === mode && (mode === "dark" ? (id === "ink") === (surface === "ink") : id === "plain" ? !["paper", "mist"].includes(surface) : surface === id);
          return <button key={mode + id} type="button" aria-pressed={active} onClick={() => { setTheme(mode); setSurface(id); }} title={label}>
            <span className="surface-swatch" style={{ background: bg }}><em style={{ background: card }}/></span>{label}{active && <Check size={12}/>}
          </button>;
        })}
      </div>
      <b>強調色</b>
      <div className="accent-grid">
        {ACCENTS.map(([id, label, a, b]) => <button key={id} type="button" aria-pressed={accent === id} onClick={() => setAccent(id)} title={label}>
          <span style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>{accent === id && <Check size={13}/>}</span>{label}
        </button>)}
      </div>
    </div>, document.body)}
  </div>;
}
