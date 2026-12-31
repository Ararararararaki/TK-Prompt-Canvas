import { z } from "zod";
import { assetFolderSchema, editCatalog, folderEditSchema } from "../asset-folders";
import {
  materialsSchema,
  assetSchema,
  assetMetadataSchema,
  nodeSchema,
  entitySchema,
  regionSchema,
  projectSchema,
  generationSchema,
  promptGraphSchema,
  uid,
  makeNode,
  referencedAssetIds,
  type Project,
  type SceneNode,
} from "../model";
import {
  bounds,
  union,
  descendants,
  roots,
  localMatrix,
  multiply,
  decompose,
  selectable,
  refreshGroupBounds,
} from "./geometry";
import { split, reassemble } from "./fragments";
import { regionIds, regionVisible } from "./regions";

const ids = z.array(z.string()).min(1).max(20000);
const patchSchema = nodeSchema
  .omit({
    id: true,
    kind: true,
    parentId: true,
    sourceAssetId: true,
    fragmentId: true,
    parentFragmentId: true,
    splitId: true,
    createdByOperationId: true,
  })
  .extend({
    description: nodeSchema.shape.description.removeDefault(),
    layoutLabel: nodeSchema.shape.layoutLabel.removeDefault(),
    promptLocked: nodeSchema.shape.promptLocked.removeDefault(),
    tags: nodeSchema.shape.tags.removeDefault(),
    panel: nodeSchema.shape.panel.removeDefault(),
  })
  .partial();
const regionPatchSchema = regionSchema
  .omit({ id: true, ownerNodeId: true, parentRegionId: true, originId: true })
  .extend({
    label: regionSchema.shape.label.removeDefault(),
    description: regionSchema.shape.description.removeDefault(),
    text: regionSchema.shape.text.removeDefault(),
    tags: regionSchema.shape.tags.removeDefault(),
    entityId: regionSchema.shape.entityId.removeDefault(),
    promptLocked: regionSchema.shape.promptLocked.removeDefault(),
    locked: regionSchema.shape.locked.removeDefault(),
    visible: regionSchema.shape.visible.removeDefault(),
    participates: regionSchema.shape.participates.removeDefault(),
  })
  .partial();
export const commandSchema = z.discriminatedUnion("kind", [
  z.object({kind:z.literal("asset-folders"),edit:folderEditSchema}),
  z.object({kind:z.literal("asset-folder-import"), folders:z.array(assetFolderSchema).max(500), assetOffset:z.number().int().min(0).max(20000).optional(), job:z.string().uuid(), offset:z.number().int().min(0).max(100000)}),
  z.object({
    kind: z.literal("region-add"),
    regions: z.array(regionSchema).min(1).max(200),
  }),
  z.object({
    kind: z.literal("region-update"),
    updates: z
      .array(z.object({ id: z.string(), patch: regionPatchSchema }))
      .min(1)
      .max(200),
  }),
  z.object({
    kind: z.literal("composition"),
    mode: z.enum(["single", "multi_panel", "collage"]),
  }),
  z.object({
    kind: z.literal("asset-metadata"),
    id: z.string(),
    name: z.string().trim().min(1).max(500),
    metadata: assetMetadataSchema,
  }),
  z.object({
    kind: z.literal("asset-remove"),
    ids: z.array(z.string()).min(1).max(20000),
    mode: z.enum(["detach", "cascade", "unused-only"]).default("detach"),
  }),
  z.object({
    kind: z.literal("asset-library"),
    ids: z.array(z.string()).min(1).max(20000),
    inLibrary: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal("add"),
    assets: z.array(assetSchema),
    nodes: z.array(nodeSchema),
    entities: z.array(entitySchema).optional(),
    regions: z.array(regionSchema).optional(),
  }),
  z.object({
    kind: z.literal("update"),
    updates: z.array(z.object({ id: z.string(), patch: patchSchema })),
  }),
  z.object({ kind: z.literal("delete"), ids }),
  z.object({
    kind: z.literal("duplicate"),
    ids,
    offset: z.number().finite().default(24),
  }),
  z.object({ kind: z.literal("group"), ids }),
  z.object({ kind: z.literal("ungroup"), ids }),
  z.object({
    kind: z.literal("reorder"),
    ids,
    direction: z.enum(["up", "down", "top", "bottom"]),
  }),
  z.object({
    kind: z.literal("place"),
    ids,
    targetId: z.string(),
    above: z.boolean(),
  }),
  z.object({
    kind: z.literal("align"),
    ids,
    mode: z.enum([
      "left",
      "center",
      "right",
      "top",
      "middle",
      "bottom",
      "distribute-x",
      "distribute-y",
    ]),
  }),
  z.object({
    kind: z.literal("entity"),
    entity: entitySchema,
    ids: z.array(z.string()).max(20000),
  }),
  z.object({
    kind: z.literal("canvas"),
    width: z.number().min(64).max(16384),
    height: z.number().min(64).max(16384),
    background: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  }),
  z.object({ kind: z.literal("prompt"), text: z.string().max(100000) }),
  z.object({ kind: z.literal("materials"), materials: materialsSchema }),
  z.object({ kind: z.literal("prompt-graph"), graph: promptGraphSchema }),
  z.object({
    kind: z.literal("generation"),
    patch: generationSchema
      .extend({ parameters: generationSchema.shape.parameters.removeDefault() })
      .partial(),
  }),
  z.object({ kind: z.literal("rename"), name: z.string().min(1).max(200) }),
  z.object({
    kind: z.literal("split"),
    id: z.string(),
    cutsX: z.array(z.number().finite().gt(0).lt(1)).max(15),
    cutsY: z.array(z.number().finite().gt(0).lt(1)).max(15),
    gap: z.number().min(0).max(100).default(0),
  }),
  z.object({ kind: z.literal("reassemble"), splitId: z.string() }),
]);
export type Command = z.input<typeof commandSchema>;
export function revision(p: Project) {
  return p.id + ":" + (p.audit.at(-1)?.id || "initial");
}
export function executeBatch(
  before: Project,
  commands: Command[],
  actor: "user" | "agent" | "system" = "user",
) {
  if (!commands.length || commands.length > 100)
    throw Error("每个事务需有 1–100 条命令");
  let result = { project: before, selection: [] as string[] };
  for (const c of commands) result = execute(result.project, c, actor);
  return result;
}
export function execute(
  before: Project,
  input: Command,
  actor: "user" | "agent" | "system" = "user",
): { project: Project; selection: string[] } {
  const c = commandSchema.parse(input),
    p = structuredClone(before),
    operationId = uid();
  let selection: string[] = [];
  const isAssetListCommand =
    c.kind === "asset-remove" || c.kind === "asset-library";
  const targetIds =
    "ids" in c && !isAssetListCommand
      ? [
          ...roots(p, c.ids),
          ...c.ids.filter((id) => p.regions.some((r) => r.id === id)),
        ]
      : [];
  const targets = p.nodes.filter((n) => targetIds.includes(n.id));
  const regionTargets = p.regions.filter((r) => targetIds.includes(r.id));
  if (
    "ids" in c &&
    !isAssetListCommand &&
    new Set(c.ids).size !== targets.length + regionTargets.length &&
    !c.ids.every(
      (id) =>
        p.nodes.some((n) => n.id === id) || p.regions.some((r) => r.id === id),
    )
  )
    throw Error("对象不存在");
  if (
    regionTargets.length &&
    !["delete", "duplicate", "entity"].includes(c.kind)
  )
    throw Error("请通过区域边框或区域参数编辑局部区域");
  if (c.kind === "region-add") {
    for (const r of c.regions) {
      const owner = p.nodes.find((n) => n.id === r.ownerNodeId);
      if (!owner || !selectable(p, owner) || owner.promptLocked)
        throw Error("所属图片不可编辑或已锁定提示词");
    }
    p.regions.push(...c.regions);
    selection = c.regions.map((r) => r.id);
  } else if (c.kind === "region-update") {
    for (const u of c.updates) {
      const r = p.regions.find((r) => r.id === u.id);
      if (!r) throw Error("区域不存在");
      const owner = p.nodes.find((n) => n.id === r.ownerNodeId)!;
      if (
        !selectable(p, owner) ||
        (r.locked &&
          Object.keys(u.patch).some((k) => k !== "locked" && k !== "visible"))
      )
        throw Error("请先解锁区域及所属图片");
      Object.assign(r, u.patch);
    }
    selection = c.updates.map((u) => u.id);
  } else if (c.kind === "composition") {
    p.composition = c.mode;
  } else if (c.kind === "asset-folders") {
    editCatalog(p,c.edit,c.edit.action==="remove-tree"?referencedAssetIds(p):new Set());
  } else if (c.kind === "asset-folder-import") {
    const rows=new Map((p.assetFolders??[]).map(f=>[f.key,f]));
    for(const f of c.folders){
      const old=rows.get(f.key);
      if(!old)rows.set(f.key,f);
      else if(!old.parent && f.parent)rows.set(f.key,{...old,parent:f.parent});
    }
    p.assetFolders=[...rows.values()];
    p.folderCheckpoint={id:c.job,offset:c.offset,assetOffset:c.assetOffset};
  } else if (c.kind === "asset-metadata") {
    const asset = p.assets.find((a) => a.id === c.id);
    if (!asset) throw Error("素材不存在");
    asset.name = c.name;
    asset.metadata = c.metadata;
  } else if (c.kind === "asset-library") {
    const wanted = new Set(c.ids);
    const matched = p.assets.filter((a) => wanted.has(a.id));
    if (!matched.length) throw Error("素材不存在");
    for (const asset of matched) {
      if (c.inLibrary) delete asset.inLibrary;
      else asset.inLibrary = false;
    }
  } else if (c.kind === "asset-remove") {
    const wanted = new Set(c.ids);
    const existing = p.assets.filter((a) => wanted.has(a.id));
    if (!existing.length) throw Error("素材不存在");
    if (c.mode === "cascade") {
      const removedGraphIds = new Set(
        p.promptGraph.nodes
          .filter(
            (node) =>
              node.kind === "reference" &&
              node.source.kind === "image" &&
              wanted.has(node.source.assetId),
          )
          .map((node) => node.id),
      );
      if (removedGraphIds.size) {
        p.promptGraph = {
          nodes: p.promptGraph.nodes
            .filter((node) => !removedGraphIds.has(node.id))
            .map((node) =>
              node.kind === "transform" &&
              ((node.anchorId && removedGraphIds.has(node.anchorId)) ||
                (node.identityId && removedGraphIds.has(node.identityId)))
                ? {
                    ...node,
                    anchorId:
                      node.anchorId && removedGraphIds.has(node.anchorId)
                        ? undefined
                        : node.anchorId,
                    identityId:
                      node.identityId && removedGraphIds.has(node.identityId)
                        ? undefined
                        : node.identityId,
                  }
                : node,
            ),
          edges: p.promptGraph.edges.filter(
            (edge) =>
              !removedGraphIds.has(edge.from) && !removedGraphIds.has(edge.to),
          ),
        };
      }
      const removableNodeIds = p.nodes
        .filter(
          (node) =>
            node.sourceAssetId &&
            wanted.has(node.sourceAssetId) &&
            selectable(p, node),
        )
        .map((node) => node.id);
      if (removableNodeIds.length) {
        const all = descendants(p, removableNodeIds);
        const removedRegions = new Set(regionIds(p, all));
        p.regions = p.regions.filter((r) => !removedRegions.has(r.id));
        p.nodes = p.nodes.filter((n) => !all.includes(n.id));
        p.splits = p.splits.filter(
          (record) =>
            !record.parent.sourceAssetId ||
            !wanted.has(record.parent.sourceAssetId) ||
            record.childIds.some((cid) => p.nodes.some((n) => n.id === cid)),
        );
      }
    }
    const referenced = referencedAssetIds(p);
    if (c.mode === "unused-only") {
      p.assets = p.assets.filter(
        (asset) => !wanted.has(asset.id) || referenced.has(asset.id),
      );
    } else {
      const next: typeof p.assets = [];
      for (const asset of p.assets) {
        if (!wanted.has(asset.id)) {
          next.push(asset);
        } else if (referenced.has(asset.id)) {
          asset.inLibrary = false;
          next.push(asset);
        }
      }
      p.assets = next;
    }
  } else if (c.kind === "add") {
    for (const a of c.assets) {
      const existing = p.assets.find((v) => v.id === a.id);
      if (!existing) p.assets.push(a);
      else if (a.inLibrary !== false && existing.inLibrary === false)
        delete existing.inLibrary;
    }
    for (const e of c.entities ?? [])
      if (!p.entities.some((v) => v.id === e.id)) p.entities.push(e);
    p.nodes.push(
      ...c.nodes.map((n) => ({ ...n, createdByOperationId: operationId })),
    );
    p.regions.push(...(c.regions ?? []));
    selection = c.nodes
      .filter((n) => !c.nodes.some((v) => v.id === n.parentId))
      .map((n) => n.id);
  } else if (c.kind === "update") {
    for (const u of c.updates) {
      const n = p.nodes.find((n) => n.id === u.id);
      if (!n) throw Error("对象不存在");
      if (
        n.locked &&
        Object.keys(u.patch).some((k) => k !== "locked" && k !== "visible")
      )
        throw Error("请先解锁图层");
      Object.assign(n, u.patch);
    }
    selection = c.updates.map((u) => u.id);
  } else if (c.kind === "delete") {
    if (targets.some((n) => !selectable(p, n)))
      throw Error("隐藏或锁定的对象不能删除");
    const all = descendants(p, targetIds);
    const removedRegions = new Set(regionIds(p, [...all, ...targetIds]));
    if (
      p.regions.some(
        (r) => removedRegions.has(r.id) && !regionVisible(p, r, true),
      )
    )
      throw Error("隐藏或锁定的区域不能删除");
    p.regions = p.regions.filter((r) => !removedRegions.has(r.id));
    p.nodes = p.nodes.filter((n) => !all.includes(n.id));
  } else if (c.kind === "duplicate") {
    const all = descendants(p, targetIds),
      map = new Map(all.map((id) => [id, uid()]));
    const copies = p.nodes
      .filter((n) => all.includes(n.id))
      .map((n) => ({
        ...structuredClone(n),
        id: map.get(n.id)!,
        name: n.name + " 副本",
        parentId: map.get(n.parentId || "") ?? n.parentId,
        x: n.x + (targetIds.includes(n.id) ? c.offset : 0),
        y: n.y + (targetIds.includes(n.id) ? c.offset : 0),
        fragmentId: n.fragmentId ? uid() : null,
        splitId: null,
        locked: false,
        createdByOperationId: operationId,
      }));
    p.nodes.push(...copies);
    const copiedRegions = regionIds(p, all);
    const regionMap = new Map(copiedRegions.map((id) => [id, uid()]));
    const copiesOfRegions = p.regions
      .filter((r) => regionMap.has(r.id))
      .map((r) => {
        const owner = p.nodes.find((n) => n.id === r.ownerNodeId)!;
        const crop = [...r.crop] as typeof r.crop;
        if (!map.has(r.ownerNodeId)) {
          crop[0] = Math.max(
            0,
            Math.min(
              1 - crop[2],
              crop[0] + (c.offset / owner.width) * owner.crop[2],
            ),
          );
          crop[1] = Math.max(
            0,
            Math.min(
              1 - crop[3],
              crop[1] + (c.offset / owner.height) * owner.crop[3],
            ),
          );
        }
        return {
          ...structuredClone(r),
          id: regionMap.get(r.id)!,
          originId: null,
          name: r.name + " 副本",
          crop,
          ownerNodeId: map.get(r.ownerNodeId) ?? r.ownerNodeId,
          parentRegionId: r.parentRegionId
            ? (regionMap.get(r.parentRegionId) ?? r.parentRegionId)
            : null,
          locked: false,
        };
      });
    p.regions.push(...copiesOfRegions);
    selection = targetIds.map((id) => map.get(id) ?? regionMap.get(id)!);
  } else if (c.kind === "group") {
    if (targets.length < 2) throw Error("至少选择两个对象");
    if (
      targets.some(
        (n) => n.parentId !== targets[0].parentId || !selectable(p, n),
      )
    )
      throw Error("请选择同一层级中未锁定的对象");
    const box = union(targets.map((n) => bounds(n))),
      group = makeNode({
        kind: "group",
        name: "新分组",
        parentId: targets[0].parentId,
        createdByOperationId: operationId,
        ...box,
      });
    for (const n of targets) {
      n.parentId = group.id;
      n.x -= box.x;
      n.y -= box.y;
    }
    p.nodes.push(group);
    selection = [group.id];
  } else if (c.kind === "ungroup") {
    for (const n of targets.filter((n) => n.kind === "group")) {
      if (!selectable(p, n)) throw Error("请先解锁分组");
      for (const child of p.nodes.filter((v) => v.parentId === n.id)) {
        Object.assign(
          child,
          decompose(multiply(localMatrix(n), localMatrix(child))),
          {
            parentId: n.parentId,
            opacity: child.opacity * n.opacity,
            visible: child.visible && n.visible,
          },
        );
        selection.push(child.id);
      }
      p.nodes = p.nodes.filter((v) => v.id !== n.id);
    }
  } else if (c.kind === "reorder") {
    if (c.direction === "top" || c.direction === "bottom") {
      const chosen = p.nodes.filter((n) => targetIds.includes(n.id)),
        other = p.nodes.filter((n) => !targetIds.includes(n.id));
      p.nodes =
        c.direction === "top" ? [...other, ...chosen] : [...chosen, ...other];
    } else {
      const ordered = c.direction === "up" ? [...targets].reverse() : targets;
      for (const n of ordered) {
        const siblings = p.nodes.filter((v) => v.parentId === n.parentId),
          i = siblings.indexOf(n),
          adj = siblings[i + (c.direction === "up" ? 1 : -1)];
        if (adj && !targetIds.includes(adj.id)) {
          const a = p.nodes.indexOf(n),
            b = p.nodes.indexOf(adj);
          [p.nodes[a], p.nodes[b]] = [p.nodes[b], p.nodes[a]];
        }
      }
    }
    selection = targetIds;
  } else if (c.kind === "place") {
    const target = p.nodes.find((n) => n.id === c.targetId);
    if (
      !target ||
      targets.some((n) => n.parentId !== target.parentId) ||
      targetIds.includes(target.id)
    )
      throw Error("仅支持同层级图层排序");
    const chosen = p.nodes.filter((n) => targetIds.includes(n.id));
    p.nodes = p.nodes.filter((n) => !targetIds.includes(n.id));
    p.nodes.splice(
      p.nodes.findIndex((n) => n.id === target.id) + (c.above ? 1 : 0),
      0,
      ...chosen,
    );
    selection = targetIds;
  } else if (c.kind === "align") {
    if (
      targets.some(
        (n) => !selectable(p, n) || n.parentId !== targets[0].parentId,
      )
    )
      throw Error("请选择同级可编辑对象");
    const boxes = targets.map((n) => bounds(n)),
      box =
        targets.length > 1
          ? union(boxes)
          : { x: 0, y: 0, width: p.canvas.width, height: p.canvas.height };
    if (c.mode.startsWith("distribute")) {
      if (targets.length < 3) throw Error("等距分布至少需要三个对象");
      const axis = c.mode === "distribute-x" ? "x" : "y",
        dim = axis === "x" ? "width" : "height",
        ordered = targets
          .map((n, i) => ({ n, b: boxes[i] }))
          .sort((a, b) => a.b[axis] - b.b[axis]);
      const span =
          ordered.at(-1)!.b[axis] + ordered.at(-1)!.b[dim] - ordered[0].b[axis],
        gap =
          (span - ordered.reduce((s, v) => s + v.b[dim], 0)) /
          (ordered.length - 1);
      let at = ordered[0].b[axis];
      for (const { n, b } of ordered) {
        n[axis] += at - b[axis];
        at += b[dim] + gap;
      }
    } else
      targets.forEach((n, i) => {
        const b = boxes[i];
        if (c.mode === "left") n.x += box.x - b.x;
        if (c.mode === "center")
          n.x += box.x + box.width / 2 - b.x - b.width / 2;
        if (c.mode === "right") n.x += box.x + box.width - b.x - b.width;
        if (c.mode === "top") n.y += box.y - b.y;
        if (c.mode === "middle")
          n.y += box.y + box.height / 2 - b.y - b.height / 2;
        if (c.mode === "bottom") n.y += box.y + box.height - b.y - b.height;
      });
    selection = targetIds;
  } else if (c.kind === "entity") {
    const old = p.entities.find((v) => v.id === c.entity.id);
    if (old) Object.assign(old, c.entity);
    else p.entities.push(c.entity);
    const all = descendants(p, targetIds);
    for (const n of p.nodes)
      if (all.includes(n.id) && n.kind !== "group") n.entityId = c.entity.id;
    for (const r of regionTargets) r.entityId = c.entity.id;
    selection = targetIds;
  } else if (c.kind === "canvas")
    p.canvas = { width: c.width, height: c.height, background: c.background };
  else if (c.kind === "generation")
    p.generation = { ...p.generation, ...c.patch };
  else if (c.kind === "prompt") p.prompt = c.text;
  else if(c.kind==="materials") p.materials=c.materials;
  else if (c.kind === "prompt-graph") p.promptGraph = c.graph;
  else if (c.kind === "rename") p.name = c.name;
  else if (c.kind === "split")
    selection = split(p, c.id, c.cutsX, c.cutsY, c.gap, operationId);
  else if (c.kind === "reassemble") selection = reassemble(p, c.splitId);
  refreshGroupBounds(p);
  p.audit.push({
    id: operationId,
    at: new Date().toISOString(),
    kind: c.kind,
    actor,
    targets:
      c.kind === "asset-metadata"
        ? [c.id]
        : c.kind === "asset-remove" || c.kind === "asset-library"
          ? c.ids.slice(0, 200)
          : selection.length
            ? selection
            : targetIds,
  });
  p.audit = p.audit.slice(-300);
  return { project: projectSchema.parse(p), selection };
}
