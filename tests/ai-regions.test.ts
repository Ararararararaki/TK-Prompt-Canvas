import { test, expect } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import {
  emptyProject,
  makeNode,
  regionSchema,
  characterReferenceSchema,
} from "../shared/model";
import { resultCommands, resultApplicable } from "../shared/ai-results";
import { executeBatch } from "../shared/scene/commands";
import { compileScene } from "../shared/moss/adapter";

async function fixture(run: (f: any) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-regional-ai-")),
    registry = new AssetRegistry(root),
    p = emptyProject();
  let service: AiService | undefined;
  try {
    const file = path.join(root, "two-people.png");
    await sharp({
      create: { width: 400, height: 300, channels: 3, background: "#99aabb" },
    })
      .png()
      .toFile(file);
    const asset = await registry.register(file);
    p.assets = [asset];
    p.canvas.width = 1024;
    p.canvas.height = 1024;
    p.nodes = [
      makeNode({
        id: "image",
        sourceAssetId: asset.id,
        width: 400,
        height: 300,
        x: 100,
        y: 100,
        crop: [0.1, 0.1, 0.8, 0.8],
      }),
    ];
    const model = path.join(root, "fixture.onnx");
    await fs.writeFile(model, "fixture");
    await fs.writeFile(model.replace(".onnx", ".csv"), "name,category");
    const contexts: any[] = [],
      wdCalls: any[] = [];
    let respond = (c: any) => ({
      items: c.nodes.map((n: any) => ({
        nodeId: n.id,
        description: "A girl is standing beside a wooden table.",
        label: "character",
        tags: ["blue_skirt", "red_hair"],
      })),
    });
    service = new AiService(
      root,
      root,
      registry,
      { get: async () => "", set: async () => {} },
      {
        wd: {
          stop() {},
          async call<T>(_op: string, args: any) {
            wdCalls.push(args);
            return {
              tags: ["red_hair", "old_character"],
              characters: ["old_character"],
              scores: { red_hair: 0.9 },
              provider: "fixture",
              elapsed: 0,
            } as T;
          },
        },
        llm: {
          stop() {},
          async call<T>(_op: string, args: any) {
            const c = JSON.parse(args.messages[1].content[0].text);
            contexts.push(c);
            return {
              text: JSON.stringify(respond(c)),
              provider: "fixture",
              model: "fixture",
              elapsed: 0,
            } as T;
          },
        },
      },
    );
    await service.saveConfig({
      ...(await service.config()),
      wdModel: model,
      model: "vision-fixture",
    });
    const wait = async (id: string) => {
      for (let i = 0; i < 200; i++) {
        const job = (await service!.jobs()).find((j) => j.id === id)!;
        if (["completed", "failed", "cancelled"].includes(job.status))
          return job;
        await new Promise((r) => setTimeout(r, 5));
      }
      throw Error("fixture timeout");
    };
    await run({
      p,
      service,
      wait,
      contexts,
      wdCalls,
      respond: (fn: any) => {
        respond = fn;
      },
    });
  } finally {
    await service?.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
}
test("LLM subregions become independently editable and compilable boxes through scene commands", async () =>
  fixture(async ({ p, service, wait, respond }: any) => {
    respond((c: any) => ({
      items: c.nodes.map((n: any) => ({
        nodeId: n.id,
        description: "Two people stand apart in one comic panel.",
        regions: [
          {
            name: "Left person",
            bbox: [0, 0, 0.4, 1],
            label: "character",
            description: "A pink-haired girl in a blue skirt.",
            tags: ["pink_hair", "blue_skirt"],
          },
          {
            name: "Right person",
            bbox: [0.6, 0, 1, 1],
            label: "character",
            description: "A brown-haired boy wearing a dark coat.",
            tags: ["brown_hair", "dark_coat"],
          },
        ],
      })),
    }));
    const before = JSON.stringify(p);
    const job = await wait(
      (
        await service.start("vision", p, ["image"], "细分两个人物", "", {
          pipeline: "wd14-layout",
          discoverRegions: true,
        })
      ).id,
    );
    expect(job.status).toBe("completed");
    expect(JSON.stringify(p)).toBe(before);
    const items = job.items.filter((i: any) => i.regionProposal);
    expect(items).toHaveLength(2);
    expect(items[0].regionProposal.crop[0]).toBeCloseTo(0.1);
    expect(items[0].regionProposal.crop[2]).toBeCloseTo(0.32);
    const next = executeBatch(p, resultCommands(p, job, items)).project;
    expect(next.regions).toHaveLength(2);
    expect(next.nodes[0].description).toBe("");
    const compiled = compileScene(next);
    expect(compiled.prompt).not.toBeNull();
    expect(compiled.draft.items).toHaveLength(2);
    expect(compiled.draft.items[0].tags).not.toContain("brown_hair");
    next.nodes[0].locked = true;
    expect(
      job.items.filter((i: any) => resultApplicable(next, job, i)),
    ).toHaveLength(0);
  }));
test("WD14-only crops use their own cache, never invoke LLM, and preserve existing prose", async () =>
  fixture(async ({ p, service, wait, contexts, wdCalls }: any) => {
    const r = regionSchema.parse({
      id: "left",
      ownerNodeId: "image",
      name: "Left",
      crop: [0.1, 0.1, 0.3, 0.7],
      description: "Keep this manually written caption.",
    });
    p.regions = [r];
    const run = () =>
      service.start("wd14", p, [r.id], "only tags", "", {
        pipeline: "wd14-tags",
      });
    const job = await wait((await run()).id);
    expect(job.status).toBe("completed");
    expect(contexts).toHaveLength(0);
    const scoped = wdCalls.find((c: any) => c.options.crop);
    expect(scoped).toBeDefined();
    r.crop.forEach((v: number, i: number) =>
      expect(scoped.options.crop[i]).toBeCloseTo(v),
    );
    const count = wdCalls.length;
    await wait((await run()).id);
    expect(wdCalls.length).toBe(count);
    const next = executeBatch(p, resultCommands(p, job, job.items)).project;
    expect(next.regions[0].description).toBe(r.description);
    expect(next.regions[0].tags).toContain("red_hair");
  }));

test("An empty model fails before either worker runs, and request-local IDs stay exact", async () =>
  fixture(async ({ p, service, wdCalls, contexts, respond, wait }: any) => {
    await service.saveConfig({ ...(await service.config()), model: "" });
    await expect(
      service.start("vision", p, ["image"], "describe"),
    ).rejects.toThrow("选择模型");
    expect(wdCalls).toHaveLength(0);
    expect(contexts).toHaveLength(0);
    await service.saveConfig({
      ...(await service.config()),
      model: "selected",
    });
    respond((c: any) => {
      expect(c.nodes[0].id).toBe("target_1");
      return {
        items: [
          { nodeId: c.nodes[0].id, description: "A person beside a table." },
        ],
      };
    });
    const job = await wait(
      (
        await service.start("vision", p, ["image"], "describe", "", {
          pipeline: "wd14-layout",
        })
      ).id,
    );
    expect(job.status).toBe("completed");
    expect(job.items[0].nodeId).toBe("image");
  }));

test("Edited initial WD14 tags are used as the next LLM reference instead of being restored from cache", async () =>
  fixture(async ({ p, service, respond, wait }: any) => {
    const cfg = await service.config();
    p.nodes[0].analysis = {
      wd14: {
        tags: ["manual_corrected_tag"],
        characters: [],
        model: cfg.wdModel,
        crop: p.nodes[0].crop,
        edited: true,
      },
    };
    respond((c: any) => {
      expect(c.nodes[0].localWd14.tags).toEqual(["manual_corrected_tag"]);
      return {
        items: [
          { nodeId: c.nodes[0].id, description: "A corrected local subject." },
        ],
      };
    });
    const job = await wait(
      (
        await service.start("vision", p, ["image"], "describe", "", {
          pipeline: "wd14-layout",
        })
      ).id,
    );
    expect(job.status).toBe("completed");
    expect(job.items[0].tags).toEqual(["manual_corrected_tag"]);
    expect(job.items[0].wd14.edited).toBe(true);
  }));

test("explicit region discovery keeps a boxless overview as a warning instead of failing the source", async () =>
  fixture(async ({ p, service, wait }: any) => {
    const job = await wait(
      (
        await service.start("vision", p, ["image"], "细分人物", "", {
          pipeline: "wd14-layout",
          discoverRegions: true,
        })
      ).id,
    );
    // 没有细分框不再是致命错误：主体描述照旧落地，只在 warnings 里说明没拿到细分。
    expect(job.status).toBe("completed");
    expect(job.warnings?.join()).toContain("细分框");
    expect(p.regions).toHaveLength(0);
  }));
test("missing region tags do not inherit whole-image evidence, while scoped replacement retains the requested identity", async () =>
  fixture(async ({ p, service, wait, respond }: any) => {
    p.regions = [
      regionSchema.parse({
        id: "left",
        ownerNodeId: "image",
        name: "Left",
        crop: [0.1, 0.1, 0.3, 0.7],
      }),
      regionSchema.parse({
        id: "right",
        ownerNodeId: "image",
        name: "Right",
        crop: [0.5, 0.1, 0.3, 0.7],
        description: "Untouched person.",
      }),
    ];
    respond((c: any) => ({
      items: c.nodes.map((n: any) => ({
        nodeId: n.id,
        description: "A girl stands in a blue skirt.",
        label: "character",
      })),
    }));
    let job = await wait(
      (
        await service.start("vision", p, ["left"], "describe", "", {
          pipeline: "wd14-layout",
        })
      ).id,
    );
    expect(job.items[0].tags).toEqual(["red_hair", "old_character"]);
    expect(job.items[0].wd14?.tags).toEqual(["red_hair", "old_character"]);
    const ref = characterReferenceSchema.parse({
      id: "hoshino_(blue_archive)",
      name: "Hoshino",
      series: "Blue Archive",
      trigger: "hoshino (blue archive), blue archive",
      features: ["pink hair", "blue eyes"],
      outfit: ["school uniform"],
      source: "manual",
    });
    respond((c: any) => ({
      items: c.nodes.map((n: any) => ({
        nodeId: n.id,
        description: "A pink-haired girl stands in a blue skirt.",
        label: "character",
        tags: ["red_hair", "old_character", "blue_skirt"],
      })),
    }));
    job = await wait(
      (
        await service.start("vision", p, ["left"], "换成星野", "", {
          pipeline: "wd14-layout",
          replacements: { left: ref },
        })
      ).id,
    );
    expect(job.status).toBe("completed");
    expect(job.items[0].tags).toContain("pink_hair");
    expect(job.items[0].tags).toContain("blue_skirt");
    expect(job.items[0].tags).not.toContain("red_hair");
    expect(job.items[0].tags).not.toContain("old_character");
    expect(job.items[0].tags).not.toContain("school_uniform");
    const next = executeBatch(p, resultCommands(p, job, job.items)).project;
    expect(next.regions[1]).toEqual(p.regions[1]);
    expect(next.entities[0].character!.id).toBe(ref.id);
    expect(next.regions[0].description).toContain("Hoshino");
  }));
