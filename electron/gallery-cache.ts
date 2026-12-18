import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { GalleryPage } from "../shared/gallery";

const itemSchema = z.object({
  key: z.string().regex(/^[a-f0-9]{32}$/),
  name: z.string().max(400),
  tags: z.array(z.string().max(100)).max(1000),
  tagGroups:z.record(z.string(),z.array(z.string().max(100)).max(1000)).optional(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});
const pictureSchema = z.object({
  host: z.string().max(2000),
  source: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
  sourceLabel: z.string().max(200),
  origin: z.string().max(8192),
  preview: z.string().url().max(8192),
  sample: z.string().url().max(8192).optional(),
  full: z.string().url().max(8192),
  item: itemSchema,
  prompt: z.string().max(100000).nullish(),
});
export type GalleryPicture = z.infer<typeof pictureSchema>;
const snapshotSchema = z.object({
  version: z.literal(1),
  page: z.object({
    items: z.array(itemSchema).max(3000),
    received:z.number().optional(),total:z.number().optional(),warning:z.string().optional(),
    next: z.string().max(800).nullable(),
    queryUsed: z.string().max(250).optional(),
  }),
  pictures: z.array(pictureSchema).max(3000),
});

/** Only metadata for pages the user actually opened; never downloads originals. */
export class GalleryPageCache {
  private root: string;
  constructor(root: string) {
    this.root = path.join(root, "cache", "gallery");
  }

  key(input: unknown) {
    return crypto
      .createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex");
  }

  private async read(file: string) {
    try {
      if ((await fs.stat(file)).size > 4 * 1024 * 1024) return null;
      return JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      return null;
    }
  }

  async page(key: string) {
    const parsed = snapshotSchema.safeParse(
      await this.read(path.join(this.root, "pages", key + ".json")),
    );
    return parsed.success ? parsed.data : null;
  }

  async picture(key: string) {
    const parsed = pictureSchema.safeParse(
      await this.read(path.join(this.root, "pictures", key + ".json")),
    );
    return parsed.success && parsed.data.item.key === key ? parsed.data : null;
  }

  async save(key: string, page: GalleryPage, pictures: GalleryPicture[]) {
    const snapshot = snapshotSchema.parse({ version: 1, page, pictures });
    const pages = path.join(this.root, "pages");
    const images = path.join(this.root, "pictures");
    await Promise.all([
      fs.mkdir(pages, { recursive: true }),
      fs.mkdir(images, { recursive: true }),
    ]);
    const write = async (file: string, value: unknown) => {
      const temp = file + "." + crypto.randomUUID() + ".tmp";
      try {
        await fs.writeFile(temp, JSON.stringify(value), { flag: "wx" });
        await fs.rename(temp, file);
      } finally {
        await fs.rm(temp, { force: true }).catch(() => {});
      }
    };
    await Promise.all(
      pictures.map((picture) =>
        write(path.join(images, picture.item.key + ".json"), picture),
      ),
    );
    await write(path.join(pages, key + ".json"), snapshot);
  }
}
