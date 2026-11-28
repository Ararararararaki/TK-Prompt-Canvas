import { afterEach, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { GenerationService } from "../electron/generation";
import { LoraService } from "../electron/loras";
import { AssetRegistry } from "../electron/assets";
import { emptyProject } from "../shared/model";
import { createGraphNode } from "../shared/prompt-graph";
import type { HttpFetch } from "../electron/http";
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});
const info = {
  TextEncode: {
    input: { required: { text: ["STRING"] } },
    output: ["CONDITIONING"],
  },
  Save: {
    input: { required: { image: ["CONDITIONING"] } },
    output: [],
    output_node: true,
  },
};
it("预览不可变、过时拒绝、确认只提交一次、任务与真实图片可持久化回收", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-gen-"));
  roots.push(root);
  const png = await sharp({
    create: { width: 32, height: 24, channels: 3, background: "#65899e" },
  })
    .png()
    .toBuffer();
  let posts = 0,
    body: any = null,
    done = false;
  const fetcher: HttpFetch = async (url, init) => {
    const route = new URL(url).pathname;
    let value: any = {};
    if (route === "/object_info") value = info;
    else if (route === "/anima/panel_scan/list") value = { files: [] };
    else if (route === "/anima/meta") value = {};
    else if (route === "/system_stats")
      value = { system: { comfyui_version: "0.42.4" } };
    else if (route === "/prompt") {
      posts++;
      body = JSON.parse(String(init?.body));
      value = { prompt_id: "fixture-prompt" };
    } else if (route === "/history/fixture-prompt")
      value = done
        ? {
            "fixture-prompt": {
              status: { status_str: "success" },
              outputs: {
                "2": {
                  images: [
                    { filename: "fixture.png", subfolder: "", type: "output" },
                  ],
                },
              },
            },
          }
        : {};
    else if (route === "/queue")
      value = { queue_pending: [[0, "fixture-prompt"]], queue_running: [] };
    else if (route === "/view")
      return new Response(new Uint8Array(png), {
        headers: { "content-type": "image/png" },
      });
    return new Response(JSON.stringify(value));
  };
  const loras = new LoraService(root, fetcher),
    registry = new AssetRegistry(root),
    service = new GenerationService(root, loras, registry, fetcher);
  const graph = {
    "1": { class_type: "TextEncode", inputs: { text: "old" } },
    "2": { class_type: "Save", inputs: { image: ["1", 0] } },
  };
  const w = await service.importGraph(graph, "fixture"),
    p = emptyProject();
  p.generation.workflowId = w.id;
  p.prompt = "审阅后的提示词";
  const stale = await service.prepare(p);
  expect(posts).toBe(0);
  p.prompt = "已修改";
  await expect(service.submit(stale.id, p)).rejects.toThrow("重新预览");
  expect(posts).toBe(0);
  const preview = await service.prepare(p);
  expect(preview.errors).toEqual([]);
  const job = await service.submit(preview.id, p);
  expect(posts).toBe(1);
  expect(body.prompt["1"].inputs.text).toBe(p.prompt);
  expect(graph["1"].inputs.text).toBe("old");
  await expect(service.submit(preview.id, p)).rejects.toThrow("已使用");
  expect(posts).toBe(1);
  expect((await service.status(job.id)).status).toBe("queued");
  done = true;
  expect((await service.status(job.id)).status).toBe("completed");
  const collected = await service.collect(job.id);
  expect(collected.errors).toEqual([]);
  expect(collected.assets).toHaveLength(1);
  expect(collected.assets[0].managed).toBe(true);
  expect(await fs.readFile(collected.assets[0].path)).toEqual(png);
  expect(
    (await new GenerationService(root, loras, registry, fetcher).jobs())[0]
      .promptId,
  ).toBe("fixture-prompt");
});

it("换人预览识别原图且不提前上传，确认后绑定同一来源到实际采样链", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-gen-reference-"));
  roots.push(root);
  const pathToImage = path.join(root, "input.png");
  await sharp({
    create: { width: 72, height: 48, channels: 3, background: "#65899e" },
  })
    .png()
    .toFile(pathToImage);
  const calls: string[] = [];
  let submitted: any;
  const fixture = {
    ...info,
    LoadImage: {
      input: { required: { image: [["example.png"]] } },
      output: ["IMAGE"],
    },
    ImageScale: {
      input: {
        required: { image: ["IMAGE"], width: ["INT"], height: ["INT"] },
      },
      output: ["IMAGE"],
    },
    VAEEncode: {
      input: { required: { pixels: ["IMAGE"] } },
      output: ["LATENT"],
    },
    KSampler: {
      input: {
        required: { latent_image: ["LATENT"], positive: ["CONDITIONING"] },
      },
      output: ["CONDITIONING"],
    },
    EmptyLatentImage: {
      input: { required: { width: ["INT"], height: ["INT"] } },
      output: ["LATENT"],
    },
  };
  const fetcher: HttpFetch = async (url, init) => {
    const route = new URL(url).pathname;
    if (route === "/object_info") return Response.json(fixture);
    if (route === "/anima/panel_scan/list") return Response.json({ files: [] });
    if (route === "/upload/image") {
      calls.push("upload");
      const form = init?.body as FormData;
      const image = form.get("image") as File;
      expect(
        (await sharp(Buffer.from(await image.arrayBuffer())).metadata()).width,
      ).toBe(36);
      return Response.json({ type: "input", name: image.name, subfolder: "" });
    }
    if (route === "/prompt") {
      calls.push("submit");
      submitted = JSON.parse(String(init?.body)).prompt;
      return Response.json({ prompt_id: "fixture-swap" });
    }
    return Response.json({});
  };
  const registry = new AssetRegistry(root);
  const asset = await registry.register(pathToImage);
  const service = new GenerationService(
    root,
    new LoraService(root, fetcher),
    registry,
    fetcher,
  );
  const p = emptyProject();
  const ref = {
    ...createGraphNode("reference", 0, 0),
    source: {
      kind: "image" as const,
      assetId: asset.id,
      crop: [0, 0, 0.5, 1] as [number, number, number, number],
    },
  };
  const swap = {
    ...createGraphNode("transform", 200, 0),
    role: "replacement" as const,
    anchorId: ref.id,
    manual: "New subject on the same bench",
  };
  const output = { ...createGraphNode("output", 500, 0), manual: swap.manual };
  p.assets.push(asset);
  p.promptGraph = {
    nodes: [ref, swap, output],
    edges: [
      { from: ref.id, to: swap.id },
      { from: swap.id, to: output.id },
    ],
  };
  const graph = {
    "1": { class_type: "TextEncode", inputs: { text: "old" } },
    "2": { class_type: "LoadImage", inputs: { image: "example.png" } },
    "3": {
      class_type: "ImageScale",
      inputs: { image: ["2", 0], width: 1024, height: 1536 },
    },
    "4": { class_type: "VAEEncode", inputs: { pixels: ["3", 0] } },
    "5": {
      class_type: "KSampler",
      inputs: { latent_image: ["4", 0], positive: ["1", 0] },
    },
    "6": { class_type: "Save", inputs: { image: ["5", 0] } },
  };
  p.generation.workflowId = (
    await service.importGraph(graph, "fixture swap")
  ).id;
  p.generation.graphOutputId = output.id;
  const preview = await service.prepare(p);
  expect(preview.errors).toEqual([]);
  expect(preview.reference?.nodeId).toBe("2");
  expect(calls).toEqual([]);
  expect((await service.submit(preview.id, p)).promptId).toBe("fixture-swap");
  expect(calls).toEqual(["upload", "submit"]);
  expect(submitted["2"].inputs.image).toMatch(/^tk-canvas-/);
  expect(submitted["1"].inputs.text).toBe(output.manual);

  const textGraph = {
    ...graph,
    "3": {
      class_type: "EmptyLatentImage",
      inputs: { width: 1024, height: 1024 },
    },
    "5": {
      ...graph["5"],
      inputs: { ...graph["5"].inputs, latent_image: ["3", 0] },
    },
  };
  p.generation.workflowId = (
    await service.importGraph(textGraph, "fixture prompt-only swap")
  ).id;
  calls.length = 0;
  const promptPreview = await service.prepare(p);
  expect(promptPreview.errors).toEqual([]);
  expect(promptPreview.reference).toBeUndefined();
  expect(promptPreview.warnings).toContain(
    "本次仅提交提示词，构图和姿势由文生图模板重新生成。",
  );
  expect(calls).toEqual([]);
  await service.submit(promptPreview.id, p);
  expect(calls).toEqual(["submit"]);
  expect(submitted["1"].inputs.text).toBe(output.manual);
  expect(submitted["2"].inputs.image).toBe("example.png");
  expect(submitted["5"].inputs.latent_image).toEqual(["3", 0]);

  const direct = {
    ...createGraphNode("output", 500, 0),
    workflowId: (
      await service.importGraph(graph, "fixture direct image workflow")
    ).id,
    manual: "A quiet station at dawn",
  };
  p.promptGraph = {
    nodes: [ref, direct],
    edges: [{ from: ref.id, to: direct.id }],
  };
  p.generation.workflowId = direct.workflowId;
  p.generation.graphOutputId = direct.id;
  calls.length = 0;
  const directPreview = await service.prepare(p);
  expect(directPreview.errors).toEqual([]);
  expect(directPreview.reference?.nodeId).toBe("2");
  expect(calls).toEqual([]);
  await service.submit(directPreview.id, p);
  expect(calls).toEqual(["upload", "submit"]);
  expect(submitted["1"].inputs.text).toBe(direct.manual);
  p.promptGraph.edges = [];
  const missingImage = await service.prepare(p);
  expect(missingImage.errors).toContain(
    "请给生图节点接一张原图，或选用文生图模板。",
  );
});
