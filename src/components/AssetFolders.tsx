import { useEffect, useMemo, useState, useRef } from "react";
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  Folder,
  FolderPlus,
  Images,
  Pencil,
  Trash2,
  FolderInput,
  X,
} from "lucide-react";
import {
  allFolders,
  folderTrail,
  homeOf,
  type AssetFolder,
} from "../../shared/asset-folders";
import type { Asset } from "../../shared/model";
import { useStore } from "../core/store";
import "./asset-folders.css";

export function useFolderNavigation(
  project: string,
  map: Map<string, AssetFolder>,
) {
  const storage = "tk.asset-location." + project;
  const [nav, setNav] = useState<{
    project: string;
    id: string;
    past: string[];
  }>(() => ({ project, id: localStorage.getItem(storage) || "", past: [] }));
  const value =
    nav.project === project ? nav.id : localStorage.getItem(storage) || "";
  const id = value === allFolders || map.has(value) ? value : "";
  const go = (next: string, back = false) => {
    if (next === id && !back) return;
    const past = nav.project === project ? nav.past : [];
    setNav({
      project,
      id: next,
      past: back ? past.slice(0, -1) : [...past.slice(-49), id],
    });
    localStorage.setItem(storage, next);
  };
  const past = nav.project === project ? nav.past : [];
  return {
    id,
    go,
    canBack: !!past.length,
    back: () => go(past.at(-1) || "", true),
  };
}
export type Nav = ReturnType<typeof useFolderNavigation>;
type Props = {
  nav: Nav;
  map: Map<string, AssetFolder>;
  assets: Asset[];
  query: string;
  selected: string[];
  reset: () => void;
  done: () => void;
  empty: boolean;
  filtered: boolean;
};
export default function AssetFolders({
  nav,
  map,
  assets,
  query,
  selected,
  reset,
  done,
  empty,
  filtered,
}: Props) {
  const { id, go } = nav,
    trail = folderTrail(map, id),
    row = map.get(id);
  const [limit, setLimit] = useState(80);
  const crumbs = useRef<HTMLElement>(null);
  useEffect(() => {
    setLimit(80);
    const el = crumbs.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [id, query]);
  const [panel, setPanel] = useState<
      "" | "create" | "rename" | "move" | "remove"
    >(""),
    [name, setName] = useState(""),
    [dest, setDest] = useState(""),
    [error, setError] = useState("");
  const list = useMemo(
    () =>
      Array.from(map.values()).sort(
        (a, b) =>
          a.name.localeCompare(b.name, "zh-CN") || a.key.localeCompare(b.key),
      ),
    [map],
  );
  const labels = useMemo(() => {
    const groups = new Map<string, AssetFolder[]>();
    for (const f of list) {
      const key = JSON.stringify([f.parent, f.name.toLowerCase()]);
      const group = groups.get(key);
      if (group) group.push(f);
      else groups.set(key, [f]);
    }
    const out = new Map<string, string>();
    for (const group of groups.values()) {
      const hints = group.map((f) =>
          f.key.startsWith("s:") ? f.key.slice(2).split("/").at(-2) || "" : "",
        ),
        seen = new Map<string, number>();
      for (const hint of hints) seen.set(hint, (seen.get(hint) ?? 0) + 1);
      group.forEach((f, i) => {
        const hint = hints[i];
        out.set(
          f.key,
          group.length === 1
            ? f.name
            : f.name +
                " · " +
                (hint || "来源") +
                (seen.get(hint)! > 1 ? " " + (i + 1) : ""),
        );
      });
    }
    return out;
  }, [list]);
  const trails = useMemo(
    () => new Map(list.map((f) => [f.key, folderTrail(map, f.key)])),
    [list, map],
  );
  const stats = useMemo(() => {
    const out = new Map<string, { count: number; cover: string }>();
    for (const a of assets)
      for (const f of trails.get(homeOf(a)) || []) {
        const val = out.get(f.key);
        if (val) val.count++;
        else out.set(f.key, { count: 1, cover: a.id });
      }
    return out;
  }, [assets, trails]);
  const needle = query.trim().toLowerCase(),
    folders =
      id === allFolders || filtered
        ? []
        : list.filter((f) =>
            needle
              ? (id === "" || trails.get(f.key)?.some((v) => v.key === id)) &&
                f.key !== id &&
                f.name.toLowerCase().includes(needle)
              : f.parent === id,
          );
  const enter = (next: string) => {
    reset();
    go(next);
  };
  const open = (kind: typeof panel, target = id) => {
    setPanel(kind);
    setError("");
    setName(kind === "rename" ? row?.name || "" : "");
    setDest(target === allFolders ? "" : target);
  };
  useEffect(() => {
    setPanel("");
    setError("");
  }, [id]);
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    const key = crypto.randomUUID();
    const action =
      panel === "create"
        ? {
            action: "create" as const,
            key,
            parent: id === allFolders ? "" : id,
            name,
          }
        : panel === "rename"
          ? { action: "rename" as const, key: id, name }
          : panel === "remove"
            ? { action: "remove-tree" as const, key: dest }
            : { action: "move" as const, to: dest, assets: selected };
    const store = useStore.getState();
    if (!store.command({ kind: "asset-folders", edit: action })) {
      setError("未完成，请检查名称是否重复或文件夹是否仍有内容。");
      return;
    }
    setPanel("");
    if (panel === "create") enter(key);
    else if (panel === "remove") {
      if (dest === id) enter(row?.parent || "");
      done();
      store.notify(
        "已从素材库移除文件夹，硬盘原图和已有画布节点保留 · Ctrl+Z 可撤销",
      );
    } else if (panel === "move") {
      done();
      store.notify(
        "已移动到「" + (labels.get(dest) || "素材库") + "」，硬盘原图未变动",
      );
    }
  };
  const icon = (
    title: string,
    node: React.ReactNode,
    onClick: () => void,
    disabled = false,
  ) => (
    <button
      type="button"
      aria-label={title}
      title={title}
      onClick={onClick}
      disabled={disabled}
    >
      {node}
    </button>
  );
  return (
    <>
      <div className="af-nav">
        {icon(
          "返回上次位置",
          <ArrowLeft />,
          () => {
            reset();
            nav.back();
          },
          !nav.canBack,
        )}
        {icon(
          "上一级文件夹",
          <ArrowUp />,
          () => enter(row?.parent || ""),
          id === "",
        )}
        <nav ref={crumbs} aria-label="素材目录路径">
          <button onClick={() => enter("")} title="素材库根目录">
            素材库
          </button>
          {id === allFolders ? (
            <span> / 所有图片</span>
          ) : (
            trail.map((f) => (
              <span key={f.key}>
                <ChevronRight />
                <button title={f.name} onClick={() => enter(f.key)}>
                  {f.name}
                </button>
              </span>
            ))
          )}
        </nav>
        {icon(
          id === allFolders ? "按文件夹浏览" : "查看所有图片",
          id === allFolders ? <Folder /> : <Images />,
          () => enter(id === allFolders ? "" : allFolders),
        )}
        {icon("新建文件夹", <FolderPlus />, () => open("create"))}
      </div>
      {row && (
        <div className="af-meta">
          <small>{stats.get(id)?.count || 0} 张（含子目录）</small>
          {icon("重命名当前文件夹", <Pencil />, () => open("rename"))}
          {icon(
            stats.get(id)?.count || list.some((f) => f.parent === id)
              ? "从素材库删除当前文件夹"
              : "删除空文件夹",
            <Trash2 />,
            () => open("remove"),
            false,
          )}
        </div>
      )}
      {!!selected.length && (
        <button className="af-move" onClick={() => open("move")}>
          <FolderInput size={14} />
          归类到文件夹（{selected.length}）
        </button>
      )}
      {panel && (
        <form className="af-form" onSubmit={apply}>
          <label>
            {panel === "move"
              ? "移动到"
              : panel === "remove"
                ? "从素材库删除「" +
                  (labels.get(dest) || "") +
                  "」" +
                  ((stats.get(dest)?.count || 0) > 0
                    ? "及其子目录中的 " + stats.get(dest)!.count + " 张素材？"
                    : "（含子目录）？")
                : panel === "create"
                  ? "新建文件夹"
                  : "重命名"}
            {panel === "move" ? (
              <select
                aria-label="目标文件夹"
                value={dest}
                onChange={(e) => setDest(e.target.value)}
              >
                <option value="">素材库根目录</option>
                {list.map((f) => (
                  <option key={f.key} value={f.key}>
                    {trails
                      .get(f.key)
                      ?.map((x) => labels.get(x.key))
                      .join(" / ")}
                  </option>
                ))}
              </select>
            ) : (
              panel !== "remove" && (
                <input
                  autoFocus
                  aria-label="文件夹名称"
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setPanel("");
                    }
                  }}
                />
              )
            )}
          </label>
          <div>
            <small>
              {panel === "remove"
                ? "硬盘原图和已有节点保留，可撤销"
                : "仅整理项目，不动原图"}
            </small>
            <button
              type="submit"
              disabled={
                (panel === "create" || panel === "rename") && !name.trim()
              }
            >
              确定
            </button>
            {icon("取消文件夹操作", <X />, () => setPanel(""))}
          </div>
          {error && <small role="alert">{error}</small>}
        </form>
      )}
      {!!folders.length && (
        <div
          className={"af-grid" + (empty ? " af-grow" : "")}
          aria-label="子文件夹"
        >
          {id === "" && !query && (
            <button
              className="af-folder"
              aria-label="浏览所有图片"
              onClick={() => enter(allFolders)}
            >
              <span className="af-cover">
                <Images />
              </span>
              <span>
                <b>所有图片</b>
                <small>{assets.length} 张</small>
              </span>
            </button>
          )}
          {folders.slice(0, limit).map((f) => (
            <div className="af-folder-box" key={f.key}>
              <button
                className="af-folder"
                aria-label={"打开文件夹 " + labels.get(f.key)}
                onClick={() => enter(f.key)}
              >
                <span className="af-cover">
                  <Folder />
                  {stats.get(f.key)?.cover && (
                    <img
                      draggable={false}
                      loading="lazy"
                      aria-hidden="true"
                      src={"tkasset://image/" + stats.get(f.key)!.cover}
                      onError={(e) => {
                        e.currentTarget.hidden = true;
                      }}
                    />
                  )}
                </span>
                <span>
                  <b title={labels.get(f.key)}>{labels.get(f.key)}</b>
                  <small>{stats.get(f.key)?.count || 0} 张</small>
                </span>
              </button>
              <button
                type="button"
                className="af-tile-delete"
                aria-label={"从素材库删除文件夹 " + labels.get(f.key)}
                title="从素材库删除此文件夹（不动原图）"
                onClick={() => open("remove", f.key)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          {folders.length > limit && (
            <button
              className="af-folder"
              onClick={() => setLimit((n) => n + 80)}
            >
              显示更多文件夹
            </button>
          )}
        </div>
      )}
    </>
  );
}
