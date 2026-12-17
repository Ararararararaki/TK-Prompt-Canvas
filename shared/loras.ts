import { z } from "zod";
export const loraItemSchema = z.object({
  path: z
    .string()
    .min(1)
    .max(1000)
    .refine(
      (s) => !/[<>:\r\n]/.test(s) && !s.split(/[\\/]/).includes(".."),
      "LoRA 必须是资源库中的相对文件名",
    ),
  enabled: z.boolean(),
  weight: z.number().finite().min(-20).max(20),
  clipWeight: z.number().finite().min(-20).max(20),
});
export type LoraItem = z.infer<typeof loraItemSchema>;
export const loraGroupSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  items: z.array(loraItemSchema).max(64),
  updated: z.string(),
  source: z.enum(["canvas", "toolkit"]),
});
export type LoraGroup = z.infer<typeof loraGroupSchema>;
export type LoraResource = {
  id: string;
  path: string;
  name: string;
  bytes: number;
  categories: string[];
  baseModel: string;
  trainedWords: string[];
  preview: boolean;
  previewKey?: string;
};
export type LoraLibrary = {
  resources: LoraResource[];
  groups: LoraGroup[];
  categories: string[];
  comfyVersion: string;
  url: string;
  warnings: string[];
};
export function stackSyntax(items: LoraItem[]) {
  return z
    .array(loraItemSchema)
    .max(64)
    .parse(items)
    .filter((v) => v.enabled && (v.weight !== 0 || v.clipWeight !== 0))
    .map((v) => `<lora:${v.path}:${v.weight}:${v.clipWeight}>`)
    .join("\n");
}
export function resolveGroup(
  items: { name: string; weight: number; clipWeight?: number }[],
  resources: LoraResource[],
) {
  const result: LoraItem[] = [],
    missing: string[] = [];
  for (const item of items) {
    const key = item.name
      .replace(/\\/g, "/")
      .replace(/\.(safetensors|ckpt|pt|pth|sft|bin)$/i, "")
      .toLowerCase();
    let matches = resources.filter(
      (r) =>
        r.path
          .replace(/\\/g, "/")
          .replace(/\.(safetensors|ckpt|pt|pth|sft|bin)$/i, "")
          .toLowerCase() === key,
    );
    if (!matches.length && !key.includes("/"))
      matches = resources.filter(
        (r) =>
          r.name.toLowerCase() === key ||
          r.name.split(/[\\/]/).pop()?.toLowerCase() === key,
      );
    if (matches.length !== 1) {
      missing.push(
        item.name +
          (matches.length > 1
            ? "（存在同名文件，请精确选择）"
            : "（文件缺失）"),
      );
      continue;
    }
    const parsed = loraItemSchema.safeParse({
      path: matches[0].path,
      enabled: true,
      weight: item.weight,
      clipWeight: item.clipWeight ?? item.weight,
    });
    if (parsed.success) result.push(parsed.data);
    else missing.push(item.name + "（权重无效）");
  }
  return { items: result, missing };
}

/** Toolkit syntax accepts either a shared weight or independent model and CLIP values. */
export function readLoraTags(text: string, resources: LoraResource[]) {
  const problems: string[] = [],
    items: LoraItem[] = [];
  const tags = text.match(/<lora:[^<>]*>/gi) ?? [];
  const count = text.match(/<lora:/gi)?.length ?? 0;
  if (!count) problems.push("未找到 <lora:名称:权重>");
  if (count > tags.length) problems.push("有未闭合的 LoRA 标签");
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const seen = new Set<string>();
  for (const tag of tags) {
    const [name, w, clip = w, ...extra] = tag
      .slice(6, -1)
      .split(":")
      .map((v) => v.trim());
    if (!name || extra.length || !numeric.test(w) || !numeric.test(clip)) {
      problems.push("格式错误 " + tag);
      continue;
    }
    const { items: found, missing } = resolveGroup(
      [{ name, weight: Number(w), clipWeight: Number(clip) }],
      resources,
    );
    if (missing.length) {
      problems.push(...missing);
      continue;
    }
    const item = found[0];
    item.enabled = item.weight !== 0 || item.clipWeight !== 0;
    if (seen.has(item.path)) {
      problems.push(name + "（重复，保留首项）");
      continue;
    }
    seen.add(item.path);
    items.push(item);
  }
  return { items, problems };
}
export function copyLoraTags(items: LoraItem[]) {
  const fmt = (v: number) =>
    Number(v.toFixed(2)) === v ? v.toFixed(2) : String(v);
  return items
    .map((v) => {
      const model = v.enabled ? v.weight : 0,
        clip = v.enabled ? v.clipWeight : 0;
      const name = v.path
        .replaceAll("\\", "/")
        .replace(/\.(safetensors|ckpt|pt|pth|sft|bin)$/i, "");
      return (
        "<lora:" +
        name +
        ":" +
        fmt(model) +
        (model === clip ? "" : ":" + fmt(clip)) +
        ">"
      );
    })
    .join(" ");
}
export function toggleLora(v: LoraItem, enabled: boolean): LoraItem {
  return enabled && !v.weight && !v.clipWeight
    ? { ...v, enabled, weight: 1, clipWeight: 1 }
    : { ...v, enabled };
}
