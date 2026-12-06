import React from "react";

const R = (x, y, w, h, c) => <rect key={`${x}-${y}-${w}-${h}-${c || ""}`} x={x} y={y} width={w} height={h} className={c}/>;

/** 小青：Claude 那隻像素小生物的造型（寬方身體、兩條直眼睛、左右小手、四隻短腳），
 *  戴一頂有帽帶的紳士帽、拿鉛筆，變成作家。身體顏色跟著配色選單的強調色走。
 *  每個狀態各畫一組手和道具，手一定連著身體、不蓋到眼睛，筆尖一定碰到紙。
 *  mode：idle 待命、walk 走路、read 看報找題、plan 排大綱、write 寫稿、check 查核、cheer 完成。 */
export default function Mascot({ mode = "idle", size = 120, className = "", label }) {
  return <svg className={"mascot " + className} data-mode={mode} width={size} height={Math.round(size * 34 / 48)} viewBox="0 0 48 34" shapeRendering="crispEdges" role="img" aria-label={label || "小青"}>
    <rect className="m-shadow" x="9" y="29" width="26" height="1"/>
    <g className="m-ground">{R(1, 30, 3, 1)}{R(38, 31, 2, 1)}{R(49, 30, 3, 1)}{R(86, 31, 2, 1)}</g>
    <g className="m-all">
      <g className="m-body">
        <g className="m-leg-a">{R(11, 24, 3, 4)}{R(25, 24, 3, 4)}</g>
        <g className="m-leg-b">{R(16, 24, 3, 4)}{R(30, 24, 3, 4)}</g>
        {R(10, 10, 24, 14)}
        <g className="m-la">{R(7, 16, 4, 4)}</g>
        <g className="m-ra">{R(33, 16, 4, 4)}</g>
      </g>
      <g className="m-eye">{R(14, 13, 2, 4)}{R(28, 13, 2, 4)}</g>
      <g className="m-hat">{R(15, 2, 5, 1)}{R(22, 2, 5, 1)}{R(14, 3, 14, 1)}{R(13, 4, 16, 3)}{R(13, 8, 16, 1)}{R(7, 9, 30, 1)}{R(13, 7, 16, 1, "m-band")}{R(15, 4, 3, 1, "m-hl")}</g>
      {/* 待命、走路：右手握著直立的鉛筆 */}
      <g className="m-pen m-o m-o-idle m-o-walk">{R(37, 9, 2, 2, "p-rub")}{R(37, 11, 2, 8, "p-wood")}{R(37, 19, 2, 2, "p-tip")}</g>
      {/* 完成：雙手舉高，鉛筆舉過頭 */}
      <g className="m-o m-o-cheer"><g className="m-body">{R(7, 11, 4, 4)}{R(33, 11, 4, 4)}</g>{R(37, 2, 2, 2, "p-rub")}{R(37, 4, 2, 8, "p-wood")}{R(37, 12, 2, 2, "p-tip")}</g>
      {/* 看報：雙手抓著攤開的報紙，眼睛從報紙上緣看出來 */}
      <g className="m-o m-o-read">
        {R(5, 18, 34, 9, "k")}{R(6, 19, 32, 7, "w")}{R(21, 19, 2, 7, "fold")}
        {R(8, 20, 11, 2, "k")}{R(8, 23, 11, 1, "l")}{R(8, 25, 8, 1, "l")}{R(25, 20, 11, 1, "l")}{R(25, 22, 11, 1, "l")}{R(25, 24, 7, 1, "l")}
        <g className="m-body">{R(4, 20, 3, 4)}{R(37, 20, 3, 4)}</g>
      </g>
      {/* 排大綱：右手把積木一塊一塊疊上去 */}
      <g className="m-o m-o-plan">
        {R(38, 23, 9, 5, "b1")}{R(38, 18, 9, 5, "b2")}{R(38, 13, 9, 5, "b3")}
        <g className="m-body m-reach">{R(33, 14, 5, 4)}</g>
      </g>
      {/* 寫稿：坐在書桌後面，右手握筆，筆尖落在稿紙上 */}
      <g className="m-o m-o-write">
        {R(3, 22, 44, 7, "desk")}{R(3, 22, 44, 1, "desk-top")}{R(5, 29, 3, 3, "desk-leg")}{R(42, 29, 3, 3, "desk-leg")}
        {R(32, 23, 13, 5, "w")}{R(35, 24, 2, 1, "l w1")}{R(35, 24, 3, 1, "l w2")}{R(35, 24, 5, 1, "l w3")}{R(35, 26, 4, 1, "l w4")}
        <g className="m-hand">
          {R(37, 23, 1, 2, "p-tip")}{R(38, 21, 2, 2, "p-wood")}{R(39, 19, 2, 2, "p-wood")}{R(40, 17, 2, 2, "p-wood")}{R(41, 15, 2, 2, "p-wood")}{R(42, 13, 2, 2, "p-rub")}
          <g className="m-body">{R(31, 19, 9, 4)}</g>
        </g>
      </g>
      {/* 查核：右手握著放大鏡的握把 */}
      <g className="m-o m-o-check">
        <g className="m-scope">
          {R(39, 6, 5, 1, "k")}{R(38, 7, 1, 1, "k")}{R(44, 7, 1, 1, "k")}{R(37, 8, 1, 5, "k")}{R(45, 8, 1, 5, "k")}{R(38, 13, 1, 1, "k")}{R(44, 13, 1, 1, "k")}{R(39, 14, 5, 1, "k")}
          {R(39, 7, 5, 7, "g")}{R(38, 8, 1, 5, "g")}{R(44, 8, 1, 5, "g")}
          {R(39, 10, 1, 1, "t")}{R(40, 11, 1, 1, "t")}{R(41, 10, 1, 1, "t")}{R(42, 9, 1, 1, "t")}{R(43, 8, 1, 1, "t")}
          {R(38, 14, 1, 1, "k")}{R(37, 15, 1, 1, "k")}{R(36, 16, 2, 2, "k")}
          <g className="m-body">{R(33, 16, 4, 4)}</g>
        </g>
      </g>
      <g className="m-o m-o-cheer m-stars">{R(3, 5, 2, 2)}{R(43, 9, 2, 2)}{R(29, 2, 1, 1)}{R(2, 14, 1, 1)}{R(45, 17, 1, 1)}</g>
    </g>
  </svg>;
}
