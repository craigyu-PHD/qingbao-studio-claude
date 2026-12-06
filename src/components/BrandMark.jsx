import React, { useId } from "react";

/** 青報寫作室圖示：三橫一豎是「青」字頭，也是一行行稿子；豎筆往下收成鋼筆尖。 */
export default function BrandMark({ size = 40, className = "", title = "青報寫作室" }) {
  const id = useId().replace(/:/g, "");
  return <svg className={"brand-mark " + className} width={size} height={size} viewBox="0 0 512 512" role="img" aria-label={title}>
    <defs>
      <linearGradient id={id + "g"} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3fe3c4"/><stop offset=".52" stopColor="#1f9cf0"/><stop offset="1" stopColor="#4b46e5"/></linearGradient>
      <linearGradient id={id + "s"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".38"/><stop offset=".55" stopColor="#fff" stopOpacity="0"/></linearGradient>
    </defs>
    <rect width="512" height="512" rx="116" fill={`url(#${id}g)`}/>
    <path d="M116 0h280a116 116 0 0 1 116 116v70C420 236 150 250 0 170v-54A116 116 0 0 1 116 0z" fill={`url(#${id}s)`}/>
    <g fill="#fff">
      <rect x="237" y="96" width="38" height="232" rx="19"/>
      <rect x="170" y="140" width="172" height="38" rx="19"/>
      <rect x="194" y="210" width="124" height="38" rx="19"/>
      <rect x="126" y="280" width="260" height="38" rx="19"/>
      <path d="M206 336h100c8 34-8 70-50 104-42-34-58-70-50-104z"/>
    </g>
    <circle cx="256" cy="368" r="11" fill="#2a78ea"/>
    <path d="M256 378v58" stroke="#2a78ea" strokeWidth="7" strokeLinecap="round"/>
  </svg>;
}
