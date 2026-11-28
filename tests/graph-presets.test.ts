import { afterEach, expect, test, vi } from "vitest";
import { aiConfigSchema } from "../shared/ai";
import {
  applyGraphInstructionPreset,
  applyGraphNodePreset,
  captureGraphNodePreset,
  deleteGraphPreset,
  graphInstructionPresetsSchema,
  graphNodePresetsSchema,
  matchesGraphSearch,
  saveGraphPreset,
  type GraphInstructionPreset,
} from "../shared/graph-presets";
import { emptyProject } from "../shared/model";
import { createGraphNode } from "../shared/prompt-graph";
import { applyPresetToGraphNode } from "../src/core/graph-node-presets";
import {
  commitGraphInstruction,
  runPromptGraph,
} from "../src/core/prompt-graph";
import { useStore } from "../src/core/store";
import { useAi } from "../src/core/ai";

const preset: GraphInstructionPreset = {
  id: "light",
  name: "Lighting",
  mode: "replace",
  text: "Keep the sidelight.",
};
const write = (
  presets: GraphInstructionPreset[],
  item = preset,
  edit = false,
) => saveGraphPreset(graphInstructionPresetsSchema, presets, item, edit);

afterEach(() => {
  vi.unstubAllGlobals();
  useStore.getState().load(emptyProject(), null);
  useAi.setState({ config: null, dirty: false });
});

test("额外修改预设可创建、改名、改模式和正文、删除，名称去除首尾空格", () => {
  const saved = write([], { ...preset, name: "  Lighting  " });
  expect(saved).toEqual([preset]);
  const updated = {
    ...preset,
    name: "Lighting 2",
    mode: "append" as const,
    text: "Keep the rim light.",
  };
  expect(write(saved, updated, true)).toEqual([updated]);
  expect(saved).toEqual([preset]);
  expect(deleteGraphPreset([updated], preset.id)).toEqual([]);
  expect(() => write([], updated, true)).toThrow(/已删除/);
});

test("替换、按模式追加、强制追加和追加超限", () => {
  const old = "Keep the original frame.";
  expect(applyGraphInstructionPreset(old, preset)).toBe(preset.text);
  expect(applyGraphInstructionPreset(old, { ...preset, mode: "append" })).toBe(
    old + "\n" + preset.text,
  );
  expect(applyGraphInstructionPreset(old + "\n", preset, true)).toBe(
    old + "\n" + preset.text,
  );
  expect(applyGraphInstructionPreset("", preset, true)).toBe(preset.text);
  expect(() =>
    applyGraphInstructionPreset("a".repeat(10000), preset, true),
  ).toThrow(/追加后超过/);
});

test("预设校验空值、重名、长度和 100 条上限，已达上限仍可编辑", () => {
  expect(() => write([], { ...preset, name: "   " })).toThrow(/名称/);
  expect(() => write([], { ...preset, text: "\n " })).toThrow(/正文/);
  expect(() =>
    write([preset], { ...preset, name: " ｌＩＧＨＴＩＮＧ ", id: "second" }),
  ).toThrow(/同名/);
  expect(() => write([], { ...preset, name: "字".repeat(121) })).toThrow(/120/);
  expect(() => write([], { ...preset, text: "字".repeat(10001) })).toThrow(
    /10,000/,
  );
  expect(
    write([], { ...preset, name: "字".repeat(120), text: "字".repeat(10000) }),
  ).toHaveLength(1);
  const full = Array.from({ length: 100 }, (_, n) => ({
    ...preset,
    id: String(n),
    name: String(n),
  }));
  expect(graphInstructionPresetsSchema.parse(full)).toHaveLength(100);
  expect(() => write(full)).toThrow(/100 条/);
  expect(write(full, { ...preset, id: full[0].id }, true)).toHaveLength(100);
});

test("旧 AI 配置默认空预设列表，新字段持久化并验证默认应用方式", () => {
  expect(aiConfigSchema.parse({ model: "fixture" })).toMatchObject({
    model: "fixture",
    graphInstructionPresets: [],
    graphNodePresets: [],
  });
  const draft = { ...preset, mode: undefined };
  expect(
    aiConfigSchema.parse({ graphInstructionPresets: [draft] })
      .graphInstructionPresets,
  ).toEqual([preset]);
  expect(() =>
    aiConfigSchema.parse({ graphInstructionPresets: [preset, preset] }),
  ).toThrow();
  expect(emptyProject().schemaVersion).toBe(7);
});

test("没有预设配置也可提交自由文本并运行，删除预设不改写工作流", async () => {
  const source = {
    ...createGraphNode("reference", 0, 0),
    source: { kind: "text" as const, text: "A red coat." },
  };
  const node = createGraphNode("transform", 300, 0);
  const other = {
    ...createGraphNode("combine", 600, 0),
    instruction: "Other card.",
  };
  const project = emptyProject();
  project.promptGraph = {
    nodes: [source, node, other],
    edges: [{ from: source.id, to: node.id }],
  };
  useStore.getState().load(project, null);
  const run = vi.fn(async () => ({ text: "A red coat in warm light." }));
  vi.stubGlobal("window", { desktop: { promptGraphRun: run } });
  const typed = "  Use warm light.\nKeep the coat.";
  expect(commitGraphInstruction(node.id, typed)).toBe(true);
  await expect(runPromptGraph(node.id)).resolves.toMatch(/warm light/);
  const snapshot = useStore.getState().project;
  expect(run).toHaveBeenCalledWith(
    expect.objectContaining({
      promptGraph: expect.objectContaining({
        nodes: expect.arrayContaining([
          expect.objectContaining({ id: node.id, instruction: typed }),
        ]),
      }),
    }),
    node.id,
  );
  expect(deleteGraphPreset(write([]), preset.id)).toEqual([]);
  expect(useStore.getState().project).toBe(snapshot);
  expect(snapshot.promptGraph.nodes[2]).toEqual(other);
});

test("节点预设保存有效设置，正文可选，应用到当前卡片可撤销", () => {
  const project = emptyProject();
  project.workspace.graphPromptDefaults = {
    skill: "layout",
    model: "fixture",
    wd14: false,
  };
  const source = {
    ...createGraphNode("transform", 0, 0),
    role: "replacement" as const,
    instruction: "Keep the street.",
  };
  const target = {
    ...createGraphNode("combine", 300, 0),
    instruction: "Keep my own draft.",
  };
  project.promptGraph = {
    nodes: [source, target],
    edges: [{ from: source.id, to: target.id }],
  };
  const saved = captureGraphNodePreset(
    project,
    source,
    "node-preset",
    "Replacement",
    false,
  );
  expect(saved).toMatchObject({
    kind: "transform",
    role: "replacement",
    promptOptions: {
      skill: "layout",
      model: "fixture",
      wd14: false,
      layoutSize: { width: 1536, height: 1024 },
    },
  });
  expect(saved).not.toHaveProperty("instruction");
  expect(graphNodePresetsSchema.parse([saved])).toEqual([saved]);
  expect(
    applyGraphNodePreset(target, { ...saved, instruction: "" }).instruction,
  ).toBe("");
  useStore.getState().load(project, null);
  expect(applyPresetToGraphNode(target.id, saved)).toBe(true);
  expect(useStore.getState().project.promptGraph).toMatchObject({
    nodes: [
      source,
      {
        id: target.id,
        label: target.label,
        kind: "transform",
        role: "replacement",
        instruction: target.instruction,
      },
    ],
    edges: project.promptGraph.edges,
  });
  useStore.getState().undo();
  expect(useStore.getState().project.promptGraph).toEqual(project.promptGraph);
  expect(matchesGraphSearch("REPLACE skill", ["Replacement", "My Skill"])).toBe(
    true,
  );
  expect(matchesGraphSearch("new light", ["Replacement", "My Skill"])).toBe(
    false,
  );
});

test("并发保存按最新列表排队，失败后可重试，保留未保存的连接草稿", async () => {
  let saved = aiConfigSchema.parse({ model: "saved-model" });
  const load = vi.fn(async () => saved);
  const put = vi.fn(async (next: typeof saved) => {
    saved = next;
    return saved;
  });
  vi.stubGlobal("window", { desktop: { aiConfig: load, aiSaveConfig: put } });
  const ai = useAi.getState();
  await Promise.all([ai.loadConfig(), ai.loadConfig()]);
  expect(load).toHaveBeenCalledTimes(1);
  ai.patch({ model: "unsaved-model" });
  put.mockRejectedValueOnce(Error("设备目前不可写"));
  const failed = ai.savePresetConfig("graphInstructionPresets", (current) =>
    write(current),
  );
  const retry = ai.savePresetConfig("graphInstructionPresets", (current) =>
    write(current),
  );
  const another = ai.savePresetConfig("graphInstructionPresets", (current) =>
    write(current, { ...preset, id: "another", name: "Another" }),
  );
  await expect(failed).rejects.toThrow("设备目前不可写");
  await Promise.all([retry, another]);
  expect(saved.model).toBe("saved-model");
  expect(saved.graphInstructionPresets.map(({ id }) => id)).toEqual([
    "light",
    "another",
  ]);
  expect(useAi.getState()).toMatchObject({
    config: { model: "unsaved-model" },
    dirty: true,
  });
  await ai.flushConfig();
  expect(saved.model).toBe("unsaved-model");
  expect(useAi.getState().dirty).toBe(false);
  saved = { ...saved, model: "externally-saved-model" };
  const writes = put.mock.calls.length;
  await ai.flushConfig();
  expect(put).toHaveBeenCalledTimes(writes);
  expect(saved.model).toBe("externally-saved-model");
});
