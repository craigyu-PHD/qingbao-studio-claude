import React from "react";

/** 小青：像素風的小作家，戴貝雷帽、手上拿鉛筆。身體顏色跟著配色選單的強調色走。
 *  mode：idle 待命、walk 走路、read 看報找題、plan 排大綱、write 寫稿、check 查核、cheer 完成。 */
export default function Mascot({ mode = "idle", size = 120, className = "", label }) {
  return <svg className={"mascot " + className} data-mode={mode} width={size} height={Math.round(size * 22 / 28)} viewBox="0 0 28 22" shapeRendering="crispEdges" role="img" aria-label={label || "小青"}>
    <rect className="m-shadow" x="6" y="20" width="13" height="1"/>
    <g className="m-ground"><rect x="1" y="20" width="2" height="1"/><rect x="22" y="21" width="1" height="1"/><rect x="29" y="20" width="2" height="1"/><rect x="50" y="21" width="1" height="1"/></g>
    <g className="m-dino">
      <g className="m-tail m-shade"><rect x="4" y="14" width="2" height="1"/><rect x="3" y="12" width="1" height="2"/></g>
      <rect className="m-leg m-leg-b m-shade" x="8" y="17" width="2" height="3"/>
      <rect className="m-leg m-leg-f m-shade" x="14" y="17" width="2" height="3"/>
      <g className="m-body"><rect x="7" y="6" width="10" height="1"/><rect x="6" y="7" width="12" height="9"/><rect x="7" y="16" width="10" height="1"/></g>
      <rect className="m-belly" x="10" y="14" width="4" height="2"/>
      <g className="m-hat"><rect x="12" y="3" width="1" height="1"/><rect x="8" y="4" width="9" height="1"/><rect x="7" y="5" width="11" height="1"/><rect x="6" y="6" width="3" height="1"/></g>
      <g className="m-eye"><rect x="9" y="9" width="1" height="2"/><rect x="14" y="9" width="1" height="2"/></g>
      <rect className="m-mouth" x="11" y="11" width="2" height="1"/>
      <g className="m-cheek"><rect x="8" y="12" width="1" height="1"/><rect x="15" y="12" width="1" height="1"/></g>
      <rect className="m-shade" x="5" y="11" width="1" height="2"/>
      <g className="m-arm">
        <rect className="m-shade" x="18" y="11" width="1" height="2"/>
        <g className="m-pen"><rect className="p-rub" x="19" y="7" width="1" height="1"/><rect className="p-wood" x="19" y="8" width="1" height="4"/><rect className="p-tip" x="19" y="12" width="1" height="1"/></g>
      </g>
    </g>
    <g className="m-prop m-paper"><rect className="k" x="19" y="8" width="7" height="9"/><rect className="w" x="20" y="9" width="5" height="7"/><rect className="l" x="21" y="10" width="3" height="1"/><rect className="l" x="21" y="12" width="3" height="1"/><rect className="l" x="21" y="14" width="2" height="1"/></g>
    <g className="m-prop m-blocks"><rect className="b1" x="20" y="16" width="5" height="4"/><rect className="b2" x="20" y="12" width="5" height="4"/><rect className="b3" x="20" y="8" width="5" height="4"/></g>
    <g className="m-prop m-pad"><rect className="k" x="20" y="10" width="7" height="10"/><rect className="w" x="21" y="11" width="5" height="8"/><rect className="l l1" x="22" y="12" width="3" height="1"/><rect className="l l2" x="22" y="14" width="3" height="1"/><rect className="l l3" x="22" y="16" width="2" height="1"/></g>
    <g className="m-prop m-lens"><rect className="g" x="21" y="9" width="3" height="3"/><rect className="k" x="21" y="8" width="3" height="1"/><rect className="k" x="21" y="12" width="3" height="1"/><rect className="k" x="20" y="9" width="1" height="3"/><rect className="k" x="24" y="9" width="1" height="3"/><rect className="k" x="25" y="13" width="1" height="1"/><rect className="k" x="26" y="14" width="1" height="1"/><rect className="t" x="22" y="10" width="1" height="1"/></g>
    <g className="m-prop m-stars"><rect x="2" y="4" width="1" height="1"/><rect x="23" y="2" width="1" height="1"/><rect x="25" y="8" width="1" height="1"/><rect x="1" y="10" width="1" height="1"/></g>
  </svg>;
}
