import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { loraItemSchema } from "../shared/loras";
import type { StageShelf } from "../shared/stage-reference";

const params = z.object({
  second: z.boolean(),
  upscale: z.boolean(),
  random: z.boolean(),
  skip: z.boolean().optional(),
  triggers: z.boolean(),
  nativeTriggers: z.boolean().optional(),
  lorasEnabled: z.boolean().optional(),
  group: z.string().max(100),
  loraStack: z.array(loraItemSchema).max(64),
  values: z
    .record(
      z.string().regex(/^\d+:\w+$/),
      z.union([z.string().max(32000), z.number(), z.boolean()]),
    )
    .transform((v) => {
      delete v["8:text"];
      delete v["49:filename_prefix"];
      return v;
    }),
});
const name = z.string().trim().min(1).max(42);
const schema = z.object({
  recent: params.optional(),
  preferred: name.optional(),
  presets: z.array(z.object({ name, params })).max(80),
});
const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("read") }),
  z.object({ type: z.literal("recent"), params }),
  z.object({ type: z.literal("save"), name, params }),
  z.object({ type: z.literal("delete"), name }),
  z.object({ type: z.literal("prefer"), name: name.optional() }),
]);
export async function stageShelf(
  root: string,
  raw: unknown,
): Promise<StageShelf> {
  const op = action.parse(raw),
    dir = path.join(root, "generation"),
    file = path.join(dir, "stage-presets.json");
  const text = await fs.readFile(file, "utf8").catch((e) => {
    if (e.code === "ENOENT") return '{"presets":[]}';
    throw e;
  });
  const shelf = schema.parse(JSON.parse(text));
  if (op.type === "read") return shelf;
  if (op.type === "recent") shelf.recent = op.params;
  if (op.type === "prefer") shelf.preferred = op.name;
  if (op.type === "save" || op.type === "delete") {
    shelf.presets = shelf.presets.filter((x) => x.name !== op.name);
    if (op.type === "save")
      shelf.presets.unshift({ name: op.name, params: op.params });
    else if (shelf.preferred === op.name) delete shelf.preferred;
  }
  const out = JSON.stringify(schema.parse(shelf));
  if (out.length > 3000000) throw Error("生图预设容量已满，请先删除旧预设");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file + ".tmp", out);
  await fs.rename(file + ".tmp", file);
  return shelf;
}
