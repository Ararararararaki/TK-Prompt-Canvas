import { seriesLabel, seriesSearchNames } from "../shared/character-localization";
import { it, expect } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { CharacterCatalog } from "../electron/characters";
import {
  CharacterArtwork,
  characterImageUrl,
} from "../electron/character-artwork";
import { AssetRegistry } from "../electron/assets";
import { characterPrompt } from "../shared/characters";
import { creationCharacterQuery } from "../shared/creation";
import { characterReferenceSchema } from "../shared/model";

it("local character pages filter names, aliases, series and traits without downloading pictures or rewriting the source", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-person-library-"));
  try {
    const rows = Array.from({ length: 48 }, (_, i) => ({
      s: `person_${i}_(work)`,
      n: `Person ${i}`,
      cn: i < 30 ? "Work A" : "Work B",
      g: ["pink hair", "halo"],
      i: "https://blobs.animadex.net/Outputs/thumbs/test.webp",
    }));
    const file = path.join(root, "people.json"),
      bytes = Buffer.from(JSON.stringify(rows));
    await fs.writeFile(file, bytes);
    let calls = 0;
    const service = new CharacterCatalog(
      root,
      async () => {
        calls++;
        throw Error("offline");
      },
      async () => "http://127.0.0.1:8188",
    );
    await service.connect(file);
    const first = await service.browse({ limit: 40 });
    expect(first.items).toHaveLength(40);
    expect(first.total).toBe(48);
    expect(first.series).toHaveLength(2);
    const second = await service.browse({ offset: 40, limit: 40 });
    expect(second.items).toHaveLength(8);
    expect(
      new Set([...first.items, ...second.items].map((i) => i.key)).size,
    ).toBe(48);
    expect(
      (await service.browse({ query: "pink hair, halo", series: "Work B" }))
        .total,
    ).toBe(18);
    expect((await service.browse({ query: "missing" })).status).toBe("empty");
    expect(calls).toBe(0);
    expect(await fs.readFile(file)).toEqual(bytes);
    const remote = await service.browse({ online: true });
    expect(remote.status).toBe("error");
    expect(remote.messages[0]).toContain("offline");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
it("real PNG artwork is lazy, de-duplicated, cached for offline use and materialized only when placed", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-person-artwork-"));
  try {
    const png = await fs.readFile(
      path.resolve("objects/starter/images/chair.png"),
    );
    let calls = 0;
    const registry = new AssetRegistry(root),
      artwork = new CharacterArtwork(root, registry, async () => {
        calls++;
        return new Response(png);
      });
    const file = path.join(root, "people.json");
    await fs.writeFile(
      file,
      JSON.stringify([
        {
          s: "hoshino_(blue_archive)",
          n: "Hoshino",
          cn: "Blue Archive",
          g: ["pink hair", "white shirt"],
          t: "hoshino (blue archive), blue archive",
          i: "https://blobs.animadex.net/Outputs/thumbs/hoshino.webp",
        },
      ]),
    );
    const service = new CharacterCatalog(
      root,
      async () => {
        throw Error("Should remain local");
      },
      async () => "http://127.0.0.1:8188",
      artwork,
    );
    await service.connect(file);
    const page = await service.browse({});
    expect(calls).toBe(0);
    const key = page.items[0].key;
    const [a, b] = await Promise.all([
      service.preview(key),
      service.preview(key),
    ]);
    expect(a).toBe(b);
    expect(calls).toBe(1);
    await expect(fs.stat(path.join(root, "library"))).rejects.toThrow();
    const item = await service.materialize(key);
    expect(item.asset?.managed).toBe(true);
    expect(item.asset?.metadata?.tags).toContain("hoshino_(blue_archive)");
    expect(item.asset?.metadata?.description).toContain("pink_hair");
    expect(calls).toBe(1);
    const offline = new CharacterArtwork(root, registry, async () => {
      throw Error("Network unavailable");
    });
    expect((await offline.materialize(item.character)).asset?.id).toBe(
      item.asset?.id,
    );
    expect(characterPrompt(item.character).tags).toContain("blue_archive");
    expect(creationCharacterQuery("让她在椅子上喝茶")).toBe("");
    expect(() =>
      characterImageUrl("https://127.0.0.1/Outputs/x.png"),
    ).toThrow();
    expect(() => characterImageUrl("file:///C:/x.png")).toThrow();
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
it("综合姓名查询优先标准身份，找不到时继续读取本地，显式本地模式不联查", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-person-name-"));
  try {
    const file = path.join(root, "local.json"),
      catalog = new CharacterCatalog(
        root,
        async () => {
          throw Error("must use the existing lookup and local file");
        },
        async () => "http://127.0.0.1:8188",
      ),
      ref = characterReferenceSchema.parse({
        id: "denia_(wuthering_waves)",
        name: "Denia",
        aliases: ["达妮娅"],
        series: "Wuthering Waves",
        source: "danbooru",
      }),
      localPreview = "https://blobs.animadex.net/Outputs/thumbs/known.webp",
      queries: string[] = [];
    await fs.writeFile(
      file,
      JSON.stringify([
        { s: "denial_(other)", n: "Denial", cn: "Other" },
        {
          s: ref.id,
          n: "Denia (Wuthering Waves)",
          cn: ref.series,
          i: localPreview,
          name_zh: "達妮婭",
        },
      ]),
    );
    await catalog.connect(file);
    const canonical = async (query: string) => {
      queries.push(query);
      return {
        results: query === "达妮娅" || query === "Denia" ? [ref] : [],
        status: "ready" as const,
        messages: [],
      };
    };
    for (const query of ["达妮娅", "Denia"]) {
      const page = await catalog.browse({ query, auto: true }, canonical);
      expect(page.source).toBe("Danbooru");
      expect(page.items.map((item) => item.character.id)).toEqual([ref.id]);
      expect(page.items[0].character).toMatchObject({
        source: "danbooru",
        thumb: localPreview,
        name: "Denia (Wuthering Waves)",
        aliases: ["达妮娅", "達妮婭"],
      });
    }
    const offline = await catalog.browse(
      { query: "Denial", auto: true },
      canonical,
    );
    expect(offline.items[0].character.source).toBe("local");
    const local = await catalog.browse({ query: "Denia" }, canonical);
    expect(local.items[0].character.id).toBe("denial_(other)");
    const traditional = await catalog.browse({ query: "達妮婭" }, canonical);
    expect(traditional.items[0].character.id).toBe(ref.id);
    expect(queries).toEqual(["达妮娅", "Denia", "Denial"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

it("Chinese work and character names are display/search metadata, not canonical identities", async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"tk-person-zh-"));
  try{
    const file=path.join(root,"index.json");
    await fs.mkdir(path.join(root,"data"));
    await fs.writeFile(path.join(root,"data","danbooru_tags_zh.json"),JSON.stringify({"alice_(arknights)":"测试艾丽丝","bob_(endfield)":"测试鲍勃"}));
    await fs.writeFile(file,JSON.stringify([
      {s:"alice_(arknights)",n:"Alice",cn:"Arknights",t:"alice (arknights), arknights"},
      {s:"bob_(endfield)",n:"Bob",cn:"Arknights: Endfield",t:"bob (endfield), arknights: endfield"},
      {s:"person_other",n:"Other",cn:"Unknown test work"},
      {s:"person_original",n:"Original person",cn:"Original"},
      {s:"person_genshin",n:"Genshin person",cn:"Genshin Impact"}
    ]));
    const service=new CharacterCatalog(root,async()=>{throw Error("unexpected network");},async()=> "http://127.0.0.1:8188");
    await service.connect(file);
    const canonical=async()=>{throw Error("exact work query must remain local")};
    for(const query of ["明日方舟","Arknights"]){
      const page=await service.browse({query,auto:true},canonical);
      expect(page.items.map(i=>i.character.id)).toEqual(["alice_(arknights)"]);
      expect(page.series).toEqual([{name:"Arknights",count:1}]);
      expect(page.items[0].character.localizedName).toEqual("测试艾丽丝");
      expect(characterPrompt(page.items[0].character).tags).toEqual(["alice_(arknights)","arknights"]);
    }
    expect((await service.browse({query:"明日方舟：终末地"})).items.map(i=>i.character.id)).toEqual(["bob_(endfield)"]);
    expect((await service.browse({query:"测试艾丽丝"})).total).toBe(1);
    expect((await service.browse({series:"Arknights"})).total).toBe(1);
    expect((await service.browse({query:"原创"})).items.map(i=>i.character.id)).toEqual(["person_original"]);
    expect(seriesLabel("Blue Archive")).toBe("蔚蓝档案");
    expect(seriesSearchNames("Blue Archive")).toContain("碧蓝档案");
    expect(seriesLabel("Unknown test work")).toBe("Unknown test work");
    expect(seriesLabel("constructor")).toBe("constructor");
  } finally {await fs.rm(root,{recursive:true,force:true});}
});
