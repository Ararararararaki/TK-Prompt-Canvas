import {wdFilterSchema} from "./wd-filter";
import { z } from "zod";
import {
  graphPromptOptionsSchema,
  graphSkillFormatOf,
} from "./graph-prompt-options";
import {
  characterReferenceSchema,
  type CharacterReference,
  type Project,
} from "./model";
import {
  graphOutputSize,
  graphRoles,
  type PromptGraphNode,
} from "./prompt-graph";

export const GRAPH_PRESET_LIMIT = 100;
export const GRAPH_PRESET_NAME_LIMIT = 120;
export const GRAPH_INSTRUCTION_LIMIT = 10000;
export const GRAPH_CHARACTER_GROUP_MEMBER_LIMIT = 12;
export const PINNED_CHARACTER_LIMIT = 40;

const presetFields = {
  id: z.string().min(1).max(100),
  name: z
    .string()
    .trim()
    .min(1, "请填写预设名称")
    .max(GRAPH_PRESET_NAME_LIMIT, "预设名称最多 120 字"),
};
const instruction = z
  .string()
  .max(GRAPH_INSTRUCTION_LIMIT, "正文最多 10,000 字");
const instructionPreset = z.object({
  ...presetFields,
  mode: z.enum(["replace", "append"]).default("replace"),
  text: instruction.refine((text) => !!text.trim(), "请填写预设正文"),
});
const nodePresetFields = {
  ...presetFields,
  promptOptions: graphPromptOptionsSchema,
  blankDefault:z.boolean().optional(),
  wdFilter:wdFilterSchema.optional(),
  imageTagSource:z.enum(["wd14","imported"]).optional(),
  instruction: instruction.optional(),
  instructionEnabled:z.boolean().optional(),
};
const nodePreset = z.discriminatedUnion("kind", [
  z.object({
    ...nodePresetFields,
    kind: z.literal("transform"),
    role: z.enum(graphRoles),
  }),
  z.object({ ...nodePresetFields, kind: z.literal("combine") }),
]);

type Preset = { id: string; name: string };
const searchKey = (text: string) => text.normalize("NFKC").toLowerCase().trim();
export function matchesGraphSearch(query: string, fields: string[]) {
  const text = searchKey(fields.join("\n"));
  return searchKey(query)
    .split(/\s+/)
    .every((term) => text.includes(term));
}

function presetList<T extends Preset>(schema: z.ZodType<T>) {
  return z
    .array(schema)
    .max(GRAPH_PRESET_LIMIT, "每类最多保存 100 条预设")
    .refine(
      (items) => new Set(items.map(({ id }) => id)).size === items.length,
      "预设 ID 重复",
    )
    .refine(
      (items) =>
        new Set(items.map(({ name }) => searchKey(name))).size === items.length,
      "已有同名预设，请换一个名称",
    );
}

export const graphInstructionPresetsSchema = presetList(instructionPreset);
export const graphNodePresetsSchema = presetList(nodePreset);
const characterGroupMember = z.object({
  character: characterReferenceSchema,
  replaceTarget: z.string().max(200).optional(),
});
const characterGroup = z.object({
  ...presetFields,
  members: z
    .array(characterGroupMember)
    .min(1, "人物组合至少包含 1 位角色")
    .max(GRAPH_CHARACTER_GROUP_MEMBER_LIMIT, "单组最多保存 12 位角色"),
});
export const graphCharacterGroupsSchema = presetList(characterGroup);
export const pinnedCharactersSchema = z
  .array(characterReferenceSchema)
  .max(PINNED_CHARACTER_LIMIT, "最多收藏 40 位常用角色")
  .refine(
    (items) => new Set(items.map(({ id }) => id)).size === items.length,
    "收藏角色重复",
  );
export type GraphInstructionPreset = z.infer<typeof instructionPreset>;
export type GraphNodePreset = z.infer<typeof nodePreset>;
export type GraphCharacterGroup = z.infer<typeof characterGroup>;
export type GraphCharacterGroupMember = z.infer<typeof characterGroupMember>;
export type GraphPresetNode = Extract<
  PromptGraphNode,
  { kind: "transform" | "combine" }
>;

export function togglePinnedCharacter(
  list: CharacterReference[],
  character: CharacterReference,
) {
  if (list.some((item) => item.id === character.id))
    return list.filter((item) => item.id !== character.id);
  const next = [character, ...list].slice(0, PINNED_CHARACTER_LIMIT);
  const parsed = pinnedCharactersSchema.safeParse(next);
  if (!parsed.success) throw Error(parsed.error.issues[0].message);
  return parsed.data;
}

export function saveGraphPreset<T extends Preset>(
  schema: z.ZodType<T[]>,
  presets: T[],
  preset: T,
  editing = false,
) {
  const index = presets.findIndex(({ id }) => id === preset.id);
  if (editing && index < 0) throw Error("该预设已删除，请另存为新预设");
  const next = [...presets];
  if (editing) next[index] = preset;
  else next.push(preset);
  const parsed = schema.safeParse(next);
  if (!parsed.success) throw Error(parsed.error.issues[0].message);
  return parsed.data;
}

export function deleteGraphPreset<T extends Preset>(presets: T[], id: string) {
  return presets.filter((preset) => preset.id !== id);
}

export function applyGraphInstructionPreset(
  text: string,
  preset: GraphInstructionPreset,
  forceAppend = false,
) {
  const appended = (forceAppend || preset.mode === "append") && text.trim();
  const value = appended
    ? text + (text.endsWith("\n") ? "" : "\n") + preset.text
    : preset.text;
  if (value.length > GRAPH_INSTRUCTION_LIMIT)
    throw Error("追加后超过 10,000 字，请先删减正文");
  return value;
}

export function captureGraphNodePreset(
  project: Project,
  node: GraphPresetNode,
  id: string,
  name: string,
  includeInstruction: boolean,
): GraphNodePreset {
  const options = node.promptOptions ?? project.workspace.graphPromptDefaults;
  return {
    id,
    name,
    ...(node.kind === "transform"
      ? { kind: node.kind, role: node.role }
      : { kind: node.kind }),
    wdFilter:node.wdFilter,imageTagSource:node.imageTagSource,
    promptOptions: {
      ...options,
      skill: options?.skill ?? "caption",
      ...(node.kind === "transform" ? { wd14: options?.wd14 ?? true } : {}),
      layoutSize:
        options?.layoutSize ??
        (graphSkillFormatOf(options?.skill) === "layout"
          ? graphOutputSize(project, node, false)
          : undefined),
    },
    ...(includeInstruction ? { instruction: node.instruction, ...(node.instructionEnabled===false?{instructionEnabled:false}:{}) } : {}),
  };
}

export function applyGraphNodePreset(
  node: GraphPresetNode,
  preset: GraphNodePreset,
  defaults?:Project["workspace"]["graphPromptDefaults"],
): GraphPresetNode {
  const effective=node.promptOptions??defaults;
  const { kind, ...existing } = node;
  const settings = {
    ...existing,
    wdFilter:preset.wdFilter,imageTagSource:preset.imageTagSource,
    instruction: preset.instruction ?? node.instruction,
    instructionEnabled:node.instructionEnabled===false?false:preset.instructionEnabled??node.instructionEnabled,
    promptOptions: {...preset.promptOptions,
      ...(effective?.wd14===false?{wd14:false}:{}),
      ...(effective?.llm===false?{llm:false}:{}),
    },
  };
  if (preset.kind === "transform")
    return { ...settings, kind: "transform", role: preset.role };
  if (kind === "transform") {
    const { role, anchorId, identityId, ...combine } = { ...node, ...settings };
    return { ...combine, kind: "combine" };
  }
  return { ...settings, kind: "combine" };
}
