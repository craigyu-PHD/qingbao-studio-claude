import React from "react";

/** 小青：青報寫作室的小恐龍。mode 決定牠在做什麼：
 *  idle 待命、walk 走路、read 翻報紙找題、plan 排大綱、write 打字寫稿、check 拿放大鏡查核、cheer 完成。 */
export default function Mascot({ mode = "idle", size = 120, className = "", label }) {
  return <svg className={"mascot " + className} data-mode={mode} width={size} height={size * 0.8} viewBox="0 0 200 160" role="img" aria-label={label || "小青"}>
    <ellipse className="m-shadow" cx="96" cy="148" rx="46" ry="6"/>
    {/* 地面的小石子，走路時往後流動 */}
    <g className="m-ground"><rect x="10" y="146" width="16" height="3" rx="1.5"/><rect x="70" y="150" width="9" height="3" rx="1.5"/><rect x="128" y="146" width="20" height="3" rx="1.5"/><rect x="180" y="150" width="10" height="3" rx="1.5"/><rect x="210" y="146" width="16" height="3" rx="1.5"/><rect x="270" y="150" width="9" height="3" rx="1.5"/><rect x="328" y="146" width="20" height="3" rx="1.5"/><rect x="380" y="150" width="10" height="3" rx="1.5"/></g>
    <g className="m-dino">
      <g className="m-tail"><path d="M66 92C44 92 24 104 12 124c20 6 46 2 66-8z"/></g>
      <g className="m-leg m-leg-b"><path d="M62 118h16v20h8a5 5 0 0 1 0 10H66a4 4 0 0 1-4-4z"/></g>
      <path className="m-body" d="M54 104c0-28 18-44 42-44s40 16 40 42-18 36-42 36-40-10-40-34z"/>
      <path className="m-belly" d="M82 100c14-8 34-4 40 8 4 10-4 22-22 26-12 2-24-2-26-12-1-9 2-18 8-22z"/>
      <g className="m-spikes"><path d="M70 66l-11-9 13-2zM58 84l-12-6 12-6zM92 44l-8-12 14 3z"/></g>
      <g className="m-leg m-leg-f"><path d="M96 120h16v18h8a5 5 0 0 1 0 10h-20a4 4 0 0 1-4-4z"/></g>
      <g className="m-head">
        <path className="m-body" d="M88 50c0-24 16-38 38-38 24 0 44 12 44 32 0 18-14 28-36 28h-22c-14 0-24-8-24-22z"/>
        <ellipse className="m-cheek" cx="124" cy="56" rx="7" ry="4.5"/>
        <g className="m-eye"><circle cx="134" cy="36" r="8.5" fill="#fff"/><circle className="m-pupil" cx="136.5" cy="36.5" r="4.6"/><circle cx="138" cy="34.5" r="1.6" fill="#fff"/></g>
        <circle className="m-ink" cx="162" cy="40" r="1.7"/>
        <path className="m-mouth" d="M142 58q10 5 20-3"/>
      </g>
      <g className="m-arm"><path d="M116 94q14 2 20 10"/></g>
      {/* 道具：依 mode 顯示其中一樣 */}
      <g className="m-prop m-paper"><path d="M128 84l44-8 6 40-44 8z"/><path className="m-lines" d="M136 92l30-5.5M137.500 100l30-5.500M139 108l20-3.700"/></g>
      <g className="m-prop m-blocks"><rect className="b1" x="146" y="126" width="34" height="18" rx="4"/><rect className="b2" x="150" y="106" width="26" height="18" rx="4"/><rect className="b3" x="154" y="86" width="18" height="18" rx="4"/></g>
      <g className="m-prop m-desk"><path d="M134 118h56v6h-56z"/><path d="M142 124v22M182 124v22" fill="none"/><path className="m-sheet" d="M146 92h30v26h-30z"/><path className="m-lines" d="M151 99h20M151 105h20M151 111h13"/></g>
      <g className="m-prop m-lens"><circle cx="158" cy="96" r="15"/><path d="M169 107l12 12"/><path className="m-tick" d="M151 96l5 5 9-10"/></g>
      <g className="m-prop m-stars"><path d="M36 40l3 7 7 3-7 3-3 7-3-7-7-3 7-3zM176 12l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM20 80l2 4 4 2-4 2-2 4-2-4-4-2 4-2z"/></g>
    </g>
  </svg>;
}
