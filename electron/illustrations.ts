import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { type Asset, type Material } from "../shared/model";
import type { AssetRegistry } from "./assets";

const schema = z
  .array(
    z.object({
      id: z.number().int().positive(),
      category: z.enum(["表情", "服装", "背景", "动作", "光影", "构图"]),
      name: z.string().min(1).max(60),
      tags: z
        .array(z.string().regex(/^[a-z0-9_()-]{1,90}$/))
        .min(1)
        .max(20),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      ext: z.enum(["jpeg", "png", "webp"]),
      width: z.number().int().positive().max(5000),
      height: z.number().int().positive().max(5000),
    }),
  )
  .max(3000);

// The catalog indexes local sample files, never arbitrary paths or remote URLs.
export async function illustrations(registry: AssetRegistry) {
  const folder = path.join(registry.root, "library", "safebooru-v1");
  const raw = await fs
    .readFile(path.join(folder, "catalog.json"), "utf8")
    .catch((e) => {
      if (e.code !== "ENOENT") throw e;
      return "[]";
    });
  const rows = schema.parse(JSON.parse(raw));
  const results: { card: Material; assets: Asset[] }[] = [];
  const numbers = new Map<string, number>();
  for (const r of rows) {
    const file = path.join(folder, r.id + "." + r.ext);
    const stat = await fs.lstat(file).catch(() => null);
    if (!stat?.isFile() || stat.size > 6000000) continue;
    const id = "sb-" + r.id + "-" + r.sha256.slice(0, 16);
    const source =
      "https://safebooru.org/index.php?page=post&s=view&id=" + r.id;
    const index = (numbers.get(r.name) ?? 0) + 1;
    numbers.set(r.name, index);
    const name = r.name + " " + String(index).padStart(2, "0");
    const text = r.tags.map((t) => t.replaceAll("_", " ")).join(", ");
    const asset: Asset = {
      id,
      name,
      path: file,
      width: r.width,
      height: r.height,
      hash: r.sha256,
      bytes: stat.size,
      modified: stat.mtimeMs,
      managed: false,
      inLibrary: false,
      metadata: {
        category: r.category,
        layoutLabel: "reference",
        description: text,
        tags: r.tags,
        provenance: {
          source,
          library: "Safebooru",
          author: "见原帖",
          license: "仅供参考，版权归原作者",
        },
      },
    };
    if (!registry.entries.has(id))
      registry.entries.set(id, { asset, proxy: file });
    results.push({
      assets: [asset],
      card: {
        id,
        name,
        text,
        assetId: id,
        imageInput: false,
        categories: [r.category],
        note: source,
        starred: false,
        updated: stat.mtimeMs,
      },
    });
  }
  return results;
}
