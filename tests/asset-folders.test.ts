import { describe, it, expect } from "vitest";
import { emptyProject, makeNode, type Asset } from "../shared/model";
import {
  folderIndex,
  folderTrail,
  homeOf,
  importedFolder,
} from "../shared/asset-folders";
import { execute } from "../shared/scene/commands";
const img = (id: string, path: string): Asset => ({
  id,
  name: id + ".png",
  path,
  width: 32,
  height: 32,
  hash: "a".repeat(64),
  bytes: 1,
  modified: 0,
  managed: false,
});
const A = "D:/ref/set",
  B = "D:/other/set",
  uuid = "5cf382e6-231a-498d-9043-b0cb78183225";
describe("project asset folders", () => {
  it("recovers only known legacy boundaries and leaves original paths and IDs alone", () => {
    const imgs = [
      img("x", A + "/x.png"),
      img("y", A + "/child/deep/y.png"),
      img("z", B + "/z.png"),
    ];
    const map = folderIndex(imgs);
    expect(folderTrail(map, homeOf(imgs[1])).map((f) => f.name)).toEqual([
      "set",
      "child",
      "deep",
    ]);
    expect(homeOf(imgs[0])).not.toBe(homeOf(imgs[2]));
    expect(map.size).toBe(4);
  });
  it("matches root boundaries, honors Windows casing and refuses traversal", () => {
    expect(importedFolder("d:\\REF\\set\\Child", [A])?.parent).toBe(
      "s:d:/ref/set",
    );
    expect(importedFolder(A + "2/a", [A])).toBeNull();
    expect(importedFolder(A + "/../set", [A])).toBeNull();
  });
  it("indexes empty imports idempotently and preserves aliases when reimporting", () => {
    const p = emptyProject(),
      folders = [A, A + "/Empty"].map((d) => importedFolder(d, [A])!);
    const action = {
      kind: "asset-folder-import" as const,
      job: uuid,
      offset: 2,
      folders,
    };
    let n = execute(p, action).project;
    n = execute(n, {
      kind: "asset-folders",
      edit: { action: "rename", key: folders[0].key, name: "我的素材" },
    }).project;
    n = execute(n, action).project;
    expect(n.assetFolders?.map((f) => f.name)).toEqual(["我的素材", "Empty"]);
  });
  it("removes a folder tree from this library only, preserves used nodes and manual moves outside it", () => {
    const p = emptyProject();
    const x = img("x", A + "/x.png"),
      child = img("y", A + "/child/y.png"),
      moved = img("z", A + "/child/z.png");
    moved.libraryFolder = "";
    p.assets = [x, child, moved, img("untouched", B + "/same.png")];
    p.nodes = [makeNode({ sourceAssetId: x.id })];
    const next = execute(p, {
      kind: "asset-folders",
      edit: { action: "remove-tree", key: homeOf(x) },
    }).project;
    expect(next.nodes).toEqual(p.nodes);
    expect(next.assets.find((a) => a.id === "x")).toMatchObject({
      path: x.path,
      inLibrary: false,
    });
    expect(next.assets.find((a) => a.id === "y")).toBeUndefined();
    expect(next.assets.map((a) => a.id)).toContain("z");
    expect(folderIndex(next.assets, next.assetFolders).has(homeOf(x))).toBe(
      false,
    );
  });
  it("removes a 319-image branch from a 562-image project without touching the other branch",()=>{
    const p=emptyProject();p.assetFolders=[A,A+"/nested",B].map(d=>importedFolder(d,[A,B])!);
    p.assets=Array.from({length:562},(_,i)=>img("a"+i,(i<319?A+"/nested":B)+"/"+i+".png"));
    const next=execute(p,{kind:"asset-folders",edit:{action:"remove-tree",key:importedFolder(A,[A])!.key}}).project;
    expect(next.assets).toEqual(p.assets.slice(319));
    expect(next.assetFolders?.length).toBe(1);
  });
  it("allows nested classification and moves without touching backing paths; guards missing/full folders", () => {
    let p = emptyProject();
    p.assets = [img("x", A + "/x.png"), img("y", A + "/y.png")];
    const src = homeOf(p.assets[0]);
    const edit = (e: Parameters<typeof execute>[1]) =>
      (p = execute(p, e).project);
    edit({
      kind: "asset-folders",
      edit: { action: "create", key: uuid, parent: src, name: "风景" },
    });
    edit({
      kind: "asset-folders",
      edit: { action: "move", to: uuid, assets: ["x", "y"] },
    });
    expect(p.assets.map(homeOf)).toEqual([uuid, uuid]);
    expect(p.assets[0].path).toBe(A + "/x.png");
    expect(() =>
      edit({ kind: "asset-folders", edit: { action: "remove", key: uuid } }),
    ).toThrow();
    expect(() =>
      edit({
        kind: "asset-folders",
        edit: { action: "move", to: "missing", assets: ["x"] },
      }),
    ).toThrow();
    expect(() =>
      edit({
        kind: "asset-folders",
        edit: { action: "rename", key: uuid, name: "../bad" },
      }),
    ).toThrow();
    edit({
      kind: "asset-folders",
      edit: { action: "move", to: "", assets: ["x", "y"] },
    });
    edit({ kind: "asset-folders", edit: { action: "remove", key: uuid } });
    expect(p.assetFolders?.some((f) => f.key === uuid)).toBe(false);
  });
});
