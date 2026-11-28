import { create } from "zustand";
import type {
  AiConfig,
  AiConnectionTest,
  AiJob,
  AiPresetCollection,
  AiStartOptions,
} from "../../shared/ai";
import { useStore } from "./store";
import {
  connectionCatalogKey,
  connectionSnapshot,
} from "../../shared/ai-connection";
import { pendingResults, resultCommands } from "../../shared/ai-results";
import { snapshot } from "../agent/bridge";

let saving = Promise.resolve();
let loading: Promise<void> | null = null;
let polling: Promise<void> | null = null;
function queueSave(write: () => Promise<void>) {
  return (saving = saving.catch(() => {}).then(write));
}

export function presetSaveError(cause: unknown) {
  const message = (
    cause instanceof Error ? cause.message : String(cause)
  ).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
  return "保存预设失败：" + message;
}

type AiUi = {
  config: AiConfig | null;
  jobs: AiJob[];
  chosen: string;
  error: string;
  starting: boolean;
  dirty: boolean;
  modelCatalogs: Partial<Record<string, AiConnectionTest>>;
  rememberModelCatalog: (config: AiConfig, result: AiConnectionTest) => void;
  initialize: () => Promise<void>;
  loadConfig: () => Promise<void>;
  savePresetConfig: <K extends AiPresetCollection>(
    key: K,
    change: (presets: AiConfig[K]) => AiConfig[K],
  ) => Promise<void>;
  patch: (patch: Partial<AiConfig>) => void;
  save: (
    key?: string,
    connection?: ReturnType<typeof connectionSnapshot>,
  ) => Promise<void>;
  flushConfig: () => Promise<void>;
  poll: () => Promise<void>;
  choose: (id: string) => void;
  start: (
    kind: "wd14" | "vision" | "create",
    ids: string[],
    task?: string,
    options?: AiStartOptions,
  ) => Promise<AiJob>;
  cancel: (id: string) => Promise<void>;
};
/** Task cache; automatic result writes use the same scene commands as manual edits. */
export const useAi = create<AiUi>((set, get) => ({
  config: null,
  jobs: [],
  chosen: "",
  error: "",
  starting: false,
  dirty: false,
  modelCatalogs: {},
  rememberModelCatalog(config, result) {
    const key = connectionCatalogKey(config);
    const others = Object.entries(get().modelCatalogs)
      .filter(([id]) => id !== key)
      .slice(-7);
    set({ modelCatalogs: { ...Object.fromEntries(others), [key]: result } });
  },
  async initialize() {
    await get().loadConfig();
    await get().poll();
  },
  async loadConfig() {
    if (get().config) return;
    await (loading ??= window.desktop
      .aiConfig()
      .then((config) => {
        if (!get().config) set({ config });
      })
      .finally(() => {
        loading = null;
      }));
  },
  savePresetConfig(key, change) {
    return queueSave(async () => {
      const saved = await window.desktop.aiConfig();
      const value = change(saved[key]);
      const config = await window.desktop.aiSaveConfig(
        { ...saved, [key]: value },
        undefined,
        key,
      );
      set({ config: { ...(get().config ?? config), [key]: config[key] } });
    });
  },
  patch(patch) {
    const config = get().config;
    if (config) set({ config: { ...config, ...patch }, dirty: true });
  },
  async save(key, connection) {
    if (!get().config) throw Error("AI 设置尚未载入");
    await queueSave(async () => {
      const snapshot = get().config!;
      const config = await window.desktop.aiSaveConfig(
        { ...snapshot, ...connection },
        key,
      );
      if (key) {
        const next = { ...get().modelCatalogs };
        delete next[connectionCatalogKey(config)];
        set({ modelCatalogs: next });
      }
      if (get().config === snapshot) set({ config, dirty: false });
      else if (connection)
        set({ config: { ...get().config!, ...connectionSnapshot(config) } });
    });
  },
  async flushConfig() {
    await saving.catch(() => {});
    if (get().dirty) await get().save();
  },
  poll() {
    return (polling ??= window.desktop
      .aiJobs()
      .then((jobs) => {
        set({ jobs });
        const s = useStore.getState();
        if (!s.ready || s.loadFailed) return;
        const plan = pendingResults(s.project, jobs);
        let changed = false;
        for (const { job, items } of plan.entries) {
          const current = useStore.getState(),
            commands = resultCommands(current.project, job, items);
          if (commands.length && !current.batch(commands, "system")) return;
          changed ||= !!commands.length;
        }
        if (plan.consumed.length !== s.project.workspace.aiConsumed.length)
          useStore.getState().workspace({ aiConsumed: plan.consumed });
        if (changed) useStore.getState().select(s.selection);
      })
      .finally(() => {
        polling = null;
      }));
  },
  choose(chosen) {
    set({ chosen });
  },
  async start(kind, ids, task, options) {
    if (get().starting) throw Error("任务正在提交，请稍候");
    set({ starting: true, error: "" });
    try {
      await get().save();
      const c = get().config!;
      const context = kind === "create" ? await snapshot(1024) : null;
      const job = await window.desktop.aiStart(
        kind,
        useStore.getState().project,
        ids,
        task ?? c.instruction,
        c.extra,
        {
          ...options,
          ...(context
            ? { contextImage: `data:image/png;base64,${context.png}` }
            : {}),
          discoverRegions: options?.discoverRegions ?? false,
          replacements: options?.replacements ?? {},
          connection: connectionSnapshot(c),
        },
      );
      set({ chosen: job.id });
      await get().poll();
      return job;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
      throw e;
    } finally {
      set({ starting: false });
    }
  },
  async cancel(id) {
    await window.desktop.aiCancel(id);
    await get().poll();
  },
}));
