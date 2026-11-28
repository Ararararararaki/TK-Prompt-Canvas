import { useMemo } from "react";
import { Info, ScanLine } from "lucide-react";
import type { Project, SceneNode } from "../../shared/model";
import { bounds, worldMatrix } from "../../shared/scene/geometry";
import { compileScene } from "../../shared/moss/adapter";

/** 选中对象时显示全部只读参数：来源尺寸、实际缩放、层级、标志位与 MOSS 归属。 */
export default function NodeStatus({
  project,
  node,
  asset,
}: {
  project: Project;
  node: SceneNode;
  asset?: Project["assets"][number] | null;
}) {
  const moss = useMemo(() => compileScene(project), [project]),
    world = bounds(node, worldMatrix(project, node)),
    index = project.nodes.findIndex((v) => v.id === node.id),
    item = moss.mapping.find((v) => v.nodeIds.includes(node.id)),
    region = item ? moss.draft.items[item.item] : null,
    draft = moss.draftNodeIds.includes(node.id),
    issues = moss.issues.filter(
      (v) => v.code !== "empty-output" && v.nodeIds.includes(node.id),
    ),
    cropWidth = asset ? asset.width * node.crop[2] : 0,
    scale = cropWidth > 0 ? world.width / cropWidth : 0;
  const row = (label: string, value: string) => (
    <div className="status-row">
      <span>{label}</span>
      <code>{value}</code>
    </div>
  );
  return (
    <section className="node-status" data-testid="node-status">
      <div className="section-label">
        参数与状态 <Info size={12} />
      </div>
      <div className="status-grid">
        {row(
          "原始尺寸",
          asset ? `${asset.width} × ${asset.height}` : "无来源图片",
        )}
        {row(
          "显示尺寸",
          `${world.width.toFixed(1)} × ${world.height.toFixed(1)}`,
        )}
        {row("缩放", scale ? `${(scale * 100).toFixed(1)}%` : "—")}
        {row("画布位置", `${world.x.toFixed(0)}, ${world.y.toFixed(0)}`)}
        {row(
          "层级",
          index < 0 ? "—" : `第 ${index + 1} / ${project.nodes.length} 层`,
        )}
        {row("裁切", node.crop.map((v) => v.toFixed(3)).join(", "))}
        {row("来源哈希", asset ? asset.hash.slice(0, 16) : "—")}
        {row(
          "标志",
          [
            node.visible ? "可见" : "隐藏",
            node.locked ? "锁定" : "未锁",
            draft ? "创作草稿" : node.participates ? "参与输出" : "不参与输出",
            node.promptLocked ? "描述锁定" : "描述可覆盖",
          ].join(" · "),
        )}
      </div>
      <div className="section-label">
        MOSS Layout <ScanLine size={12} />
      </div>
      {region ? (
        <>
          <div className="status-grid">
            {row("元素类型", region.label)}
            {row(
              "bbox（画布坐标）",
              region.bbox.map((v) => Math.round(v)).join(", "),
            )}
            {row("区域序号", `#${item!.item + 1}`)}
          </div>
          <p className="hint">
            bbox 是画布世界坐标的整数像素框（左上原点，x1, y1, x2, y2），
            由对象位置、缩放换算并逐边取整，不是源图像素区域。
          </p>
        </>
      ) : (
        <p className="hint">
          {node.kind === "group"
            ? "分组本身不进入 Layout，请选择组内元素。"
            : node.layoutLabel === "reference"
              ? "已标记为仅参考，不进入 Layout。"
              : draft
                ? "填写描述或扩写后自动进入 Layout。"
                : "当前对象未进入 Layout（可能被祖先隐藏或不参与输出）。"}
        </p>
      )}
      {issues.length ? (
        <ul className="status-issues">
          {issues.map((v, i) => (
            <li key={i} className={v.level}>
              {v.level === "error" ? "错误：" : "提示："}
              {v.message}
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">这份对象没有 Layout 问题。</p>
      )}
    </section>
  );
}
