import type { Project } from "../model";
import type { AgentPlan } from "../agent";

/**
 * 计划/执行差异的唯一实现。
 *
 * 场景审核（plans）与 Agent 直接执行（execute）必须给出同一套差异描述，
 * 否则同一条命令在两条路径上的人类可读结果会不一致。
 */
export type PlanDiff = AgentPlan["diff"];

export function diffProjects(before: Project, after: Project): PlanDiff {
  const diff: PlanDiff = {
    added: after.nodes
      .filter((n) => !before.nodes.some((b) => b.id === n.id))
      .map((n) => ({ id: n.id, name: n.name })),
    removed: before.nodes
      .filter((n) => !after.nodes.some((a) => a.id === n.id))
      .map((n) => ({ id: n.id, name: n.name })),
    changed: [],
    project: [],
  };
  for (const n of after.nodes) {
    const old = before.nodes.find((b) => b.id === n.id);
    if (!old) continue;
    const fields = Object.keys(n).filter(
      (key) =>
        key !== "createdByOperationId" &&
        JSON.stringify(n[key as keyof typeof n]) !==
          JSON.stringify(old[key as keyof typeof old]),
    );
    if (fields.length)
      diff.changed.push({
        id: n.id,
        name: n.name,
        fields,
        before: Object.fromEntries(
          fields.map((f) => [f, old[f as keyof typeof old]]),
        ),
        after: Object.fromEntries(
          fields.map((f) => [f, n[f as keyof typeof n]]),
        ),
      });
  }
  for (const key of ["canvas", "prompt", "entities", "splits"] as const)
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      diff.project.push(key);
  for (const key of ["promptGraph", "materials", "assets"] as const)
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      diff.project.push(
        { promptGraph: "拼图舞台", materials: "素材配方", assets: "图片资产" }[
          key
        ],
      );
  const previous = new Map(before.promptGraph.nodes.map((n) => [n.id, n]));
  for (const node of after.promptGraph.nodes) {
    const old = previous.get(node.id);
    if (!old) diff.added.push({ id: node.id, name: node.label });
    else {
      const fields = Object.keys({ ...old, ...node }).filter(
        (k) =>
          JSON.stringify(Reflect.get(old, k)) !==
          JSON.stringify(Reflect.get(node, k)),
      );
      if (fields.length)
        diff.changed.push({
          id: node.id,
          name: node.label,
          fields,
          before: Object.fromEntries(
            fields.map((k) => [k, Reflect.get(old, k)]),
          ),
          after: Object.fromEntries(
            fields.map((k) => [k, Reflect.get(node, k)]),
          ),
        });
    }
  }
  const edgeKey = (e: Project["promptGraph"]["edges"][number]) =>
    JSON.stringify(e);
  const prior = new Set(before.promptGraph.edges.map(edgeKey)),
    next = new Set(after.promptGraph.edges.map(edgeKey));
  for (const [project, other, label] of [
    [before, next, "断开"],
    [after, prior, "连接"],
  ] as const) {
    const names = new Map(
      project.promptGraph.nodes.map((n) => [n.id, n.label]),
    );
    for (const edge of project.promptGraph.edges)
      if (!other.has(edgeKey(edge)))
        diff.project.push(
          label +
            " " +
            names.get(edge.from) +
            " → " +
            names.get(edge.to) +
            (edge.muted ? "（静音）" : edge.solo ? "（独听）" : ""),
        );
  }
  return diff;
}

/** 差异的一句话摘要，供审计与 UI 使用。 */
export function summarizeDiff(diff: PlanDiff) {
  const parts: string[] = [];
  if (diff.added.length) parts.push(`新增 ${diff.added.length}`);
  if (diff.removed.length) parts.push(`删除 ${diff.removed.length}`);
  if (diff.changed.length) parts.push(`修改 ${diff.changed.length}`);
  if (diff.project.length) parts.push(`项目字段 ${diff.project.join("/")}`);
  return parts.length ? parts.join("，") : "无实际变化";
}
