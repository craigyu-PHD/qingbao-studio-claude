import React, { useEffect, useRef, useState } from "react";
import {
  DEFAULT_LAYOUT,
  normalizeLayout,
  resizeColumns,
  resizePanelHeight,
} from "./workspace-layout.mjs";
const KEY = "qingbao-standalone-layout-v3"; // v3：對話欄加寬的新預設，不沿用舊紀錄
const names = { chat: "主題對話", outline: "論證大綱", editor: "全文" };
export function useResizableWorkspace() {
  const ref = useRef(null),
    dragRef = useRef(null);
  const [layout, setLayout] = useState(() => {
    try {
      return normalizeLayout(JSON.parse(localStorage.getItem(KEY)));
    } catch {
      return DEFAULT_LAYOUT;
    }
  });
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(layout));
    } catch {}
  }, [layout]);
  const reset = () => setLayout(DEFAULT_LAYOUT);
  // 重設單一方塊：還原它的高度，欄寬回到預設（三欄合計 100%，彼此連動）。
  const resetPanel = (id) => setLayout((p) => ({ columns: DEFAULT_LAYOUT.columns, panelHeights: { ...p.panelHeights, [id]: 100 } }));
  const FOCUS = [64, 13, 23];
  const chatFocused = layout.columns[0] >= 55;
  const toggleChatFocus = () => setLayout((p) => ({ ...p, columns: p.columns[0] >= 55 ? DEFAULT_LAYOUT.columns : FOCUS }));
  const baseHeight = (element, id) =>
    element.parentElement.getBoundingClientRect().height /
    (layout.panelHeights[id] / 100);
  const move = (e) => {
    const d = dragRef.current;
    if (!d) return;
    setLayout((p) =>
      d.axis === "x"
        ? {
            ...p,
            columns: resizeColumns(
              d.columns,
              d.boundary,
              e.clientX - d.start,
              d.width,
            ),
          }
        : {
            ...p,
            panelHeights: {
              ...p.panelHeights,
              [d.boundary]: resizePanelHeight(
                d.height,
                e.clientY - d.start,
                d.base,
              ),
            },
          },
    );
  };
  const end = (e) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const props = (axis, boundary) => {
    const label =
      axis === "x"
        ? boundary === 0
          ? "調整對話與大綱寬度"
          : "調整大綱與全文寬度"
        : "調整" + names[boundary] + "高度";
    return {
      role: "separator",
      tabIndex: 0,
      title: label + " · 拖曳或方向鍵；雙擊還原",
      "aria-orientation": axis === "x" ? "vertical" : "horizontal",
      "aria-label": label,
      "aria-valuemin": axis === "x" ? 12 : 30,
      "aria-valuemax": axis === "x" ? 88 : 100,
      "aria-valuenow": Math.round(
        axis === "x" ? layout.columns[boundary] : layout.panelHeights[boundary],
      ),
      onPointerDown: (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          axis,
          boundary,
          start: axis === "x" ? e.clientX : e.clientY,
          columns: layout.columns,
          width: ref.current?.getBoundingClientRect().width - 6,
          height: layout.panelHeights[boundary],
          base: axis === "y" ? baseHeight(e.currentTarget, boundary) : 0,
        };
        setDragging(true);
      },
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: () => {
        dragRef.current = null;
        setDragging(false);
      },
      onDoubleClick: () =>
        axis === "x"
          ? reset()
          : setLayout((p) => ({
              ...p,
              panelHeights: { ...p.panelHeights, [boundary]: 100 },
            })),
      onKeyDown: (e) => {
        const negative = axis === "x" ? "ArrowLeft" : "ArrowUp",
          positive = axis === "x" ? "ArrowRight" : "ArrowDown";
        if (e.key === "Home") {
          e.preventDefault();
          if (axis === "x") reset();
          else
            setLayout((p) => ({
              ...p,
              panelHeights: { ...p.panelHeights, [boundary]: 100 },
            }));
        } else if ([negative, positive].includes(e.key)) {
          e.preventDefault();
          const delta = (e.key === negative ? -1 : 1) * (e.shiftKey ? 40 : 10),
            base = axis === "y" ? baseHeight(e.currentTarget, boundary) : 0;
          setLayout((p) =>
            axis === "x"
              ? {
                  ...p,
                  columns: resizeColumns(
                    p.columns,
                    boundary,
                    delta,
                    ref.current?.clientWidth - 24,
                  ),
                }
              : {
                  ...p,
                  panelHeights: {
                    ...p.panelHeights,
                    [boundary]: resizePanelHeight(
                      p.panelHeights[boundary],
                      delta,
                      base,
                    ),
                  },
                },
          );
        }
      },
    };
  };
  return {
    ref,
    reset,
    resetPanel,
    chatFocused,
    toggleChatFocus,
    dragging,
    style: {
      "--chat-width": layout.columns[0] + "fr",
      "--outline-width": layout.columns[1] + "fr",
      "--editor-width": layout.columns[2] + "fr",
    },
    panelStyle: (id) => ({
      height: layout.panelHeights[id] + "%",
      alignSelf: "start",
    }),
    separator: (i) => (
      <div key={i} className="workspace-splitter" {...props("x", i)}>
        <i />
      </div>
    ),
    panelSeparator: (id) => (
      <div className="panel-height-splitter" {...props("y", id)}>
        <i />
      </div>
    ),
  };
}
