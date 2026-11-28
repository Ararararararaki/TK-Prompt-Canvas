import { expect, it } from "vitest";
import {
  assetMetadataSchema,
  emptyProject,
  projectSchema,
  type Asset,
} from "../shared/model";
import { execute } from "../shared/scene/commands";
import { nodeFromAsset } from "../shared/scene/assets";
import { compileScene } from "../shared/moss/adapter";
const asset: Asset = {
  id: "apple",
  name: "苹果.png",
  path: "D:/source/apple.png",
  width: 800,
  height: 600,
  hash: "a".repeat(64),
  bytes: 100,
  modified: 1,
  managed: false,
};
const metadata = assetMetadataSchema.parse({
  description: "a red apple with a green leaf",
  tags: ["苹果", "fruit"],
  crop: [0.25, 0, 0.5, 1],
});
it("编辑素材不改变原图身份或已经放置的实例；下一次放置继承新描述", () => {
  const p = emptyProject();
  p.assets.push(asset);
  p.nodes.push(nodeFromAsset(asset, 20, 30));
  const edited = execute(p, {
    kind: "asset-metadata",
    id: asset.id,
    name: "红苹果",
    metadata,
  }).project;
  expect(edited.assets[0]).toMatchObject({
    name: "红苹果",
    path: asset.path,
    hash: asset.hash,
  });
  expect(edited.nodes[0].description).toBe("");
  const instance = nodeFromAsset(edited.assets[0], 100, 200);
  expect(instance).toMatchObject({
    name: "红苹果",
    description: metadata.description,
    entityId: null,
    crop: metadata.crop,
    x: 100,
    y: 200,
    width: 200,
    height: 300,
  });
  expect(p.assets[0].name).toBe("苹果.png");
  expect(edited.audit.at(-1)?.targets).toEqual([asset.id]);
});
it("物件的 caption 与实时 bbox 进入 MOSS；移动后重新编译，不把同源合成一个 Entity", () => {
  const p = emptyProject();
  p.canvas = { width: 1024, height: 1024, background: "#ffffff" };
  p.prompt = "Two apples on a table";
  p.assets.push({ ...asset, metadata });
  p.nodes.push(
    nodeFromAsset(p.assets[0], 100, 200),
    nodeFromAsset(p.assets[0], 400, 200),
  );
  const first = compileScene(p);
  expect(first.draft.items).toHaveLength(2);
  expect(first.draft.items[0]).toEqual({
    label: "object",
    caption: metadata.description,
    bbox: [100, 200, 300, 500],
  });
  expect(first.prompt).toBeTruthy();
  p.nodes[0].x = 160;
  expect(compileScene(p).draft.items[0].bbox).toEqual([160, 200, 360, 500]);
  expect(
    projectSchema.parse(JSON.parse(JSON.stringify(p))).assets[0].metadata,
  ).toEqual(metadata);
});
it("无描述的老素材仍保持空值，编译提示缺少描述；非法裁切与标签不能进入项目", () => {
  const p = emptyProject();
  p.assets.push(asset);
  p.nodes.push(nodeFromAsset(asset));
  expect(compileScene(p).issues.some((v) => v.level === "error")).toBe(true);
  expect(() => assetMetadataSchema.parse({ crop: [0.7, 0, 0.8, 1] })).toThrow();
  expect(() =>
    execute(p, { kind: "asset-metadata", id: "missing", name: "x", metadata }),
  ).toThrow("素材不存在");
});
it("小物件按模板尺寸放置，像素裁切仍引用原图而不改写图片", () => {
  const a = {
    ...asset,
    width: 128,
    height: 128,
    metadata: assetMetadataSchema.parse({
      description: "a small plant",
      crop: [0.25, 0.25, 0.125, 0.25],
      preferredSize: 160,
    }),
  };
  const n = nodeFromAsset(a);
  expect([n.width, n.height]).toEqual([80, 160]);
  expect(n.crop).toEqual([0.25, 0.25, 0.125, 0.25]);
  expect(n.sourceAssetId).toBe(asset.id);
});
