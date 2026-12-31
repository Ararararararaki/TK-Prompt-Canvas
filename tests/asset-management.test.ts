import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import {
  emptyProject,
  isLibraryAsset,
  projectSchema,
  referencedAssetIds,
  type Asset,
} from "../shared/model";
import { execute } from "../shared/scene/commands";
import { nodeFromAsset } from "../shared/scene/assets";
import { createGraphNode } from "../shared/prompt-graph";
import { defaultPolicy, guardCommands } from "../shared/agent/contract";
import { AssetRegistry } from "../electron/assets";

const makeAsset = (id: string, name = `${id}.png`): Asset => ({
  id,
  name,
  path: `D:/source/${name}`,
  width: 800,
  height: 1200,
  hash: crypto.createHash("sha256").update(id).digest("hex"),
  bytes: 1234,
  modified: 1000,
  managed: false,
});

const tempDirs: string[] = [];
afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe("asset-remove and asset-library commands", () => {
  it("deletes unused assets and detaches referenced assets without breaking scene or workflow nodes", () => {
    const p = emptyProject();
    const a1 = makeAsset("a1");
    const a2 = makeAsset("a2");
    const a3 = makeAsset("a3");
    p.assets.push(a1, a2, a3);
    p.nodes.push(nodeFromAsset(a1, 10, 10));
    p.promptGraph.nodes.push({
      ...createGraphNode("reference", 0, 0),
      id: "g-ref",
      source: { kind: "image", assetId: a2.id },
    });

    const after = execute(p, {
      kind: "asset-remove",
      ids: [a1.id, a2.id, a3.id],
      mode: "detach",
    }).project;

    // a3 is completely gone; a1 and a2 stay in project.assets for nodes but hidden from library.
    expect(after.assets.map((a) => a.id)).toEqual([a1.id, a2.id]);
    expect(after.assets.filter(isLibraryAsset)).toHaveLength(0);
    expect(after.nodes).toHaveLength(1);
    expect(after.promptGraph.nodes).toHaveLength(1);
    expect(projectSchema.parse(after).assets).toHaveLength(2);

    // Restoring node image back into library via asset-library.
    const restored = execute(after, {
      kind: "asset-library",
      ids: [a2.id],
      inLibrary: true,
    }).project;
    expect(restored.assets.filter(isLibraryAsset).map((a) => a.id)).toEqual([
      a2.id,
    ]);
    expect(restored.assets.find((a) => a.id === a2.id)?.inLibrary).toBeUndefined();
  });

  it("unused-only skips referenced assets and deletes only unreferenced ones", () => {
    const p = emptyProject();
    const used = makeAsset("used");
    const free = makeAsset("free");
    p.assets.push(used, free);
    p.promptGraph.nodes.push({
      ...createGraphNode("reference", 0, 0),
      id: "ref-1",
      source: { kind: "image", assetId: used.id },
    });

    const after = execute(p, {
      kind: "asset-remove",
      ids: [used.id, free.id],
      mode: "unused-only",
    }).project;

    expect(after.assets.map((a) => a.id)).toEqual([used.id]);
    expect(isLibraryAsset(after.assets[0])).toBe(true);
  });

  it("cascade removes referencing workflow cards, unlocked layout nodes, and keeps locked layout nodes safe", () => {
    const p = emptyProject();
    const unlockedAsset = makeAsset("u1");
    const lockedAsset = makeAsset("l1");
    const graphAsset = makeAsset("g1");
    p.assets.push(unlockedAsset, lockedAsset, graphAsset);
    p.nodes.push(
      nodeFromAsset(unlockedAsset, 0, 0),
      { ...nodeFromAsset(lockedAsset, 50, 50), locked: true },
    );
    const refNode = {
      ...createGraphNode("reference", 0, 0),
      id: "ref-g1",
      source: { kind: "image" as const, assetId: graphAsset.id },
    };
    const transformNode = {
      ...createGraphNode("transform", 300, 0),
      id: "tx-1",
      role: "replacement" as const,
      anchorId: refNode.id,
    };
    p.promptGraph.nodes.push(refNode, transformNode);
    p.promptGraph.edges.push({ from: refNode.id, to: transformNode.id });

    const after = execute(p, {
      kind: "asset-remove",
      ids: [unlockedAsset.id, lockedAsset.id, graphAsset.id],
      mode: "cascade",
    }).project;

    expect(after.assets.map((a) => a.id)).toEqual([lockedAsset.id]);
    expect(isLibraryAsset(after.assets[0])).toBe(false);
    expect(after.nodes.map((n) => n.sourceAssetId)).toEqual([lockedAsset.id]);
    expect(after.promptGraph.nodes.map((n) => n.id)).toEqual([transformNode.id]);
    expect(after.promptGraph.edges).toEqual([]);
    const tx = after.promptGraph.nodes[0];
    expect(tx.kind === "transform" ? tx.anchorId : null).toBeUndefined();
  });

  it("re-archives a detached asset when add command explicitly re-adds it to library", () => {
    const p = emptyProject();
    const detached: Asset = { ...makeAsset("d1"), inLibrary: false };
    p.assets.push(detached);
    expect(isLibraryAsset(p.assets[0])).toBe(false);

    const readded = execute(p, {
      kind: "add",
      assets: [{ ...makeAsset("d1") }],
      nodes: [],
    }).project;
    expect(readded.assets).toHaveLength(1);
    expect(isLibraryAsset(readded.assets[0])).toBe(true);
  });

  it("tracks split parent references and respects agent delete policy", () => {
    const p = emptyProject();
    const a1 = makeAsset("s1");
    p.assets.push(a1);
    const parent = nodeFromAsset(a1, 0, 0);
    p.splits.push({
      id: "split-1",
      parent,
      childIds: [],
      parentWorld: [1, 0, 0, 1, 0, 0],
    });
    expect(referencedAssetIds(p).has(a1.id)).toBe(true);

    expect(() =>
      guardCommands(
        p,
        [{ kind: "asset-remove", ids: [a1.id], mode: "detach" }],
        { ...defaultPolicy, allowDelete: false },
      ),
    ).toThrow("当前策略不允许删除对象");
  });
});

describe("AssetRegistry saveCopy and special filenames", () => {
  it("registers percent-sign filenames and saves cropped copies without modifying originals", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tk-asset-mgmt-"));
    tempDirs.push(dir);
    const dataRoot = path.join(dir, "data");
    const srcFile = path.join(dir, "%2026-09-04% 小葱_00001_.png");
    await sharp({
      create: { width: 400, height: 600, channels: 4, background: "#cc8844" },
    })
      .png()
      .toFile(srcFile);

    const registry = new AssetRegistry(dataRoot);
    const original = await registry.register(srcFile);
    expect(original.name).toBe("%2026-09-04% 小葱_00001_.png");
    expect(original.width).toBe(400);
    expect(original.height).toBe(600);

    // Source identity can be reused; visibility/folders belong to the project that set them.
    await registry.register(srcFile,{...original,inLibrary:false,libraryFolder:"private-project-group"});
    const importedElsewhere=await registry.register(srcFile);
    expect(importedElsewhere.id).toBe(original.id);
    expect(importedElsewhere.inLibrary).toBeUndefined();
    expect(importedElsewhere.libraryFolder).toBeUndefined();

    const cropped = await registry.saveCopy(
      original.id,
      [0.25, 0.25, 0.5, 0.5],
      "小葱-裁切特写",
    );
    expect(cropped.id).not.toBe(original.id);
    expect(cropped.managed).toBe(true);
    expect(cropped.width).toBe(200);
    expect(cropped.height).toBe(300);
    expect(cropped.name).toBe("小葱-裁切特写.png");
    expect(cropped.path).toContain(path.join("library", "saved"));
  });
});
