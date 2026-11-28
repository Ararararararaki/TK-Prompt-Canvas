import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, expect, test, vi } from "vitest";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { readProject, writeProject } from "../electron/persistence";
import { emptyProject, makeNode, type Project } from "../shared/model";
import {
  createGraphNode,
  graphCardDimensions,
  graphOutputAnchor,
  graphNodeStatus,
  graphNodeText,
  graphReplacementInputs,
  graphTask,
  type PromptGraph,
} from "../shared/prompt-graph";
import { execute } from "../shared/scene/commands";
import {
  connectGraphNodes,
  disconnectGraphNodes,
  runPromptGraph,
  setGraphReplacementIdentity,
  updatePromptGraph,
  usePromptGraphRun,
} from "../src/core/prompt-graph";
import { useStore } from "../src/core/store";

const reference = (text: string) => ({
  ...createGraphNode("reference", 0, 0),
  source: { kind: "text" as const, text },
});
const projectWith = (graph: PromptGraph) =>
  execute(emptyProject(), { kind: "prompt-graph", graph }).project;

test("项目默认变动会使继承的结果待更新，独立节点的选项不受影响", () => {
  const source = reference("Blue window and a red sofa.");
  const inherited = createGraphNode("transform", 300, 0);
  const independent = {
    ...createGraphNode("transform", 600, 0),
    promptOptions: { skill: "tags" as const, wd14: false },
  };
  const graph = {
    nodes: [source, inherited, independent],
    edges: [
      { from: source.id, to: inherited.id },
      { from: source.id, to: independent.id },
    ],
  };
  const project = projectWith(graph);
  const signature = (p: Project, id: string) => graphTask(p, id)?.signature;
  const next: Project = {
    ...project,
    workspace: {
      ...project.workspace,
      graphPromptDefaults: { skill: "layout", model: "vision-example" },
    },
  };
  expect(signature(next, inherited.id)).not.toEqual(
    signature(project, inherited.id),
  );
  expect(signature(next, independent.id)).toEqual(
    signature(project, independent.id),
  );
});

test("Muted nodes and their cached results are skipped while retained links and geometry are restored", async () => {
  const original = {
    ...createGraphNode("reference", 0, 0),
    source: { kind: "image" as const, assetId: "original" },
    disabled: true,
  };
  const source = reference("blue window");
  const disabled = {
    ...createGraphNode("transform", 330, 0),
    manual: "red lamp",
    disabled: true,
    cardWidth: 410,
    cardHeight: 310,
  };
  const done = { ...createGraphNode("output", 700, 0), workflowId: null };
  const edges = [
    { from: original.id, to: done.id },
    { from: source.id, to: done.id },
    { from: disabled.id, to: done.id },
  ];
  const project = projectWith({
    nodes: [original, source, disabled, done],
    edges,
  });
  const model = vi.fn();
  vi.stubGlobal("window", { desktop: { promptGraphRun: model } });
  useStore.getState().load(project, null);
  expect(await runPromptGraph(done.id)).toBe("blue window");
  expect(graphNodeText(useStore.getState().project, disabled.id)).toBe("");
  expect(graphOutputAnchor(useStore.getState().project, done.id)).toBeNull();
  expect(graphCardDimensions(disabled)).toEqual({ width: 410, height: 46 });
  expect(model).not.toHaveBeenCalled();
  updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === disabled.id ? { ...node, disabled: undefined } : node,
    ),
  }));
  const restored = useStore.getState().project;
  expect(restored.promptGraph.edges).toEqual(edges);
  expect(graphCardDimensions(restored.promptGraph.nodes[2])).toEqual({
    width: 410,
    height: 310,
  });
  expect(graphNodeStatus(restored, done.id)).toBe("stale");
  expect(await runPromptGraph(done.id)).toBe("blue window\n\nred lamp");
});

afterEach(() => {
  vi.unstubAllGlobals();
  usePromptGraphRun.setState({ statuses: {} });
});

test("Existing character wires resolve as the new identity and explicit choices reuse their wires", () => {
  const original = { ...reference(""), gallery: true as const };
  const person = {
    ...createGraphNode("transform", 100, 0),
    role: "character" as const,
    manual: "gray hair, green eyes",
  };
  const another = { ...person, id: "another", manual: "pink hair" };
  const text = reference("long blue hair");
  const swap = {
    ...createGraphNode("transform", 250, 0),
    role: "replacement" as const,
    anchorId: original.id,
  };
  const edge = (from: string) => ({ from, to: swap.id });
  const project = projectWith({
    nodes: [original, person, another, text, swap],
    edges: [
      edge(person.id),
      edge(original.id),
      { ...edge(text.id), purpose: "context" },
    ],
  });
  const current = () => useStore.getState().project.promptGraph;
  useStore.getState().load(project, null);
  expect(graphReplacementInputs(current(), swap)).toEqual({
    anchor: original,
    identities: [person],
    problem: null,
  });
  expect(connectGraphNodes(another.id, swap.id)).toBe(true);
  const bound = () => current().nodes.find((node) => node.id === swap.id)!;
  expect(graphReplacementInputs(current(), bound())?.identities).toEqual([
    person,
    another,
  ]);
  const edges = current().edges;
  expect(setGraphReplacementIdentity(swap.id, text)).toBe(true);
  expect(current().edges.map(({ purpose, ...link }) => link)).toEqual(
    edges.map(({ purpose, ...link }) => link),
  );
  expect(graphReplacementInputs(current(), bound())?.identities).toEqual([
    person,
    text,
    another,
  ]);
  updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === text.id ? { ...node, disabled: true } : node,
    ),
  }));
  expect(graphReplacementInputs(current(), bound())?.identities).toEqual([
    person,
    another,
  ]);
  expect(disconnectGraphNodes(text.id, swap.id)).toBe(true);
  expect(disconnectGraphNodes(another.id, swap.id)).toBe(true);
  expect(graphReplacementInputs(current(), bound())?.identities).toEqual([
    person,
  ]);
  const originalWords = reference("wide shot of two people on a bench");
  const textOnly = {
    nodes: [originalWords, person, another, swap],
    edges: [edge(originalWords.id), edge(person.id), edge(another.id)],
  };
  expect(graphReplacementInputs(textOnly, swap)).toMatchObject({
    anchor: originalWords,
    identities: [person, another],
    problem: null,
  });
});

test("Graph rejects cycles and bad edges, and preserves legacy scene plus outputs through a .tkcanvas save", async () => {
  const base = emptyProject();
  base.nodes.push(makeNode({ kind: "prompt", description: "Old scene" }));
  const source = reference("blue lamp"),
    a = {
      ...createGraphNode("transform", 50, 200),
      cardWidth: 520,
      cardHeight: 340,
      disabled: true,
    },
    b = createGraphNode("combine", 100, 100),
    done = {
      ...createGraphNode("output", 250, 105),
      manual: "A blue lamp beside a bay window.",
      width: 864,
      height: 1536,
    };
  const graph = {
    nodes: [source, a, b, done],
    edges: [
      { from: source.id, to: a.id },
      { from: a.id, to: b.id },
      { from: b.id, to: done.id },
    ],
  };
  const withEdge = (from: string, to: string) =>
    execute(base, {
      kind: "prompt-graph",
      graph: { ...graph, edges: [...graph.edges, { from, to }] },
    });
  expect(() => withEdge(b.id, a.id)).toThrow("成环");
  expect(() => withEdge(done.id, a.id)).toThrow("输出卡是终点");
  expect(() => withEdge(a.id, b.id)).toThrow("已经连线");
  expect(() => withEdge("absent", a.id)).toThrow("卡片不存在");
  const project = execute(base, { kind: "prompt-graph", graph }).project;
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-graph-storage-"));
  try {
    const file = path.join(root, "graph.tkcanvas");
    writeProject(file, project);
    const read = readProject(file);
    expect(read.promptGraph).toEqual(graph);
    expect(read.nodes).toEqual(base.nodes);
    expect(graphNodeText(read, done.id)).toBe(done.manual);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("A shared graph runs only target ancestors, keeps partial success, and invalidates only affected content", async () => {
  const a = reference("low rear three-quarter view"),
    b = reference("blue coat"),
    c = reference("arched gallery"),
    view = {
      ...createGraphNode("transform", 250, 0),
      label: "机位",
      role: "composition" as const,
    },
    costume = {
      ...createGraphNode("transform", 250, 200),
      label: "服装",
      role: "clothes" as const,
    },
    environment = {
      ...createGraphNode("transform", 250, 400),
      label: "背景",
      role: "background" as const,
    },
    combine = createGraphNode("combine", 500, 150),
    primary = createGraphNode("output", 700, 150),
    unused = createGraphNode("combine", 700, 380),
    secondary = createGraphNode("output", 900, 400);
  const input = projectWith({
    nodes: [
      a,
      b,
      c,
      view,
      costume,
      environment,
      combine,
      primary,
      unused,
      secondary,
    ],
    edges: [
      { from: a.id, to: view.id },
      { from: b.id, to: costume.id },
      { from: c.id, to: environment.id },
      { from: view.id, to: combine.id },
      { from: costume.id, to: combine.id },
      { from: environment.id, to: combine.id },
      { from: combine.id, to: primary.id },
      { from: view.id, to: unused.id },
      { from: unused.id, to: secondary.id },
    ],
  });
  let fail = true;
  const calls: string[] = [];
  vi.stubGlobal("window", {
    desktop: {
      promptGraphRun: async (p: Project, id: string) => {
        calls.push(id);
        if (id === costume.id && fail) throw Error("Model timed out");
        const inputs = graphTask(p, id)!.inputs;
        if (id === combine.id)
          expect(
            inputs.map((item) => (item.kind === "text" ? item.role : null)),
          ).toEqual(["composition", "clothes", "background"]);
        return {
          text: inputs
            .map((item) => (item.kind === "text" ? item.text : ""))
            .join(", "),
          model: "Fixture",
        };
      },
    },
  });
  useStore.getState().load(input, null);
  const current = () => useStore.getState().project;
  expect(await runPromptGraph(primary.id)).toBe("");
  expect(usePromptGraphRun.getState().statuses[costume.id]?.error).toBe(
    "Model timed out",
  );
  expect(graphNodeStatus(current(), view.id)).toBe("ready");
  expect(graphNodeStatus(current(), environment.id)).toBe("ready");
  fail = false;
  expect(await runPromptGraph(primary.id)).toBe(
    "low rear three-quarter view, blue coat, arched gallery",
  );
  expect(calls).toEqual([
    view.id,
    costume.id,
    environment.id,
    costume.id,
    combine.id,
  ]);
  expect(await runPromptGraph(secondary.id)).toBe(
    "low rear three-quarter view",
  );
  expect(calls.at(-1)).toBe(unused.id);
  updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === a.id
        ? { ...node, x: 2000, y: -3000, label: "新的显示名称" }
        : node,
    ),
  }));
  useStore.getState().viewport({ x: -1200, y: 100, zoom: 0.2 });
  expect(graphNodeText(current(), primary.id)).toBe(
    "low rear three-quarter view, blue coat, arched gallery",
  );
  updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === b.id
        ? { ...b, source: { kind: "text", text: "green coat" } }
        : node,
    ),
  }));
  expect(graphNodeStatus(current(), costume.id)).toBe("stale");
  expect(graphNodeStatus(current(), primary.id)).toBe("stale");
  expect(graphNodeStatus(current(), secondary.id)).toBe("ready");
  expect(await runPromptGraph(primary.id)).toBe(
    "low rear three-quarter view, green coat, arched gallery",
  );
  expect(calls.slice(-2)).toEqual([costume.id, combine.id]);
});

test("In-flight graph model text is discarded if relevant inputs change", async () => {
  const source = reference("orange shell"),
    transform = createGraphNode("transform", 80, 0);
  const project = projectWith({
    nodes: [source, transform],
    edges: [{ from: source.id, to: transform.id }],
  });
  let finish!: (reply: { text: string; model: string }) => void;
  let started!: () => void;
  const pending = new Promise<void>((resolve) => {
    started = resolve;
  });
  vi.stubGlobal("window", {
    desktop: {
      promptGraphRun: () =>
        new Promise((resolve) => {
          finish = resolve;
          started();
        }),
    },
  });
  useStore.getState().load(project, null);
  const task = runPromptGraph(transform.id);
  await pending;
  updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === source.id
        ? { ...source, source: { kind: "text", text: "white shell" } }
        : node,
    ),
  }));
  finish({ text: "Orange shell description", model: "Fixture" });
  expect(await task).toBe("");
  expect(graphNodeText(useStore.getState().project, transform.id)).toBe("");
  expect(usePromptGraphRun.getState().statuses[transform.id]?.error).toContain(
    "输入已变化",
  );
});

test("Visual graph tags the source crop first, preserves names within scope and keeps text synthesis independent of WD14", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-graph-vision-"));
  const registry = new AssetRegistry(root);
  const requests: { op: string; data: unknown }[] = [];
  const service = new AiService(
    root,
    root,
    registry,
    { get: async () => "", set: async () => {} },
    {
      wdFactory: () => ({
        stop() {},
        async call<T>(op: string, data: unknown) {
          requests.push({ op, data });
          return {
            tags: [
              "denia_(wuthering_waves)",
              "1girl",
              "pink_hair",
              "star_(symbol)",
            ],
            characters: ["denia_(wuthering_waves)"],
            scores: {
              "denia_(wuthering_waves)": 0.97,
              "1girl": 0.99,
              pink_hair: 0.94,
              "star_(symbol)": 0.9,
            },
            provider: "fixture",
            elapsed: 1,
          } as T;
        },
      }),
      visionFactory: () => ({
        stop() {},
        async call<T>(op: string, data: unknown) {
          requests.push({ op, data });
          return {
            text: "A high-angle long shot above a pale arcade.",
            model: "fixture",
          } as T;
        },
      }),
    },
  );
  try {
    await service.saveConfig({
      ...(await service.config()),
      transport: "bridge",
      provider: "fixture",
      model: "fixture",
    });
    const file = path.join(root, "rotated.jpg");
    await sharp({
      create: { width: 36, height: 48, channels: 3, background: "#ce565a" },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(file);
    const asset = await registry.register(file);
    const source = {
      ...createGraphNode("reference", 0, 0),
      source: {
        kind: "image" as const,
        assetId: asset.id,
        crop: [0.5, 0, 0.5, 1] as [number, number, number, number],
      },
    };
    const view = {
      ...createGraphNode("transform", 250, 0),
      role: "composition" as const,
    };
    const project = projectWith({
      nodes: [source, view],
      edges: [{ from: source.id, to: view.id }],
    });
    project.assets = [asset];
    await expect(service.runPromptGraphNode(project, view.id)).rejects.toThrow(
      "图片处理需要先用 WD14 打标",
    );
    expect(requests).toHaveLength(0);
    const wdModel = path.join(root, "wd-fixture.onnx");
    await fs.writeFile(wdModel, "fixture");
    await fs.writeFile(path.join(root, "wd-fixture.csv"), "fixture");
    await service.saveConfig({ ...(await service.config()), wdModel });
    const reply = await service.runPromptGraphNode(project, view.id);
    if ("failure" in reply) throw Error(reply.failure.message);
    expect(reply).toMatchObject({
      model: "fixture",
      text: "A high-angle long shot above a pale arcade.",
      wd14: [
        {
          assetId: asset.id,
          tags: [
            "1girl",
            "denia_(wuthering_waves)",
            "pink_hair",
            "star_(symbol)",
          ],
          characters: ["denia_(wuthering_waves)"],
          cached: false,
        },
      ],
    });
    expect(reply.identityTags).toBeUndefined();
    expect(requests.map(({ op }) => op)).toEqual(["wd14", "bridge-annotate"]);
    expect(requests[0]?.data).toMatchObject({
      options: { crop: source.source.crop },
    });
    const data = requests[1]?.data as {
      images: { data: string }[];
      prompt: string;
      mode: string;
    };
    expect(data.images).toHaveLength(1);
    const encoded = await sharp(
      Buffer.from(data.images[0].data, "base64"),
    ).metadata();
    expect([encoded.width, encoded.height]).toEqual([24, 36]);
    expect(data.mode).toBe("agent");
    expect(data.prompt).toContain(
      "Omit identity, facial features, age, hair and outfit",
    );
    expect(data.prompt).not.toContain(file);
    expect(data.prompt).toContain("pink_hair");
    expect(data.prompt).not.toContain("denia_(wuthering_waves)");
    const full = { ...view, role: "free" as const };
    const fullProject = {
      ...project,
      promptGraph: { ...project.promptGraph, nodes: [source, full] },
    };
    const extracted = await service.runPromptGraphNode(fullProject, full.id);
    if ("failure" in extracted) throw Error(extracted.failure.message);
    expect(requests.map(({ op }) => op)).toEqual([
      "wd14",
      "bridge-annotate",
      "bridge-annotate",
    ]);
    expect(extracted.text).toContain("denia_(wuthering_waves)");
    expect(extracted.text).not.toContain("star_(symbol)");
    expect(extracted.identityTags).toEqual(["denia_(wuthering_waves)"]);
    expect(extracted.wd14?.[0]?.cached).toBe(true);
    expect((requests[2]?.data as typeof data).prompt).toContain(
      "denia_(wuthering_waves)",
    );
    const sourceText = reference(reply.text),
      combine = createGraphNode("combine", 500, 50);
    await service.runPromptGraphNode(
      projectWith({
        nodes: [sourceText, combine],
        edges: [{ from: sourceText.id, to: combine.id }],
      }),
      combine.id,
    );
    const synthesis = requests[3]?.data as typeof data;
    expect(synthesis.mode).toBe("agent");
    expect(synthesis.prompt).toContain(
      "ignore any blank image attached for transport",
    );
    expect(synthesis.prompt).toContain(reply.text);
    const neutral = await sharp(
      Buffer.from(synthesis.images[0].data, "base64"),
    ).metadata();
    expect([neutral.width, neutral.height]).toEqual([64, 64]);

    const identityInput = reference("long gray hair, green eyes, cat ears");
    const identity = {
      ...createGraphNode("transform", 250, 280),
      role: "character" as const,
    };
    const swap = { ...view, role: "replacement" as const, anchorId: source.id };
    const swapProject = projectWith({
      nodes: [source, identityInput, identity, swap],
      edges: [
        { from: identityInput.id, to: identity.id },
        { from: identity.id, to: swap.id },
        { from: source.id, to: swap.id },
      ],
    });
    swapProject.assets = [asset];
    const result = {
      text: "rosmontis_(arknights), long gray hair, green eyes, cat ears",
      identityTags: ["rosmontis_(arknights)"],
      signature: graphTask(swapProject, identity.id)!.signature,
    };
    swapProject.promptGraph = {
      ...swapProject.promptGraph,
      nodes: [source, identityInput, { ...identity, result }, swap],
    };
    const swapped = await service.runPromptGraphNode(swapProject, swap.id);
    if ("failure" in swapped) throw Error(swapped.failure.message);
    const swapRequest = requests[4]?.data as typeof data;
    expect(swapRequest.prompt).toContain('"purpose":"NEW_IDENTITY"');
    expect(swapRequest.prompt).toContain('"purpose":"ORIGINAL_FRAME"');
    expect(swapRequest.prompt).toContain(result.text);
    expect(swapRequest.images).toHaveLength(1);
    expect(swapped.identityTags).toEqual(["rosmontis_(arknights)"]);
    expect(swapped.text).not.toContain("denia_(wuthering_waves)");
  } finally {
    await service.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
