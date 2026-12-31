import { test, expect, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { emptyProject, makeNode, type Asset } from "../shared/model";
import { execute } from "../shared/scene/commands";
import { SKILL_SOURCES } from "../shared/ai-skill-sources.generated";
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});
test("Overlapping nested fragments run WD14 then exactly one vision request per source, with isolated images, provenance and model-aware cache", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-ai-"));
  roots.push(root);
  const registry = new AssetRegistry(root),
    assets: Asset[] = [];
  for (const [i, color] of ["#b87366", "#648a7a"].entries()) {
    const f = path.join(root, `source-${i}.png`);
    await sharp({
      create: { width: 240, height: 180, channels: 3, background: color },
    })
      .png()
      .toFile(f);
    assets.push(await registry.register(f));
  }
  let p = emptyProject();
  p.assets = assets;
  for (const [i, a] of assets.entries()) {
    const source = makeNode({
      sourceAssetId: a.id,
      width: 240,
      height: 180,
      x: 120 + i * 90,
      y: 80 + i * 35,
      rotation: i ? -17 : 22,
    });
    p.nodes.push(source);
    p = execute(p, {
      kind: "split",
      id: source.id,
      cutsX: [0.33, 0.66],
      cutsY: [0.5],
      gap: 0,
    }).project;
  }
  p = execute(p, {
    kind: "group",
    ids: p.nodes
      .filter((n) => n.sourceAssetId === assets[0].id)
      .map((n) => n.id),
  }).project;
  const group = p.nodes.find((n) => n.kind === "group")!;
  p = execute(p, {
    kind: "update",
    updates: [{ id: group.id, patch: { rotation: 31, x: 80, opacity: 0.65 } }],
  }).project;
  const model = path.join(root, "fixture.onnx");
  await fs.writeFile(model, "fixture model identity only");
  await fs.writeFile(path.join(root, "fixture.csv"), "name,category");
  let wdCalls = 0;
  const calls: any[] = [];
  const wd: any = {
    stop() {},
    async call(op: string) {
      expect(op).toBe("wd14");
      wdCalls++;
      return {
        tags: ["simple_background", "no_humans"],
        scores: { simple_background: 0.9, no_humans: 0.98 },
        provider: "CPUExecutionProvider",
        elapsed: 0.01,
      };
    },
  };
  const llm: any = {
    stop() {},
    async call(op: string, args: any) {
      expect(op).toBe("chat");
      const content = args.messages[1].content,
        c = JSON.parse(content[0].text);
      expect(c.wd14Candidates.tags).toContain("no_humans");
      const system = args.messages[0].content;
      expect(system).toContain(
        SKILL_SOURCES["moss-image-prompt-enhancer"].text,
      );
      expect(system).toContain(SKILL_SOURCES["moss-layout-reference"].text);
      expect(system).toContain("BYTE-FOR-BYTE");
      for (const node of c.nodes)
        expect(node.localWd14.tags).toContain("no_humans");
      expect(new Set(c.nodes.map((n: any) => n.assetId)).size).toBe(1);
      expect(c.nodes).toHaveLength(6);
      expect(c.nodes[0].worldMatrix).toHaveLength(6);
      expect(content.filter((v: any) => v.type === "image_url")).toHaveLength(
        2,
      );
      calls.push(c);
      return {
        text: JSON.stringify({
          items: c.nodes.map((n: any) => ({
            nodeId: n.id,
            description: "A plain background fragment with no visible people.",
            uncertainty: "测试的遮挡由空间元数据解释",
          })),
        }),
        provider: "fixture",
        model: "vision-fixture",
        elapsed: 0.02,
      };
    },
  };
  const service = new AiService(
    root,
    root,
    registry,
    { get: async () => "", set: async () => {} },
    { wd, llm },
  );
  const cfg = await service.config();
  await service.saveConfig({
    ...cfg,
    wdModel: model,
    wdDevice: "cpu",
    model: "vision-fixture",
    pipeline: "wd14-layout",
  });
  const ids = p.nodes.filter((n) => n.sourceAssetId).map((n) => n.id);
  const wait = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const job = (await service.jobs()).find((j) => j.id === id)!;
      if (["completed", "failed"].includes(job.status)) return job;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw Error("timeout");
  };
  const job = await wait(
    (await service.start("vision", p, ids, "理解叠图与遮挡")).id,
  );
  expect(job.error).toBeUndefined();
  expect(job.total).toBe(2);
  expect(job.done).toBe(2);
  expect(job.items).toHaveLength(12);
  expect(wdCalls).toBe(14);
  expect(calls).toHaveLength(2);
  expect(new Set(calls.map((c) => c.source.id)).size).toBe(2);
  expect(job.requests?.map((r) => r.visionCalls)).toEqual([1, 1]);
  const again = await wait(
    (await service.start("vision", p, ids, "复查当前来源")).id,
  );
  expect(again.status).toBe("completed");
  expect(wdCalls).toBe(14);
  expect(again.requests?.every((r) => r.wd14Cached)).toBe(true);
  expect(calls).toHaveLength(4);
  expect(
    p.nodes.filter((n) => n.sourceAssetId).every((n) => n.description === ""),
  ).toBe(true);
  await service.stop();
});
