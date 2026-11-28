import { test, expect } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { CharacterResearch } from "../electron/character-research";
import { replacementQuery } from "../shared/characters";
import { standaloneCaption } from "../shared/prompt-output";
import type { CharacterCatalog } from "../electron/characters";
const id = "denia_(wuthering_waves)";
const wiki = {
  title: id,
  other_names: ["Denia", "达妮娅"],
  body: "Playable character in [[Wuthering Waves]].\nh4. Appearance\n* !post #11035989: Default\nh4. See also",
};
const emptyCatalog = {
  search: async () => ({ results: [], status: "empty", messages: [] }),
} as unknown as CharacterCatalog;
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });

test("中文名由 Danbooru other_names 和 category 4 验证，默认立绘只读特征，原名和标准 token 可缓存复用", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-research-")),
    calls: string[] = [];
  try {
    const service = new CharacterResearch(
      root,
      async (url) => {
        calls.push(url);
        const u = new URL(url);
        if (u.pathname === "/wiki_pages.json") {
          expect(u.searchParams.get("search[other_names_match]")).toBe(
            "*达妮娅*",
          );
          return json([wiki]);
        }
        if (u.pathname === "/tags.json")
          return json([{ name: id, category: 4, is_deprecated: false }]);
        if (u.pathname === "/posts/11035989.json")
          return json({
            tag_string_character: id,
            tag_string_general:
              "1girl blonde_hair red_eyes black_dress sitting",
          });
        throw Error("Unexpected endpoint");
      },
      emptyCatalog,
    );
    const result = await service.resolve(
      "达妮娅",
      "换人成达妮娅，保持原图构图",
      "http://127.0.0.1:3080",
      async () => {
        throw Error("Cannot guess/translate a verified identity");
      },
      () => false,
    );
    expect(result.character.id).toBe(id);
    expect(result.character.source).toBe("danbooru");
    expect(result.character.aliases).toContain("达妮娅");
    expect(result.character.features).toEqual(["blonde_hair", "red_eyes"]);
    expect(result.character.outfit).toEqual(["black_dress"]);
    expect(result.evidence[0].sources[0].url).toContain("/wiki_pages/");
    const count = calls.length;
    expect((await service.danbooru("达妮娅")).results[0].id).toBe(id);
    expect(calls.length).toBe(count);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("LLM 使用现有 DSH 搜索池查证译名；拒绝无来源的音译和不存在的角色 ID", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-research-")),
    calls: string[] = [],
    actions = [
      { action: "danbooru", query: "Daniya" },
      { action: "danbooru", query: "Denia" },
      { action: "select", id },
    ];
  try {
    const service = new CharacterResearch(
      root,
      async (url, init) => {
        calls.push(url);
        const u = new URL(url);
        if (u.pathname === "/tk-annotate/tool") {
          expect(u.origin).toBe("http://127.0.0.1:3080");
          expect(JSON.parse(String(init?.body))).toMatchObject({
            name: "web_search_from",
            arguments: { maxResults: 6 },
          });
          return json({
            ok: true,
            value: {
              sources: [
                {
                  url: "https://example.org/bilingual",
                  title: "达妮娅 / Denia · 鸣潮 Wuthering Waves",
                  snippet: "达妮娅的英文名是 Denia。",
                },
              ],
            },
          });
        }
        if (u.pathname === "/wiki_pages.json")
          return json(
            u.searchParams.has("search[other_names_match]") ? [] : [wiki],
          );
        if (u.pathname === "/tags.json")
          return json([{ name: id, category: 4 }]);
        if (u.pathname === "/posts/11035989.json")
          return json({
            tag_string_character: id + " other_character",
            tag_string_general: "blue_hair red_eyes",
          });
        throw Error("Unexpected endpoint");
      },
      emptyCatalog,
    );
    const result = await service.resolve(
      "达妮娅",
      "换成达妮娅",
      "http://127.0.0.1:3080",
      async (system, context: any) => {
        expect(system).toContain("never phonetic guessing");
        if (actions.length === 2)
          expect(context.evidence.at(-1).error).toContain("未出现在");
        return JSON.stringify(actions.shift());
      },
      () => false,
    );
    expect(result.character.id).toBe(id);
    expect(result.character.features).toEqual([]);
    expect(calls.some((s) => s.includes("Daniya"))).toBe(false);
    expect(
      result.evidence.some((e) => e.tool === "web_search" && e.sources.length),
    ).toBe(true);
    expect(
      (await service.webSearch("test", "https://external.example")).error,
    ).toContain("失败");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("无可验证角色时明确失败；角色名称截取不吞掉保持构图指令，文本不依赖原图", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-research-"));
  try {
    const service = new CharacterResearch(
      root,
      async () => {
        throw Error("offline");
      },
      emptyCatalog,
    );
    await expect(
      service.resolve(
        "不存在的角色",
        "换人",
        "http://127.0.0.1:3080",
        async () =>
          JSON.stringify({ action: "select", id: "made_up_(series)" }),
        () => false,
      ),
    ).rejects.toThrow("不存在的角色");
    for (const request of [
      "换人成达妮娅，保持原图构图",
      "把人物替换成达妮娅 保持原图的构图",
    ])
      expect(replacementQuery(request)).toBe("达妮娅");
    for (const text of [
      "Keep the original composition.",
      "A girl in the same pose as the reference image.",
      "Preserving the original framing, a girl smiles.",
      "Replace Columbina with Denia.",
    ])
      expect(() => standaloneCaption(text)).toThrow("提示词依赖原图");
    expect(
      standaloneCaption(
        "denia_(wuthering_waves), a low-angle close-up, head tilted back, hands crossed over her chest, a red moon behind her.",
      ),
    ).toContain("low-angle");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
