import { useEffect, useLayoutEffect, useRef, useState } from "react";

// 全站功能浮窗：滑鼠移到任何帶 title 的元素（圖示按鈕、標籤…）就顯示說明。
// 把原生 title 收進 data-tip，避免瀏覽器又慢又小的預設提示重複出現。
export default function HoverTip() {
  const [tip, setTip] = useState(null);
  const box = useRef(null);
  useEffect(() => {
    let el = null, timer = 0, watch = null;
    const hide = () => { clearTimeout(timer); watch?.disconnect(); watch = null; el = null; setTip(null); };
    const show = (target, delay) => {
      const t = target?.closest?.("[title],[data-tip],button[aria-label]");
      if (t === el) return;
      hide();
      if (!t || t.closest("svg")) return;
      if (t.hasAttribute("title")) { t.dataset.tip = t.getAttribute("title"); t.removeAttribute("title"); }
      // 只有圖示、沒有文字的按鈕，沒寫 title 就用它的無障礙名稱當說明。
      const text = (t.dataset.tip || (t.textContent.trim() ? "" : t.getAttribute("aria-label")) || "").trim();
      if (!text) return;
      el = t;
      // 同一顆按鈕換了用途（例如「停止」變回「送出」）或被移除時，浮窗跟著更新或收起，不留過時說明。
      watch = new MutationObserver(() => { const cur = el; hide(); if (cur?.isConnected && cur.matches(":hover")) show(cur, 0); });
      watch.observe(t, { attributes: true, attributeFilter: ["title", "aria-label", "disabled"], childList: true, subtree: true });
      if (t.parentNode) watch.observe(t.parentNode, { childList: true });
      timer = setTimeout(() => { if (t.isConnected) setTip({ text, rect: t.getBoundingClientRect() }); }, delay);
    };
    const over = e => { if (e.pointerType !== "touch") show(e.target, 140); };
    const focus = e => { if (e.target.matches?.(":focus-visible")) show(e.target, 0); };
    const key = e => { if (e.key === "Escape") hide(); };
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", key);
    document.documentElement.addEventListener("pointerleave", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", key);
      document.documentElement.removeEventListener("pointerleave", hide);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);
  // 量過浮窗大小後再定位：左側窄工具列往右開，其餘往下開，放不下就往上，並留在視窗內。
  useLayoutEffect(() => {
    const b = box.current;
    if (!b || !tip) return;
    // 進入瀏覽器的最上層，才不會被以 showModal 開啟的視窗蓋住。
    try { if (!b.matches(":popover-open")) b.showPopover(); } catch {}
    const r = tip.rect, w = b.offsetWidth, h = b.offsetHeight, vw = innerWidth, vh = innerHeight, gap = 10;
    const side = r.left < 90 && r.width < 90 ? "right" : r.bottom + gap + h > vh - 8 ? "top" : "bottom";
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const x = side === "right" ? r.right + gap : clamp(r.left + r.width / 2 - w / 2, 8, vw - w - 8);
    const y = side === "right" ? clamp(r.top + r.height / 2 - h / 2, 8, vh - h - 8) : side === "top" ? r.top - gap - h : r.bottom + gap;
    b.style.left = x + "px"; b.style.top = y + "px"; b.dataset.side = side;
    b.style.setProperty("--ax", clamp(r.left + r.width / 2 - x, 14, w - 14) + "px");
    b.style.setProperty("--ay", clamp(r.top + r.height / 2 - y, 12, h - 12) + "px");
  }, [tip]);
  return tip ? <div ref={box} className="hovertip" role="tooltip" popover="manual">{tip.text}</div> : null;
}
