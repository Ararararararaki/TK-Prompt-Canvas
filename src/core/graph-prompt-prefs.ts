import { create } from "zustand";
import type { GraphPromptOptions } from "../../shared/graph-prompt-options";
import {emptyProject} from "../../shared/model";
import { useStore } from "./store";

/**
 * 扩写 Skill 等反推设置的「记忆」。
 *
 * 存在两个层次：
 *  - 项目级：`project.workspace.graphPromptDefaults`（已存在，随项目保存）。
 *  - 应用级：本模块的 localStorage 记忆，跨项目/跨重启，用来给「项目还没设过默认」或
 *    「用户刚换过 Skill」的情况兜底，避免每次新建方案组都退回内置 layout。
 */
export type GraphPromptSkill = NonNullable<GraphPromptOptions["skill"]>;

export type GraphPromptPreferences = {
  /** 用户最近一次选择的扩写 Skill。 */
  skill: GraphPromptSkill | null;
};

const storageKey = "tk-graph-prompt-prefs-v1";
const defaults: GraphPromptPreferences = { skill: null };

function isSkill(value: unknown): value is GraphPromptSkill {
  if (typeof value === "string") return value.trim().length > 0;
  if (!value || typeof value !== "object") return false;
  const skill = value as Record<string, unknown>;
  // 保存副本（rules）与文件型 Skill 都带 name；format 用于决定输出形态。
  return typeof skill.format === "string" && skill.format.length > 0;
}

export function readGraphPromptPreferences(): GraphPromptPreferences {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (!raw || typeof raw !== "object") return { ...defaults };
    return { skill: isSkill(raw.skill) ? raw.skill : defaults.skill };
  } catch {
    return { ...defaults };
  }
}

export function writeGraphPromptPreferences(prefs: GraphPromptPreferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(prefs));
  } catch {}
}

export const useGraphPromptPreferences = create<
  GraphPromptPreferences & {
    rememberSkill: (skill: GraphPromptSkill | undefined) => void;
    reset: () => void;
  }
>((set, get) => ({
  ...readGraphPromptPreferences(),
  rememberSkill(skill) {
    if (!isSkill(skill)) return;
    const current = get().skill;
    if (JSON.stringify(current) === JSON.stringify(skill)) return;
    const next = { skill };
    writeGraphPromptPreferences(next);
    set(next);
  },
  reset() {
    writeGraphPromptPreferences({ ...defaults });
    set({ ...defaults });
  },
}));

/** 记录用户刚刚选择的扩写 Skill（跨项目记忆）。 */
export function rememberGraphSkill(skill: GraphPromptSkill | undefined) {
  useGraphPromptPreferences.getState().rememberSkill(skill);
}

/**
 * 把一套设置写回项目默认 —— 这就是「设置记忆」：用户刚调好的东西，
 * 下一张主图/下一个方案组打开时还是它。
 */
export function promoteGraphPromptDefaults(options: GraphPromptOptions) {
  const store = useStore.getState();
  const previous = store.project.workspace.graphPromptDefaults;
  const skillChanged =
    JSON.stringify(previous?.skill ?? null) !==
    JSON.stringify(options.skill ?? null);
  store.workspace({ graphPromptDefaults: options });
  // 只有 Skill 真的变了才提示一次，避免调 Layout 尺寸时刷屏。
  if (skillChanged)
    store.notify(
      "已把这次设置记为项目默认：下一个方案组 / 下一张主图沿用同样的扩写 Skill",
    );
}

/**
 * 节点/方案组实际生效的自推设置：
 * 节点显式配置 → 项目默认 → 内置 caption。应用记忆在新建项目时写入默认值，避免显示和实际调用不一致。
 */
export function resolveGraphPromptOptions(
  promptOptions?: GraphPromptOptions,
): GraphPromptOptions {
  if (promptOptions) return promptOptions;
  const stored = useStore.getState().project.workspace.graphPromptDefaults;
  if (stored) return stored;
  return {};
}

export function newProjectWithSkill(){
  const project=emptyProject();
  const skill=useGraphPromptPreferences.getState().skill;
  if(skill)project.workspace.graphPromptDefaults={skill};
  return project;
}
