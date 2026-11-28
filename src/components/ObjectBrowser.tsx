import { useEffect, useMemo, useRef, useState } from "react";
import { LibraryBig, Plus, RefreshCw } from "lucide-react";
import type { Asset } from "../../shared/model";
import type { ObjectCatalog, ObjectItem } from "../../shared/objects";
import { useStore } from "../core/store";
import { placeObject } from "../core/actions";
import AssetMenu from "./AssetMenu";
import AssetEditor from "./AssetEditor";

export default function ObjectBrowser({ query }: { query: string }) {
  const project = useStore((s) => s.project),
    [catalog, setCatalog] = useState<ObjectCatalog | null>(null),
    [library, setLibrary] = useState(""),
    [category, setCategory] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [menu, setMenu] = useState<{
      asset: Asset;
      key: string;
      x: number;
      y: number;
    } | null>(null),
    [editing, setEditing] = useState<string | null>(null);
  const scroll = useRef<HTMLDivElement>(null),
    alive = useRef(true);
  const [view, setView] = useState({ height: 500, top: 0 });
  useEffect(() => {
    alive.current = true;
    void window.desktop
      .objectCatalog()
      .then((data) => {
        if (alive.current) setCatalog(data);
      })
      .catch((e) => {
        if (alive.current) setError(String(e));
      });
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    setMenu(null);
    setEditing(null);
  }, [project.id]);
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setView((v) => ({ ...v, height: el.clientHeight })),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
    setView((v) => ({ ...v, top: 0 }));
  }, [query, library, category]);
  const categories = useMemo(
    () =>
      [
        ...new Set(
          catalog?.items
            .filter((i) => !library || i.libraryId === library)
            .map((i) => i.metadata.category)
            .filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b, "zh-CN")),
    [catalog, library],
  );
  const items = useMemo(
    () =>
      catalog?.items.filter(
        (item) =>
          (!library || item.libraryId === library) &&
          (!category || item.metadata.category === category) &&
          [
            item.name,
            item.metadata.description,
            item.metadata.category,
            ...item.metadata.tags,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
      ) ?? [],
    [catalog, query, library, category],
  );
  const connect = async () => {
    setPending(true);
    setError("");
    try {
      const data = await window.desktop.objectAddLibrary();
      if (data && alive.current) setCatalog(data);
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  };
  const context = async (item: ObjectItem, x: number, y: number) => {
    const projectId = useStore.getState().project.id;
    try {
      const raw = await window.desktop.objectMaterialize(item.key),
        state = useStore.getState();
      if (alive.current && state.project.id === projectId)
        setMenu({
          asset: state.project.assets.find((a) => a.id === raw.id) ?? raw,
          key: item.key,
          x,
          y,
        });
    } catch (e) {
      setError(String(e));
    }
  };
  const row = 151,
    start = Math.max(0, Math.floor(view.top / row) - 2),
    end = Math.min(
      Math.ceil(items.length / 2),
      Math.ceil((view.top + view.height) / row) + 2,
    );
  return (
    <div className="asset-browser object-browser">
      <div className="object-library-row">
        <select
          aria-label="物件库"
          value={library}
          onChange={(e) => {
            setLibrary(e.target.value);
            setCategory("");
          }}
        >
          <option value="">所有物件库 · {catalog?.items.length ?? 0} 件</option>
          {catalog?.libraries.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
              {` · ${l.count}`}
            </option>
          ))}
        </select>
        <button
          className="icon-button"
          title="连接外部物件库清单"
          aria-label="连接外部物件库"
          disabled={pending}
          onClick={() => void connect()}
        >
          <Plus size={15} />
        </button>
        <button
          className="icon-button"
          title="刷新物件库"
          aria-label="刷新物件库"
          disabled={pending}
          onClick={() => {
            setPending(true);
            void window.desktop
              .objectCatalog()
              .then(setCatalog)
              .catch((e) => setError(String(e)))
              .finally(() => setPending(false));
          }}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="object-category-row">
        <select
          aria-label="物件分类"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">所有分类</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
              {` · ${catalog?.items.filter((i) => (!library || i.libraryId === library) && i.metadata.category === c).length ?? 0}`}
            </option>
          ))}
        </select>
        <span>{items.length} 件</span>
      </div>
      <div
        className="asset-scroll"
        ref={scroll}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          setView((v) => ({ ...v, top }));
        }}
      >
        <div
          className="asset-virtual"
          style={{ height: Math.ceil(items.length / 2) * row }}
        >
          {items.slice(start * 2, end * 2).map((item, index) => {
            const i = start * 2 + index;
            return (
              <button
                className="asset object-card"
                key={item.key}
                style={{
                  top: Math.floor(i / 2) * row,
                  left: i % 2 ? "calc(50% + 4px)" : 0,
                  width: "calc(50% - 4px)",
                }}
                aria-label={`物件 ${item.name}`}
                title={`${item.metadata.description}\n${item.metadata.provenance?.license ?? "许可未声明"}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "copy";
                  e.dataTransfer.setData("application/x-tk-object", item.key);
                }}
                onDoubleClick={() => void placeObject(item.key)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  void context(item, e.clientX, e.clientY);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void placeObject(item.key);
                  }
                  if (
                    (e.shiftKey && e.key === "F10") ||
                    e.key === "ContextMenu"
                  ) {
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    void context(item, r.left + 10, r.top + 24);
                  }
                }}
              >
                <div className="asset-image">
                  <img
                    src={`tkasset://object/${item.key}`}
                    alt={item.name}
                    loading="lazy"
                    draggable={false}
                  />
                  <span>
                    <Plus size={11} /> 拖入画布
                  </span>
                </div>
                <span className="asset-name">{item.name}</span>
                <small>
                  {item.metadata.category || "物件"} ·{" "}
                  {item.metadata.tags.slice(0, 2).join(" / ")}
                </small>
              </button>
            );
          })}
        </div>
        {!items.length && (
          <div className="library-empty">
            <LibraryBig size={24} />
            <p>
              {pending
                ? "读取物件库…"
                : catalog
                  ? "没有匹配的物件"
                  : "正在读取物件库…"}
            </p>
          </div>
        )}
      </div>
      {error || catalog?.errors.length ? (
        <details className="object-errors">
          <summary>物件库读取信息</summary>
          <pre>
            {[error, ...(catalog?.errors ?? [])].filter(Boolean).join("\n")}
          </pre>
        </details>
      ) : null}
      {menu && (
        <AssetMenu
          asset={menu.asset}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onAdd={() => void placeObject(menu.key)}
          onEdit={() => {
            if (
              !useStore
                .getState()
                .project.assets.some((a) => a.id === menu.asset.id) &&
              !useStore
                .getState()
                .command({ kind: "add", assets: [menu.asset], nodes: [] })
            )
              return;
            setEditing(menu.asset.id);
          }}
        />
      )}
      {editing && project.assets.some((a) => a.id === editing) && (
        <AssetEditor
          asset={project.assets.find((a) => a.id === editing)!}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
