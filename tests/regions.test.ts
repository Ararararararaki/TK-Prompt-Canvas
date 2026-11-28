import { describe, expect, it } from "vitest";
import {
  emptyProject,
  makeNode,
  projectSchema,
  regionSchema,
  uid,
} from "../shared/model";
import { execute } from "../shared/scene/commands";
import {
  cropFromLocal,
  promptTarget,
  regionGeometry,
} from "../shared/scene/regions";
import { compileScene } from "../shared/moss/adapter";

function fixture() {
  const p = emptyProject();
  p.canvas = { ...p.canvas, width: 1024, height: 1024 };
  p.prompt = "A two-panel comic with clearly separated characters.";
  p.assets.push({
    id: "source",
    path: "D:/readonly.png",
    name: "manga.png",
    width: 1000,
    height: 800,
    hash: "a".repeat(64),
    bytes: 100,
    modified: 0,
    managed: false,
  });
  p.nodes.push(
    makeNode({
      id: "image",
      sourceAssetId: "source",
      x: 100,
      y: 50,
      width: 500,
      height: 400,
      crop: [0.1, 0.1, 0.5, 0.5],
    }),
  );
  return p;
}
const region = (ownerNodeId = "image") =>
  regionSchema.parse({
    id: uid(),
    ownerNodeId,
    name: "左侧人物",
    crop: [0.2, 0.1, 0.2, 0.3],
    description: "A pink-haired girl on the left.",
    tags: ["pink_hair"],
    label: "character",
  });

describe("source-anchored semantic regions", () => {
  it("maps source crop through rotation and updates geometry without rewriting regions", () => {
    let p = fixture();
    const r = region();
    p = execute(p, { kind: "region-add", regions: [r] }).project;
    expect(regionGeometry(p, r)?.box).toEqual({
      x: 200,
      y: 50,
      width: 200,
      height: 240,
    });
    const stored = structuredClone(p.regions);
    p = execute(p, {
      kind: "update",
      updates: [{ id: "image", patch: { rotation: 90, x: 400 } }],
    }).project;
    const b = regionGeometry(p, r)!.box;
    expect(b.x).toBeCloseTo(160);
    expect(b.y).toBeCloseTo(150);
    expect(b.width).toBeCloseTo(240);
    expect(b.height).toBeCloseTo(200);
    expect(p.regions).toEqual(stored);
  });
  it("clips to the visible source crop and omits fully clipped regions", () => {
    const p = fixture(),
      r = region();
    p.regions = [r];
    p.nodes[0].crop = [0.3, 0.1, 0.3, 0.5];
    expect(regionGeometry(p, r)!.crop[2]).toBeCloseTo(0.1);
    p.nodes[0].crop = [0.5, 0.5, 0.5, 0.5];
    expect(regionGeometry(p, r)).toBeNull();
    expect(compileScene(p).draft.items).toHaveLength(1); // image fallback, no phantom region
  });
  it("updates only the selected region and retains unrelated content", () => {
    let p = fixture();
    const a = region(),
      b = { ...region(), name: "右侧人物", tags: ["blue_hair"] };
    p = execute(p, { kind: "region-add", regions: [a, b] }).project;
    p = execute(p, {
      kind: "region-update",
      updates: [
        {
          id: a.id,
          patch: { description: "Hoshino is standing on the left." },
        },
      ],
    }).project;
    expect(p.regions[0].tags).toEqual(["pink_hair"]);
    expect(p.regions[1]).toEqual(b);
    expect(projectSchema.parse(JSON.parse(JSON.stringify(p))).regions).toEqual(
      p.regions,
    );
  });
  it("copies owners with independent region ids, deletes region descendants, and keeps original source", () => {
    let p = fixture();
    const a = region(),
      b = { ...region(), parentRegionId: a.id };
    p = execute(p, { kind: "region-add", regions: [a, b] }).project;
    const copied = execute(p, { kind: "duplicate", ids: ["image"] });
    p = copied.project;
    expect(p.regions).toHaveLength(4);
    const clone = p.regions.find(
      (r) => r.ownerNodeId === copied.selection[0] && !r.parentRegionId,
    )!;
    expect(clone.id).not.toBe(a.id);
    expect(
      p.regions.find(
        (r) => r.ownerNodeId === copied.selection[0] && r.parentRegionId,
      )?.parentRegionId,
    ).toBe(clone.id);
    p = execute(p, { kind: "delete", ids: [a.id] }).project;
    expect(p.regions).toHaveLength(2);
    expect(p.assets).toHaveLength(1);
  });
  it("exports separate per-person tags and never merges identities across comic panels", () => {
    const p = fixture();
    const a = region();
    p.nodes[0].crop = [0, 0, 1, 1];
    p.nodes[0].parentId = "panel1";
    p.nodes.push(
      makeNode({ id: "panel1", kind: "group", panel: true, x: 0, y: 0 }),
      makeNode({ id: "panel2", kind: "group", panel: true, x: 0, y: 0 }),
    );
    p.nodes.push({ ...p.nodes[0], id: "image2", parentId: "panel2", x: 500 });
    p.entities.push({
      id: "same-person",
      name: "Hoshino",
      description: "",
      color: "#ffffff",
    });
    p.regions = [
      { ...a, entityId: "same-person" },
      { ...region("image2"), entityId: "same-person" },
    ];
    p.composition = "multi_panel";
    const output = compileScene(p, { mergeEntities: true });
    expect(output.draft.items).toHaveLength(2);
    expect(output.draft.summary.canvas).toBe("multi_panel");
    expect(output.draft.items[0].tags).toEqual(["pink_hair"]);
    expect(output.prompt).toContain("abs_centralized");
  });
  it("rejects missing owners and cyclic region parents", () => {
    const p = fixture(),
      a = region();
    expect(() =>
      execute(p, {
        kind: "region-add",
        regions: [{ ...a, ownerNodeId: "missing" }],
      }),
    ).toThrow();
    expect(() =>
      execute(p, {
        kind: "region-add",
        regions: [{ ...a, parentRegionId: a.id }],
      }),
    ).toThrow();
    expect(
      cropFromLocal(p.nodes[0], { x: 0, y: 0, width: 250, height: 200 }),
    ).toEqual([0.1, 0.1, 0.25, 0.25]);
    expect(promptTarget(p, "image")?.sourceAssetId).toBe("source");
  });
  it("preserves semantic regions through non-destructive split and reassembly", () => {
    let p = fixture();
    p.regions = [region()];
    const original = structuredClone(p.regions[0]);
    p = execute(p, {
      kind: "split",
      id: "image",
      cutsX: [0.5],
      cutsY: [],
      gap: 0,
    }).project;
    expect(p.regions.length).toBeGreaterThan(0);
    expect(
      p.regions.every((r) => p.nodes.some((n) => n.id === r.ownerNodeId)),
    ).toBe(true);
    p = execute(p, { kind: "reassemble", splitId: p.splits[0].id }).project;
    expect(p.regions).toHaveLength(1);
    expect(p.regions[0].crop).toEqual(original.crop);
    expect(p.regions[0].description).toBe(original.description);
    expect(p.regions[0].ownerNodeId).toBe("image");
  });
});
