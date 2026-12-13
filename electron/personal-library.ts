import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { assetSchema, materialSchema, type Asset } from "../shared/model";
import { AssetRegistry } from "./assets";

const catalog = z.array(
  z.object({ card: materialSchema, assets: z.array(assetSchema) }),
);
export class PersonalLibrary {
  private queue: Promise<void> = Promise.resolve();
  private file: string;
  constructor(private registry: AssetRegistry) {
    this.file = path.join(registry.root, "library", "personal.json");
  }
  private async read() {
    try {
      return catalog.parse(JSON.parse(await fs.readFile(this.file, "utf8")));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
  }
  async list() {
    await this.queue;
    const rows = await this.read();
    for (const { assets } of rows)
      for (const a of assets) {
        if (!this.registry.entries.has(a.id))
          await this.registry.register(a.path, a).catch(() => undefined);
      }
    return rows;
  }
  private change(fn: (items: z.infer<typeof catalog>) => Promise<void>) {
    const next = this.queue.then(async () => {
      const items = await this.read();
      await fn(items);
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const temp = this.file + "." + crypto.randomUUID() + ".tmp";
      await fs.writeFile(temp, JSON.stringify(catalog.parse(items)), {
        flag: "wx",
      });
      await fs.rename(temp, this.file);
    });
    this.queue = next.catch(() => {});
    return next;
  }
  save(raw: unknown) {
    const card = materialSchema.parse(raw);
    return this.change(async (items) => {
      const previous = items.find((i) => i.card.id === card.id);
      const assets: Asset[] = [],
        map = new Map<string, string>();
      async function copy(registry: AssetRegistry, id: string) {
        if (!map.has(id)) {
          const a =
            previous?.assets.find((a) => a.id === id) ??
            (await registry.saveCopy(id));
          assets.push({ ...a, inLibrary: false });
          map.set(id, a.id);
        }
        return map.get(id)!;
      }
      if (card.assetId) card.assetId = await copy(this.registry, card.assetId);
      for (const n of card.recipe?.node.nodes ?? []) {
        if (n.coverAssetId)
          n.coverAssetId = await copy(this.registry, n.coverAssetId);
        if (n.kind === "reference" && n.source.kind === "image")
          n.source.assetId = await copy(this.registry, n.source.assetId);
      }
      const found = items.findIndex((i) => i.card.id === card.id);
      if (found >= 0) items.splice(found, 1);
      items.unshift({ card, assets });
    });
  }
  remove(raw: unknown) {
    const id = z.string().parse(raw);
    return this.change(async (rows) => {
      const i = rows.findIndex((r) => r.card.id === id);
      if (i >= 0) rows.splice(i, 1);
    });
  }
}
