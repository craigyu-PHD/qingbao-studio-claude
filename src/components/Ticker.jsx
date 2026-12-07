import React, { useEffect, useRef, useState } from "react";

// 移植自 Magic UI〈NumberTicker〉（MIT，magicuidesign/magicui；來源：自製技能 37 資源包）。
// 改寫成不依賴 motion 套件的版本：數字變大時以 ease-out 數上去；使用者關閉動畫時直接顯示。
export default function Ticker({ value = 0, duration = 600 }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current, end = Number(value) || 0;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || document.querySelector(".motion-off");
    if (reduce || end <= start) { from.current = end; setShown(end); return; }
    let raf, t0;
    const tick = t => {
      t0 ??= t;
      const k = Math.min(1, (t - t0) / duration), eased = 1 - Math.pow(1 - k, 3);
      const v = Math.round(start + (end - start) * eased);
      setShown(v); from.current = v;
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className="ticker">{Number(shown).toLocaleString("zh-TW")}</span>;
}
