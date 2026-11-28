import {
  makeNode,
  type Crop,
  type Project,
  type SceneNode,
  type PromptRegion,
} from "../model";
import {
  bounds,
  decompose,
  multiply,
  point,
  worldMatrix,
  type Box,
} from "./geometry";

export type PromptTarget = SceneNode & {
  regionId?: string;
  ownerNodeId?: string;
};
export function intersectCrop(a: Crop, b: Crop): Crop | null {
  const x = Math.max(a[0], b[0]),
    y = Math.max(a[1], b[1]);
  const right = Math.min(a[0] + a[2], b[0] + b[2]);
  const bottom = Math.min(a[1] + a[3], b[1] + b[3]);
  return right - x > 1e-8 && bottom - y > 1e-8
    ? [x, y, right - x, bottom - y]
    : null;
}
export function cropFromLocal(owner: SceneNode, box: Box): Crop {
  const x = Math.max(0, Math.min(owner.width, box.x));
  const y = Math.max(0, Math.min(owner.height, box.y));
  const right = Math.max(x, Math.min(owner.width, box.x + box.width));
  const bottom = Math.max(y, Math.min(owner.height, box.y + box.height));
  if (right - x < 1e-6 || bottom - y < 1e-6)
    throw Error("区域必须位于图片内且具有面积");
  return [
    owner.crop[0] + (x / owner.width) * owner.crop[2],
    owner.crop[1] + (y / owner.height) * owner.crop[3],
    ((right - x) / owner.width) * owner.crop[2],
    ((bottom - y) / owner.height) * owner.crop[3],
  ];
}
export function regionGeometry(p: Project, region: PromptRegion) {
  const owner = p.nodes.find((n) => n.id === region.ownerNodeId);
  if (!owner) return null;
  let crop = intersectCrop(region.crop, owner.crop);
  let parent = region.parentRegionId;
  while (crop && parent) {
    const r = p.regions.find((r) => r.id === parent);
    if (!r) return null;
    crop = intersectCrop(crop, r.crop);
    parent = r.parentRegionId;
  }
  if (!crop) return null;
  const local = {
    x: ((crop[0] - owner.crop[0]) / owner.crop[2]) * owner.width,
    y: ((crop[1] - owner.crop[1]) / owner.crop[3]) * owner.height,
    width: (crop[2] / owner.crop[2]) * owner.width,
    height: (crop[3] / owner.crop[3]) * owner.height,
  };
  const matrix = multiply(worldMatrix(p, owner), [
    1,
    0,
    0,
    1,
    local.x,
    local.y,
  ]);
  const box = bounds(
    { ...owner, width: local.width, height: local.height },
    matrix,
  );
  return { owner, crop, local, matrix, box };
}
export function regionVisible(
  p: Project,
  r: PromptRegion,
  editable = false,
  forOutput = !editable,
): boolean {
  if (!r.visible || (forOutput && !r.participates) || (editable && r.locked))
    return false;
  if (r.parentRegionId) {
    const parent = p.regions.find((v) => v.id === r.parentRegionId);
    if (!parent || !regionVisible(p, parent, editable, forOutput)) return false;
  }
  let n = p.nodes.find((n) => n.id === r.ownerNodeId);
  while (n) {
    if (
      !n.visible ||
      (forOutput && !n.participates) ||
      n.opacity === 0 ||
      (editable && n.locked)
    )
      return false;
    n = p.nodes.find((v) => v.id === n!.parentId);
  }
  return !!regionGeometry(p, r);
}
/** Read-only projection for existing AI and geometry APIs, never a second scene. */
export function promptTarget(p: Project, id: string): PromptTarget | undefined {
  const node = p.nodes.find((n) => n.id === id);
  if (node) return node;
  const r = p.regions.find((r) => r.id === id);
  const g = r && regionGeometry(p, r);
  if (!r || !g) return;
  return {
    ...makeNode({
      id: r.id,
      kind: "region",
      name: r.name,
      ...decompose(g.matrix),
      width: g.local.width,
      height: g.local.height,
      sourceAssetId: g.owner.sourceAssetId,
      crop: g.crop,
      description: r.description,
      text: r.text,
      tags: r.tags,
      analysis: r.analysis,
      entityId: r.entityId,
      layoutLabel: r.label,
      promptLocked: r.promptLocked,
      locked: r.locked,
      visible: r.visible,
      participates: r.participates,
    }),
    regionId: r.id,
    ownerNodeId: g.owner.id,
  };
}
export function regionIds(p: Project, ids: string[]) {
  const all = new Set(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of p.regions)
      if (
        (all.has(r.ownerNodeId) ||
          (r.parentRegionId && all.has(r.parentRegionId))) &&
        !all.has(r.id)
      ) {
        all.add(r.id);
        changed = true;
      }
  }
  return p.regions.filter((r) => all.has(r.id)).map((r) => r.id);
}
export function regionCorners(p: Project, r: PromptRegion) {
  const g = regionGeometry(p, r);
  return g
    ? [
        [0, 0],
        [g.local.width, 0],
        [g.local.width, g.local.height],
        [0, g.local.height],
      ].map(([x, y]) => point(g.matrix, { x, y }))
    : [];
}
