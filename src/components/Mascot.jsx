import React from "react";

/** 小青：照 Claude 那隻像素小生物的樣子畫（方身體、兩條直眼睛、左右小手、四隻短腳），
 *  再加上貝雷帽和鉛筆變成作家。身體顏色跟著配色選單的強調色走。
 *  mode：idle 待命、walk 走路、read 看報找題、plan 排大綱、write 寫稿、check 查核、cheer 完成。 */
export default function Mascot({ mode = "idle", size = 120, className = "", label }) {
  return <svg className={"mascot " + className} data-mode={mode} width={size} height={Math.round(size * 22 / 30)} viewBox="0 0 30 22" shapeRendering="crispEdges" role="img" aria-label={label || "小青"}>
    <rect className="m-shadow" x="6" y="19" width="12" height="1"/>
    <g className="m-ground"><rect x="1" y="19" width="2" height="1"/><rect x="23" y="20" width="1" height="1"/><rect x="31" y="19" width="2" height="1"/><rect x="53" y="20" width="1" height="1"/></g>
    <g className="m-dino">
      <g className="m-body">
        <rect className="m-leg-b" x="7" y="15" width="1" height="3"/><rect className="m-leg-f" x="9" y="15" width="1" height="3"/>
        <rect className="m-leg-b" x="14" y="15" width="1" height="3"/><rect className="m-leg-f" x="16" y="15" width="1" height="3"/>
        <rect x="6" y="7" width="12" height="8"/>
        <rect x="4" y="11" width="2" height="2"/>
      </g>
      <g className="m-hat"><rect x="12" y="4" width="1" height="1"/><rect x="8" y="5" width="9" height="1"/><rect x="6" y="6" width="12" height="1"/><rect x="5" y="7" width="3" height="1"/></g>
      <g className="m-eye"><rect x="8" y="9" width="1" height="2"/><rect x="15" y="9" width="1" height="2"/></g>
      <g className="m-arm">
        <g className="m-body"><rect x="18" y="11" width="2" height="2"/></g>
        <g className="m-pen"><rect className="p-rub" x="20" y="7" width="1" height="1"/><rect className="p-wood" x="20" y="8" width="1" height="4"/><rect className="p-tip" x="20" y="12" width="1" height="1"/></g>
      </g>
    </g>
    <g transform="translate(2 0)">
      <g className="m-prop m-paper"><rect className="k" x="19" y="8" width="7" height="9"/><rect className="w" x="20" y="9" width="5" height="7"/><rect className="l" x="21" y="10" width="3" height="1"/><rect className="l" x="21" y="12" width="3" height="1"/><rect className="l" x="21" y="14" width="2" height="1"/></g>
      <g className="m-prop m-blocks"><rect className="b1" x="20" y="15" width="5" height="4"/><rect className="b2" x="20" y="11" width="5" height="4"/><rect className="b3" x="20" y="7" width="5" height="4"/></g>
      <g className="m-prop m-pad"><rect className="k" x="20" y="9" width="7" height="10"/><rect className="w" x="21" y="10" width="5" height="8"/><rect className="l l1" x="22" y="11" width="3" height="1"/><rect className="l l2" x="22" y="13" width="3" height="1"/><rect className="l l3" x="22" y="15" width="2" height="1"/></g>
      <g className="m-prop m-lens"><rect className="g" x="21" y="9" width="3" height="3"/><rect className="k" x="21" y="8" width="3" height="1"/><rect className="k" x="21" y="12" width="3" height="1"/><rect className="k" x="20" y="9" width="1" height="3"/><rect className="k" x="24" y="9" width="1" height="3"/><rect className="k" x="25" y="13" width="1" height="1"/><rect className="k" x="26" y="14" width="1" height="1"/><rect className="t" x="22" y="10" width="1" height="1"/></g>
    </g>
    <g className="m-prop m-stars"><rect x="2" y="4" width="1" height="1"/><rect x="24" y="2" width="1" height="1"/><rect x="26" y="8" width="1" height="1"/><rect x="1" y="9" width="1" height="1"/></g>
  </svg>;
}
