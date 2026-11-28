import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import {
  loraGroupSchema,
  resolveGroup,
  type LoraGroup,
  type LoraLibrary,
  type LoraResource,
} from "../shared/loras";
import {
  localComfyUrl,
  requestJson,
  responseBytes,
  type HttpFetch,
} from "./http";
import { MAX_INPUT_PIXELS } from "./assets";

const configSchema = z.object({
  version: z.literal(1),
  comfyUrl: z.string(),
  groups: z.array(loraGroupSchema).max(1000),
});
type Internal = LoraResource & { file: string; image: string | null };
const stem = (s: string) =>
  s.replace(/\.(safetensors|ckpt|pt|pth|sft|bin)$/i, "");
const baseName = (s: unknown) =>
  /^(unknown|未知|none|null|undefined)?$/i.test(String(s || "").trim())
    ? "unknown"
    : String(s).trim();

export class LoraService {
  resources = new Map<string, Internal>();
  private state: z.infer<typeof configSchema> | null = null;
  constructor(
    readonly root: string,
    readonly fetcher: HttpFetch,
  ) {}
  private get file() {
    return path.join(this.root, "generation", "library.json");
  }
  async config() {
    if (!this.state) {
      try {
        this.state = configSchema.parse(
          JSON.parse(await fs.readFile(this.file, "utf8")),
        );
      } catch (e: any) {
        if (e.code !== "ENOENT")
          throw Error("LoRA 配置无法读取，原文件保留：" + String(e));
        this.state = {
          version: 1,
          comfyUrl: "http://127.0.0.1:8188",
          groups: [],
        };
      }
    }
    return this.state;
  }
  private async persist() {
    const state = await this.config();
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      await fs.copyFile(
        this.file,
        this.file + `.backup-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
      );
    } catch (e: any) {
      if (e.code !== "ENOENT") throw e;
    }
    const temp = this.file + ".tmp";
    await fs.writeFile(temp, JSON.stringify(state, null, 2));
    await fs.rename(temp, this.file);
  }
  async setUrl(raw: string) {
    const url = localComfyUrl(raw);
    const cfg = await this.config();
    cfg.comfyUrl = url;
    await this.persist();
    this.resources.clear();
    return url;
  }
  async saveGroup(raw: unknown) {
    const parsed = loraGroupSchema.parse(raw),
      cfg = await this.config();
    if (parsed.source !== "canvas")
      throw Error("Toolkit 分组只读，请另存为 Canvas 分组");
    const next = { ...parsed, updated: new Date().toISOString() };
    cfg.groups = cfg.groups.filter((v) => v.id !== next.id);
    cfg.groups.push(next);
    await this.persist();
    return next;
  }
  async removeGroup(id: string) {
    const cfg = await this.config();
    cfg.groups = cfg.groups.filter((v) => v.id !== id);
    await this.persist();
  }
  async library(): Promise<LoraLibrary> {
    const cfg = await this.config(),
      url = cfg.comfyUrl;
    const [scan, meta, stats] = await Promise.all([
      requestJson(this.fetcher, url + "/anima/panel_scan/list"),
      requestJson(this.fetcher, url + "/anima/meta"),
      requestJson(this.fetcher, url + "/system_stats"),
    ]);
    const files = z
        .array(
          z.object({ name: z.string(), path: z.string(), size: z.number() }),
        )
        .max(20000)
        .parse(scan.files),
      warnings: string[] = [];
    this.resources.clear();
    const chunks = files.map((f) => async () => {
      const key = stem(f.name),
        preferences =
          meta.loraMeta?.[key] ??
          meta.loraMeta?.[stem(path.basename(f.name))] ??
          {};
      const id = crypto
        .createHash("sha256")
        .update(url + "\0" + f.name)
        .digest("hex")
        .slice(0, 32);
      const resource: Internal = {
        id,
        path: f.name,
        name: stem(f.name.split(/[\\/]/).at(-1)!),
        bytes: f.size,
        categories: Array.isArray(preferences.categories)
          ? preferences.categories.filter((v: unknown) => typeof v === "string")
          : [],
        baseModel: "unknown",
        trainedWords: [],
        preview: false,
        file: f.path,
        image: null,
      };
      // Only exact sidecars adjacent to a server-listed file are read. No user file is written.
      const base = f.path.slice(0, -path.extname(f.path).length);
      for (const ext of [
        ".preview.png",
        ".preview.jpg",
        ".preview.webp",
        ".png",
        ".jpg",
        ".webp",
      ]) {
        try {
          await fs.access(base + ext);
          resource.image = base + ext;
          break;
        } catch {}
      }
      for (const candidate of [
        base + ".civitai.info",
        f.path + ".civitai.info",
        base + ".metadata.json",
        f.path + ".weilin-info.json",
      ]) {
        try {
          const stat = await fs.stat(candidate);
          if (stat.size > 2 * 1024 * 1024) continue;
          const info = JSON.parse(await fs.readFile(candidate, "utf8"));
          resource.baseModel = baseName(
            info.baseModel ||
              info.base_model ||
              info.base_model_version ||
              resource.baseModel,
          );
          if (Array.isArray(info.trainedWords))
            resource.trainedWords = info.trainedWords.filter(
              (v: unknown) => typeof v === "string",
            );
          if (!resource.image) {
            const image =
              info.previewUrl || info.preview_url || info.images?.[0]?.url;
            if (
              typeof image === "string" &&
              image.startsWith("https://image.civitai.com/")
            )
              resource.image = image;
          }
        } catch {}
      }
      // Metadata headers are small; model tensors are never loaded for browsing.
      if (
        resource.baseModel === "unknown" &&
        f.path.toLowerCase().endsWith(".safetensors")
      ) {
        let handle: Awaited<ReturnType<typeof fs.open>> | undefined;
        try {
          handle = await fs.open(f.path, "r");
          const length = Buffer.alloc(8);
          await handle.read(length, 0, 8, 0);
          const bytes = Number(length.readBigUInt64LE());
          if (bytes > 0 && bytes <= 4 * 1024 * 1024) {
            const header = Buffer.alloc(bytes);
            await handle.read(header, 0, bytes, 8);
            const value = JSON.parse(header.toString()).__metadata__ || {};
            resource.baseModel = baseName(
              value.ss_base_model_version ||
                value.modelspec?.architecture ||
                "unknown",
            );
          }
        } catch {
        } finally {
          await handle?.close();
        }
      }
      resource.preview = !!resource.image;
      try {
        const cached = JSON.parse(
          await fs.readFile(
            path.join(this.root, "generation", "metadata", id + ".json"),
            "utf8",
          ),
        );
        if (cached.path === f.name && cached.bytes === f.size) {
          if (typeof cached.baseModel === "string")
            resource.baseModel = baseName(cached.baseModel);
          if (Array.isArray(cached.trainedWords))
            resource.trainedWords = cached.trainedWords.filter(
              (v: unknown) => typeof v === "string",
            );
          if (
            typeof cached.image === "string" &&
            cached.image.startsWith("https://image.civitai.com/")
          )
            resource.image = cached.image;
          resource.preview = !!resource.image;
        }
      } catch {}
      const override = path.join(
        this.root,
        "generation",
        "preview-overrides",
        id + ".webp",
      );
      try {
        const stat = await fs.stat(override);
        resource.image = override;
        resource.preview = true;
        resource.previewKey = String(stat.mtimeMs);
      } catch {}
      this.resources.set(id, resource);
    });
    let cursor = 0;
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (cursor < chunks.length) await chunks[cursor++]();
      }),
    );
    const resources = [...this.resources.values()]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map(({ file, image, ...r }) => r);
    const groups: LoraGroup[] = [...cfg.groups];
    for (const [i, group] of (Array.isArray(meta.loraGroups)
      ? meta.loraGroups
      : []
    ).entries()) {
      if (
        !group ||
        typeof group.name !== "string" ||
        !Array.isArray(group.loras)
      )
        continue;
      const resolved = resolveGroup(group.loras, resources);
      if (resolved.missing.length)
        warnings.push(`${group.name}：${resolved.missing.join("、")}`);
      groups.push({
        id: "toolkit-" + i,
        name: group.name,
        items: resolved.items,
        updated: "",
        source: "toolkit",
      });
    }
    return {
      resources,
      groups,
      categories: [...new Set(resources.flatMap((r) => r.categories))].sort(),
      comfyVersion: String(stats.system?.comfyui_version || "unknown"),
      url,
      warnings,
    };
  }
  async info(id: string) {
    const r = this.resources.get(id);
    if (!r) throw Error("LoRA 不在当前资源库");
    const cfg = await this.config(),
      data = await requestJson(
        this.fetcher,
        cfg.comfyUrl + "/anima/lora/info?name=" + encodeURIComponent(r.path),
        {},
        45000,
      );
    r.baseModel = baseName(data.baseModel || r.baseModel);
    r.trainedWords = Array.isArray(data.trainedWords)
      ? data.trainedWords.filter((v: unknown) => typeof v === "string")
      : [];
    if (
      typeof data.previewUrl === "string" &&
      data.previewUrl.startsWith("https://image.civitai.com/") &&
      !r.previewKey
    )
      r.image = data.previewUrl;
    r.preview = !!r.image;
    const current = this.resources.get(id);
    if (current && current.path === r.path) Object.assign(current, r);
    const cache = path.join(this.root, "generation", "metadata");
    await fs.mkdir(cache, { recursive: true });
    await fs.writeFile(
      path.join(cache, r.id + ".json"),
      JSON.stringify({
        path: r.path,
        bytes: r.bytes,
        baseModel: r.baseModel,
        trainedWords: r.trainedWords,
        image: r.image,
      }),
    );
    const { file, image, ...safe } = r;
    return safe;
  }
  async preview(id: string) {
    const r = this.resources.get(id);
    if (!r?.image) throw Error("尚无预览图");
    const image = r.image,
      folder = path.join(this.root, "cache", "lora-previews");
    await fs.mkdir(folder, { recursive: true });
    const target = path.join(
      folder,
      crypto
        .createHash("sha256")
        .update(
          image +
            (image.startsWith("https:")
              ? ""
              : String((await fs.stat(image)).mtimeMs)),
        )
        .digest("hex") + ".webp",
    );
    try {
      await fs.access(target);
      return target;
    } catch {}
    let input: Buffer | string = image;
    if (image.startsWith("https:")) {
      let current = image;
      for (let redirect = 0; redirect < 6; redirect++) {
        const response = await this.fetcher(current, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
            Referer: "https://civitai.com/",
          },
          redirect: "manual",
          signal: AbortSignal.timeout(20000),
        });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const next = new URL(response.headers.get("location") || "", current);
          if (
            next.protocol !== "https:" ||
            !["image.civitai.com", "blobs-b2.civitai.com"].includes(
              next.hostname,
            )
          )
            throw Error("预览图片跳转到未允许的地址");
          current = next.href;
          await response.body?.cancel();
          continue;
        }
        input = await responseBytes(response, 16 * 1024 * 1024);
        break;
      }
      if (typeof input === "string") throw Error("预览图片跳转次数过多");
    }
    const buffer = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .autoOrient()
      .resize(360, 480, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    await fs.writeFile(target, buffer);
    return target;
  }
  async setPreview(id: string, file: string) {
    const r = this.resources.get(id);
    if (!r) throw Error("LoRA 不在当前资源库");
    const folder = path.join(this.root, "generation", "preview-overrides");
    await fs.mkdir(folder, { recursive: true });
    const target = path.join(folder, id + ".webp"),
      buffer = await sharp(file, { limitInputPixels: MAX_INPUT_PIXELS })
        .autoOrient()
        .resize(720, 960, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 88 })
        .toBuffer();
    try {
      await fs.copyFile(target, target + ".backup-" + Date.now());
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    await fs.writeFile(target + ".tmp", buffer);
    await fs.rename(target + ".tmp", target);
    r.image = target;
    r.preview = true;
    r.previewKey = String((await fs.stat(target)).mtimeMs);
    const { file: source, image, ...safe } = r;
    return safe;
  }
}
