import React from "react";

/** 青報寫作室圖示：戴貝雷帽、拿鉛筆的小作家「小青」。底色跟著配色選單的強調色走。 */
export default function BrandMark({ size = 40, className = "", title = "青報寫作室" }) {
  return <svg className={"brand-mark " + className} width={size} height={size} viewBox="0 0 32 32" shapeRendering="crispEdges" role="img" aria-label={title}>
    <rect className="bm-bg" width="32" height="32" rx="7" shapeRendering="auto"/>
    <g fill="#fff"><rect x="8" y="13" width="14" height="1"/><rect x="7" y="14" width="16" height="10"/><rect x="8" y="24" width="14" height="1"/><rect x="10" y="25" width="3" height="2"/><rect x="17" y="25" width="3" height="2"/></g>
    <g fill="#0f172a"><rect x="14" y="6" width="2" height="2"/><rect x="9" y="8" width="13" height="3"/><rect x="8" y="10" width="15" height="2"/><rect x="7" y="12" width="5" height="1"/><rect x="11" y="16" width="2" height="3"/><rect x="17" y="16" width="2" height="3"/><rect x="14" y="20" width="2" height="1"/><rect x="25" y="20" width="2" height="2"/></g>
    <g fill="#ff8fa3"><rect x="9" y="20" width="2" height="1"/><rect x="19" y="20" width="2" height="1"/><rect x="25" y="10" width="2" height="2"/></g>
    <rect x="25" y="12" width="2" height="8" fill="#ffc83d"/>
    <rect x="23" y="17" width="2" height="3" fill="#fff"/>
  </svg>;
}
