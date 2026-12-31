import { SendPuzzle } from "./Fusion";
import { useMemo, useState } from "react";
import {
  Copy,
  Download,
  CheckCircle2,
  AlertTriangle,
  Crosshair,
} from "lucide-react";
import { compileScene } from "../../shared/moss/adapter";
import { useStore } from "../core/store";
import { navigate } from "../core/actions";

export default function MossPanel() {
  const p = useStore((s) => s.project),
    [clip, setClip] = useState(false),
    [merge, setMerge] = useState(false),
    [view, setView] = useState("prompt");
  const result = useMemo(
    () => compileScene(p, { clip, mergeEntities: merge }),
    [p.nodes, p.entities, p.canvas, p.prompt, clip, merge],
  );
  const errors = result.issues.filter((i) => i.level === "error"),
    warnings = result.issues.filter((i) => i.level === "warning");
  const content =
    view === "draft"
      ? JSON.stringify(result.draft, null, 2)
      : view === "metadata"
        ? JSON.stringify(
            { target: result.target, mapping: result.mapping, warnings },
            null,
            2,
          )
        : result.prompt;
  const locate = (ids: string[]) => {
    useStore.getState().select(ids);
    navigate("selection");
  };
  return (
    <div className="moss-panel" data-testid="moss-panel">
      <div className="moss-validation">
        <div className="moss-status">
          <SendPuzzle />
          {errors.length ? (
            <AlertTriangle size={15} />
          ) : (
            <CheckCircle2 size={15} />
          )}
          <strong>
            {errors.length
              ? `${errors.length} 项待修正`
              : `可编译 · ${result.draft.items.length} 个区域`}
          </strong>
          <span>
            {p.canvas.width} × {p.canvas.height}
          </span>
        </div>
        {(p.canvas.width % 16 !== 0 || p.canvas.height % 16 !== 0) && (
          <button
            className="moss-fix"
            onClick={() =>
              useStore.getState().command({
                kind: "canvas",
                ...p.canvas,
                width: Math.ceil(p.canvas.width / 16) * 16,
                height: Math.ceil(p.canvas.height / 16) * 16,
              })
            }
          >
            将输出画布调整为 {Math.ceil(p.canvas.width / 16) * 16} ×{" "}
            {Math.ceil(p.canvas.height / 16) * 16}
          </button>
        )}
        <label>
          <input
            type="checkbox"
            checked={clip}
            onChange={(e) => setClip(e.target.checked)}
          />
          按画布裁剪越界边界
        </label>
        <label>
          <input
            type="checkbox"
            checked={merge}
            onChange={(e) => setMerge(e.target.checked)}
          />
          合并已确认同 Entity 的非文字区域
        </label>
        <div className="moss-issues">
          {result.issues.map((i, k) => (
            <button
              key={k}
              className={i.level}
              disabled={!i.nodeIds.length}
              onClick={() => locate(i.nodeIds)}
            >
              {i.nodeIds.length > 0 && <Crosshair size={11} />}
              <span>{i.message}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="moss-preview">
        <svg
          viewBox={`0 0 ${p.canvas.width} ${p.canvas.height}`}
          role="img"
          aria-label="MOSS 区域预览"
        >
          <rect
            width={p.canvas.width}
            height={p.canvas.height}
            fill="var(--bg)"
          />
          {result.draft.items.map((item, i) => {
            const [x, y, x2, y2] = item.bbox;
            return (
              <g key={i} onClick={() => locate(result.mapping[i].nodeIds)}>
                <rect
                  x={x}
                  y={y}
                  width={x2 - x}
                  height={y2 - y}
                  fill={item.label === "text" ? "#d0bd9822" : "#85aec322"}
                  stroke={item.label === "text" ? "#d0bd98" : "#85aec3"}
                  strokeWidth={4}
                />
                <text x={x + 8} y={y + 25} fill="var(--text)" fontSize={22}>
                  {i + 1} · {item.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="moss-output">
        <div className="moss-output-toolbar">
          <select
            aria-label="MOSS 输出格式"
            value={view}
            onChange={(e) => setView(e.target.value)}
          >
            <option value="prompt">模型 Prompt · 中心 yxyx</option>
            <option value="draft">可编辑草稿 · 左上 xyxy</option>
            <option value="metadata">编译版本与对象映射</option>
          </select>
          <button
            disabled={!content || (view !== "metadata" && !!errors.length)}
            aria-label="复制 MOSS 输出"
            onClick={() =>
              void window.desktop
                .copyText(content!)
                .then(() => useStore.getState().notify("已复制 MOSS 输出"))
            }
          >
            <Copy size={13} />
          </button>
          <button
            disabled={!content || (view !== "metadata" && !!errors.length)}
            aria-label="导出 MOSS JSON"
            onClick={() =>
              void window.desktop
                .exportJson(p.name + "-moss-" + view, content!)
                .then(
                  (file) =>
                    file && useStore.getState().notify("已导出：" + file),
                )
            }
          >
            <Download size={14} />
          </button>
        </div>
        <pre data-testid="moss-output">
          {content ||
            "修正左侧问题后生成最终 Prompt。坐标由程序编译，编辑器身份和裁切字段不会进入模型输入。"}
        </pre>
      </div>
    </div>
  );
}
