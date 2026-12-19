import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import type { CharacterReference } from "../shared/model";
import {
  CHARACTER_LIBRARY,
  characterPrompt,
  type CharacterPlacement,
} from "../shared/characters";
import { responseBytes, type HttpFetch } from "./http";
import { AssetRegistry, MAX_INPUT_PIXELS, hashFile } from "./assets";

const digest = (value: string) =>
  crypto.createHash("sha256").update(value).digest("hex");
export function characterImageUrl(raw: string) {
  const u = new URL(raw);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !["blobs.animadex.net", "animadex.net"].includes(u.hostname) ||
    !u.pathname.startsWith("/Outputs/")
  )
    throw Error("人物预览不是受支持的 Animadex 图片地址");
  return u.href;
}
/** Lazy public-image cache; external transfers share the application's explicit proxy. */
export class CharacterArtwork {
  private pending = new Map<string, Promise<string>>();
  private active = 0;
  private waiters: (() => void)[] = [];
  constructor(
    private root: string,
    private registry: AssetRegistry,
    private fetcher: HttpFetch,
  ) {}
  async preview(ref: Pick<CharacterReference, "thumb">) {
    const url = characterImageUrl(ref.thumb),
      key = digest(url);
    const existing = this.pending.get(key);
    if (existing) return existing;
    const task = this.fetchImage(url, key).finally(() =>
      this.pending.delete(key),
    );
    this.pending.set(key, task);
    return task;
  }
  private async fetchImage(url: string, key: string) {
    const file = path.join(
      this.root,
      "cache",
      "character-previews",
      key + ".png",
    );
    try {
      await fs.access(file);
      return file;
    } catch {}
    if (this.active >= 4) {
      if (this.waiters.length >= 128)
        throw Error("人物预览请求过多，请稍后重试");
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    } else this.active++;
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    try {
      const bytes = await responseBytes(
        await this.fetcher(url, {
          redirect: "error",
          signal: controller.signal,
          headers: { Referer: "https://animadex.net/" },
        }),
        8 * 1024 * 1024,
      );
      const image = sharp(bytes, {
        limitInputPixels: MAX_INPUT_PIXELS,
      }).rotate();
      const output = await image.png().toBuffer();
      await fs.mkdir(path.dirname(file), { recursive: true });
      const temp = file + "." + crypto.randomUUID() + ".tmp";
      await fs.writeFile(temp, output, { flag: "wx" });
      await fs.rename(temp, file);
      return file;
    } finally {
      clearTimeout(timer);
      const next = this.waiters.shift();
      if (next) next();
      else this.active--;
    }
  }
  async materialize(ref: CharacterReference): Promise<CharacterPlacement> {
    let file: string;
    try {
      file = await this.preview(ref);
    } catch (e) {
      return {
        character: ref,
        asset: null,
        warning:
          "人物预览暂不可用，已创建身份区域；可继续扩写。" +
          (e instanceof Error ? e.message : String(e)),
      };
    }
    const original = await this.registry.register(file),
      managed = path.join(
        this.root,
        "library",
        "characters",
        original.hash + ".png",
      );
    await fs.mkdir(path.dirname(managed), { recursive: true });
    try {
      await fs.copyFile(file, managed, constants.COPYFILE_EXCL);
    } catch (e: any) {
      if (e.code !== "EEXIST") throw e;
    }
    if ((await hashFile(managed)) !== original.hash)
      throw Error("人物素材摘要不匹配，原文件保留");
    const asset = {
      ...original,
      id: "char-" + digest(ref.id + ":" + original.hash).slice(0, 32),
      name: ref.name,
      path: managed,
      managed: true,
      metadata: {
        ...characterPrompt(ref),
        category: ref.series,
        layoutLabel: "character" as const,
        preferredSize: 280,
        provenance: {
          library: CHARACTER_LIBRARY,
          source: ref.thumb,
          license: "Source website reference",
          author: "Animadex",
        },
      },
    };
    this.registry.entries.set(asset.id, {
      asset,
      proxy: this.registry.entries.get(original.id)!.proxy,
    });
    return { character: ref, asset };
  }
}
