import { test, expect, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { visionResponseSchema, type AiItem } from "../shared/ai";
import { composeAiSkill } from "../shared/ai-presets";
import { emptyProject, makeNode, nodeSchema } from "../shared/model";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});

test("visionResponseSchema accepts an optional layout label and refuses anything outside object/character/text", () => {
  const parsed = visionResponseSchema.parse({
    items: [
      { nodeId: "n1", description: "A green cushion.", label: "character" },
    ],
  });
  expect(parsed.items[0].label).toBe("character");
  const plain = visionResponseSchema.parse({
    items: [{ nodeId: "n1", description: "A green cushion." }],
  });
  expect(plain.items[0].label).toBeUndefined();
  for (const bad of ["person", "", "Object", "reference", 1, null, true])
    expect(() =>
      visionResponseSchema.parse({
        items: [{ nodeId: "n1", description: "x", label: bad }],
      }),
    ).toThrow();
});

test("Every label the vision schema accepts is a valid scene layoutLabel, and reference stays out of vision output", () => {
  const labelSchema = visionResponseSchema.shape.items.element.shape.label;
  const labels = (labelSchema.unwrap() as unknown as { options: string[] })
    .options;
  expect(labels).toEqual(["object", "character", "text"]);
  for (const label of labels)
    expect(nodeSchema.shape.layoutLabel.parse(label)).toBe(label);
  // reference 是画布专用标记（导出时被排除），不能被模型写回节点
  expect(nodeSchema.shape.layoutLabel.parse("reference")).toBe("reference");
  expect(() =>
    visionResponseSchema.parse({
      items: [{ nodeId: "n1", description: "x", label: "reference" }],
    }),
  ).toThrow();
});

test("AiItem keeps label optional so an item without layout intent still type-checks", () => {
  const withLabel: AiItem = {
    id: "i1",
    assetId: "a1",
    hash: "h",
    description: "A chair.",
    previous: "",
    label: "object",
  };
  const withoutLabel: AiItem = {
    id: "i2",
    assetId: "a1",
    hash: "h",
    description: "A chair.",
    previous: "",
  };
  expect(withLabel.label).toBe("object");
  expect(withoutLabel.label).toBeUndefined();
  const fromResponse = visionResponseSchema.parse({
    items: [{ nodeId: "n1", description: "A chair.", label: "text" }],
  }).items[0];
  // UI 把 label 原样写成 layoutLabel；这里验证两侧枚举真的兼容
  expect(nodeSchema.shape.layoutLabel.parse(fromResponse.label)).toBe("text");
});

test("visionResponseSchema bounds one source to 64 items and 20000 character descriptions", () => {
  const items = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      nodeId: `n${i}`,
      description: "A chair.",
    }));
  expect(visionResponseSchema.parse({ items: items(64) }).items).toHaveLength(
    64,
  );
  expect(() => visionResponseSchema.parse({ items: items(65) })).toThrow();
  expect(() =>
    visionResponseSchema.parse({
      items: [{ nodeId: "n1", description: "x".repeat(20001) }],
    }),
  ).toThrow();
  expect(() =>
    visionResponseSchema.parse({ items: [{ description: "A chair." }] }),
  ).toThrow();
});

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-wd14-"));
  roots.push(root);
  const registry = new AssetRegistry(root);
  const file = path.join(root, "source.png");
  await sharp({
    create: { width: 240, height: 180, channels: 3, background: "#b87366" },
  })
    .png()
    .toFile(file);
  const asset = await registry.register(file);
  const project = emptyProject();
  project.assets = [asset];
  const node = makeNode({
    sourceAssetId: asset.id,
    width: 240,
    height: 180,
    x: 100,
    y: 80,
  });
  project.nodes.push(node);
  const fake = {
    stop() {},
    async call<T>(): Promise<T> {
      return undefined as T;
    },
  };
  const service = new AiService(
    root,
    root,
    registry,
    { get: async () => "", set: async () => {} },
    { wd: fake, llm: fake },
  );
  return { root, project, node, service };
}

test("visionMessages carries the WD14 result as whole-image reference evidence with the best 80 tags", async () => {
  const { project, node, service } = await fixture();
  const tags = Array.from({ length: 85 }, (_, i) => `tag_${i}`);
  const scores = Object.fromEntries(tags.map((t, i) => [t, (85 - i) / 100]));
  const messages = await service.visionMessages(
    project,
    [node],
    "画布区域描述",
    { tags, scores, characters: ["hatsune_miku"] },
  );
  const user = messages[1].content as any[];
  const context = JSON.parse(
    user.find((part: any) => part.type === "text").text as string,
  );
  expect(context.wd14Candidates.characters).toEqual(["hatsune_miku"]);
  expect(context.wd14Candidates.tags).toHaveLength(80);
  expect(context.wd14Candidates.tags[0]).toBe("tag_0");
  expect(context.wd14Candidates.tags).not.toContain("tag_84");
  expect(Object.keys(context.wd14Candidates.scores)).toHaveLength(80);
  expect(context.wd14Candidates.scope).toBe("整张来源图（不是单块碎片）");
  // 参考证据必须带使用说明：先采用写法、冲突进 uncertainty、不得整图复制到碎片
  expect(context.wd14Usage).toContain("rejectedTags");
  expect(context.wd14Usage).toContain("不能将整图");
  // 一轮请求真的带了两张图：整张来源 + 对象碎片联系表
  expect(user.filter((part: any) => part.type === "image_url")).toHaveLength(2);
  expect(messages[0].content).toContain("输出语言默认英文");
});

test("visionMessages defaults characters to an empty list and exposes the frozen layout skill", async () => {
  const { project, node, service } = await fixture();
  const messages = await service.visionMessages(
    project,
    [node],
    "画布区域描述",
    { tags: ["blue_eyes"], scores: { blue_eyes: 0.8 } },
    "",
    composeAiSkill({ preset: "moss-regions", auxiliarySkills: [] }),
  );
  const context = JSON.parse(
    (messages[1].content as any[]).find((part) => part.type === "text").text,
  );
  expect(context.wd14Candidates.characters).toEqual([]);
  expect(context.wd14Candidates.tags).toEqual(["blue_eyes"]);
  expect(context.skill.output).toBe("layout");
  expect(context.nodes[0].layoutLabel).toBe("object");
  expect(context.nodes[0].worldBounds.width).toBeCloseTo(240, 5);
  expect(messages[0].content).toContain("中文只允许出现在 uncertainty 里");
});

test("visionMessages refuses a request that does not resolve to exactly one source", async () => {
  const { project, service } = await fixture();
  await expect(
    service.visionMessages(project, [], "画布区域描述", {
      tags: [],
      scores: {},
    }),
  ).rejects.toThrow(/恰好包含一张来源/);
});
