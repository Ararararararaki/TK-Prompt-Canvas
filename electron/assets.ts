import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { createReadStream } from "node:fs";
import sharp from "sharp";
import type { Asset, Crop } from "../shared/model";
// Keep libvips from retaining Windows file handles after generating a proxy.
// Sources remain editable in other apps, and replacement is detected by hash.
sharp.cache({ files: 0 });
/** ~268 MP ceiling (matching sharp/libvips default) so high-res gallery illustrations and long comic strips import cleanly while still guarding against decompression bombs. */
export const MAX_INPUT_PIXELS = 256 * 1024 * 1024;
export function formatImageDecodeError(error: unknown): Error {
  const text = error instanceof Error ? error.message : String(error);
  if (/exceeds pixel limit/i.test(text))
    return Error("图片像素尺寸过大（超过 2.68 亿像素上限）");
  return error instanceof Error ? error : Error(text);
}
export const supported = /\.(png|jpe?g|webp|gif|tiff?|avif|bmp)$/i;
export async function hashFile(file: string) {
  const hash = crypto.createHash("sha256");
  for await (const data of createReadStream(file)) hash.update(data);
  return hash.digest("hex");
}
export class AssetRegistry {
  entries = new Map<string, { asset: Asset; proxy: string }>();
  constructor(readonly root: string) {}
  async register(file: string, existing?: Asset): Promise<Asset> {
    const absolute = path.resolve(file);
    if (!supported.test(absolute)) throw Error("不支持的图片格式");
    const stat = await fs.stat(absolute);
    if (!stat.isFile() || stat.size > 256 * 1024 * 1024)
      throw Error("图片超过 256MB 或不是文件");
    const meta = await sharp(absolute, {
      limitInputPixels: MAX_INPUT_PIXELS,
    })
      .metadata()
      .catch((error) => {
        throw formatImageDecodeError(error);
      });
    if (!meta.width || !meta.height) throw Error("无法识别图片尺寸");
    const oriented = (meta.orientation ?? 0) >= 5;
    const hash = await hashFile(absolute);
    const registered = [...this.entries.values()].find(
      (e) => e.asset.path === absolute && e.asset.hash === hash,
    )?.asset;
    const a: Asset = existing ??
      (registered && {...registered, libraryFolder:undefined, inLibrary:undefined}) ?? {
        id: crypto.randomUUID(),
        name: path.basename(absolute),
        path: absolute,
        width: oriented ? meta.height : meta.width,
        height: oriented ? meta.width : meta.height,
        hash,
        bytes: stat.size,
        modified: stat.mtimeMs,
        managed: false,
      };
    // Existing project crops refer to the saved oriented dimensions. Changed files
    // remain offline until the user explicitly imports the replacement.
    if (existing && hash !== existing.hash) throw Error("源文件已变化");
    const folder = path.join(this.root, "cache", "proxies");
    await fs.mkdir(folder, { recursive: true });
    const proxy = path.join(folder, hash + ".png");
    try {
      await fs.access(proxy);
    } catch {
      const temp = proxy + "." + crypto.randomUUID() + ".tmp";
      await sharp(absolute, { limitInputPixels: MAX_INPUT_PIXELS })
        .autoOrient()
        .resize(2048, 2048, { fit: "inside", withoutEnlargement: true })
        .png()
        .toFile(temp)
        .catch((error) => {
          throw formatImageDecodeError(error);
        });
      await fs.rename(temp, proxy);
    }
    this.entries.set(a.id, { asset: a, proxy });
    return a;
  }
  async importFiles(files: string[]) {
    const assets: Asset[] = [],
      errors: string[] = [];
    if (files.length > 20000)
      throw Error("单次最多导入 20,000 张图片，请分批导入");
    for (const file of files) {
      try {
        assets.push(await this.register(file));
      } catch (e) {
        errors.push(
          `${path.basename(file)}：${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    return { assets, errors };
  }
  async restore(assets: Asset[]) {
    const missing: string[] = [],
      changed: string[] = [];
    for (const a of assets) {
      this.entries.delete(a.id);
      try {
        await this.register(a.path, a);
      } catch (e) {
        if (e instanceof Error && e.message === "源文件已变化")
          changed.push(a.name);
        else missing.push(a.name);
      }
    }
    return { missing, changed };
  }
  async original(id: string) {
    const entry = this.entries.get(id);
    if (!entry) throw Error("素材离线");
    if ((await hashFile(entry.asset.path)) !== entry.asset.hash) {
      this.entries.delete(id);
      throw Error("源文件已变化，请重新导入");
    }
    return entry.asset.path;
  }
  async fromPng(buffer: Buffer) {
    if (buffer.length > 64 * 1024 * 1024) throw Error("剪贴板图像超过 64MB");
    const folder = path.join(this.root, "library", "clipboard");
    await fs.mkdir(folder, { recursive: true });
    const file = path.join(
      folder,
      `剪贴板-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.png`,
    );
    await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .autoOrient()
      .png()
      .toFile(file)
      .catch((error) => {
        throw formatImageDecodeError(error);
      });
    const asset = await this.register(file);
    asset.managed = true;
    return { assets: [asset], errors: [] };
  }
  async saveCopy(assetId: string, crop?: Crop, name?: string): Promise<Asset> {
    const entry = this.entries.get(assetId);
    if (!entry) throw Error("素材离线，无法另存到素材库");
    const sourcePath = await this.original(assetId);
    const meta = await sharp(sourcePath, {
      limitInputPixels: MAX_INPUT_PIXELS,
    })
      .metadata()
      .catch((error) => {
        throw formatImageDecodeError(error);
      });
    const oriented = (meta.orientation ?? 0) >= 5;
    const width = oriented ? meta.height : meta.width;
    const height = oriented ? meta.width : meta.height;
    if (!width || !height) throw Error("无法识别源图尺寸");
    const folder = path.join(this.root, "library", "saved");
    await fs.mkdir(folder, { recursive: true });
    const baseName = (name?.trim() || entry.asset.name)
      .replace(/\.[^.\\/]+$/, "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .slice(0, 120);
    const file = path.join(
      folder,
      `${baseName || "节点图片"}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.png`,
    );
    let pipeline = sharp(sourcePath, {
      limitInputPixels: MAX_INPUT_PIXELS,
    }).autoOrient();
    if (
      crop &&
      (crop[0] > 0.0005 ||
        crop[1] > 0.0005 ||
        crop[2] < 0.9995 ||
        crop[3] < 0.9995)
    ) {
      const left = Math.max(0, Math.min(width - 1, Math.round(crop[0] * width)));
      const top = Math.max(0, Math.min(height - 1, Math.round(crop[1] * height)));
      const extractWidth = Math.max(
        1,
        Math.min(width - left, Math.round(crop[2] * width)),
      );
      const extractHeight = Math.max(
        1,
        Math.min(height - top, Math.round(crop[3] * height)),
      );
      pipeline = pipeline.extract({
        left,
        top,
        width: extractWidth,
        height: extractHeight,
      });
    }
    await pipeline.png().toFile(file);
    const created = await this.register(file);
    const displayName = (name?.trim() || entry.asset.name).slice(0, 500);
    const asset: Asset = {
      ...created,
      name: displayName.endsWith(".png") ? displayName : `${displayName}.png`,
      managed: true,
      metadata: entry.asset.metadata
        ? {
            ...entry.asset.metadata,
            crop: undefined,
          }
        : undefined,
    };
    const saved = this.entries.get(asset.id);
    if (saved) this.entries.set(asset.id, { ...saved, asset });
    return asset;
  }
}
