import { useState } from "react";

type Size = { width: number; height: number };
const ratios = [
  "1:1",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "16:9",
  "9:16",
  "21:9",
  "9:21",
  "5:4",
  "4:5",
  "2:1",
  "1:2",
];
const scales = [0.5, 1.1, 0.6, 1.2, 0.7, 1.3, 0.8, 1.4, 0.9, 1.5];
const snap = (value: number) =>
  Math.max(64, Math.min(16384, Math.round(value / 16) * 16));
const sizeText = ({ width, height }: Size) => `${width} × ${height}`;

export default function GraphResolution({
  size,
  label,
  update,
  reset,
}: {
  size: Size;
  label: "Layout" | "输出" | "画布";
  update: (size: Size) => void;
  reset?: () => void;
}) {
  const [error, setError] = useState("");
  const longEdge = Math.max(size.width, size.height);
  const ratioSize = (ratio: string, edge = longEdge) => {
    const [w, h] = ratio.split(":").map(Number);
    return {
      width: snap((edge * w) / Math.max(w, h)),
      height: snap((edge * h) / Math.max(w, h)),
    };
  };
  const apply = (next: Size) => {
    setError("");
    if (next.width !== size.width || next.height !== size.height) update(next);
  };
  return (
    <div className="graph-resolution" aria-label={`${label}分辨率`}>
      <div className="graph-prompt-row graph-prompt-dimensions">
        {(["width", "height"] as const).map((field) => {
          const name =
            label +
            (label === "Layout" ? " " : "") +
            (field === "width" ? "宽度" : "高度");
          return (
            <label key={field}>
              {name}
              <input
                type="number"
                min={64}
                max={16384}
                step={label === "画布" ? 1 : 16}
                key={size[field]}
                defaultValue={size[field]}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
                onBlur={(event) => {
                  const value = event.currentTarget.valueAsNumber;
                  if (value === size[field]) return;
                  if (!Number.isFinite(value) || value < 64 || value > 16384) {
                    event.currentTarget.value = String(size[field]);
                    setError("请输入 64 至 16384 像素。");
                    return;
                  }
                  const next =
                    label === "画布" ? Math.round(value) : snap(value);
                  event.currentTarget.value = String(next);
                  apply({ ...size, [field]: next });
                }}
              />
            </label>
          );
        })}
        <button
          type="button"
          className="graph-button"
          aria-label="互换宽高"
          disabled={size.width === size.height}
          onClick={() => apply({ width: size.height, height: size.width })}
        >
          互换
        </button>
      </div>
      <div className="graph-prompt-row graph-resolution-ratios">
        <select
          aria-label="按当前长边换比例"
          value=""
          onChange={(event) => apply(ratioSize(event.currentTarget.value))}
        >
          <option value="" disabled>
            按当前长边换比例
          </option>
          {ratios.map((ratio) => (
            <option key={ratio} value={ratio}>
              {ratio} → {sizeText(ratioSize(ratio))}
            </option>
          ))}
        </select>
        <select
          aria-label="按 1536 长边选比例"
          value=""
          onChange={(event) =>
            apply(ratioSize(event.currentTarget.value, 1536))
          }
        >
          <option value="" disabled>
            1536 长边预设
          </option>
          {ratios.map((ratio) => (
            <option key={ratio} value={ratio}>
              {ratio} → {sizeText(ratioSize(ratio, 1536))}
            </option>
          ))}
        </select>
      </div>
      <div className="graph-resolution-scales" aria-label="缩放当前尺寸">
        {scales.map((scale) => {
          const next = {
            width: snap(size.width * scale),
            height: snap(size.height * scale),
          };
          return (
            <button
              key={scale}
              className="graph-button"
              type="button"
              aria-label={`缩放 ×${scale} ${sizeText(next)}`}
              onClick={() => apply(next)}
            >
              <strong>×{scale}</strong>
              <small>{sizeText(next)}</small>
            </button>
          );
        })}
      </div>
      <div className="graph-prompt-row graph-resolution-summary">
        <small>
          当前 {sizeText(size)} · 长边 ×{(longEdge / 1536).toFixed(2)}
        </small>
        {reset && (
          <button type="button" className="graph-button" onClick={reset}>
            自动
          </button>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
