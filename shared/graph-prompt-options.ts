import { z } from "zod";

export const GRAPH_SKILLS = [
  { id: "caption", name: "自然语言", help: "输出可以直接生图的英文画面描述。" },
  {
    id: "tags",
    name: "Danbooru 标签",
    help: "输出逗号分隔的英文标签，保留已确认的角色标签。",
  },
  {
    id: "layout",
    name: "MOSS Layout",
    help: "识别画面区域与位置，按所选尺寸编译为可复制的 MOSS Layout。",
  },
] as const;

const graphSkillFormat = z.enum(["caption", "tags", "layout"]);
export const graphSkillPresetSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(100),
  format: graphSkillFormat,
  rules: z.string().trim().min(1).max(6000),
});
export type GraphSkillPreset = z.infer<typeof graphSkillPresetSchema>;
const graphSkillFileSchema = z.object({
  source: z.literal("file"),
  id: z.string().min(1).max(300),
  name: z.string().min(1).max(100),
  format: graphSkillFormat,
});
export type GraphSkillFile = z.infer<typeof graphSkillFileSchema>;
export type GraphSkillCatalogEntry = GraphSkillFile & {
  origin: "DSH" | "Codex" | "本地目录";
  description: string;
};
export const graphLayoutSizeSchema = z.object({
  width: z.number().int().min(64).max(16384).multipleOf(16),
  height: z.number().int().min(64).max(16384).multipleOf(16),
});
export const graphPromptOptionsSchema = z.object({
  model: z.string().trim().min(1).max(500).optional(),
  skill: z
    .union([graphSkillFormat, graphSkillPresetSchema, graphSkillFileSchema])
    .optional(),
  // Legacy data only. Preserve old result signatures without enabling retries.
  correctBindings:z.boolean().optional(),
  wd14: z.boolean().optional(),
  // False selects a completely local tag composition; absent retains the legacy LLM pipeline.
  llm: z.boolean().optional(),
  layoutSize: graphLayoutSizeSchema.optional(),
});
export type GraphPromptOptions = z.infer<typeof graphPromptOptionsSchema>;
export const graphSkillFormatOf = (skill: GraphPromptOptions["skill"]) =>
  typeof skill === "object" ? skill.format : (skill ?? "caption");
