import { afterEach, expect, it } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { ObjectLibraries } from "../electron/objects";
import { AssetRegistry, hashFile } from "../electron/assets";
import { objectManifestSchema } from "../shared/objects";
const roots: string[] = [];
it("上千物件分包读取仍保留 starter 身份，单纯预览不拷入托管素材", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-catalog-"));
  roots.push(root);
  const registry = new AssetRegistry(root);
  const current = new ObjectLibraries(
    root,
    path.resolve("objects/catalog.json"),
    registry,
  );
  const catalog = await current.catalog();
  expect(catalog.errors).toEqual([]);
  expect(catalog.items.length).toBeGreaterThanOrEqual(1000);
  expect(catalog.libraries).toHaveLength(6);
  const starter = new ObjectLibraries(
    root,
    path.resolve("objects/starter/library.tkassets.json"),
    registry,
  );
  const old = await starter.catalog();
  expect(catalog.items.slice(0, 16).map((i) => i.key)).toEqual(
    old.items.map((i) => i.key),
  );
  expect(
    new Set(catalog.items.map((i) => i.metadata.category)).size,
  ).toBeGreaterThanOrEqual(20);
  await current.preview(catalog.items[0].key);
  await expect(fs.access(path.join(root, "library/objects"))).rejects.toThrow();
});
afterEach(async () => {
  for (const folder of roots.splice(0))
    if (path.dirname(folder) === os.tmpdir())
      await fs.rm(folder, { recursive: true, force: true });
});
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-object-"));
  roots.push(root);
  const pack = path.join(root, "pack");
  await fs.mkdir(pack);
  const image = path.join(pack, "apple.png");
  await sharp({
    create: { width: 80, height: 60, channels: 4, background: "#cd4635" },
  })
    .png()
    .toFile(image);
  const manifest = {
    format: "tk-object-library/1",
    id: "test",
    name: "外部物件",
    items: [
      {
        id: "apple",
        name: "苹果",
        file: "apple.png",
        metadata: {
          description: "a red apple",
          tags: ["苹果", "fruit"],
          provenance: {
            library: "Test",
            source: "fixture",
            license: "test-only",
            author: "test",
          },
        },
      },
    ],
  };
  const file = path.join(pack, "library.tkassets.json");
  await fs.writeFile(file, JSON.stringify(manifest));
  const registry = new AssetRegistry(path.join(root, "data")),
    service = new ObjectLibraries(path.join(root, "data"), file, registry);
  return { root, pack, file, image, manifest, service };
}
it("外部物件可预览并复制语义到项目，重复放置复用来源，源图与清单字节不变", async () => {
  const { service, file, image } = await fixture(),
    before = await fs.readFile(file),
    hash = await hashFile(image);
  const catalog = await service.catalog();
  expect(catalog.errors).toEqual([]);
  expect(catalog.items).toHaveLength(1);
  const asset = await service.materialize(catalog.items[0].key);
  expect(asset.metadata?.description).toBe("a red apple");
  expect(asset.name).toBe("苹果");
  expect(asset.managed).toBe(true);
  expect(asset.path).toContain(path.join("library", "objects"));
  expect((await service.materialize(catalog.items[0].key)).id).toBe(asset.id);
  expect(
    await fs.stat(await service.preview(catalog.items[0].key)),
  ).toBeTruthy();
  expect(await hashFile(image)).toBe(hash);
  expect(await fs.readFile(file)).toEqual(before);
});
it("库清单连接可持久恢复，重复添加去重，错误清单不覆盖索引", async () => {
  const { root, pack, file, manifest } = await fixture(),
    other = path.join(pack, "second.tkassets.json");
  await fs.writeFile(
    other,
    JSON.stringify({ ...manifest, id: "second", name: "第二库" }),
  );
  const service = new ObjectLibraries(
    path.join(root, "catalog"),
    file,
    new AssetRegistry(path.join(root, "data")),
  );
  expect((await service.add(other)).libraries).toHaveLength(2);
  expect((await service.add(other)).libraries).toHaveLength(2);
  const index = path.join(root, "catalog", "object-libraries.json"),
    bytes = await fs.readFile(index);
  await fs.writeFile(other, "{invalid");
  await expect(service.add(other)).rejects.toThrow();
  expect(await fs.readFile(index)).toEqual(bytes);
  const restored = new ObjectLibraries(
    path.join(root, "catalog"),
    file,
    new AssetRegistry(path.join(root, "data2")),
  );
  expect((await restored.catalog()).errors).toHaveLength(1);
});
it("清单拒绝目录穿越、绝对路径、远程链接和重复 ID；源图变化创建新来源", async () => {
  const { manifest, service, image } = await fixture();
  for (const file of [
    "../apple.png",
    "D:/apple.png",
    "/apple.png",
    "https://example.com/a.png",
    "sub\\..\\apple.png",
    "apple.png:stream",
  ])
    expect(() =>
      objectManifestSchema.parse({
        ...manifest,
        items: [{ ...manifest.items[0], file }],
      }),
    ).toThrow();
  expect(() =>
    objectManifestSchema.parse({
      ...manifest,
      items: [manifest.items[0], manifest.items[0]],
    }),
  ).toThrow();
  const key = (await service.catalog()).items[0].key,
    before = await service.materialize(key);
  await sharp({
    create: { width: 80, height: 60, channels: 4, background: "#23ac62" },
  })
    .png()
    .toFile(image);
  expect((await service.materialize(key)).id).not.toBe(before.id);
  await expect(service.materialize("unknown")).rejects.toThrow("不存在");
});
it("目录链接不能越过物件库；内置库在版本目录变化后保持模板 ID 和托管图片", async () => {
  const { root, pack, file, image, manifest, service } = await fixture();
  const item = (await service.catalog()).items[0],
    first = await service.materialize(item.key);
  const next = path.join(root, "new-version");
  await fs.mkdir(next);
  await fs.copyFile(image, path.join(next, "apple.png"));
  await fs.writeFile(
    path.join(next, "library.tkassets.json"),
    JSON.stringify(manifest),
  );
  const moved = new ObjectLibraries(
    path.join(root, "data"),
    path.join(next, "library.tkassets.json"),
    new AssetRegistry(path.join(root, "data")),
  );
  const nextItem = (await moved.catalog()).items[0];
  expect(nextItem.key).toBe(item.key);
  expect((await moved.materialize(nextItem.key)).path).toBe(first.path);
  const outside = path.join(root, "outside");
  await fs.mkdir(outside);
  await fs.copyFile(image, path.join(outside, "apple.png"));
  await fs.symlink(
    outside,
    path.join(pack, "link"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await fs.writeFile(
    file,
    JSON.stringify({
      ...manifest,
      items: [{ ...manifest.items[0], file: "link/apple.png" }],
    }),
  );
  const escaped = (await service.catalog()).items[0];
  await expect(service.materialize(escaped.key)).rejects.toThrow("不能越过");
});
it("随包 16 个真实物件具有完整描述、正确摘要、许可和可用图片", async () => {
  const folder = path.resolve("objects/starter"),
    manifest = objectManifestSchema.parse(
      JSON.parse(
        await fs.readFile(path.join(folder, "library.tkassets.json"), "utf8"),
      ),
    );
  const sources = JSON.parse(
    await fs.readFile(path.join(folder, "sources.json"), "utf8"),
  );
  expect(manifest.items).toHaveLength(16);
  for (const item of manifest.items) {
    expect(item.metadata.description).not.toContain("REVIEW_REQUIRED");
    expect(item.metadata.provenance?.license).toMatch(/CC0|MIT/);
    const file = path.join(folder, item.file),
      source = sources.files.find(
        (entry: { file: string }) =>
          path.basename(entry.file) === path.basename(file),
      );
    expect(await hashFile(file)).toBe(source.sha256);
    const meta = await sharp(file).metadata();
    expect(meta.hasAlpha).toBe(true);
  }
  expect(
    await fs.readFile(path.join(folder, "Microsoft-LICENSE.txt"), "utf8"),
  ).toContain("Microsoft Corporation");
  expect(
    await fs.readFile(path.join(folder, "Kenney-LICENSE.txt"), "utf8"),
  ).toContain("CC0");
});
