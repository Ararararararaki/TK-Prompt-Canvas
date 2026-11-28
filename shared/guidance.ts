import { z } from "zod";
import {
  SKILL_SOURCES,
  skillExcerpt,
  type SkillSourceId,
} from "./ai-skill-sources.generated";

/**
 * 指导词预设：把「观察什么、写多少、怎么处理不确定」沉淀成可复用的文本模板。
 *
 * 与 `ai-presets.ts` 的分工：主 Skill 决定**输出格式**（标签还是 caption、MOSS 区域怎么分），
 * 指导词预设只决定**内容侧重**。
 *
 * 规则来源：内置指导引用项目锁定的 OpenMOSS 官方原文段落（npm run sync:skills）。
 * 应用预设和辅助规则由本项目维护，不能因此被称为官方 Skill。
 * 预设只改内容侧重，不改协议、schema、锁定或格式门禁。
 */
export const MAX_GUIDANCE_PRESETS = 100;
export const MAX_GUIDANCE_NAME = 120;
export const MAX_GUIDANCE_TEXT = 10000;

export const guidancePresetSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(
      /^[a-z0-9][a-z0-9_-]*$/,
      "预设 id 只能是小写字母、数字、下划线和短横线",
    ),
  name: z.string().trim().min(1).max(MAX_GUIDANCE_NAME),
  mode: z.enum(["append", "replace"]).default("append"),
  instruction: z.string().max(MAX_GUIDANCE_TEXT).default(""),
  /** 规则来源 skill id；内置预设填写，自定义预设留空。 */
  skill: z.string().max(64).optional(),
  /** 一句话说明这条预设约束什么。 */
  note: z.string().max(200).optional(),
});
export type GuidancePreset = z.infer<typeof guidancePresetSchema>;

export const isBuiltinGuidance = (id: string) => id.startsWith("builtin-");

/** 超过上限时截断并提示完整规则在 skill 原文里。 */
const clip = (text: string) => {
  const body = text.trim();
  if (body.length <= MAX_GUIDANCE_TEXT - 40) return body;
  return (
    body.slice(0, MAX_GUIDANCE_TEXT - 40) +
    "…\n（篇幅所限已截断，完整规则见对应 skill 原文）"
  );
};

const fromSkill = (
  id: string,
  name: string,
  skill: SkillSourceId,
  headings: string[],
  note: string,
  mode: "append" | "replace" = "append",
): GuidancePreset => ({
  id: `builtin-${id}`,
  name,
  mode,
  skill,
  note,
  instruction: clip(skillExcerpt(skill, headings)),
});

export const BUILTIN_GUIDANCE_PRESETS: readonly GuidancePreset[] =
  Object.freeze([
    {
      id: "builtin-default",
      name: "默认描述",
      mode: "replace",
      instruction: "",
      note: "清空指导词，只用主 Skill 的规则。",
    },
    fromSkill(
      "moss-caption",
      "MOSS · 自然语言",
      "moss-image-prompt-enhancer",
      ["Choose the deliverable", "Develop the image", "Caption"],
      "官方 MOSS Image Prompt Enhancer 的 Caption 规范：连贯英文散文、可见文字逐字引用、不写坐标。",
    ),
    fromSkill(
      "moss-layout",
      "MOSS · Layout",
      "moss-image-prompt-enhancer",
      ["Layout"],
      "官方 Layout 规范：逐对象 label（object／character／text）＋英文 caption；bbox 由画布几何编译，模型不写坐标。",
    ),
  ]);

export const guidanceCatalog = (
  custom: readonly GuidancePreset[],
): GuidancePreset[] => [...BUILTIN_GUIDANCE_PRESETS, ...custom];

/** 预设来源：skill id → 标题与原文路径，供界面显示出处。 */
export const guidanceSource = (preset: GuidancePreset) => {
  if (!preset.skill) return null;
  const source = SKILL_SOURCES[preset.skill as SkillSourceId];
  return source
    ? { title: source.title, origin: source.origin, sha256: source.sha256 }
    : null;
};

/** 应用预设：replace 覆盖，append 追加在现有文本之后（空文本则不产生多余空行）。 */
export function applyGuidance(
  current: string,
  preset: Pick<GuidancePreset, "mode" | "instruction">,
): string {
  const text = preset.instruction.trim();
  if (preset.mode === "replace") return text;
  const base = current.trim();
  if (!text) return base;
  return base ? `${base}\n\n${text}` : text;
}

const checkName = (
  name: string,
  custom: readonly GuidancePreset[],
  id?: string,
) => {
  const value = name.trim();
  if (!value) throw new Error("预设名称不能为空");
  if (value.length > MAX_GUIDANCE_NAME)
    throw new Error(`预设名称不能超过 ${MAX_GUIDANCE_NAME} 字`);
  const clash = guidanceCatalog(custom).find(
    (p) => p.name === value && p.id !== id,
  );
  if (clash) throw new Error(`已有同名预设“${value}”，请换一个名称`);
  return value;
};

/** 新建或更新自定义预设；内置预设 id 不可写入（应另存为副本）。 */
export function saveGuidancePreset(
  custom: readonly GuidancePreset[],
  update: {
    id?: string;
    name: string;
    mode?: "append" | "replace";
    instruction: string;
  },
): GuidancePreset[] {
  const id =
    update.id ?? `g-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  if (isBuiltinGuidance(id))
    throw new Error("内置预设不能直接修改；请另存为自定义预设");
  const draft = guidancePresetSchema.parse({
    id,
    name: checkName(update.name, custom, id),
    mode: update.mode ?? "append",
    instruction: update.instruction ?? "",
  });
  if (draft.instruction.length > MAX_GUIDANCE_TEXT)
    throw new Error(`指导词不能超过 ${MAX_GUIDANCE_TEXT} 字`);
  const exists = custom.some((p) => p.id === id);
  if (!exists && custom.length >= MAX_GUIDANCE_PRESETS)
    throw new Error(`最多保存 ${MAX_GUIDANCE_PRESETS} 个自定义预设`);
  return exists
    ? custom.map((p) => (p.id === id ? draft : p))
    : [...custom, draft];
}

export function deleteGuidancePreset(
  custom: readonly GuidancePreset[],
  id: string,
): GuidancePreset[] {
  if (isBuiltinGuidance(id)) throw new Error("内置预设不能删除");
  return custom.filter((p) => p.id !== id);
}
