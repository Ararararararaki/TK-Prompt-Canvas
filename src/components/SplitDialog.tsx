import { useState } from "react";
import { Columns3, Rows3, Grid2X2, Scissors, ShieldCheck } from "lucide-react";
import { useStore } from "../core/store";
import { Dialog, NumberField } from "./Controls";
const uniform = (parts: number) =>
  Array.from({ length: parts - 1 }, (_, i) => (i + 1) / parts);
export default function SplitDialog({
  nodeId,
  onClose,
}: {
  nodeId: string;
  onClose: () => void;
}) {
  const p = useStore((s) => s.project),
    node = p.nodes.find((n) => n.id === nodeId),
    [mode, setMode] = useState("vertical"),
    [xs, setXs] = useState([1 / 3, 2 / 3]),
    [ys, setYs] = useState<number[]>([]),
    [separate, setSeparate] = useState(true);
  if (!node?.sourceAssetId) return null;
  const cols = xs.length + 1,
    rows = ys.length + 1,
    ratio = node.width / node.height,
    previewWidth = Math.min(360, 310 * ratio);
  function setLine(axis: "x" | "y", i: number, value: number) {
    const prev = axis === "x" ? xs : ys,
      next = [...prev];
    next[i] = Math.max(
      (prev[i - 1] ?? 0) + 0.01,
      Math.min((prev[i + 1] ?? 1) - 0.01, value),
    );
    (axis === "x" ? setXs : setYs)(next);
  }
  function startDrag(
    e: React.PointerEvent<HTMLButtonElement>,
    axis: "x" | "y",
    i: number,
  ) {
    e.preventDefault();
    const el = e.currentTarget,
      rect = el.parentElement!.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    const move = (event: PointerEvent) =>
      setLine(
        axis,
        i,
        axis === "x"
          ? (event.clientX - rect.left) / rect.width
          : (event.clientY - rect.top) / rect.height,
      );
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }
  return (
    <Dialog title="非破坏性切割" onClose={onClose}>
      <div className="split-body">
        <div className="split-visual">
          <div
            className="split-preview"
            style={{ width: previewWidth, height: previewWidth / ratio }}
          >
            <img
              src={`tkasset://image/${node.sourceAssetId}`}
              draggable={false}
              style={{
                width: 100 / node.crop[2] + "%",
                height: 100 / node.crop[3] + "%",
                left: (-node.crop[0] / node.crop[2]) * 100 + "%",
                top: (-node.crop[1] / node.crop[3]) * 100 + "%",
              }}
            />
            {xs.map((x, i) => (
              <button
                key={"x" + i}
                className="cut-line x"
                aria-label={`垂直切割线 ${i + 1}`}
                role="slider"
                aria-valuemin={1}
                aria-valuemax={99}
                aria-valuenow={Math.round(x * 100)}
                style={{ left: x * 100 + "%" }}
                onPointerDown={(e) => startDrag(e, "x", i)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    setLine("x", i, x + (e.key === "ArrowLeft" ? -0.01 : 0.01));
                  }
                }}
              >
                <i />
              </button>
            ))}
            {ys.map((y, i) => (
              <button
                key={"y" + i}
                className="cut-line y"
                aria-label={`水平切割线 ${i + 1}`}
                role="slider"
                aria-valuemin={1}
                aria-valuemax={99}
                aria-valuenow={Math.round(y * 100)}
                style={{ top: y * 100 + "%" }}
                onPointerDown={(e) => startDrag(e, "y", i)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    setLine("y", i, y + (e.key === "ArrowUp" ? -0.01 : 0.01));
                  }
                }}
              >
                <i />
              </button>
            ))}
          </div>
          <p>拖动切割线，自由调整每块范围</p>
          <span>
            {cols} 列 × {rows} 行 · {cols * rows} 个可编辑碎片
          </span>
        </div>
        <div className="split-options">
          <div className="split-modes">
            {[
              ["vertical", "垂直", Columns3],
              ["horizontal", "水平", Rows3],
              ["grid", "网格", Grid2X2],
            ].map(([id, label, Icon]) => {
              const I = Icon as typeof Scissors;
              return (
                <button
                  key={String(id)}
                  aria-label={`${label}切割`}
                  className={mode === id ? "active" : ""}
                  onClick={() => {
                    setMode(String(id));
                    setXs(id === "horizontal" ? [] : uniform(3));
                    setYs(
                      id === "vertical" ? [] : uniform(id === "grid" ? 2 : 3),
                    );
                  }}
                >
                  <I size={18} />
                  <span>{String(label)}</span>
                </button>
              );
            })}
          </div>
          <div className="field-grid">
            {mode !== "horizontal" && (
              <NumberField
                label="列数"
                min={2}
                max={8}
                value={cols}
                onChange={(v) => setXs(uniform(Math.round(v)))}
              />
            )}{" "}
            {mode !== "vertical" && (
              <NumberField
                label="行数"
                min={2}
                max={8}
                value={rows}
                onChange={(v) => setYs(uniform(Math.round(v)))}
              />
            )}
          </div>
          <div className="cut-positions">
            {xs.map((x, i) => (
              <NumberField
                key={"x" + i}
                label={`垂直 ${i + 1} %`}
                min={1}
                max={99}
                value={x * 100}
                onChange={(v) => setLine("x", i, v / 100)}
              />
            ))}
            {ys.map((y, i) => (
              <NumberField
                key={"y" + i}
                label={`水平 ${i + 1} %`}
                min={1}
                max={99}
                value={y * 100}
                onChange={(v) => setLine("y", i, v / 100)}
              />
            ))}
          </div>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={separate}
              onChange={(e) => setSeparate(e.target.checked)}
            />
            切割后轻微分离碎片
          </label>
          <p className="split-safety">
            <ShieldCheck size={14} />
            原图文件保持完整
            <br />
            来源、裁切和身份关联随碎片保留
          </p>
        </div>
      </div>
      <div className="dialog-footer">
        <span>当前变换保留 · 一次撤销即可恢复</span>
        <button onClick={onClose}>取消</button>
        <button
          className="primary"
          aria-label="确认切割"
          onClick={() => {
            const ok = useStore.getState().command({
              kind: "split",
              id: nodeId,
              cutsX: xs,
              cutsY: ys,
              gap: separate ? 12 : 0,
            });
            if (ok) onClose();
          }}
        >
          <Scissors size={14} />
          创建 {cols * rows} 个碎片
        </button>
      </div>
    </Dialog>
  );
}
