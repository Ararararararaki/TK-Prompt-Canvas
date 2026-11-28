import type { Project, SceneNode } from "../model";
import { bounds, worldMatrix, union } from "../scene/geometry";
import { compilePrompt } from "./vendor/compilePrompt";
import { promptTarget, regionVisible } from "../scene/regions";
import { finalDescription } from "../prompt-content";
import { isCreationRegion } from "../creation";

export const mossTarget = {
  compiler: "tk-canvas-layout/1.0",
  official: "OpenMOSS/MOSS-Image@1961ca3d111b828e65278656cde0c8f94484f4dd",
  port: "moss-image-community/moss-image-layout-editor@a67b5af7cfcae93fe54675f570af3aa4cd0c7784",
};
export type MossItem = {
  label: "object" | "character" | "text";
  caption: string;
  bbox: [number, number, number, number];
  text?: string;
  tags?: string[];
};
export type MossDraft = {
  width: number;
  height: number;
  bbox_coord_space: "abs";
  bbox_format: "xyxy";
  summary: { caption: string; canvas: "single" | "multi_panel" | "collage" };
  items: MossItem[];
};
export type MossIssue = {
  level: "error" | "warning";
  message: string;
  nodeIds: string[];
  code?: "empty-output";
};
export type MossResult = {
  draft: MossDraft;
  prompt: string | null;
  issues: MossIssue[];
  draftNodeIds: string[];
  mapping: { item: number; nodeIds: string[] }[];
  target: typeof mossTarget;
};

/** Layout bbox 是整数画布坐标。逐边取整同时吸收旋转/斜切带来的 1e-14 级浮点
 * 噪声：不取整时官方编译器 floor/ceil 会偏出 1px，且 -1.2e-14 会被误判成
 * 「超出画布」。-0 归一为 0，避免序列化出 "-0"。 */
const roundEdge = (value: number) => {
  const rounded = Math.round(value);
  return rounded === 0 ? 0 : rounded;
};

export function compileScene(
  project: Project,
  options: { clip?: boolean; mergeEntities?: boolean } = {},
): MossResult {
  const { width, height } = project.canvas;
  const result: MossResult = {
    draft: {
      width,
      height,
      bbox_coord_space: "abs",
      bbox_format: "xyxy",
      summary: { caption: "", canvas: project.composition },
      items: [],
    },
    prompt: null,
    issues: [],
    draftNodeIds: [],
    mapping: [],
    target: mossTarget,
  };
  const issue = (
    level: MossIssue["level"],
    message: string,
    nodeIds: string[] = [],
  ) => result.issues.push({ level, message, nodeIds });
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width % 16 ||
    height % 16
  )
    issue("error", `输出尺寸 ${width} × ${height} 必须是 16 的倍数。`);
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const entities = new Map(
    project.entities.map((entity) => [entity.id, entity]),
  );
  function lineage(n: SceneNode) {
    const chain = [n];
    let cur = n;
    while (cur.parentId) {
      cur = byId.get(cur.parentId)!;
      chain.push(cur);
    }
    return chain;
  }
  const groups = new Map<string, SceneNode[]>();
  const regionalOwners = new Set(
    project.regions
      .filter((r) => regionVisible(project, r) && r.label !== "reference")
      .map((r) => r.ownerNodeId),
  );
  const exportNodes = [
    ...project.nodes.filter((n) => !regionalOwners.has(n.id)),
    ...project.regions
      .filter((r) => regionVisible(project, r))
      .map((r) => promptTarget(project, r.id)!)
      .filter(Boolean),
  ];
  const panelOf = (n: SceneNode) => {
    const r = project.regions.find((r) => r.id === n.id);
    let cur = r ? byId.get(r.ownerNodeId) : n;
    while (cur) {
      if (cur.panel) return cur.id;
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return "canvas";
  };
  for (const n of exportNodes) {
    const chain = lineage(n);
    if (
      n.kind === "group" ||
      n.layoutLabel === "reference" ||
      chain.some((v) => !v.visible || !v.participates || v.opacity === 0)
    )
      continue;
    const entity = n.entityId ? entities.get(n.entityId) : undefined;
    if (
      isCreationRegion(n) &&
      !n.requireOutput &&
      !entity?.description.trim() &&
      !finalDescription(n, entity?.character)
    ) {
      result.draftNodeIds.push(n.id);
      continue;
    }
    const key =
      options.mergeEntities && n.entityId && n.layoutLabel !== "text"
        ? `entity:${n.entityId}:panel:${panelOf(n)}`
        : n.id;
    groups.set(key, [...(groups.get(key) || []), n]);
  }
  for (const nodes of groups.values()) {
    const n = nodes[0],
      ids = nodes.map((n) => n.id),
      entity = n.entityId ? entities.get(n.entityId) : undefined;
    const box = union(nodes.map((n) => bounds(n, worldMatrix(project, n))));
    let xyxy: [number, number, number, number] = [
      roundEdge(box.x),
      roundEdge(box.y),
      roundEdge(box.x + box.width),
      roundEdge(box.y + box.height),
    ];
    const outside =
      xyxy[0] < 0 || xyxy[1] < 0 || xyxy[2] > width || xyxy[3] > height;
    if (outside) {
      if (options.clip) {
        xyxy = [
          Math.max(0, xyxy[0]),
          Math.max(0, xyxy[1]),
          Math.min(width, xyxy[2]),
          Math.min(height, xyxy[3]),
        ];
        issue("warning", `${n.name}：边界已按输出画布裁剪。`, ids);
      } else
        issue(
          "error",
          `${n.name}：边界超出画布。移动对象、设为参考，或启用边界裁剪。`,
          ids,
        );
    }
    if (xyxy[2] <= xyxy[0] || xyxy[3] <= xyxy[1]) {
      issue("error", `${n.name}：输出区域为空。`, ids);
      continue;
    }
    const label = n.layoutLabel === "reference" ? "object" : n.layoutLabel;
    if (nodes.some((v) => v.layoutLabel !== label))
      issue("error", `${n.name}：同一 Entity 的元素类型冲突。`, ids);
    const captions = [
      ...new Set(
        nodes
          .map((v) => finalDescription(v, entity?.character))
          .filter(Boolean),
      ),
    ];
    const caption = [entity?.description.trim(), ...captions]
      .filter(Boolean)
      .join("\n");
    if (!caption)
      issue(
        "error",
        isCreationRegion(n)
          ? `${n.name}：待补提示词。选中后扩写、填写描述，或设为自动参与。`
          : `${n.name}：尚无反推结果，点击此图开始反推或直接填写。`,
        ids,
      );
    if (label === "text" && !n.text.trim())
      issue("error", `${n.name}：文字元素缺少实际文字。`, ids);
    const chain = nodes.flatMap(lineage);
    if (
      chain.some(
        (v) => v.rotation % 360 !== 0 || v.skewX !== 0 || v.skewY !== 0,
      )
    )
      issue(
        "warning",
        `${n.name}：Layout 仅表达轴对齐包围盒，旋转和斜切不会成为变换指令。`,
        ids,
      );
    if (chain.some((v) => v.opacity !== 1 || v.blend !== "source-over"))
      issue(
        "warning",
        `${n.name}：透明度与混合模式不属于 Layout 字段，需在描述中表达视觉意图。`,
        ids,
      );
    if (nodes.length > 1)
      issue(
        "warning",
        `${entity?.name || n.name}：${nodes.length} 个已确认同身份对象合并为一个区域。`,
        ids,
      );
    result.mapping.push({ item: result.draft.items.length, nodeIds: ids });
    result.draft.items.push({
      label,
      caption,
      bbox: xyxy,
      ...(label === "text" ? { text: n.text } : {}),
      ...(n.tags.length
        ? { tags: [...new Set(nodes.flatMap((n) => n.tags))] }
        : {}),
    });
  }
  if (!result.draft.summary.caption.trim())
    result.draft.summary.caption = [
      ...new Set(result.draft.items.map((i) => i.caption).filter(Boolean)),
    ].join("\n");
  if (!result.draft.items.length)
    result.issues.push({
      level: "error",
      code: "empty-output",
      message: result.draftNodeIds.length
        ? "创作框还是草稿。填写提示词或扩写后会自动进入输出。"
        : "没有可编译的对象。请添加对象并勾选参与输出。",
      nodeIds: result.draftNodeIds,
    });
  if (!result.issues.some((i) => i.level === "error")) {
    try {
      result.prompt = compilePrompt(result.draft);
    } catch (e) {
      issue("error", String(e));
    }
  }
  return result;
}
