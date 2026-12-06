import React from "react";

/** 青報寫作室圖示：戴紳士帽、拿鉛筆的小青。底色跟著配色選單的強調色走。 */
export default function BrandMark({ size = 40, className = "", title = "青報寫作室" }) {
  return <svg className={"brand-mark " + className} width={size} height={size} viewBox="0 0 46 46" shapeRendering="crispEdges" role="img" aria-label={title}>
    <rect className="bm-bg" width="46" height="46" rx="10" shapeRendering="auto"/>
    <g fill="#fff"><rect x="11" y="31" width="3" height="4"/><rect x="25" y="31" width="3" height="4"/><rect x="16" y="31" width="3" height="4"/><rect x="30" y="31" width="3" height="4"/><rect x="10" y="17" width="24" height="14"/><rect x="7" y="23" width="4" height="4"/><rect x="33" y="23" width="4" height="4"/></g>
    <g fill="#0f172a"><rect x="14" y="20" width="2" height="4"/><rect x="28" y="20" width="2" height="4"/><rect x="15" y="9" width="5" height="1"/><rect x="22" y="9" width="5" height="1"/><rect x="14" y="10" width="14" height="1"/><rect x="13" y="11" width="16" height="3"/><rect x="13" y="15" width="16" height="1"/><rect x="7" y="16" width="30" height="1"/><rect x="37" y="26" width="2" height="2"/></g>
    <rect x="13" y="14" width="16" height="1" fill="#f6c453"/><rect x="37" y="16" width="2" height="2" fill="#ff8fa3"/><rect x="37" y="18" width="2" height="8" fill="#ffc83d"/>
  </svg>;
}
