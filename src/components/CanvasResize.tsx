import { useEffect, useRef, useState } from "react";
import type { Viewport } from "../../shared/model";
import { resizedCanvas, type CanvasResizeEdge } from "../../shared/canvas-size";
import { useStore } from "../core/store";
type Size = { width: number; height: number };
export default function CanvasResize({
  viewport,
  onPreview,
}: {
  viewport: Viewport;
  onPreview: (value: Size | null) => void;
}) {
  const p = useStore((s) => s.project),
    [preview, setPreview] = useState<Size | null>(null);
  const gesture = useRef<{
    id: string;
    base: Size;
    startX: number;
    startY: number;
    edge: CanvasResizeEdge;
    zoom: number;
  } | null>(null);
  const cancel = () => {
    gesture.current = null;
    setPreview(null);
    onPreview(null);
  };
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      onPreview(null);
    };
  }, [onPreview, p.id]);
  const commit = (next: Size, base = p.canvas) => {
    const s = useStore.getState();
    if (
      s.project.id !== p.id ||
      s.project.canvas.width !== base.width ||
      s.project.canvas.height !== base.height
    )
      return;
    if (next.width !== base.width || next.height !== base.height)
      s.command({
        kind: "canvas",
        ...next,
        background: s.project.canvas.background,
      });
  };
  const size = preview ?? p.canvas;
  return (
    <div
      className={`output-resize-frame ${preview ? "resizing" : ""}`}
      style={{
        left: viewport.x,
        top: viewport.y,
        width: size.width * viewport.zoom,
        height: size.height * viewport.zoom,
      }}
    >
      {(["right", "bottom", "corner"] as const).map((edge) => (
        <button
          key={edge}
          aria-label={
            edge === "right"
              ? "拖拽调整画布宽度"
              : edge === "bottom"
                ? "拖拽调整画布高度"
                : "拖拽调整画布大小"
          }
          title="拖动调整输出尺寸 · 16px 对齐 · Esc 取消"
          className={`output-resize-handle ${edge}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            gesture.current = {
              id: p.id,
              base: { ...p.canvas },
              startX: e.clientX,
              startY: e.clientY,
              edge,
              zoom: viewport.zoom,
            };
          }}
          onPointerMove={(e) => {
            const g = gesture.current;
            if (!g) return;
            const next = resizedCanvas(
              g.base,
              { x: e.clientX - g.startX, y: e.clientY - g.startY },
              g.zoom,
              g.edge,
            );
            setPreview(next);
            onPreview(next);
          }}
          onPointerUp={(e) => {
            const g = gesture.current;
            if (!g) return;
            const next = resizedCanvas(
              g.base,
              { x: e.clientX - g.startX, y: e.clientY - g.startY },
              g.zoom,
              g.edge,
            );
            if (useStore.getState().project.id === g.id)
              commit(next, { ...p.canvas, ...g.base });
            cancel();
          }}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onKeyDown={(e) => {
            if (!e.key.startsWith("Arrow")) return;
            e.preventDefault();
            const step = (e.shiftKey ? 128 : 16) * viewport.zoom;
            commit(
              resizedCanvas(
                p.canvas,
                {
                  x:
                    e.key === "ArrowRight"
                      ? step
                      : e.key === "ArrowLeft"
                        ? -step
                        : 0,
                  y:
                    e.key === "ArrowDown"
                      ? step
                      : e.key === "ArrowUp"
                        ? -step
                        : 0,
                },
                viewport.zoom,
                edge,
              ),
            );
          }}
        />
      ))}
      {preview && (
        <span className="output-resize-size">
          {size.width} × {size.height}
        </span>
      )}
    </div>
  );
}
