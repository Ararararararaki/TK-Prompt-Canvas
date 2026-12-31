import { test, expect } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { emptyProject, makeNode } from "../shared/model";
import { aiTargets } from "../shared/ai-targets";
import { resultApplicable } from "../shared/ai-results";
import { revision } from "../shared/scene/commands";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
test("Cancelling a visual batch leaves an in-flight Agent/control chat and subsequent queued jobs intact", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-ai-cancel-"));
  let service: AiService | undefined;
  try {
    const registry = new AssetRegistry(root),
      p = emptyProject();
    const file = path.join(root, "source.png"),
      model = path.join(root, "test.onnx");
    await sharp({
      create: { width: 32, height: 32, channels: 3, background: "#645a76" },
    })
      .png()
      .toFile(file);
    await fs.writeFile(model, "fixture");
    await fs.writeFile(path.join(root, "test.csv"), "name,category");
    p.assets.push(await registry.register(file));
    p.nodes.push(makeNode({ sourceAssetId: p.assets[0].id }));
    let controlStopped = 0,
      visualStopped = 0;
    let signalStarted!: () => void;
    const started = new Promise<void>((r) => {
      signalStarted = r;
    });
    service = new AiService(
      root,
      root,
      registry,
      { get: async () => "", set: async () => {} },
      {
        llm: {
          stop() {
            controlStopped++;
          },
          async call<T>() {
            await delay(80);
            return { text: "Agent plan" } as T;
          },
        },
        wdFactory: () => ({
          stop() {},
          async call<T>() {
            return {
              tags: ["no_humans"],
              scores: {},
              provider: "fixture",
              elapsed: 0.01,
            } as T;
          },
        }),
        visionFactory: () => {
          let rejectRequest: ((e: Error) => void) | undefined;
          return {
            call: <T>() =>
              new Promise<T>((_resolve, reject) => {
                rejectRequest = reject;
                signalStarted();
              }),
            stop() {
              visualStopped++;
              rejectRequest?.(Error("cancelled"));
            },
          };
        },
      },
    );
    await service.saveConfig({
      ...(await service.config()),
      wdModel: model,
      model: "vision-fixture",
    });
    const first = await service.start("vision", p, [p.nodes[0].id], "first");
    await started;
    const chat = service.chat([{ role: "user", content: "Plan" }]);
    const queued = await service.start(
      "vision",
      p,
      [p.nodes[0].id],
      "never send",
    );
    await service.cancel(queued.id);
    await service.cancel(first.id);
    expect((await chat).text).toBe("Agent plan");
    expect(controlStopped).toBe(0);
    expect(visualStopped).toBe(1);
    const last = await service.start(
      "wd14",
      p,
      [p.nodes[0].id],
      "after cancellation",
    );
    for (let i = 0; i < 100; i++) {
      const j = (await service.jobs()).find((j) => j.id === last.id)!;
      if (j.status === "completed") break;
      await delay(10);
    }
    const jobs = await service.jobs();
    expect(jobs.find((j) => j.id === first.id)?.status).toBe("cancelled");
    expect(jobs.find((j) => j.id === queued.id)?.status).toBe("cancelled");
    expect(jobs.find((j) => j.id === last.id)?.status).toBe("completed");
  } finally {
    await service?.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
test("Canvas scope, two bounded stages, per-source ordering, partial failures and review safety", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-parallel-"));
  const registry = new AssetRegistry(root),
    p = emptyProject();
  let service: AiService | undefined;
  try {
    for (let i = 0; i < 8; i++) {
      const file = path.join(root, `${i}.png`);
      await sharp({
        create: {
          width: 48,
          height: 32,
          channels: 3,
          background: { r: 20 + i * 20, g: 90, b: 100 },
        },
      })
        .png()
        .toFile(file);
      const asset = await registry.register(file);
      p.assets.push(asset);
      if (i < 7)
        for (let j = 0; j < (i ? 1 : 3); j++)
          p.nodes.push(
            makeNode({ sourceAssetId: asset.id, name: `${i}-${j}` }),
          );
    }
    const target = aiTargets(p, [], "canvas");
    expect(target.sources).toBe(7);
    expect(target.nodes).toHaveLength(9);
    expect(aiTargets(p, [p.nodes[0].id], "selection").sources).toBe(1);
    const model = path.join(root, "test.onnx");
    await fs.writeFile(model, "fixture");
    await fs.writeFile(path.join(root, "test.csv"), "name,category");
    let wdLive = 0,
      wdPeak = 0,
      llmLive = 0,
      llmPeak = 0;
    const tagged = new Set<string>();
    const seen = new Set<string>();
    service = new AiService(
      root,
      root,
      registry,
      { get: async () => "", set: async () => {} },
      {
        wdFactory: () => ({
          stop() {},
          async call<T>(_op: string, args: any) {
            wdLive++;
            wdPeak = Math.max(wdPeak, wdLive);
            await delay(30);
            tagged.add(args.path);
            wdLive--;
            return {
              tags: ["no_humans"],
              scores: { no_humans: 0.9 },
              provider: "fixture",
              elapsed: 0.03,
            } as T;
          },
        }),
        visionFactory: () => ({
          stop() {},
          async call<T>(_op: string, args: any) {
            const c = JSON.parse(args.messages[1].content[0].text);
            expect(
              tagged.has(p.assets.find((a) => a.id === c.source.id)!.path),
            ).toBe(true);
            expect(c.additionalInstructions).toBe("保留冷色调");
            expect(c.task).toBe("只描述可见物体");
            expect(seen.has(c.source.id)).toBe(false);
            seen.add(c.source.id);
            llmLive++;
            llmPeak = Math.max(llmPeak, llmLive);
            await delay(80);
            llmLive--;
            if (c.source.id === p.assets[3].id)
              throw Error("one source unavailable");
            return {
              text: JSON.stringify({
                items: c.nodes.map((n: any) => ({
                  nodeId: n.id,
                  description: "verified",
                })),
              }),
              provider: "fixture",
              model: "fixture",
              elapsed: 0.08,
            } as T;
          },
        }),
      },
    );
    await service.saveConfig({
      ...(await service.config()),
      wdModel: model,
      model: "vision-fixture",
      wdDevice: "cpu",
      wdConcurrency: 2,
      llmConcurrency: 3,
    });
    const started = await service.start(
      "vision",
      p,
      target.nodes.map((n) => n.id),
      "只描述可见物体",
      "保留冷色调",
    );
    let job = started;
    for (let i = 0; i < 300; i++) {
      job = (await service.jobs()).find((j) => j.id === started.id)!;
      if (!["running", "queued"].includes(job.status)) break;
      await delay(10);
    }
    expect(job.status).toBe("failed");
    expect(job.done).toBe(6);
    expect(job.failures).toHaveLength(1);
    expect(seen.size).toBe(7);
    expect(wdPeak).toBe(2);
    expect(llmPeak).toBe(3);
    expect(job.requests!.every((r) => r.visionCalls === 1)).toBe(true);
    expect(job.items).toHaveLength(8);
    expect(job.items.filter((i) => resultApplicable(p, job, i))).toHaveLength(
      8,
    );
    p.nodes[0].promptLocked = true;
    expect(job.items.filter((i) => resultApplicable(p, job, i))).toHaveLength(
      7,
    );
    p.audit.push({
      id: "changed",
      at: "now",
      actor: "user",
      kind: "prompt",
      targets: [],
    });
    expect(revision(p)).not.toBe(job.revision);
    expect(job.items.filter((i) => resultApplicable(p, job, i))).toHaveLength(
      7,
    );
    const disk = JSON.parse(
      await fs.readFile(path.join(root, "ai/jobs", job.id + ".json"), "utf8"),
    );
    expect(disk.status).toBe("failed");
    expect(disk.items).toHaveLength(8);
  } finally {
    await service?.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
