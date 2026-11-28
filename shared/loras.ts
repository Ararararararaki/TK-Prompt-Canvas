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
      .replace(/\.(safetensors|ckpt|pt|pth|sft)$/i, "")
      .toLowerCase();
    let matches = resources.filter(
      (r) =>
        r.path
          .replace(/\\/g, "/")
          .replace(/\.(safetensors|ckpt|pt|pth|sft)$/i, "")
          .toLowerCase() === key,
    );
    if (!matches.length && !key.includes("/"))
      matches = resources.filter((r) => r.name.toLowerCase() === key);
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
