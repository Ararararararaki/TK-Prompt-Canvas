import { z } from "zod";
import type { Asset } from "./model";

// Catalog keys are local project data and are never passed to filesystem operations.
export const rootFolder = "",
  allFolders = "@all";
const key = z.string().max(32772);
export const assetFolderSchema = z.object({
  key: key.min(1),
  parent: key,
  name: z.string().min(1).max(500),
});
export type AssetFolder = z.infer<typeof assetFolderSchema>;
export const normalized = (s: string) =>
  s.replace(/\\/g, "/").replace(/\/+$/, "");
const parentPath = (s: string) => s.slice(0, Math.max(0, s.lastIndexOf("/")));
const base = (s: string) => s.slice(s.lastIndexOf("/") + 1);
const pathKey = (dir: string) => "s:" + normalized(dir).toLowerCase();
const dirOf = (a: Asset) => parentPath(normalized(a.path));
export const homeOf = (a: Asset) =>
  a.libraryFolder ?? (dirOf(a) ? pathKey(dirOf(a)) : rootFolder);
const systemNames: Record<string, string> = {
  clipboard: "剪贴板图片",
  web: "网页图片",
  gallery: "画廊归档",
  saved: "节点另存素材",
  objects: "物件库",
};
function sourceFolder(dir: string, parent: string) {
  const leaf = base(dir) || dir;
  return {
    key: pathKey(dir),
    parent,
    name: /\/library$/i.test(parentPath(dir))
      ? systemNames[leaf] || leaf
      : leaf,
  };
}
export function importedFolder(
  dir: string,
  roots: string[],
): AssetFolder | null {
  const d = normalized(dir),
    k = pathKey(d);
  const root = roots
    .map(normalized)
    .filter((r) => k === pathKey(r) || k.startsWith(pathKey(r) + "/"))
    .sort((a, b) => a.length - b.length)[0];
  if (!root || d.split("/").some((v) => v === ".." || v === ".")) return null;
  return sourceFolder(
    d,
    k === pathKey(root) ? rootFolder : pathKey(parentPath(d)),
  );
}
export function folderIndex(assets: Asset[], saved: AssetFolder[] = []) {
  const map = new Map(saved.map((f) => [f.key, f]));
  // Old projects have source paths but no record of the original folder-picker boundary.
  const dirs = new Map<string, string>();
  for (const a of assets)
    if (a.inLibrary !== false && a.libraryFolder === undefined && dirOf(a))
      dirs.set(pathKey(dirOf(a)), dirOf(a));
  for (const [k, d] of dirs) {
    if (map.has(k)) continue;
    const missing = [d];
    let up = parentPath(d);
    while (up && !dirs.has(pathKey(up)) && !map.has(pathKey(up))) {
      missing.push(up);
      up = parentPath(up);
    }
    if (!up) map.set(k, sourceFolder(d, rootFolder));
    else
      for (const part of missing.reverse())
        map.set(pathKey(part), sourceFolder(part, pathKey(parentPath(part))));
  }
  return map;
}
export function folderTrail(map: Map<string, AssetFolder>, id: string) {
  const trail: AssetFolder[] = [],
    seen = new Set<string>();
  let f = map.get(id);
  while (f && !seen.has(f.key)) {
    seen.add(f.key);
    trail.push(f);
    f = map.get(f.parent);
  }
  return trail.reverse();
}
export const folderEditSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    parent: key,
    name: z.string().trim().min(1).max(120),
    key: z.string().uuid(),
  }),
  z.object({
    action: z.literal("rename"),
    key: key.min(1),
    name: z.string().trim().min(1).max(120),
  }),
  z.object({ action: z.literal("remove"), key: key.min(1) }),
  z.object({ action: z.literal("remove-tree"), key: key.min(1) }),
  z.object({
    action: z.literal("move"),
    to: key,
    assets: z.array(z.string()).min(1).max(20000),
  }),
]);
export function editCatalog(
  p: { assets: Asset[]; assetFolders?: AssetFolder[] },
  op: z.infer<typeof folderEditSchema>,
  referenced: ReadonlySet<string>,
) {
  const map = folderIndex(p.assets, p.assetFolders),
    rows = new Map((p.assetFolders ?? []).map((f) => [f.key, f]));
  const need = (k: string) => {
    if (k && !map.has(k)) throw Error("文件夹不存在");
  };
  const keep = (k: string) => {
    for (const f of folderTrail(map, k))
      if (!rows.has(f.key)) rows.set(f.key, f);
  };
  if (op.action === "move") {
    need(op.to);
    keep(op.to);
    const ids = new Set(op.assets);
    const matched = p.assets.filter(
      (a) => a.inLibrary !== false && ids.has(a.id),
    );
    if (matched.length !== ids.size) throw Error("有素材已不在库中");
    for (const a of matched) {
      keep(homeOf(a));
      a.libraryFolder = op.to;
    }
  } else if (op.action === "remove-tree") {
    need(op.key);
    const subtree = new Set(
      [...map.keys()].filter((k) =>
        folderTrail(map, k).some((f) => f.key === op.key),
      ),
    );
    p.assets = p.assets.filter((a) => {
      if (!subtree.has(homeOf(a))) return true;
      if (a.inLibrary === false || referenced.has(a.id)) {
        a.inLibrary = false;
        delete a.libraryFolder;
        return true;
      }
      return false;
    });
    for (const k of subtree) rows.delete(k);
  } else if (op.action === "remove") {
    need(op.key);
    if (
      [...map.values()].some((f) => f.parent === op.key) ||
      p.assets.some((a) => a.inLibrary !== false && homeOf(a) === op.key)
    )
      throw Error("只能删除空文件夹，请先移出素材和子文件夹");
    rows.delete(op.key);
  } else {
    if (op.action === "rename") need(op.key);
    else need(op.parent);
    const parent = op.action === "create" ? op.parent : map.get(op.key)!.parent;
    if (
      /[\\/\u0000-\u001f]/.test(op.name) ||
      op.name === "." ||
      op.name === ".."
    )
      throw Error("名称不能包含路径或斜杠");
    if (
      [...map.values()].some(
        (f) =>
          f.key !== op.key &&
          f.parent === parent &&
          f.name.toLowerCase() === op.name.toLowerCase(),
      )
    )
      throw Error("当前目录已有同名文件夹");
    if (op.action === "create" && map.has(op.key)) throw Error("文件夹已存在");
    keep(parent);
    rows.set(op.key, { key: op.key, parent, name: op.name });
  }
  p.assetFolders = [...rows.values()];
}
