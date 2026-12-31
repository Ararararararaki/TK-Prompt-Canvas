import { z } from "zod";
import type { Project } from "./model";
import { aligned, areaCommand } from "./scene/fusion";
import { executeBatch, type Command } from "./scene/commands";
import { compileScene } from "./moss/adapter";
const number = z.number().finite();
export const layoutDraftSchema = z.object({
  width: number.optional(),
  height: number.optional(),
  summary: z.string().max(20000).default(""),
  canvas: z.enum(["single", "multi_panel", "collage"]).default("single"),
  items: z
    .array(
      z.object({
        label: z.enum(["character", "object", "text"]),
        name: z.string().max(500).optional(),
        caption: z.string().trim().min(1).max(20000),
        text: z.string().max(4000).optional(),
        bbox: z.tuple([number, number, number, number]),
      }),
    )
    .max(200),
});
export function normalizeLayoutDraft(raw: unknown, fw: number, fh: number) {
  const d = layoutDraftSchema.parse(raw),
    width = aligned(d.width || fw),
    height = aligned(d.height || fh);
  const items = d.items
    .map((i) => ({
      ...i,
      text: i.text ?? "",
      bbox: i.bbox.map((v, k) =>
        Math.max(0, Math.min(k % 2 ? height : width, v)),
      ) as typeof i.bbox,
    }))
    .filter(({ bbox: [x, y, r, b] }) => r - x >= 8 && b - y >= 8);
  return { ...d, width, height, items };
}
export type LayoutDraft = ReturnType<typeof normalizeLayoutDraft>;
export type LayoutResponse = { draft: LayoutDraft; problems: string[] };
export function layoutDraftToCommands(
  p: Project,
  draft: LayoutDraft,
  { targetNodeId }: { targetNodeId?: string } = {},
) {
  const owner = p.nodes.find((n) => n.id === targetNodeId);
  if (targetNodeId && !owner) throw Error("目标图片已移除");
  if (!draft.items.length) throw Error("没有有效区域，请重新生成");
  const { width, height } = draft,
    sx = owner ? owner.width / width : 1,
    sy = owner ? owner.height / height : 1;
  const commands: Command[] = owner
    ? []
    : [
        { kind: "canvas", ...p.canvas, width, height },
        { kind: "composition", mode: draft.canvas },
      ];
  if (!owner && draft.summary)
    commands.push({ kind: "prompt", text: draft.summary });
  commands.push(
    areaCommand(
      draft.items.map(({ label, name, caption, text, bbox: [x, y, r, b] }) => ({
        name: name?.trim() || caption.slice(0, 60),
        layoutLabel: label,
        description: caption,
        text,
        x: x * sx,
        y: y * sy,
        width: (r - x) * sx,
        height: (b - y) * sy,
      })),
      owner,
    ),
  );
  const problems = compileScene(executeBatch(p, commands).project, {
    clip: true,
  }).issues.map((i) => i.message);
  return { draft, commands, problems };
}
