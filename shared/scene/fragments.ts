import { uid, type Project, type SceneNode } from "../model";
import { intersectCrop } from "./regions";
import {
  localMatrix,
  worldMatrix,
  point,
  decompose,
  selectable,
} from "./geometry";
function edges(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const e = [0, ...sorted, 1];
  if (e.some((n, i) => i > 0 && n - e[i - 1] < 0.01))
    throw Error("切割线之间至少保留 1% 间距");
  return e;
}
export function split(
  p: Project,
  id: string,
  cutsX: number[],
  cutsY: number[],
  gap: number,
  operationId: string,
): string[] {
  const parent = p.nodes.find((n) => n.id === id);
  if (
    !parent ||
    !["image", "fragment"].includes(parent.kind) ||
    !selectable(p, parent)
  )
    throw Error("请选择一张可编辑图片或碎片");
  const xs = edges(cutsX),
    ys = edges(cutsY);
  if ((xs.length - 1) * (ys.length - 1) < 2) throw Error("至少需要一条切割线");
  if ((xs.length - 1) * (ys.length - 1) > 64)
    throw Error("一次最多生成 64 个碎片");
  const splitId = uid(),
    m = localMatrix(parent),
    children: SceneNode[] = [];
  for (let row = 0; row < ys.length - 1; row++)
    for (let col = 0; col < xs.length - 1; col++) {
      const x = xs[col],
        y = ys[row],
        w = xs[col + 1] - x,
        h = ys[row + 1] - y,
        offset = point(m, {
          x: x * parent.width + gap * (col - (xs.length - 2) / 2),
          y: y * parent.height + gap * (row - (ys.length - 2) / 2),
        });
      children.push({
        ...structuredClone(parent),
        id: uid(),
        kind: "fragment",
        name: `${parent.name} / ${row + 1}-${col + 1}`,
        x: offset.x,
        y: offset.y,
        width: parent.width * w,
        height: parent.height * h,
        crop: [
          parent.crop[0] + parent.crop[2] * x,
          parent.crop[1] + parent.crop[3] * y,
          parent.crop[2] * w,
          parent.crop[3] * h,
        ],
        fragmentId: uid(),
        parentFragmentId: parent.fragmentId,
        splitId,
        createdByOperationId: operationId,
      });
    }
  p.splits.push({
    id: splitId,
    parent: structuredClone(parent),
    childIds: children.map((n) => n.id),
    parentWorld: worldMatrix(p, parent),
  });
  p.nodes.splice(p.nodes.indexOf(parent), 1, ...children);
  const regions = p.regions.filter((r) => r.ownerNodeId === parent.id);
  p.regions = p.regions.filter((r) => r.ownerNodeId !== parent.id);
  for (const child of children) {
    const visible = regions.filter((r) => intersectCrop(r.crop, child.crop));
    const map = new Map(visible.map((r) => [r.id, uid()]));
    p.regions.push(
      ...visible.map((r) => ({
        ...structuredClone(r),
        id: map.get(r.id)!,
        originId: r.originId ?? r.id,
        ownerNodeId: child.id,
        parentRegionId: r.parentRegionId
          ? (map.get(r.parentRegionId) ?? null)
          : null,
      })),
    );
  }
  return children.map((n) => n.id);
}
export function reassemble(p: Project, splitId: string): string[] {
  const record = p.splits.find((v) => v.id === splitId);
  if (!record) throw Error("没有可重组的原始切割记录");
  const leafIds: string[] = [],
    recordIds = new Set<string>();
  const collect = (record: Project["splits"][number]) => {
    if (recordIds.has(record.id)) throw Error("切割关系成环");
    recordIds.add(record.id);
    for (const id of record.childIds) {
      if (p.nodes.some((n) => n.id === id)) leafIds.push(id);
      else {
        const child = p.splits.find((s) => s.parent.id === id);
        if (!child) throw Error("部分碎片已删除，无法完整重组；可先撤销删除");
        collect(child);
      }
    }
  };
  collect(record);
  const leaves = p.nodes.filter((n) => leafIds.includes(n.id));
  if (leaves.some((n) => !selectable(p, n)))
    throw Error("请先显示并解锁所有待重组碎片");
  const entities = new Set(leaves.map((n) => n.entityId));
  if (entities.size > 1)
    throw Error("碎片身份不一致，请先统一关联后重组，避免丢失身份关系");
  const parent = structuredClone(record.parent);
  parent.entityId = leaves[0]?.entityId ?? null;
  if (parent.parentId && !p.nodes.some((n) => n.id === parent.parentId)) {
    parent.parentId = null;
    Object.assign(parent, decompose(record.parentWorld));
  }
  const index = Math.min(...leaves.map((n) => p.nodes.indexOf(n)));
  p.nodes = p.nodes.filter((n) => !leafIds.includes(n.id));
  p.nodes.splice(index, 0, parent);
  const regions = p.regions.filter((r) => leafIds.includes(r.ownerNodeId));
  const groups = new Map<string, typeof regions>();
  for (const r of regions) {
    const ancestor = regions.find((v) => v.id === r.parentRegionId);
    const key = JSON.stringify({
      ...r,
      id: "",
      ownerNodeId: "",
      parentRegionId: ancestor?.originId ?? r.parentRegionId,
    });
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const map = new Map<string, string>();
  const used = new Set(
    p.regions.filter((r) => !leafIds.includes(r.ownerNodeId)).map((r) => r.id),
  );
  for (const list of groups.values()) {
    const first = list[0],
      id =
        first.originId && !used.has(first.originId) ? first.originId : first.id;
    used.add(id);
    for (const r of list) map.set(r.id, id);
  }
  p.regions = p.regions.filter((r) => !leafIds.includes(r.ownerNodeId));
  for (const list of groups.values()) {
    const r = list[0];
    p.regions.push({
      ...r,
      id: map.get(r.id)!,
      ownerNodeId: parent.id,
      parentRegionId: r.parentRegionId
        ? (map.get(r.parentRegionId) ?? null)
        : null,
    });
  }
  p.splits = p.splits.filter((s) => !recordIds.has(s.id));
  return [parent.id];
}
