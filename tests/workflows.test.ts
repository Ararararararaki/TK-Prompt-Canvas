import { it, expect } from "vitest";
import { emptyProject } from "../shared/model";
import {
  createGraphNode,
  graphConnectionProblem,
} from "../shared/prompt-graph";
import {
  prepareWorkflow,
  workflowFields,
  suggestBindings,
  type Workflow,
} from "../shared/workflows";
const graph = {
  "1": { class_type: "Loader", inputs: { model: "anima.safetensors" } },
  "2": { class_type: "Encode", inputs: { text: "old" } },
  "3": {
    class_type: "TK Batch LoRA Loader",
    inputs: { model: ["1", 0], lora_syntax: "old" },
  },
  "4": { class_type: "Sampler", inputs: { model: ["3", 0], seed: 1 } },
};
const info = {
  Loader: {
    input: { required: { model: [["anima.safetensors"]] } },
    output: ["MODEL"],
  },
  Encode: {
    input: { required: { text: ["STRING"] } },
    output: ["CONDITIONING"],
  },
  "TK Batch LoRA Loader": {
    input: { required: { model: ["MODEL"], lora_syntax: ["STRING"] } },
    output: ["MODEL"],
  },
  Sampler: {
    input: {
      required: { model: ["MODEL"], seed: ["INT", { min: 0, max: 999999 }] },
    },
    output: ["LATENT"],
  },
};
function workflow(): Workflow {
  const fields = workflowFields(graph, info);
  return {
    id: "w",
    name: "example",
    graph,
    fields,
    defaults: suggestBindings(fields),
    created: "",
  };
}
it("预览拒绝循环连接，不把无效图发送到宿主", () => {
  const p = emptyProject();
  p.prompt = "test";
  const w = workflow();
  w.graph = structuredClone(w.graph);
  w.graph["3"].inputs.model = ["4", 0];
  expect(
    prepareWorkflow(p, w, [], info).errors.some((e) => e.includes("环")),
  ).toBe(true);
});
it("只改明确绑定的输入，LoRA 完整路径进入原节点且原工作流保持不变", () => {
  const p = emptyProject();
  p.prompt = "new caption";
  p.generation.seed = 42;
  p.generation.loraStack = [
    {
      path: "anima/style.safetensors",
      weight: 0.6,
      clipWeight: 0.8,
      enabled: true,
    },
  ];
  const old = JSON.stringify(graph),
    r = prepareWorkflow(
      p,
      workflow(),
      [
        {
          id: "r",
          path: "anima/style.safetensors",
          name: "style",
          bytes: 1,
          categories: [],
          baseModel: "Anima",
          trainedWords: [],
          preview: false,
        },
      ],
      info,
    );
  expect(r.errors).toEqual([]);
  expect(r.graph["2"].inputs.text).toBe("new caption");
  expect(r.graph["3"].inputs.lora_syntax).toBe(
    "<lora:anima/style.safetensors:0.6:0.8>",
  );
  expect(r.graph["4"].inputs.seed).toBe(42);
  expect(JSON.stringify(graph)).toBe(old);
});

it("完整历史保留原始图和指定输出，只在连接文字时替换采样共用的正向编码入口", () => {
  const recorded: Workflow["graph"] = {
    a: {
      class_type: "PrimitiveStringMultiline",
      inputs: { value: "recorded" },
    },
    b: { class_type: "CLIPTextEncode", inputs: { text: ["a", 0] } },
    c: { class_type: "CLIPTextEncode", inputs: { text: "bad anatomy" } },
    d: {
      class_type: "TK Batch LoRA Loader",
      inputs: { lora_syntax: "<lora:style:0.30> <lora:disabled:0.00>" },
    },
    s: {
      class_type: "KSampler",
      inputs: {
        positive: ["b", 0],
        negative: ["c", 0],
        model: ["d", 0],
        seed: 100,
      },
    },
    t: {
      class_type: "UltimateSDUpscale",
      inputs: { positive: ["b", 0], image: ["s", 0], seed: 200 },
    },
    unused: { class_type: "NotInstalled", inputs: {} },
  };
  const w = {
    ...workflow(),
    graph: recorded,
    history: { promptId: "history", outputs: ["t"] },
  };
  const host = Object.fromEntries(
    Object.values(recorded)
      .filter((node) => node.class_type !== "NotInstalled")
      .map((node) => [node.class_type, { output: ["*"] }]),
  );
  const p = emptyProject();
  p.generation.seed = 42;
  p.generation.negativePrompt = "project override";
  p.generation.loraStack = [
    { path: "other", weight: 0.5, clipWeight: 1, enabled: true },
  ];
  const exact = prepareWorkflow(p, w, [], host);
  expect(exact.errors).toEqual([]);
  expect(exact.graph).toEqual(recorded);
  expect(exact.changes).toEqual([]);
  expect(exact.historyMode).toBe("original");
  expect(exact.loras.map((lora) => lora.path)).toEqual(["style"]);
  const output = {
    ...createGraphNode("output", 10, 10),
    workflowId: w.id,
    manual: "A green garden",
  };
  p.promptGraph.nodes.push(output);
  p.generation.graphOutputId = output.id;
  const changed = prepareWorkflow(p, w, [], host);
  expect(changed.errors).toEqual([]);
  expect(changed.historyMode).toBe("canvas-positive");
  expect(changed.changes).toEqual([
    { nodeId: "b", input: "text", before: ["a", 0], after: output.manual },
  ]);
  expect(changed.graph).toEqual({
    ...recorded,
    b: { ...recorded.b, inputs: { text: output.manual } },
  });
});
it("缺失节点、无效模型选项和底模不匹配阻止提交", () => {
  const p = emptyProject();
  p.prompt = "x";
  p.generation.loraStack = [
    { path: "moss/style.safetensors", weight: 1, clipWeight: 1, enabled: true },
  ];
  const r = prepareWorkflow(
    p,
    workflow(),
    [
      {
        id: "r",
        path: "moss/style.safetensors",
        name: "style",
        bytes: 1,
        categories: [],
        baseModel: "moss_image",
        trainedWords: [],
        preview: false,
      },
    ],
    info,
  );
  expect(r.errors.some((v) => v.includes("底模不匹配"))).toBe(true);
  const w = workflow();
  w.graph = structuredClone(graph);
  w.graph["1"].inputs.model = "missing";
  expect(
    prepareWorkflow(p, w, [], info).errors.some((v) => v.includes("没有选项")),
  ).toBe(true);
});

it("选中的输出卡带自己的词和宽高，失效时阻止提交并保留原布局", () => {
  const p = emptyProject(),
    w = workflow(),
    output = {
      ...createGraphNode("output", 650, 100),
      width: 864,
      height: 1536,
      manual: "A blue coat beneath tall stone arches.",
    };
  p.prompt = "Old canvas prompt";
  p.promptGraph.nodes.push(output);
  p.generation.graphOutputId = output.id;
  p.generation.positiveMode = "moss";
  p.generation.parameters = { width: 512, height: 512 };
  w.graph = {
    ...w.graph,
    "5": { class_type: "EmptyLatent", inputs: { width: 512, height: 512 } },
  };
  w.defaults = {
    ...w.defaults,
    width: { nodeId: "5", input: "width" },
    height: { nodeId: "5", input: "height" },
  };
  const models = {
    ...info,
    EmptyLatent: {
      input: { required: { width: ["INT"], height: ["INT"] } },
      output: ["LATENT"],
    },
  };
  const preview = prepareWorkflow(p, w, [], models);
  expect(preview.errors).toEqual([]);
  expect(preview.graph["2"].inputs.text).toBe(output.manual);
  expect(preview.graph["5"].inputs).toEqual({ width: 864, height: 1536 });
  expect(p.canvas).toEqual(emptyProject().canvas);
  const source = {
    ...createGraphNode("reference", 50, 50),
    source: { kind: "image" as const, assetId: "source-image" },
  };
  const swap = {
    ...createGraphNode("transform", 350, 50),
    role: "replacement" as const,
    manual: "New identity in an unchanged composition.",
    anchorId: source.id,
  };
  const direct = {
    ...p,
    assets: [
      {
        id: source.source.assetId,
        name: "Reference",
        path: "C:/image.png",
        width: 900,
        height: 1600,
        hash: "a".repeat(64),
        bytes: 1,
        modified: 0,
        managed: false,
      },
    ],
    generation: { ...p.generation, graphOutputId: swap.id },
    promptGraph: {
      nodes: [source, swap],
      edges: [{ from: source.id, to: swap.id }],
    },
  };
  const directPreview = prepareWorkflow(direct, w, [], models);
  expect(directPreview.errors).toEqual([]);
  expect(directPreview.graph["2"].inputs.text).toBe(swap.manual);
  expect(directPreview.graph["5"].inputs).toEqual({ width: 864, height: 1536 });
  expect(
    graphConnectionProblem(
      { ...direct.promptGraph, nodes: [...direct.promptGraph.nodes, output] },
      source.id,
      output.id,
    ),
  ).toContain("图片要先接到处理或组合卡");
  const incomplete = {
    ...p,
    promptGraph: {
      ...p.promptGraph,
      nodes: [{ ...output, manual: undefined }],
    },
  };
  const blocked = prepareWorkflow(incomplete, w, [], models);
  expect(blocked.errors).toContain(
    "所选输出卡还没有最新提示词，请在画布运行该卡片",
  );
  expect(blocked.graph["2"].inputs.text).toBe("");
  expect(
    prepareWorkflow(
      { ...p, promptGraph: { nodes: [], edges: [] } },
      w,
      [],
      models,
    ).errors,
  ).toContain("所选输出卡已删除，请重新选择正向内容");
});
