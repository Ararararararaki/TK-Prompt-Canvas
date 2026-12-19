import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { assetSchema, materialSchema, type Asset } from "../shared/model";
import type { CharacterArtwork } from "./character-artwork";
import { AssetRegistry } from "./assets";

const catalog = z.array(
  z.object({
    card: materialSchema,
    assets: z.array(assetSchema),
    imported: z.string().optional(),
  }),
);
// Compare the original image IDs before saveCopy assigns private IDs.
function signature({
  id,
  updated,
  starred,
  ...content
}: z.infer<typeof materialSchema>) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(content))
    .digest("hex");
}
export class PersonalLibrary {
  private queue: Promise<void> = Promise.resolve();
  private file: string;
  constructor(private registry: AssetRegistry, private artwork?: Pick<CharacterArtwork, "preview">) {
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
  private change(
    fn: (items: z.infer<typeof catalog>) => Promise<void | false>,
  ) {
    const next = this.queue.then(async () => {
      const items = await this.read();
      if ((await fn(items)) === false) return;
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
  async importCard(raw: unknown) {
    // The preview URL is transient. Persist a managed cover, never a cache path.
    const { characterThumb, ...card } = materialSchema.extend({
      characterThumb: z.string().max(2000).optional(),
    }).parse(raw);
    if (!card.text.trim() && !card.assetId && !card.recipe)
      throw Error("请先添加图片、填写正文或生成节点结果");
    let added = false;
    await this.save(
      { ...card, id: crypto.randomUUID(), updated: Date.now() },
      () => {
        added = true;
      },
      characterThumb,
    );
    return added;
  }
  save(raw: unknown, onImport?: () => void, characterThumb?: string) {
    const card = materialSchema.parse(raw);
    return this.change(async (items) => {
      const key = signature(card);
      const duplicate = onImport && items.find((i) => i.imported === key || signature(i.card) === key);
      const cover = !card.assetId && characterThumb;
      if (duplicate && (!cover || duplicate.card.assetId)) return false as const;
      const previous = duplicate || items.find((i) => i.card.id === card.id);
      if (duplicate) Object.assign(card, duplicate.card);
      if (cover && this.artwork) {
        const file = await this.artwork.preview({ thumb: cover });
        card.assetId = (await this.registry.register(file)).id;
      }
      const imported = onImport
        ? key
        : previous && signature(previous.card) === key
          ? previous.imported
          : undefined;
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
      items.unshift({ card, assets, imported });
      onImport?.();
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
