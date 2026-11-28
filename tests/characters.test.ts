import { test, expect } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { CharacterCatalog } from "../electron/characters";
import { replacementQuery } from "../shared/characters";
test("read-only local catalog supplies identity and separates costume; unavailable hosts remain explicit", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-characters-"));
  try {
    const file = path.join(root, "characters.json.gz"),
      bytes = gzipSync(
        JSON.stringify([
          {
            s: "hoshino_(blue_archive)",
            n: "Hoshino",
            cn: "Blue Archive",
            g: ["pink hair", "blue eyes", "school uniform"],
            t: "hoshino (blue archive), blue archive",
          },
        ]),
      );
    await fs.writeFile(file, bytes);
    const calls: string[] = [];
    const service = new CharacterCatalog(
      root,
      async (url) => {
        calls.push(url);
        throw Error("offline");
      },
      async () => "http://127.0.0.1:8188",
    );
    await service.connect(file);
    const found = await service.search("Hoshino");
    expect(found.status).toBe("ready");
    expect(found.results[0].features).toContain("pink hair");
    expect(found.results[0].outfit).toContain("school uniform");
    expect(calls).toHaveLength(0);
    expect(await fs.readFile(file)).toEqual(bytes);
    await fs.writeFile(
      path.join(root, "anima_alias_index.json"),
      JSON.stringify({
        characters: {
          hoshino: { t: "hoshino_(blue_archive)", zh: ["星野", "小鸟游星野"] },
        },
      }),
    );
    expect((await service.search("星野")).results[0].id).toBe(
      "hoshino_(blue_archive)",
    );
    expect(calls).toHaveLength(0);
    const missing = await service.search("unknown", true);
    expect(missing.status).toBe("error");
    expect(missing.messages.join(" ")).toContain("Animadex");
    expect(calls[1]).toMatch(/^https:\/\/animadex.net/);
    expect(replacementQuery("把左边角色换成星野，保留服装")).toBe("星野");
    expect(replacementQuery("只补充光照描述")).toBe("");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
