import { z } from "zod";
import {
  blendModes,
  cropSchema,
  uid,
  type Project,
  type SceneNode,
} from "../model";
import { nodeFromAsset } from "../scene/assets";
import type { Command } from "../scene/commands";
import { inverse, point, worldMatrix } from "../scene/geometry";

/**
 * Agent 高层操作（ops）。
 *
 * 设计约束：
 * 1. 这里只做「高层意图 → 规范命令」的编译，不直接改场景。编译结果仍然走
 *    `executeBatch` / `store.batch`，因此一次 ops 调用等于一个 undo。
 * 2. 坐标语义统一为**画布世界坐标**。节点若在组内，编译时用父级世界矩阵的逆矩阵
 *    把世界点映射回父级局部坐标（只映射位置；rotation/scale/skew 仍是节点本地量）。
 * 3. 所有 op 都是确定性的纯函数：同样的 project + ops 一定得到同样的 commands。
 *    这样 dryRun、审计、MCP 预览和真实执行可以共用一条路径。
 * 4. 不在这里做权限判断（是否允许 generation/rename、是否允许 add 引用外部资产），
 *    那是 guard 的职责，见 contract.ts。
 */

const num = z.number().finite();
const angle = z.number().finite();
const size = z.number().finite().positive().max(1e6);
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const ids = z.array(z.string().min(1)).min(1).max(2000);

const visual = z
  .object({
    rotation: angle,
    width: size,
    height: size,
    opacity: num.min(0).max(1),
    blend: z.enum(blendModes),
    skewX: angle,
    skewY: angle,
    visible: z.boolean(),
    locked: z.boolean(),
    participates: z.boolean(),
  })
  .partial();

const xy = z.object({ x: num, y: num });

import { commandsFromLayoutRecipe, recipeIds } from "../scene/layout-recipes";
import {
  commandsFromLayoutToPuzzle,
  commandsFromPuzzleGroupToLayout,
  areaCommand,
} from "../scene/fusion";
import { projectPuzzleWorkspace } from "./projection";
export const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("recipe"), recipeId: z.enum(recipeIds) }),
  z.object({
    op: z.literal("create-region"),
    name: z.string().optional(),
    label: z.enum(["character", "object", "text", "reference"]),
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive(),
    caption: z.string().optional(),
    text: z.string().optional(),
    ownerNodeId: z.string().optional(),
  }),
  z.object({
    op: z.literal("transfer"),
    direction: z.enum(["puzzle-to-layout", "layout-to-puzzle"]),
    boardId: z.string().optional(),
    groupId: z.string().optional(),
    ids: z.array(z.string()).optional(),
  }),
  // 放置素材到画布。x/y 为世界坐标；省略时按 24px 间距、每行 4 个自动排布。
  z.object({
    op: z.literal("place"),
    items: z
      .array(
        z
          .object({
            assetId: z.string().min(1),
            x: num.optional(),
            y: num.optional(),
            name: z.string().max(500).optional(),
            entityId: z.string().nullable().optional(),
            crop: cropSchema.optional(),
            description: z.string().max(20000).optional(),
            layoutLabel: z
              .enum(["object", "character", "text", "reference"])
              .optional(),
          })
          .merge(visual),
      )
      .min(1)
      .max(200),
    /** 自动排布时的起始点与步长。 */
    origin: xy.optional(),
    gap: num.min(0).max(500).default(24),
    columns: z.number().int().min(1).max(50).default(4),
  }),

  // 版面排布：把一组已存在节点按网格/单行/单列摆放，可指定单元格尺寸与对齐。
  z.object({
    op: z.literal("arrange"),
    ids,
    mode: z.enum(["grid", "row", "column"]).default("grid"),
    gap: num.min(0).max(1000).default(24),
    columns: z.number().int().min(1).max(50).optional(),
    origin: xy.optional(),
    align: z.enum(["start", "center", "end"]).default("center"),
    cellWidth: size.optional(),
    cellHeight: size.optional(),
  }),

  // 批量改几何/外观。width/height 是世界单位的目标尺寸（内部换算成 scale）。
  z.object({
    op: z.literal("transform"),
    items: z
      .array(
        z
          .object({ id: z.string().min(1) })
          .merge(visual)
          .merge(xy.partial()),
      )
      .min(1)
      .max(2000),
  }),

  // 归一化裁切（0–1，相对原图）。
  z.object({
    op: z.literal("crop"),
    items: z
      .array(z.object({ id: z.string().min(1), crop: cropSchema }))
      .min(1)
      .max(2000),
  }),

  // 名称/描述/布局标签/提示词锁定。
  z.object({
    op: z.literal("label"),
    items: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().max(500).optional(),
          description: z.string().max(20000).optional(),
          layoutLabel: z
            .enum(["object", "character", "text", "reference"])
            .optional(),
          promptLocked: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(2000),
  }),

  // 建立实体并把节点归入其中。实体描述同源不等于同人物，调用方负责语义。
  z.object({
    op: z.literal("entity"),
    name: z.string().min(1).max(200),
    description: z.string().max(10000).default(""),
    color: color.default("#7aa2f7"),
    ids,
  }),

  // 以下为规范命令的直通包装，保持 Agent 只需认识一套 op 名字。
  z.object({ op: z.literal("group"), ids }),
  z.object({ op: z.literal("ungroup"), ids }),
  z.object({
    op: z.literal("reorder"),
    ids,
    direction: z.enum(["up", "down", "top", "bottom"]),
  }),
  z.object({
    op: z.literal("align"),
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
  z.object({ op: z.literal("delete"), ids }),
  z.object({
    op: z.literal("duplicate"),
    ids,
    offset: num.min(-1e4).max(1e4).default(24),
  }),
  z.object({
    op: z.literal("split"),
    id: z.string().min(1),
    cutsX: z.array(num.gt(0).lt(1)).max(15).default([]),
    cutsY: z.array(num.gt(0).lt(1)).max(15).default([]),
    gap: num.min(0).max(100).default(0),
  }),
  z.object({ op: z.literal("reassemble"), splitId: z.string().min(1) }),
  z.object({
    op: z.literal("canvas"),
    width: z.number().int().min(64).max(16384).optional(),
    height: z.number().int().min(64).max(16384).optional(),
    background: color.optional(),
  }),
  z.object({ op: z.literal("prompt"), text: z.string().max(100000) }),
]);
/** 解析前的形态（字段可省略）。 */
export type OpInput = z.input<typeof opSchema>;
/** 解析后的形态：默认值已填好，compileOps 消费这个类型。 */
export type Op = z.output<typeof opSchema>;

export type CompileResult = { commands: Command[]; notes: string[] };

/** 世界点 → 指定父级的局部点。父级为空时即世界坐标。 */
function toLocal(
  p: Project,
  parentId: string | null,
  v: { x: number; y: number },
) {
  if (!parentId) return v;
  const parent = p.nodes.find((n) => n.id === parentId);
  if (!parent) throw Error(`父级 ${parentId} 不存在`);
  return point(inverse(worldMatrix(p, parent)), v);
}

/** 节点在世界坐标下的实际尺寸（含 scale 与祖先 scale）。 */
function worldSize(p: Project, n: SceneNode) {
  const m = worldMatrix(p, n),
    sx = Math.hypot(m[0], m[1]),
    sy = Math.hypot(m[2], m[3]);
  return { width: n.width * sx, height: n.height * sy };
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** 把 width/height 换算成节点本地 scale；只给一边时按原比例。 */
function scalePatch(n: SceneNode, width?: number, height?: number) {
  const patch: Partial<SceneNode> = {};
  if (width && height) {
    patch.scaleX = width / n.width;
    patch.scaleY = height / n.height;
  } else if (width) {
    const k = width / n.width;
    patch.scaleX = k;
    patch.scaleY = k;
  } else if (height) {
    const k = height / n.height;
    patch.scaleX = k;
    patch.scaleY = k;
  }
  return patch;
}

const visualOf = (v: {
  rotation?: number;
  opacity?: number;
  blend?: SceneNode["blend"];
  skewX?: number;
  skewY?: number;
  visible?: boolean;
  locked?: boolean;
  participates?: boolean;
}) => {
  const patch: Partial<SceneNode> = {};
  if (v.rotation !== undefined) patch.rotation = v.rotation;
  if (v.opacity !== undefined) patch.opacity = v.opacity;
  if (v.blend !== undefined) patch.blend = v.blend;
  if (v.skewX !== undefined) patch.skewX = v.skewX;
  if (v.skewY !== undefined) patch.skewY = v.skewY;
  if (v.visible !== undefined) patch.visible = v.visible;
  if (v.locked !== undefined) patch.locked = v.locked;
  if (v.participates !== undefined) patch.participates = v.participates;
  return patch;
};

/**
 * 高层 op → 规范命令。
 * 入参允许省略字段：内部先过 schema 补默认值，避免 `gap`/`align` 之类缺省变成 NaN。
 */
export function compileOps(project: Project, input: OpInput[]): CompileResult {
  const ops = opSchema.array().parse(input),
    commands: Command[] = [],
    notes: string[] = [];
  const assetOf = (id: string) => {
    const asset = project.assets.find((a) => a.id === id);
    if (!asset) throw Error(`资产 ${id} 不存在；只能使用场景里已有的素材`);
    return asset;
  };
  const nodeOf = (id: string) => {
    const node = project.nodes.find((n) => n.id === id);
    if (!node) throw Error(`对象 ${id} 不存在`);
    return node;
  };

  // 逐条编译。place 的自动排布在单条 op 内完成，不跨调用保持游标状态。
  for (const op of ops) {
    switch (op.op) {
      case "recipe":
        commands.push(...commandsFromLayoutRecipe(project, op.recipeId));
        break;
      case "create-region":
        commands.push(
          areaCommand(
            [
              {
                name: op.name || "创作区域",
                description: op.caption || op.name || "创作区域",
                text: op.text ?? "",
                layoutLabel: op.label,
                x: op.x,
                y: op.y,
                width: op.width,
                height: op.height,
              },
            ],
            op.ownerNodeId ? nodeOf(op.ownerNodeId) : undefined,
          ),
        );
        break;
      case "transfer": {
        if (op.direction === "layout-to-puzzle")
          commands.push(
            ...commandsFromLayoutToPuzzle(project, op.ids ?? []).commands,
          );
        else {
          const b = projectPuzzleWorkspace(project).boards.find(
            (b) =>
              (!op.boardId || b.imageNode.id === op.boardId) &&
              b.groups.some((g) => !op.groupId || g.id === op.groupId),
          );
          if (!b) throw Error("拼图方案不存在");
          commands.push(
            ...commandsFromPuzzleGroupToLayout(
              project,
              b.imageNode.id,
              op.groupId ?? b.groups[0].id,
            ).commands,
          );
        }
        break;
      }
      case "place": {
        // 自动排布用统一单元格（本批最大宽高），避免不同尺寸导致行列漂移。
        const auto = op.items.filter(
          (v) => v.x === undefined || v.y === undefined,
        );
        const built = op.items.map((item) => {
          const asset = assetOf(item.assetId);
          const base = nodeFromAsset(asset, 0, 0, 1e6), // 1e6：默认保持原始像素尺寸
            patch: Partial<SceneNode> = {
              ...scalePatch(base, item.width, item.height),
              ...visualOf(item),
            };
          if (item.name !== undefined) patch.name = item.name;
          if (item.entityId !== undefined) patch.entityId = item.entityId;
          if (item.crop !== undefined) patch.crop = [...item.crop];
          if (item.description !== undefined)
            patch.description = item.description;
          if (item.layoutLabel !== undefined)
            patch.layoutLabel = item.layoutLabel;
          const node = { ...base, ...patch } as SceneNode;
          const w = node.width * Math.abs(node.scaleX),
            h = node.height * Math.abs(node.scaleY);
          if (item.x !== undefined && item.y !== undefined) {
            node.x = item.x;
            node.y = item.y;
          }
          return { node, w, h, auto: auto.includes(item) };
        });
        const autoItems = built.filter((v) => v.auto),
          cellW = autoItems.length ? Math.max(...autoItems.map((v) => v.w)) : 0,
          cellH = autoItems.length ? Math.max(...autoItems.map((v) => v.h)) : 0,
          origin = op.origin ?? { x: 0, y: 0 };
        let column = 0,
          row = 0;
        for (const item of autoItems) {
          item.node.x = round(
            origin.x + column * (cellW + op.gap) + (cellW - item.w) / 2,
          );
          item.node.y = round(
            origin.y + row * (cellH + op.gap) + (cellH - item.h) / 2,
          );
          column += 1;
          if (column >= op.columns) {
            column = 0;
            row += 1;
          }
        }
        const nodes = built.map((v) => v.node);
        commands.push({ kind: "add", assets: [], nodes });
        if (autoItems.length) {
          const rows = row + (column > 0 ? 1 : 0),
            nextY = round(origin.y + rows * (cellH + op.gap));
          notes.push(
            `place 自动排布 ${autoItems.length} 项：${op.columns} 列，单元格 ${round(cellW)}×${round(cellH)}，间距 ${op.gap}；本批结束于 y≈${nextY}，下一批可传 origin.y=${nextY}`,
          );
        }
        break;
      }

      case "arrange": {
        const nodes = op.ids.map(nodeOf),
          parents = new Set(nodes.map((n) => n.parentId ?? ""));
        if (parents.size > 1)
          throw Error("arrange 要求这些对象同属一个父级；请先分组或分别排版");
        const parentId = nodes[0].parentId;
        const sizes = nodes.map((n) => worldSize(project, n));
        const cellW = op.cellWidth ?? Math.max(...sizes.map((s) => s.width)),
          cellH = op.cellHeight ?? Math.max(...sizes.map((s) => s.height)),
          columns =
            op.mode === "row"
              ? nodes.length
              : op.mode === "column"
                ? 1
                : (op.columns ??
                  Math.max(1, Math.ceil(Math.sqrt(nodes.length)))),
          origin = op.origin ?? { x: 0, y: 0 };
        const place = (i: number) => {
          const col = i % columns,
            row = Math.floor(i / columns),
            cell = {
              x: origin.x + col * (cellW + op.gap),
              y: origin.y + row * (cellH + op.gap),
            },
            s = sizes[i];
          const dx =
              op.align === "start"
                ? 0
                : op.align === "end"
                  ? cellW - s.width
                  : (cellW - s.width) / 2,
            dy =
              op.align === "start"
                ? 0
                : op.align === "end"
                  ? cellH - s.height
                  : (cellH - s.height) / 2;
          return { x: round(cell.x + dx), y: round(cell.y + dy) };
        };
        commands.push({
          kind: "update",
          updates: nodes.map((n, i) => ({
            id: n.id,
            patch: toLocal(project, parentId, place(i)),
          })),
        });
        notes.push(
          `arrange：${nodes.length} 项，${op.mode}，${columns} 列，单元格 ${round(cellW)}×${round(cellH)}，间距 ${op.gap}`,
        );
        break;
      }

      case "transform": {
        commands.push({
          kind: "update",
          updates: op.items.map((item) => {
            const n = nodeOf(item.id);
            return {
              id: n.id,
              patch: {
                ...(item.x !== undefined || item.y !== undefined
                  ? toLocal(project, n.parentId, {
                      x: item.x ?? n.x,
                      y: item.y ?? n.y,
                    })
                  : {}),
                ...scalePatch(n, item.width, item.height),
                ...visualOf(item),
              },
            };
          }),
        });
        break;
      }

      case "crop":
        commands.push({
          kind: "update",
          updates: op.items.map((item) => ({
            id: nodeOf(item.id).id,
            patch: { crop: [...item.crop] },
          })),
        });
        break;

      case "label":
        commands.push({
          kind: "update",
          updates: op.items.map((item) => {
            nodeOf(item.id);
            const patch: Partial<SceneNode> = {};
            if (item.name !== undefined) patch.name = item.name;
            if (item.description !== undefined)
              patch.description = item.description;
            if (item.layoutLabel !== undefined)
              patch.layoutLabel = item.layoutLabel;
            if (item.promptLocked !== undefined)
              patch.promptLocked = item.promptLocked;
            return { id: item.id, patch };
          }),
        });
        break;

      case "entity":
        commands.push({
          kind: "entity",
          entity: {
            id: uid(),
            name: op.name,
            description: op.description,
            color: op.color,
          },
          ids: op.ids,
        });
        break;

      case "group":
      case "ungroup":
      case "delete":
        commands.push({ kind: op.op, ids: op.ids });
        break;

      case "reorder":
        commands.push({
          kind: "reorder",
          ids: op.ids,
          direction: op.direction,
        });
        break;

      case "align":
        commands.push({ kind: "align", ids: op.ids, mode: op.mode });
        break;

      case "duplicate":
        commands.push({ kind: "duplicate", ids: op.ids, offset: op.offset });
        break;

      case "split":
        nodeOf(op.id);
        commands.push({
          kind: "split",
          id: op.id,
          cutsX: op.cutsX,
          cutsY: op.cutsY,
          gap: op.gap,
        });
        break;

      case "reassemble":
        commands.push({ kind: "reassemble", splitId: op.splitId });
        break;

      case "canvas": {
        const patch: Partial<Project["canvas"]> = {};
        if (op.width !== undefined) patch.width = op.width;
        if (op.height !== undefined) patch.height = op.height;
        if (op.background !== undefined) patch.background = op.background;
        if (!Object.keys(patch).length)
          throw Error("canvas 至少需要 width/height/background 之一");
        commands.push({ kind: "canvas", ...project.canvas, ...patch });
        break;
      }

      case "prompt":
        commands.push({ kind: "prompt", text: op.text });
        break;
    }
  }
  if (commands.length > 100)
    throw Error(
      `编译后得到 ${commands.length} 条命令，超过 100 条上限；请拆成多次调用`,
    );
  return { commands, notes };
}
