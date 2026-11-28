import { test, expect } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { emptyProject, makeNode } from "../shared/model";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function fixture(tag: string) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `tk-ai-${tag}-`));
  const registry = new AssetRegistry(root),
    project = emptyProject();
  const file = path.join(root, "source.png"),
    model = path.join(root, "test.onnx");
  await sharp({
    create: { width: 40, height: 24, channels: 3, background: "#5a5a8a" },
  })
    .png()
    .toFile(file);
  await fs.writeFile(model, "fixture");
  await fs.writeFile(path.join(root, "test.csv"), "name,category");
  const asset = await registry.register(file);
  project.assets.push(asset);
  const node = makeNode({ sourceAssetId: asset.id });
  project.nodes.push(node);
  return { root, registry, project, node, model };
}
function serviceWith(
  root: string,
  registry: AssetRegistry,
  failures: number,
  seen: { calls: number },
  message = "模型未返回完整正文；未保存，不自动重试",
) {
  return new AiService(
    root,
    root,
    registry,
    { get: async () => "", set: async () => {} },
    {
      wdFactory: () => ({
        stop() {},
        async call<T>() {
          return {
            tags: ["no_humans"],
            scores: {},
            provider: "fixture",
            elapsed: 0.01,
          } as T;
        },
      }),
      visionFactory: () => ({
        stop() {},
        async call<T>(_op: string, args: any) {
          seen.calls += 1;
          if (seen.calls <= failures) throw Error(message);
          const items = JSON.parse(args.messages[1].content[0].text).nodes;
          return {
            text: JSON.stringify({
              items: items.map((n: any) => ({
                nodeId: n.id,
                description: "A plain grey rectangle.",
              })),
            }),
            provider: "fixture",
            model: "fixture",
            elapsed: 0.01,
          } as T;
        },
      }),
    },
  );
}
async function wait(service: AiService, id: string) {
  for (let i = 0; i < 200; i++) {
    const job = (await service.jobs()).find((j) => j.id === id)!;
    if (job.status !== "running" && job.status !== "queued") return job;
    await delay(10);
  }
  throw Error("job did not settle");
}

test("A local gateway that returns an empty body is retried once and still completes", async () => {
  const { root, registry, project, node, model } = await fixture("retry-local");
  const seen = { calls: 0 };
  const service = serviceWith(root, registry, 1, seen);
  try {
    await service.saveConfig({
      ...(await service.config()),
      wdModel: model,
      source: "manual",
      url: "http://127.0.0.1:7863/v1",
      provider: "manual",
      model: "local-vision",
    });
    const job = await service.start("vision", project, [node.id], "描述");
    const done = await wait(service, job.id);
    expect(done.status).toBe("completed");
    expect(seen.calls).toBe(2);
    expect(done.requests![0].visionCalls).toBe(2);
    expect(done.requests![0].retry).toBe(1);
  } finally {
    await service.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("A remote gateway keeps the no-retry policy so a flake cannot be billed twice", async () => {
  const { root, registry, project, node, model } =
    await fixture("retry-remote");
  const seen = { calls: 0 };
  const service = serviceWith(root, registry, 1, seen);
  try {
    await service.saveConfig({
      ...(await service.config()),
      wdModel: model,
      source: "manual",
      url: "https://opencode.ai/zen/go/v1",
      provider: "manual",
      model: "remote-vision",
    });
    const job = await service.start("vision", project, [node.id], "描述");
    const done = await wait(service, job.id);
    expect(done.status).toBe("failed");
    expect(seen.calls).toBe(1);
    expect(done.failures?.[0].error).toContain("未返回完整正文");
    expect(done.requests![0].retry).toBeUndefined();
  } finally {
    await service.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("Truncated JSON is salvaged in place instead of costing another request", async () => {
  const { root, registry, project, node, model } = await fixture("truncated");
  const seen = { calls: 0, budgets: [] as number[] };
  const service = new AiService(
    root,
    root,
    registry,
    { get: async () => "", set: async () => {} },
    {
      wdFactory: () => ({
        stop() {},
        async call<T>() {
          return {
            tags: ["no_humans"],
            scores: {},
            provider: "fixture",
            elapsed: 0.01,
          } as T;
        },
      }),
      visionFactory: () => ({
        stop() {},
        async call<T>(_op: string, args: any) {
          seen.calls += 1;
          seen.budgets.push(args.maxTokens);
          // 只给一次机会：半截 JSON 必须靠 salvage 修好，不能再花第二次请求。
          const first = JSON.parse(args.messages[1].content[0].text).nodes[0];
          return {
            text:
              '{"items":[{"nodeId":"' +
              first.id +
              '","description":"A plain grey rectangle."},{"nodeId":"cut2","description":"A half-writ',
            provider: "fixture",
            model: "fixture",
            elapsed: 0.01,
          } as T;
        },
      }),
    },
  );
  try {
    await service.saveConfig({
      ...(await service.config()),
      wdModel: model,
      source: "manual",
      url: "http://127.0.0.1:7863/v1",
      provider: "manual",
      model: "local-vision",
    });
    const job = await service.start("vision", project, [node.id], "描述");
    const done = await wait(service, job.id);
    expect(done.status).toBe("completed");
    expect(seen.calls).toBe(1);
    // 截断被救回来：至少有一个条目落地，并且留下「JSON 不完整」的提示
    expect(done.items.length).toBeGreaterThan(0);
    expect(done.warnings?.join()).toMatch(/不完整/);
  } finally {
    await service.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("The bridge's exact empty-body wording is treated as transient", async () => {
  const { root, registry, project, node, model } = await fixture("retry-empty");
  const seen = { calls: 0 };
  // 桥接 backend/bridge.py 报的是「模型未返回正文；未保存」——没有「完整」两个字，
  // 旧正则 /未返回完整?正文/ 因此不匹配，空正文会直接判死来源。
  const service = serviceWith(
    root,
    registry,
    1,
    seen,
    "模型未返回正文；未保存",
  );
  try {
    await service.saveConfig({
      ...(await service.config()),
      wdModel: model,
      source: "manual",
      url: "http://127.0.0.1:7863/v1",
      provider: "manual",
      model: "local-vision",
    });
    const job = await service.start("vision", project, [node.id], "描述");
    const done = await wait(service, job.id);
    expect(done.status).toBe("completed");
    expect(seen.calls).toBe(2);
    expect(done.requests![0].retry).toBe(1);
  } finally {
    await service.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
