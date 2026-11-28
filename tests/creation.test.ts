import { afterEach, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { aiConfigSchema, type AiJob } from "../shared/ai";
import { creationContent, creationCharacterQuery } from "../shared/creation";
import { hasCjk, separateCjk } from "../shared/prompt-output";
import {
  emptyProject,
  makeNode,
  characterReferenceSchema,
} from "../shared/model";
import {
  pendingResults,
  resultCommands,
  resultApplicable,
} from "../shared/ai-results";
import { executeBatch } from "../shared/scene/commands";
import { compileScene } from "../shared/moss/adapter";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});
const character = characterReferenceSchema.parse({
  id: "hoshino_(blue_archive)",
  name: "小鸟游星野",
  series: "Blue Archive",
  trigger: "hoshino (blue archive), blue archive",
  features: ["pink hair", "halo"],
  source: "local",
});

it("创作要求识别角色，引用保留标准标签且模型不能填写 bbox", () => {
  expect(creationCharacterQuery("我想要星野在椅子上喝茶")).toBe("星野");
  expect(creationCharacterQuery("让星野坐在椅子上")).toBe("星野");
  const value = creationContent(
    {
      description: "A pink-haired girl sits with a teacup.",
      label: "character",
      tags: ["pink_hair"],
    },
    character,
  );
  expect(value.description).toContain(character.id);
  expect(value.tags).toContain(character.id);
  expect(() =>
    creationContent({ ...value, bbox: [0, 0, 1, 1] }, character),
  ).toThrow();
});

it("无源图区域不跑 WD14，实际上下文进入所选桥接模型，直接应用仍检查编辑与锁定", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-create-"));
  roots.push(root);
  const registry = new AssetRegistry(root),
    calls: any[] = [];
  const worker = {
    stop() {},
    async call<T>(op: string, args: any): Promise<T> {
      calls.push({ op, args });
      if (op !== "bridge-annotate")
        throw Error("Creation must not call WD14 or a fallback model");
      return {
        text: JSON.stringify({
          description:
            "A pink-haired girl with a halo sits on a chair, holding a cup of tea.",
          tags: ["pink_hair", "halo", "sitting", "teacup"],
          label: "character",
        }),
        provider: "chosen-provider",
        elapsed: 1,
      } as T;
    },
  };
  const service = new AiService(
    root,
    process.cwd(),
    registry,
    { get: async () => "" } as any,
    { wd: worker, llm: worker },
  );
  const config = aiConfigSchema.parse({
    transport: "bridge",
    provider: "chosen-provider",
    model: "selected-model",
    wdModel: "",
  });
  await service.saveConfig(config);
  const p = emptyProject(),
    node = makeNode({
      kind: "region",
      name: "创作范围",
      x: 30,
      y: 50,
      width: 300,
      height: 420,
    });
  p.nodes.push(node);
  // Real licensed source bytes as a small, valid spatial context (not a mock image).
  const png = await fs.readFile(
    path.join(process.cwd(), "objects/starter/images/chair.png"),
  );
  const job = await service.start(
    "create",
    p,
    [node.id],
    "让星野坐在椅子上喝茶",
    "",
    {
      contextImage: "data:image/png;base64," + png.toString("base64"),
      replacements: { [node.id]: character },
    },
  );
  let done: AiJob = job;
  for (let i = 0; i < 100; i++) {
    done = (await service.jobs()).find((j) => j.id === job.id)!;
    if (["completed", "failed"].includes(done.status)) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  expect(done.status, done.error).toBe("completed");
  expect(calls).toHaveLength(1);
  expect(calls[0].args.model).toBe("selected-model");
  expect(calls[0].args.prompt).toContain(character.id);
  expect(calls[0].args.images).toHaveLength(1);
  expect(done.options?.contextImage).toBeUndefined();
  expect(done.requests?.[0].wd14Tags).toEqual([]);
  const plan = pendingResults(p, [done]);
  expect(plan.entries).toHaveLength(1);
  const updated = executeBatch(
    p,
    resultCommands(p, done, plan.entries[0].items),
  ).project;
  expect(updated.nodes[0].description).toContain(character.id);
  expect(updated.nodes[0].x).toBe(30);
  expect(updated.nodes[0].width).toBe(300);
  expect(updated.entities).toHaveLength(1);
  expect(compileScene(updated, { clip: true }).prompt).toContain(character.id);
  p.nodes[0].description = "manual edit";
  expect(resultApplicable(p, done, done.items[0])).toBe(false);
  p.nodes[0].description = "";
  p.nodes[0].locked = true;
  expect(resultApplicable(p, done, done.items[0])).toBe(false);
  await service.stop();
});

it("依赖原图的创作指令用同一图片证据重写一次，最终直接保存具体构图", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-standalone-"));
  roots.push(root);
  const calls: any[] = [],
    worker = {
      stop() {},
      async call<T>(_op: string, args: any): Promise<T> {
        calls.push(args);
        return {
          text: JSON.stringify({
            description:
              calls.length === 1
                ? "Keep the original composition, a girl smiles."
                : "A low-angle close-up of a seated girl, her head tilted back, both hands resting on her lap, warm light behind her.",
            tags: ["sitting"],
            label: "character",
          }),
          provider: "selected",
          model: "selected-model",
          elapsed: 1,
        } as T;
      },
    };
  const service = new AiService(
    root,
    process.cwd(),
    new AssetRegistry(root),
    { get: async () => "" } as any,
    { wd: worker, llm: worker },
  );
  try {
    await service.saveConfig(
      aiConfigSchema.parse({
        transport: "bridge",
        provider: "selected",
        model: "selected-model",
      }),
    );
    const p = emptyProject(),
      n = makeNode({ kind: "region", width: 300, height: 420 });
    p.nodes.push(n);
    const image =
      "data:image/png;base64," +
      (
        await fs.readFile(
          path.join(process.cwd(), "objects/starter/images/chair.png"),
        )
      ).toString("base64");
    const started = await service.start(
      "create",
      p,
      [n.id],
      "保留原图的构图，使用具体的景别姿态描述",
      "",
      { contextImage: image },
    );
    let done = started;
    for (let i = 0; i < 100; i++) {
      done = (await service.jobs()).find((j) => j.id === started.id)!;
      if (!["running", "queued"].includes(done.status)) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(done.status, JSON.stringify(done.failures)).toBe("completed");
    expect(calls).toHaveLength(2);
    expect(done.requests?.[0].repair).toBe(1);
    expect(calls[1].images[0].data).toBe(calls[0].images[0].data);
    expect(calls[1].prompt).toContain("concrete standalone scene content");
    expect(done.items[0].description).toContain("low-angle close-up");
    expect(done.items[0].description).not.toContain("original");
  } finally {
    await service.stop();
  }
});

it("描述里混入中文整句时移入 text 而不是拒收整份输出", () => {
  const value = creationContent(
    {
      description:
        "A girl in a cozy room holds a snack. 她说：今天也要加油……先吃点心吧！ The camera stays at eye level.",
      label: "character",
      tags: [],
    },
    character,
  );
  expect(value.repaired).toBe(true);
  expect(value.description).toMatch(/[A-Za-z]{3}/);
  expect(value.description).not.toMatch(/[\u3400-\u9fff]/u);
  expect(value.description).toContain("The camera stays at eye level.");
  expect(value.text).toBe("她说：今天也要加油……先吃点心吧！");
});

it("已有 text 时把中文句子追加进去，不覆盖原文", () => {
  const value = creationContent(
    {
      description: "Wide shot of a classroom at dusk. 她回头笑了。",
      label: "character",
      text: "今天也要一起加油哦！",
      tags: [],
    },
    character,
  );
  expect(value.repaired).toBe(true);
  expect(value.text).toBe("今天也要一起加油哦！\n她回头笑了。");
});

it("整段都是中文时保留原文并给提示，不再整份拒收", () => {
  const value = creationContent(
    { description: "少女在教室里回头微笑。", label: "character", tags: [] },
    character,
  );
  expect(value.description).toContain("少女在教室里回头微笑");
  expect(value.repaired).toBe(true);
  expect(value.warning).toMatch(/只有中文/);
  expect(value.text).toContain("少女在教室里回头微笑");
});

it("纯英文描述不会被标记为已纠正", () => {
  const value = creationContent(
    { description: "A girl sits by the window.", label: "character", tags: [] },
    character,
  );
  expect(value.repaired).toBe(false);
});

it("按句拆中文：没有句号也能整块摘出，纯英文原样保留", () => {
  expect(separateCjk("A girl waits by the door 她说等一下")).toEqual({
    description: "A girl waits by the door",
    cjk: ["她说等一下"],
  });
  expect(separateCjk("A girl waits by the door.")).toEqual({
    description: "A girl waits by the door.",
    cjk: [],
  });
  expect(hasCjk("kisaki_(blue_archive)")).toBe(false);
  expect(hasCjk("キサキ")).toBe(true);
});
