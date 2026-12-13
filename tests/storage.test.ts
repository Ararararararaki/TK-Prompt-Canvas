import { afterAll, describe, it, expect } from "vitest";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { emptyProject } from "../shared/model";
import { readProject, writeProject } from "../electron/persistence";
import { AssetRegistry, hashFile } from "../electron/assets";
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "tk-canvas-storage-"));
afterAll(() => {
  const target = fs.realpathSync(folder);
  if (path.dirname(target) === fs.realpathSync(os.tmpdir()))
    fs.rmSync(target, { recursive: true, force: true });
});
describe("SQLite 和只读源图安全", () => {
  it("大目录按修订字节预算保留历史，最新场景仍可完整读取", () => {
    const file = path.join(folder, "catalog-budget.tkcanvas"),
      p = emptyProject();
    p.assets = Array.from({ length: 3000 }, (_, i) => ({
      id: "asset-" + i,
      name: "目录图片".repeat(90),
      path: "D:/" + "nested/".repeat(50) + i + ".png",
      width: 80,
      height: 60,
      hash: "a".repeat(64),
      bytes: 120,
      modified: 1,
      managed: false,
    }));
    for (let i = 0; i < 12; i++) {
      p.prompt = "catalog revision " + i;
      writeProject(file, p);
    }
    const db = new DatabaseSync(file, { readOnly: true });
    const sum = Number(
        db
          .prepare(
            "SELECT sum(length(CAST(document AS BLOB))) AS bytes FROM revisions",
          )
          .get()?.bytes,
      ),
      count = Number(
        db.prepare("SELECT count(*) AS count FROM revisions").get()?.count,
      );
    db.close();
    expect(sum).toBeLessThanOrEqual(32 * 1024 * 1024);
    expect(count).toBeLessThan(12);
    expect(readProject(file).assets).toHaveLength(3000);
    expect(readProject(file).prompt).toBe("catalog revision 11");
  });
  it.each([1, 2, 3, 4, 5, 6, 7])(
    "v%s 只读升级，首次写入 v8 前保留逐字节完整备份",
    (version) => {
      const file = path.join(folder, `legacy-${version}.tkcanvas`),
        p = emptyProject();
      const { promptGraph, ...legacy } = p;
      const old = { ...legacy, schemaVersion: version };
      const db = new DatabaseSync(file);
      db.exec(
        `CREATE TABLE revisions(id INTEGER PRIMARY KEY,saved_at TEXT NOT NULL,document TEXT NOT NULL); PRAGMA user_version=${version};`,
      );
      db.prepare("INSERT INTO revisions(saved_at,document) VALUES(?,?)").run(
        "legacy",
        JSON.stringify(old),
      );
      db.close();
      const bytes = fs.readFileSync(file),
        migrated = readProject(file);
      expect(migrated.schemaVersion).toBe(8);
      expect(migrated.promptGraph).toEqual(promptGraph);
      expect(fs.readFileSync(file)).toEqual(bytes);
      writeProject(file, migrated);
      const backups = fs
        .readdirSync(folder)
        .filter((n) => n.startsWith(`legacy-${version}.tkcanvas.before-v8-`));
      expect(backups).toHaveLength(1);
      expect(fs.readFileSync(path.join(folder, backups[0]))).toEqual(bytes);
      const updated = new DatabaseSync(file, { readOnly: true });
      expect(updated.prepare("PRAGMA user_version").get()?.user_version).toBe(
        8,
      );
      updated.close();
    },
  );
  it("保留 20 次完整修订，错误输入不会覆盖已保存状态", () => {
    const file = path.join(folder, "项目.tkcanvas"),
      p = emptyProject();
    for (let i = 0; i < 23; i++) {
      p.prompt = "revision-" + i;
      writeProject(file, p);
    }
    expect(readProject(file).prompt).toBe("revision-22");
    const bytes = fs.readFileSync(file);
    expect(() =>
      writeProject(file, { ...p, canvas: { ...p.canvas, width: NaN } }),
    ).toThrow();
    expect(fs.readFileSync(file)).toEqual(bytes);
    const db = new DatabaseSync(file);
    expect(
      (db.prepare("SELECT COUNT(*) AS n FROM revisions").get() as { n: number })
        .n,
    ).toBe(20);
    expect(db.prepare("PRAGMA integrity_check").get()).toEqual({
      integrity_check: "ok",
    });
    db.close();
  });
  it("未知数据库拒绝写入且字节保持不变", () => {
    const file = path.join(folder, "other.sqlite"),
      db = new DatabaseSync(file);
    db.exec(
      "CREATE TABLE valuable(value TEXT); INSERT INTO valuable VALUES('keep');",
    );
    db.close();
    const before = fs.readFileSync(file);
    expect(() => writeProject(file, emptyProject())).toThrow("未知数据库");
    expect(fs.readFileSync(file)).toEqual(before);
  });
  it("最新修订损坏时只读回退到完整修订", () => {
    const file = path.join(folder, "recover.tkcanvas"),
      p = emptyProject();
    p.prompt = "valid";
    writeProject(file, p);
    const db = new DatabaseSync(file);
    db.prepare("INSERT INTO revisions(saved_at,document) VALUES(?,?)").run(
      "invalid",
      "{broken",
    );
    db.close();
    const before = fs.readFileSync(file);
    expect(readProject(file).prompt).toBe("valid");
    expect(fs.readFileSync(file)).toEqual(before);
  });
  it("EXIF 方向、显示代理和原图校验使用一致坐标", async () => {
    const file = path.join(folder, "方向.jpg");
    await sharp({
      create: { width: 40, height: 80, channels: 3, background: "#87aabb" },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toFile(file);
    const hash = await hashFile(file),
      registry = new AssetRegistry(path.join(folder, "data")),
      asset = await registry.register(file);
    expect([asset.width, asset.height]).toEqual([80, 40]);
    const meta = await sharp(registry.entries.get(asset.id)!.proxy).metadata();
    expect([meta.width, meta.height]).toEqual([80, 40]);
    expect(await registry.original(asset.id)).toBe(file);
    expect(await hashFile(file)).toBe(hash);
    await sharp({
      create: { width: 40, height: 80, channels: 3, background: "#ffeecc" },
    })
      .jpeg()
      .toFile(file);
    await expect(registry.original(asset.id)).rejects.toThrow("已变化");
    expect(registry.entries.has(asset.id)).toBe(false);
    expect((await registry.restore([asset])).changed).toEqual([asset.name]);
  });
  it("离线源图不会残留有效注册；损坏文件返回逐项错误", async () => {
    const file = path.join(folder, "managed.png"),
      registry = new AssetRegistry(path.join(folder, "data"));
    const png = await sharp({
      create: { width: 20, height: 20, channels: 4, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    fs.writeFileSync(file, png);
    const asset = await registry.register(file);
    fs.unlinkSync(file);
    expect((await registry.restore([asset])).missing).toEqual([asset.name]);
    expect(registry.entries.has(asset.id)).toBe(false);
    const bad = path.join(folder, "broken.png");
    fs.writeFileSync(bad, "not an image");
    expect((await registry.importFiles([bad])).errors).toHaveLength(1);
    expect((await registry.fromPng(png)).assets[0].managed).toBe(true);
  });
});
