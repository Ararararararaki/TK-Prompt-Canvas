import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import {
  objectCatalogIndexSchema,
  objectManifestSchema,
  type ObjectCatalog,
} from "../shared/objects";
import { type Asset } from "../shared/model";
import { AssetRegistry, supported, hashFile } from "./assets";

const digest = (text: string) =>
  crypto.createHash("sha256").update(text).digest("hex").slice(0, 32);
const indexSchema = z.object({
  version: z.literal(1),
  paths: z.array(z.string().min(1).max(32768)).max(30),
});
type Entry = ObjectCatalog["items"][number] & {
  file: string;
  directory: string;
  builtin: boolean;
};

/** One catalog owner. External manifests and pictures are read-only. */
export class ObjectLibraries {
  private entries = new Map<string, Entry>();
  private work: Promise<unknown> = Promise.resolve();
  constructor(
    private root: string,
    private builtin: string,
    private registry: AssetRegistry,
  ) {}
  private get index() {
    return path.join(this.root, "object-libraries.json");
  }
  private async paths() {
    try {
      if ((await fs.stat(this.index)).size > 2 * 1024 * 1024)
        throw Error("物件库索引超过 2MB");
      return indexSchema.parse(
        JSON.parse(await fs.readFile(this.index, "utf8")),
      ).paths;
    } catch (e: any) {
      if (e.code === "ENOENT") return [];
      throw Error("物件库索引无法读取，原件保留：" + String(e));
    }
  }
  private async load(file: string, builtin = false) {
    const absolute = await fs.realpath(file),
      stat = await fs.stat(absolute);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024)
      throw Error("物件清单超过 2MB 或不是文件");
    const manifest = objectManifestSchema.parse(
        JSON.parse(await fs.readFile(absolute, "utf8")),
      ),
      directory = path.dirname(absolute);
    const libraryId = digest(
      builtin ? "builtin:" + manifest.id : absolute.toLowerCase(),
    );
    const entries = manifest.items.map((item) => {
      if (!supported.test(item.file))
        throw Error("不支持的物件图片：" + item.file);
      return {
        key: digest(libraryId + ":" + item.id),
        libraryId,
        name: item.name,
        metadata: item.metadata,
        file: path.join(directory, ...item.file.split(/[\\/]/)),
        directory,
        builtin,
      };
    });
    return {
      library: {
        id: libraryId,
        name: manifest.name,
        count: entries.length,
        source: absolute,
        builtin,
      },
      entries,
    };
  }
  private async builtinFiles() {
    if ((await fs.stat(this.builtin)).size > 2 * 1024 * 1024)
      throw Error("内置物件索引超过 2MB");
    const data = JSON.parse(await fs.readFile(this.builtin, "utf8"));
    if (data.format === "tk-object-library/1") return [this.builtin];
    const index = objectCatalogIndexSchema.parse(data),
      directory = await fs.realpath(path.dirname(this.builtin));
    const files: string[] = [];
    for (const rel of index.manifests) {
      const file = await fs.realpath(path.join(directory, rel));
      const relative = path.relative(directory, file);
      if (
        relative === ".." ||
        relative.startsWith(".." + path.sep) ||
        path.isAbsolute(relative)
      )
        throw Error("内置清单不能越过物件目录");
      files.push(file);
    }
    return files;
  }
  async catalog(): Promise<ObjectCatalog> {
    const result: ObjectCatalog = { libraries: [], items: [], errors: [] },
      entries = new Map<string, Entry>();
    let builtins: string[] = [];
    try {
      builtins = await this.builtinFiles();
    } catch (e) {
      result.errors.push("内置物件库：" + String(e));
    }
    for (const file of [...builtins, ...(await this.paths())]) {
      try {
        const loaded = await this.load(file, builtins.includes(file));
        if (result.libraries.some((l) => l.id === loaded.library.id)) continue;
        if (result.items.length + loaded.entries.length > 20000)
          throw Error("物件总数超过 20,000，请断开或拆分外部库");
        result.libraries.push(loaded.library);
        for (const item of loaded.entries) {
          entries.set(item.key, item);
          const { file: _, directory: __, builtin: ___, ...publicItem } = item;
          result.items.push(publicItem);
        }
      } catch (e) {
        result.errors.push(path.basename(file) + "：" + String(e));
      }
    }
    this.entries = entries;
    return result;
  }
  async add(file: string) {
    const task = this.work.then(async () => {
      // Validate before touching the user-owned list. Never copy or rewrite the pack.
      const loaded = await this.load(file),
        paths = await this.paths();
      if (
        !paths.some(
          (p) =>
            path.resolve(p).toLowerCase() ===
            loaded.library.source.toLowerCase(),
        )
      ) {
        if (paths.length >= 30) throw Error("最多连接 30 个物件库");
        paths.push(loaded.library.source);
        await fs.mkdir(this.root, { recursive: true });
        try {
          const before = await fs.readFile(this.index),
            backup =
              this.index + `.before-${Date.now()}-${crypto.randomUUID()}.bak`;
          await fs.copyFile(this.index, backup, constants.COPYFILE_EXCL);
          if (!(await fs.readFile(backup)).equals(before))
            throw Error("物件库索引备份校验失败");
        } catch (e: any) {
          if (e.code !== "ENOENT") throw e;
        }
        const temp = this.index + "." + crypto.randomUUID() + ".tmp";
        await fs.writeFile(
          temp,
          JSON.stringify({ version: 1, paths }, null, 2),
        );
        await fs.rename(temp, this.index);
      }
      return this.catalog();
    });
    this.work = task.catch(() => {});
    return task;
  }
  private async resolve(key: string) {
    let item = this.entries.get(key);
    if (!item) {
      await this.catalog();
      item = this.entries.get(key);
    }
    if (!item) throw Error("物件不存在，请刷新资源库");
    const file = await fs.realpath(item.file),
      directory = await fs.realpath(item.directory),
      relative = path.relative(directory, file);
    if (
      relative.startsWith(".." + path.sep) ||
      relative === ".." ||
      path.isAbsolute(relative)
    )
      throw Error("物件图片不能越过资源库目录，包括目录链接");
    return { item, file };
  }
  async materialize(key: string): Promise<Asset> {
    const { item, file } = await this.resolve(key);
    const source = await this.registry.register(file),
      id = "obj-" + digest(key + ":" + source.hash);
    const asset: Asset = {
      ...source,
      id,
      name: item.name,
      metadata: item.metadata,
    };
    if (item.builtin) {
      const managed = path.join(
        this.root,
        "library",
        "objects",
        source.hash + path.extname(file).toLowerCase(),
      );
      await fs.mkdir(path.dirname(managed), { recursive: true });
      try {
        await fs.copyFile(file, managed, constants.COPYFILE_EXCL);
      } catch (e: any) {
        if (e.code !== "EEXIST") throw e;
      }
      if ((await hashFile(managed)) !== source.hash)
        throw Error("托管物件摘要不匹配，文件已保留，请检查数据目录");
      asset.path = managed;
      asset.managed = true;
    }
    this.registry.entries.set(id, {
      asset,
      proxy: this.registry.entries.get(source.id)!.proxy,
    });
    return asset;
  }
  async preview(key: string) {
    const { item, file } = await this.resolve(key);
    const asset = await this.registry.register(file);
    const proxy = this.registry.entries.get(asset.id)!.proxy,
      crop = item.metadata.crop;
    if (!crop) return proxy;
    const output = path.join(
      this.root,
      "cache",
      "object-previews",
      digest(asset.hash + JSON.stringify(crop)) + ".png",
    );
    try {
      await fs.access(output);
      return output;
    } catch {}
    const { width, height } = await sharp(proxy).metadata();
    const left = Math.floor(crop[0] * width!),
      top = Math.floor(crop[1] * height!);
    await fs.mkdir(path.dirname(output), { recursive: true });
    const temp = output + "." + crypto.randomUUID() + ".tmp";
    await sharp(proxy)
      .extract({
        left,
        top,
        width: Math.min(
          width! - left,
          Math.max(1, Math.round(crop[2] * width!)),
        ),
        height: Math.min(
          height! - top,
          Math.max(1, Math.round(crop[3] * height!)),
        ),
      })
      .resize(256, 256, { fit: "inside" })
      .png()
      .toFile(temp);
    await fs.rename(temp, output);
    return output;
  }
}
