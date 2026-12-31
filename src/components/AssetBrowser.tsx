import {FilterMenu,displayName} from "./StudioTools";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Archive,
  BoxSelect,
  Check,
  Eye,
  Grid2X2,
  Grid3X3,
  ImageOff,
  List,
  Maximize2,
  Minimize2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  isLibraryAsset,
  referencedAssetIds,
  type Asset,
} from "../../shared/model";
import AssetMenu from "./AssetMenu";
import AssetFolders,{useFolderNavigation} from "./AssetFolders";
import {allFolders, folderIndex, folderTrail,homeOf} from "../../shared/asset-folders";
import QuickImagePrompt, { type QuickImageRequest } from "./QuickImagePrompt";
import AssetEditor from "./AssetEditor";
import ImagePreview from "./ImagePreview";
import GalleryHover, { useGalleryHover } from "./GalleryHover";
import { isWorkflowView } from "../core/workbench-view";
import { ensurePuzzleImageBoard } from "../core/graph-puzzle";
import { useStore } from "../core/store";
import { addImported, saveAssetsToLibrary } from "../core/actions";
import {
  useAssetPreferences,
  type AssetSortBy,
  type AssetViewMode,
} from "../core/asset-preferences";
import {
  usePuzzleBus,
  useWorkbenchMode,
  type ResourcePayload,
} from "../core/workbench-drop";

type StatusFilter = "all" | "used" | "unused" | "offline";

type DeleteConfirm = {
  ids: string[];
  inUseCount: number;
  unusedCount: number;
};

type MarqueeBox = {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
};

function addAssets(assets: Asset[]) {
  if (assets.length > 500) {
    useStore
      .getState()
      .notify("单次排列最多 500 张，请分批选择。资源库中的其余图片已保留。");
    return;
  }
  addImported({ assets, errors: [] });
}

function folderOf(asset: Asset) {
  return asset.path.replace(/[\\/][^\\/]+$/, "");
}

function folderLabel(folder: string) {
  const normalized = folder.replace(/\\/g, "/");
  if (/\/library\/clipboard$/i.test(normalized)) return "剪贴板图片";
  if (/\/library\/web$/i.test(normalized)) return "网页图片";
  if (/\/library\/gallery$/i.test(normalized)) return "画廊归档";
  if (/\/library\/saved$/i.test(normalized)) return "节点另存素材";
  if (/\/library\/objects$/i.test(normalized)) return "物件库";
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 2) return folder;
  return `${parts[parts.length - 2]} / ${parts[parts.length - 1]}`;
}

function computeLayout(viewMode: AssetViewMode, containerWidth: number, studio=false) {
  const width = Math.max(studio ? 92 : 180, containerWidth);
  if (viewMode === "list") {
    const gap = 4;
    const cardHeight = 56;
    return {
      cols: 1,
      gap,
      colWidth: width,
      cardHeight,
      rowHeight: cardHeight + gap,
    };
  }
  if(studio) {
    const gap=5, cell=viewMode==="compact"?72:92;
    const cols=Math.max(1,Math.floor((width+gap)/(cell+gap)));
    const colWidth=(width-gap*(cols-1))/cols;
    return {cols,gap,colWidth,cardHeight:colWidth,rowHeight:colWidth+gap,cell};
  }
  if (viewMode === "compact") {
    const gap = 6;
    const cols = Math.max(3, Math.floor((width + gap) / 84));
    const colWidth = (width - gap * (cols - 1)) / cols;
    const cardHeight = Math.round(Math.max(76, Math.min(118, colWidth * 1.12)));
    return {
      cols,
      gap,
      colWidth,
      cardHeight,
      rowHeight: cardHeight + gap,
    };
  }
  const gap = 7;
  const cols = Math.max(2, Math.floor((width + gap) / 132));
  const colWidth = (width - gap * (cols - 1)) / cols;
  const cardHeight = Math.round(
    Math.max(146, Math.min(208, colWidth * 1.12 + 32)),
  );
  return {
    cols,
    gap,
    colWidth,
    cardHeight,
    rowHeight: cardHeight + gap,
  };
}

function beginAssetPuzzleDrag(
  event: ReactPointerEvent<HTMLElement>,
  asset: Asset,
) {
  if (
    event.button !== 0 ||
    (event.target as HTMLElement).closest(".asset-check, .asset-puzzle-quick, .af-asset-delete")
  )
    return;
  const startX = event.clientX;
  const startY = event.clientY;
  const rect = event.currentTarget.getBoundingClientRect();
  let active = false;
  let lastX = startX;
  let tilt = 0;
  const payload: ResourcePayload = { kind: "asset", asset };

  const onMove = (ev: PointerEvent) => {
    if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6)
      return;
    active = true;
    const vx = ev.clientX - lastX;
    lastX = ev.clientX;
    tilt += (Math.max(-8, Math.min(8, vx * 0.5)) - tilt) * 0.25;
    usePuzzleBus.getState().setDrag({
      payload,
      label: asset.name,
      sublabel: `${asset.width} × ${asset.height}`,
      thumb: `tkasset://image/${asset.id}`,
      x: ev.clientX,
      y: ev.clientY,
      width: Math.min(180, rect.width),
      height: Math.min(116, rect.height),
      tilt,
      altKey: ev.altKey,
    });
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

export default function AssetBrowser({ query,clearQuery }: { query: string;clearQuery:()=>void }) {
  const p = useStore((s) => s.project);
  const prefs = useAssetPreferences();
  const [selected, setSelected] = useState<string[]>([]);
  const [folder, setFolder] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [batchMode, setBatchMode] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<DeleteConfirm | null>(
    null,
  );
  const [brokenIds, setBrokenIds] = useState<Set<string>>(() => new Set());
  const [locatedId, setLocatedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [preview, setPreview] = useState<Asset | null>(null);
  const [quickImage, setQuickImage] = useState<QuickImageRequest | null>(null);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);

  const hover = useGalleryHover();
  const scroll = useRef<HTMLDivElement>(null);
  const anchor = useRef<string | null>(null);
  const suppressClick = useRef(false);
  const locateTimer = useRef<number | undefined>(undefined);
  const [view, setView] = useState({ width: 212, height: 500, top: 0 });

  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    clientX: number;
    clientY: number;
    startX: number;
    startY: number;
    additive: boolean;
    base: string[];
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    setSelected([]);
    setFolder("");
    setStatusFilter("all");
    setBatchMode(false);
    setConfirmDelete(null);
    setBrokenIds(new Set());
    setLocatedId(null);
    setMenu(null);
    setEditing(null);
    setPreview(null);
    setQuickImage(null);
    setMarquee(null);
    hover.close();
  }, [p.id]);

  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const sync = () =>
      setView((v) =>
        v.width === el.clientWidth && v.height === el.clientHeight
          ? v
          : { ...v, width: el.clientWidth, height: el.clientHeight },
      );
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const libraryAssets = useMemo(
    () => p.assets.filter(isLibraryAsset),
    [p.assets],
  );
  const nodeOnlyAssets = useMemo(
    () => p.assets.filter((asset) => !isLibraryAsset(asset)),
    [p.assets],
  );

  // Drop stale selected IDs after assets are deleted or detached.
  useEffect(() => {
    const present = new Set(libraryAssets.map((a) => a.id));
    setSelected((current) => {
      const next = current.filter((id) => present.has(id));
      return next.length === current.length ? current : next;
    });
    setConfirmDelete((current) =>
      current && current.ids.some((id) => present.has(id)) ? current : null,
    );
  }, [libraryAssets]);

  const folderEntries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of libraryAssets) {
      const dir = folderOf(a);
      counts.set(dir, (counts.get(dir) ?? 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [libraryAssets]);

  const catalog=useMemo(()=>folderIndex(libraryAssets,p.assetFolders),[libraryAssets,p.assetFolders]);
  const nav=useFolderNavigation(p.id,catalog);
  const scope=useMemo(()=>new Set([...catalog.keys()].filter(k=>folderTrail(catalog,k).some(f=>f.key===nav.id))),[catalog,nav.id]);
  const folderKeywords=useMemo(()=>new Map([...catalog.keys()].map(k=>[k,folderTrail(catalog,k).map(f=>f.name).join(" ")])),[catalog]);
  const legacyFlat=!p.assetFolders?.length;
  const workflow = isWorkflowView(p);
  const workflowMode = useWorkbenchMode((s) => s.workflowMode);
  const inPuzzle = workflow && workflowMode === "puzzle";
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    if (!workflow)
      p.nodes.forEach((n) => {
        if (n.sourceAssetId)
          m.set(n.sourceAssetId, (m.get(n.sourceAssetId) || 0) + 1);
      });
    if (workflow)
      p.promptGraph.nodes.forEach((node) => {
        if (node.kind === "reference" && node.source.kind === "image") {
          const { assetId } = node.source;
          m.set(assetId, (m.get(assetId) || 0) + 1);
        }
      });
    return m;
  }, [p.nodes, p.promptGraph.nodes, workflow]);

  const allReferenced = useMemo(() => referencedAssetIds(p), [p]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = libraryAssets.filter((a) => {
      const home=homeOf(a);
      if(nav.id!==allFolders && ((needle || folder || statusFilter!=="all") ? nav.id!=="" && !scope.has(home) :
        !(legacyFlat && !nav.id) && (catalog.has(home)?home:"")!==nav.id)) return false;
      if (
        folder &&
        !a.path.startsWith(folder + "\\") &&
        !a.path.startsWith(folder + "/")
      )
        return false;
      if (statusFilter === "used" && !allReferenced.has(a.id)) return false;
      if (statusFilter === "unused" && allReferenced.has(a.id)) return false;
      if (statusFilter === "offline" && !brokenIds.has(a.id)) return false;
      if (!needle) return true;
      return [
        a.name,
        a.path,folderKeywords.get(home),
        a.metadata?.description,
        a.metadata?.category,
        ...(a.metadata?.tags ?? []),
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
    if (prefs.sortBy === "added-asc") return list;
    if (prefs.sortBy === "added-desc") return [...list].reverse();
    const copy = [...list];
    if (prefs.sortBy === "name")
      copy.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    else if (prefs.sortBy === "resolution")
      copy.sort((a, b) => b.width * b.height - a.width * a.height);
    else if (prefs.sortBy === "used-first")
      copy.sort(
        (a, b) =>
          (usage.get(b.id) ?? (allReferenced.has(b.id) ? 1 : 0)) -
          (usage.get(a.id) ?? (allReferenced.has(a.id) ? 1 : 0)),
      );
    else if (prefs.sortBy === "unused-first")
      copy.sort(
        (a, b) =>
          (allReferenced.has(a.id) ? 1 : 0) - (allReferenced.has(b.id) ? 1 : 0),
      );
    return copy;
  }, [
    libraryAssets,nav.id,catalog,scope,legacyFlat,folderKeywords,
    folder,
    statusFilter,
    query,
    prefs.sortBy,
    usage,
    allReferenced,
    brokenIds,
  ]);

  const layout = useMemo(
    () => computeLayout(prefs.viewMode, view.width,inPuzzle),
    [prefs.viewMode, view.width,inPuzzle],
  );

  // Scroll to top when filter criteria change (except when locating a specific asset).
  const locatingRef = useRef<string | null>(null);
  useEffect(() => {
    if (locatingRef.current) return;
    if (scroll.current) scroll.current.scrollTop = 0;
    setView((v) => ({ ...v, top: 0 }));
  }, [query, folder, nav.id, statusFilter, prefs.sortBy, prefs.viewMode]);

  const navigateAll=useRef(()=>{});
  navigateAll.current=()=>{nav.go(allFolders);clearQuery();};
  // Handle "Locate in Assets" requests from workflow/layout nodes.
  useEffect(() => {
    const onLocate = (event: Event) => {
      const assetId = (event as CustomEvent<{ assetId?: string }>).detail
        ?.assetId;
      if (!assetId) return;
      locatingRef.current = assetId;
      navigateAll.current();
      setFolder("");
      setStatusFilter("all");
      setSelected([assetId]);
      anchor.current = assetId;
      setLocatedId(assetId);
      window.clearTimeout(locateTimer.current);
      locateTimer.current = window.setTimeout(() => setLocatedId(null), 1800);
    };
    window.addEventListener("assets:locate", onLocate);
    return () => {
      window.removeEventListener("assets:locate", onLocate);
      window.clearTimeout(locateTimer.current);
    };
  }, []);

  useEffect(() => {
    const targetId = locatingRef.current;
    if (!targetId) return;
    const index = filtered.findIndex((a) => a.id === targetId);
    if (index < 0) return;
    locatingRef.current = null;
    const el = scroll.current;
    if (!el) return;
    const rowTop = Math.floor(index / layout.cols) * layout.rowHeight;
    const nextTop = Math.max(0, rowTop - Math.max(40, view.height / 3));
    el.scrollTop = nextTop;
    setView((v) => ({ ...v, top: nextTop }));
  }, [filtered, layout.cols, layout.rowHeight, view.height]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const markBroken = useCallback((id: string) => {
    setBrokenIds((current) => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      return next;
    });
  }, []);

  const clearBroken = useCallback((id: string) => {
    setBrokenIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);

  const executeRemove = useCallback(
    (ids: string[], mode: "detach" | "cascade" | "unused-only") => {
      const unique = [...new Set(ids)];
      if (!unique.length) return;
      const ok = useStore
        .getState()
        .command({ kind: "asset-remove", ids: unique, mode });
      setConfirmDelete(null);
      if (!ok) return;
      if (mode === "unused-only") {
        const ref = referencedAssetIds(useStore.getState().project);
        const removedCount = unique.filter((id) => !ref.has(id)).length;
        useStore
          .getState()
          .notify(
            `已移除 ${removedCount} 项未用素材（原文件保留 · Ctrl+Z 可撤销）`,
          );
      } else if (mode === "cascade") {
        useStore
          .getState()
          .notify(
            `已移除 ${unique.length} 项素材及对应画布节点（原文件保留 · Ctrl+Z 可撤销）`,
          );
      } else {
        const ref = referencedAssetIds(useStore.getState().project);
        const detached = unique.filter((id) => ref.has(id)).length;
        useStore
          .getState()
          .notify(
            detached
              ? `已移出 ${unique.length} 项素材（其中 ${detached} 项保留画布节点，可随时从节点存回素材 · Ctrl+Z 可撤销）`
              : `已移除 ${unique.length} 项素材（原文件保留 · Ctrl+Z 可撤销）`,
          );
      }
      setSelected((current) => current.filter((id) => !unique.includes(id)));
    },
    [],
  );

  const requestRemove = useCallback(
    (ids: string[]) => {
      const unique = [...new Set(ids)].filter((id) =>
        libraryAssets.some((a) => a.id === id),
      );
      if (!unique.length) return;
      const ref = referencedAssetIds(useStore.getState().project);
      const inUseCount = unique.filter((id) => ref.has(id)).length;
      const unusedCount = unique.length - inUseCount;
      if (inUseCount === 0) {
        executeRemove(unique, "detach");
      } else {
        setConfirmDelete({ ids: unique, inUseCount, unusedCount });
      }
    },
    [libraryAssets, executeRemove],
  );

  const toggleOne = useCallback((id: string) => {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((entry) => entry !== id)
        : [...current, id],
    );
    anchor.current = id;
  }, []);

  // Compute exact marquee intersection against all virtualized filtered items.
  const hitsInMarquee = useCallback(
    (box: MarqueeBox) => {
      const left = Math.min(box.startX, box.endX);
      const right = Math.max(box.startX, box.endX);
      const top = Math.min(box.startY, box.endY);
      const bottom = Math.max(box.startY, box.endY);
      const totalRows = Math.ceil(filtered.length / layout.cols);
      if (!totalRows) return [];
      const r0 = Math.max(0, Math.floor(top / layout.rowHeight));
      const r1 = Math.min(totalRows - 1, Math.floor(bottom / layout.rowHeight));
      const hits: string[] = [];
      for (let r = r0; r <= r1; r++) {
        const y = r * layout.rowHeight;
        if (y >= bottom || y + layout.cardHeight <= top) continue;
        for (let c = 0; c < layout.cols; c++) {
          const idx = r * layout.cols + c;
          if (idx >= filtered.length) break;
          const x = c * (layout.colWidth + layout.gap);
          if (x < right && x + layout.colWidth > left) {
            hits.push(filtered[idx].id);
          }
        }
      }
      return hits;
    },
    [filtered, layout],
  );

  const applyMarquee = useCallback(
    (box: MarqueeBox, additive: boolean, base: string[]) => {
      const hits = hitsInMarquee(box);
      setSelected(additive ? [...new Set([...base, ...hits])] : hits);
    },
    [hitsInMarquee],
  );

  // Auto-scroll container smoothly while marquee dragging near top/bottom edge.
  useEffect(() => {
    if (!marquee) return;
    let raf = 0;
    const step = () => {
      const drag = dragRef.current;
      const el = scroll.current;
      if (!drag || !drag.moved || !el) return;
      const rect = el.getBoundingClientRect();
      const edge = 36;
      let delta = 0;
      if (drag.clientY < rect.top + edge) {
        delta = -Math.ceil(((rect.top + edge - drag.clientY) / edge) * 14);
      } else if (drag.clientY > rect.bottom - edge) {
        delta = Math.ceil(((drag.clientY - (rect.bottom - edge)) / edge) * 14);
      }
      if (delta !== 0) {
        const before = el.scrollTop;
        el.scrollTop = Math.max(
          0,
          Math.min(el.scrollHeight - el.clientHeight, before + delta),
        );
        if (el.scrollTop !== before) {
          const nextTop = el.scrollTop;
          setView((v) => ({ ...v, top: nextTop }));
          const endX = Math.max(0, Math.min(el.clientWidth, drag.clientX - rect.left));
          const endY = Math.max(
            0,
            Math.min(el.scrollHeight, drag.clientY - rect.top + nextTop),
          );
          const nextBox: MarqueeBox = {
            startX: drag.startX,
            startY: drag.startY,
            endX,
            endY,
          };
          setMarquee(nextBox);
          applyMarquee(nextBox, drag.additive, drag.base);
        }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [!!marquee, applyMarquee]);

  const handleScrollPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = scroll.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // Ignore clicks on the native vertical scrollbar track.
    if (e.clientX - rect.left >= el.clientWidth) return;
    const target = e.target as HTMLElement;
    const onCard = !!target.closest(".asset");
    // Outside batch mode, only start marquee when dragging from blank gutter/space.
    if (onCard && !batchMode) return;
    // Let corner checkbox clicks work directly without starting marquee.
    if (target.closest(".asset-check")) return;

    const startX = Math.max(0, Math.min(el.clientWidth, e.clientX - rect.left));
    const startY = Math.max(0, e.clientY - rect.top + el.scrollTop);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      startX,
      startY,
      additive: e.ctrlKey || e.metaKey || e.shiftKey,
      base: selected,
      moved: false,
    };
  };

  const handleScrollPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = scroll.current;
    if (!drag || !el) return;
    drag.clientX = e.clientX;
    drag.clientY = e.clientY;
    if (!drag.moved) {
      if (
        Math.hypot(
          e.clientX - drag.startClientX,
          e.clientY - drag.startClientY,
        ) <= 5
      )
        return;
      drag.moved = true;
      hover.close();
      try {
        el.setPointerCapture(drag.pointerId);
      } catch {}
    }
    const rect = el.getBoundingClientRect();
    const endX = Math.max(0, Math.min(el.clientWidth, e.clientX - rect.left));
    const endY = Math.max(
      0,
      Math.min(el.scrollHeight, e.clientY - rect.top + el.scrollTop),
    );
    const nextBox: MarqueeBox = {
      startX: drag.startX,
      startY: drag.startY,
      endX,
      endY,
    };
    setMarquee(nextBox);
    applyMarquee(nextBox, drag.additive, drag.base);
  };

  const endMarquee = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.moved) {
      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      try {
        scroll.current?.releasePointerCapture(e.pointerId);
      } catch {}
    } else if (!(e.target as HTMLElement).closest(".asset") && !drag.additive) {
      // Clicking empty space clears selection.
      setSelected([]);
    }
    setMarquee(null);
  };

  const handleBrowserKeys = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("input,textarea,select")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      e.stopPropagation();
      setSelected(filtered.map((a) => a.id));
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (selected.length) {
        e.preventDefault();
        e.stopPropagation();
        requestRemove(selected);
      }
      return;
    }
    if (e.key === "Escape") {
      if (confirmDelete) {
        e.preventDefault();
        e.stopPropagation();
        setConfirmDelete(null);
        return;
      }
      if (selected.length) {
        e.preventDefault();
        e.stopPropagation();
        setSelected([]);
        return;
      }
      if (batchMode) {
        e.preventDefault();
        e.stopPropagation();
        setBatchMode(false);
      }
    }
  };

  const fluid = "cell" in layout && typeof layout.cell==="number" ? layout.cell : 0;
  const totalRows = Math.ceil(filtered.length / layout.cols);
  const startRow = Math.max(0, Math.floor(view.top / layout.rowHeight) - 2);
  const endRow = Math.min(
    totalRows,
    Math.ceil((view.top + view.height) / layout.rowHeight) + 2,
  );
  const startIndex = startRow * layout.cols;
  const endIndex = Math.min(filtered.length, endRow * layout.cols);

  const unusedFilteredCount = useMemo(
    () => filtered.filter((a) => !allReferenced.has(a.id)).length,
    [filtered, allReferenced],
  );
  const offlineFilteredCount = useMemo(
    () => filtered.filter((a) => brokenIds.has(a.id)).length,
    [filtered, brokenIds],
  );

  const menuAsset = menu && p.assets.find((a) => a.id === menu.id);
  const menuMulti =
    menu && selectedSet.has(menu.id) && selected.length > 1
      ? selected.length
      : 1;

  return (
    <div
      className={
        "asset-browser" +
        (batchMode ? " batch-mode" : "") +
        ` asset-mode-${prefs.viewMode} asset-fit-${prefs.fitMode}`
      }
      onKeyDown={handleBrowserKeys}
    >
      <FilterMenu enabled={inPuzzle} anchor="asset-filter-anchor" label="素材筛选与显示" count={Number(!!folder)+Number(statusFilter!=="all")}>
      <div className="asset-filter-controls">
        <div className="asset-toolbar">
          <div className="asset-segmented" role="group" aria-label="素材显示模式">
            <button
              type="button"
              className={prefs.viewMode === "grid" ? "active" : ""}
              aria-label="标准网格视图"
              aria-pressed={prefs.viewMode === "grid"}
              title="标准网格"
              onClick={() => prefs.update({ viewMode: "grid" })}
            >
              <Grid2X2 size={13} />
            </button>
            <button
              type="button"
              className={prefs.viewMode === "compact" ? "active" : ""}
              aria-label="紧凑小图视图"
              aria-pressed={prefs.viewMode === "compact"}
              title="紧凑缩略图（适合大量浏览与框选）"
              onClick={() => prefs.update({ viewMode: "compact" })}
            >
              <Grid3X3 size={13} />
            </button>
            <button
              type="button"
              className={prefs.viewMode === "list" ? "active" : ""}
              aria-label="详细列表视图"
              aria-pressed={prefs.viewMode === "list"}
              title="详细列表（查看完整文件名与尺寸）"
              onClick={() => prefs.update({ viewMode: "list" })}
            >
              <List size={13} />
            </button>
          </div>
          {prefs.viewMode !== "list" && (
            <button
              type="button"
              className={
                "asset-tool-btn" + (prefs.fitMode === "contain" ? " active" : "")
              }
              aria-label={
                prefs.fitMode === "contain"
                  ? "切换为铺满裁切"
                  : "切换为完整比例显示"
              }
              aria-pressed={prefs.fitMode === "contain"}
              title={
                prefs.fitMode === "contain"
                  ? "当前：完整比例显示（点击切为铺满裁切）"
                  : "当前：铺满裁切（点击切为完整比例）"
              }
              onClick={() =>
                prefs.update({
                  fitMode: prefs.fitMode === "contain" ? "cover" : "contain",
                })
              }
            >
              {prefs.fitMode === "contain" ? (
                <Minimize2 size={13} />
              ) : (
                <Maximize2 size={13} />
              )}
            </button>
          )}
          <button
            type="button"
            className={"asset-tool-btn" + (prefs.hoverPreview ? " active" : "")}
            aria-label="素材悬浮预览"
            aria-pressed={prefs.hoverPreview}
            title="悬停 0.3 秒查看大图预览"
            onClick={() => {
              hover.close();
              prefs.update({ hoverPreview: !prefs.hoverPreview });
            }}
          >
            <Eye size={13} />
          </button>
          <button
            type="button"
            className={
              "asset-tool-btn" + (prefs.autoArchiveNodeImages ? " active" : "")
            }
            aria-label="节点新图自动存入素材"
            aria-pressed={prefs.autoArchiveNodeImages}
            title={
              prefs.autoArchiveNodeImages
                ? "节点新图自动存入素材：已开启（点击改为仅用于节点，需要时再手动存回素材）"
                : "节点新图自动存入素材：已关闭（新拖入/粘贴到节点的图片不自动进入素材列表，可在节点上点「存入素材」）"
            }
            onClick={() => {
              const next = !prefs.autoArchiveNodeImages;
              prefs.update({ autoArchiveNodeImages: next });
              useStore
                .getState()
                .notify(
                  next
                    ? "已开启：加入节点的图片会自动存入项目素材"
                    : "已关闭：加入节点的图片将仅用于节点，需要时可从节点点「存入素材」",
                );
            }}
          >
            <Archive size={13} />
          </button>
          <button
            type="button"
            className={"asset-batch-toggle" + (batchMode ? " active" : "")}
            aria-label="批量框选模式"
            aria-pressed={batchMode}
            title={
              batchMode
                ? "退出批量框选模式（恢复直接拖图到画布）"
                : "开启批量框选模式：直接按住拖动拉框多选，单击勾选，Del 一键清理"
            }
            onClick={() => {
              hover.close();
              setBatchMode((on) => !on);
            }}
          >
            <BoxSelect size={13} />
            <span>{batchMode ? "完成" : "框选"}</span>
          </button>
        </div>
        <div className="asset-meta-row">
          {folderEntries.length > 1 && (
            <select
              aria-label="资源文件夹"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            >
              <option value="">所有目录 ({libraryAssets.length})</option>
              {folderEntries.map(([dir, count]) => (
                <option key={dir} value={dir} title={dir}>
                  {folderLabel(dir)} ({count})
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="筛选素材状态"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          >
            <option value="all">全部 · {filtered.length}</option>
            <option value="used">已用</option>
            <option value="unused">未用</option>
            <option value="offline">
              离线{brokenIds.size ? ` (${brokenIds.size})` : ""}
            </option>
          </select>
          <select
            aria-label="素材排序方式"
            value={prefs.sortBy}
            onChange={(e) =>
              prefs.update({ sortBy: e.target.value as AssetSortBy })
            }
          >
            <option value="added-asc">导入顺序</option>
            <option value="added-desc">最新优先</option>
            <option value="name">按名称</option>
            <option value="resolution">高分辨率</option>
            <option value="used-first">已用优先</option>
            <option value="unused-first">未用优先</option>
          </select>
        </div>
      </div>

      {nodeOnlyAssets.length > 0 && (
        <div className="asset-node-banner" role="status">
          <span>画布有 {nodeOnlyAssets.length} 张节点图未入素材</span>
          <button
            type="button"
            onClick={() =>
              saveAssetsToLibrary(nodeOnlyAssets.map((asset) => asset.id))
            }
          >
            <Archive size={12} /> 全部存入
          </button>
        </div>
      )}

      </FilterMenu>
      <AssetFolders nav={nav} map={catalog} assets={libraryAssets} query={query} selected={selected} empty={!filtered.length} filtered={!!folder||statusFilter!=="all"} done={()=>setSelected([])} reset={()=>{setSelected([]);setFolder("");clearQuery();hover.close();}}/>
      {(selected.length > 0 || batchMode || offlineFilteredCount > 0) && (
        <div className="asset-selection-bar">
          <button
            type="button"
            onClick={() => setSelected(filtered.map((a) => a.id))}
          >
            全选
          </button>
          {selected.length > 0 && (
            <button
              type="button"
              title="反选当前列表"
              onClick={() =>
                setSelected(
                  filtered
                    .filter((a) => !selectedSet.has(a.id))
                    .map((a) => a.id),
                )
              }
            >
              反选
            </button>
          )}
          {unusedFilteredCount > 0 && (
            <button
              type="button"
              title={`选中当前列表中未被画布节点引用的 ${unusedFilteredCount} 张素材`}
              onClick={() =>
                setSelected(
                  filtered
                    .filter((a) => !allReferenced.has(a.id))
                    .map((a) => a.id),
                )
              }
            >
              选未用
            </button>
          )}
          {offlineFilteredCount > 0 && (
            <button
              type="button"
              title={`选中当前列表中 ${offlineFilteredCount} 张离线/无法加载的素材`}
              onClick={() =>
                setSelected(
                  filtered
                    .filter((a) => brokenIds.has(a.id))
                    .map((a) => a.id),
                )
              }
            >
              选离线({offlineFilteredCount})
            </button>
          )}
          <span className="asset-selected-count">{selected.length} 已选</span>
          {selected.length > 0 && (
            <button
              type="button"
              aria-label="清空资源选择"
              title="清空选择 · Esc"
              onClick={() => setSelected([])}
            >
              <X size={12} />
            </button>
          )}
        </div>
      )}

      {(selected.length > 0 || batchMode) && (
        <div className="asset-batch-actions" data-testid="asset-batch-bar">
          {selected.length > 0 ? (
            <>
              <button
                type="button"
                className="asset-add-inline"
                title={
                  inPuzzle
                    ? `将选中的 ${selected.length} 张送入拼图工作台队列`
                    : `将 ${selected.length} 张加入画布`
                }
                aria-label={`将 ${selected.length} 张加入画布`}
                onClick={() => {
                  const chosenAssets = libraryAssets.filter((a) =>
                    selectedSet.has(a.id),
                  );
                  if (inPuzzle) {
                    chosenAssets.forEach((asset) => {
                      ensurePuzzleImageBoard(asset);
                    });
                    const last = chosenAssets.at(-1);
                    if (last) {
                      usePuzzleBus.getState().dispatchAction({
                        payload: { kind: "asset", asset: last },
                        intent: "stage",
                        label: last.name,
                      });
                    }
                    setSelected([]);
                    setBatchMode(false);
                  } else {
                    addAssets(chosenAssets);
                  }
                }}
              >
                <Plus size={13} />
                {inPuzzle ? `送入舞台 (${selected.length})` : `加入 (${selected.length})`}
              </button>
              <button
                type="button"
                className="asset-delete-inline"
                title={`移除选中的 ${selected.length} 项素材（不删硬盘原文件 · Del）`}
                aria-label={`删除选中的 ${selected.length} 项素材`}
                onClick={() => requestRemove(selected)}
              >
                <Trash2 size={13} />
                删除 ({selected.length})
              </button>
            </>
          ) : (
            <span className="asset-batch-hint">
              按住直接拖动拉框多选，或单击勾选
            </span>
          )}
        </div>
      )}

      {confirmDelete && (
        <div
          className="asset-delete-confirm"
          role="alertdialog"
          aria-label="确认移除已引用素材"
        >
          <p>
            <span>
              选中 {confirmDelete.ids.length} 项中有{" "}
              <strong>{confirmDelete.inUseCount}</strong> 项正被画布节点使用
            </span>
            <small>仅从本项目移除，不删除硬盘原文件 · Ctrl+Z 可撤销</small>
          </p>
          <div className="asset-delete-confirm-actions">
            <button
              type="button"
              className="primary"
              onClick={() => executeRemove(confirmDelete.ids, "detach")}
            >
              移出素材库（保留画布节点）
            </button>
            {confirmDelete.unusedCount > 0 && (
              <button
                type="button"
                onClick={() => executeRemove(confirmDelete.ids, "unused-only")}
              >
                仅删未用的 {confirmDelete.unusedCount} 项
              </button>
            )}
            <button
              type="button"
              className="danger"
              onClick={() => executeRemove(confirmDelete.ids, "cascade")}
            >
              连同画布节点一起删
            </button>
            <button type="button" onClick={() => setConfirmDelete(null)}>
              取消
            </button>
          </div>
        </div>
      )}

      <div
        className="asset-scroll"
        ref={scroll}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          if (hover.value) hover.close();
          setView((v) => ({ ...v, top }));
        }}
        onPointerDown={handleScrollPointerDown}
        onPointerMove={handleScrollPointerMove}
        onPointerUp={endMarquee}
        onPointerCancel={endMarquee}
      >
        <div
          className="asset-virtual"
          style={{
            height: Math.max(0, totalRows * layout.rowHeight - layout.gap),
            ...(fluid ? {
              display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax("+fluid+"px,1fr))",
              alignContent:"start",gap:layout.gap,gridAutoRows:layout.cardHeight+"px",
              paddingTop:Math.min(startRow,totalRows)*layout.rowHeight,
            }:{})
          }}
          data-testid="asset-virtual"
        >
          {filtered.slice(startIndex, endIndex).map((a, offset) => {
            const i = startIndex + offset;
            const rowIndex = Math.floor(i / layout.cols);
            const colIndex = i % layout.cols;
            const chosen = selectedSet.has(a.id);
            const broken = brokenIds.has(a.id);
            const count = usage.get(a.id) || 0;
            return (
              <button
                type="button"
                key={a.id}
                className={
                  "asset" +
                  (chosen ? " selected" : "") +
                  (locatedId === a.id ? " locate-pulse" : "") +
                  (broken ? " is-offline" : "")
                }
                style={fluid ? {position:"relative",width:"100%",height:"100%",minWidth:0} : {
                  top: rowIndex * layout.rowHeight,
                  left: colIndex * (layout.colWidth + layout.gap),
                  width: layout.colWidth,
                  height: layout.cardHeight,
                }}
                title={`${a.name}\n${a.width} × ${a.height}${a.metadata?.description ? `\n${a.metadata.description}` : `\n${a.path}`}\n${batchMode ? "单击勾选 · 按住拖动框选" : "双击或 Enter 加入画布 · 右键更多操作 · Ctrl / Shift 多选"}`}
                aria-label={`资源 ${a.name}`}
                aria-pressed={chosen}
                draggable={!batchMode && !inPuzzle}
                onPointerDown={(e) => {
                  hover.close();
                  if (inPuzzle && !batchMode && !broken)
                    beginAssetPuzzleDrag(e, a);
                }}
                onPointerEnter={(event) => {
                  if (
                    prefs.hoverPreview &&
                    !batchMode &&
                    !marquee &&
                    !broken &&
                    event.pointerType === "mouse" &&
                    event.buttons === 0
                  )
                    hover.enter(a, event.currentTarget);
                }}
                onPointerLeave={hover.leave}
                onDragStart={(e) => {
                  hover.close();
                  const dragged =
                    chosen && selected.length > 1
                      ? libraryAssets
                          .filter((item) => selectedSet.has(item.id))
                          .map((item) => item.id)
                      : [a.id];
                  e.dataTransfer.setData("application/x-tk-asset", a.id);
                  if (dragged.length > 1)
                    e.dataTransfer.setData(
                      "application/x-tk-assets",
                      JSON.stringify(dragged),
                    );
                }}
                onClick={(e) => {
                  if (suppressClick.current) return;
                  if (e.shiftKey && anchor.current) {
                    const k = filtered.findIndex(
                      (v) => v.id === anchor.current,
                    );
                    if (k >= 0) {
                      const range = filtered
                        .slice(Math.min(i, k), Math.max(i, k) + 1)
                        .map((v) => v.id);
                      setSelected([
                        ...new Set(
                          e.ctrlKey || e.metaKey || batchMode
                            ? [...selected, ...range]
                            : range,
                        ),
                      ]);
                      return;
                    }
                  }
                  if (batchMode || e.ctrlKey || e.metaKey) {
                    toggleOne(a.id);
                    return;
                  }
                  setSelected([a.id]);
                  anchor.current = a.id;
                }}
                onDoubleClick={(e) => {
                  if (batchMode) return;
                  hover.close();
                  if (inPuzzle && !broken) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    usePuzzleBus.getState().dispatchAction({
                      payload: { kind: "asset", asset: a },
                      intent: "stage",
                      sourceRect: {
                        left: rect.left,
                        top: rect.top,
                        width: rect.width,
                        height: rect.height,
                      },
                      label: a.name,
                    });
                    return;
                  }
                  addAssets([a]);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  hover.close();
                  if (!selectedSet.has(a.id)) {
                    setSelected([a.id]);
                    anchor.current = a.id;
                  }
                  setMenu({ id: a.id, x: e.clientX, y: e.clientY });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addAssets([a]);
                    return;
                  }
                  if (
                    (e.shiftKey && e.key === "F10") ||
                    e.key === "ContextMenu"
                  ) {
                    e.preventDefault();
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (!selectedSet.has(a.id)) setSelected([a.id]);
                    setMenu({ id: a.id, x: rect.left + 12, y: rect.top + 24 });
                  }
                }}
              >
                <div className="asset-image">
                  {broken ? (
                    <div className="asset-offline-fallback">
                      <ImageOff size={prefs.viewMode === "list" ? 15 : 18} />
                      {prefs.viewMode !== "list" && <em>原图离线</em>}
                    </div>
                  ) : (
                    <img
                      alt={a.name}
                      loading="lazy"
                      src={`tkasset://image/${a.id}`}
                      draggable={false}
                      onError={() => markBroken(a.id)}
                      onLoad={() => clearBroken(a.id)}
                    />
                  )}
                  <span className="af-asset-delete" role="button" tabIndex={0} aria-label={"从素材库删除 "+a.name} title="从素材库删除（不动硬盘原图）"
                    onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
                    onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.stopPropagation();e.preventDefault();requestRemove([a.id]);}}}
                    onClick={e=>{e.stopPropagation();requestRemove([a.id]);}}><Trash2 size={13}/></span>
                  <span
                    className={"asset-check" + (chosen ? " checked" : "")}
                    title={chosen ? "取消勾选" : "勾选此素材"}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleOne(a.id);
                    }}
                  >
                    {chosen ? <Check size={11} /> : null}
                  </span>
                  {prefs.viewMode !== "list" && count > 0 && (
                    <span className="asset-usage-badge">
                      {`${count} 实例`}
                    </span>
                  )}
                  {inPuzzle && !batchMode && !broken && (
                    <span
                      className="asset-puzzle-quick"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <span
                        role="button"
                        tabIndex={-1}
                        className="asset-puzzle-pill primary"
                        title="加入拼图工作台并切为主图"
                        onClick={(e) => {
                          e.stopPropagation();
                          hover.close();
                          const rect = e.currentTarget
                            .closest(".asset")
                            ?.getBoundingClientRect();
                          usePuzzleBus.getState().dispatchAction({
                            payload: { kind: "asset", asset: a },
                            intent: "stage",
                            sourceRect: rect
                              ? {
                                  left: rect.left,
                                  top: rect.top,
                                  width: rect.width,
                                  height: rect.height,
                                }
                              : undefined,
                            label: a.name,
                          });
                        }}
                      >
                        上台
                      </span>
                      <span
                        role="button"
                        tabIndex={-1}
                        className="asset-puzzle-pill"
                        title="作为服装/风格参考图飞入当前组"
                        onClick={(e) => {
                          e.stopPropagation();
                          hover.close();
                          const rect = e.currentTarget
                            .closest(".asset")
                            ?.getBoundingClientRect();
                          usePuzzleBus.getState().dispatchAction({
                            payload: { kind: "asset", asset: a },
                            intent: "reference",
                            sourceRect: rect
                              ? {
                                  left: rect.left,
                                  top: rect.top,
                                  width: rect.width,
                                  height: rect.height,
                                }
                              : undefined,
                            label: a.name,
                          });
                        }}
                      >
                        +参考
                      </span>
                    </span>
                  )}
                </div>
                {prefs.viewMode === "list" ? (
                  <div className="asset-list-meta">
                    <span className="asset-name" title={a.name}>{inPuzzle?displayName(a.name):a.name}</span>
                    <small>
                      {a.width} × {a.height}
                      {a.metadata?.category ? ` · ${a.metadata.category}` : ""}
                      {count > 0 ? ` · ${count} 实例` : ""}
                      {broken ? " · 离线" : ""}
                    </small>
                  </div>
                ) : prefs.viewMode === "grid" && !inPuzzle ? (
                  <>
                    <span className="asset-name">{a.name}</span>
                    <small>
                      {a.width} × {a.height}
                      {count > 0 ? ` · ${count} 用` : ""}
                    </small>
                  </>
                ) : null}
              </button>
            );
          })}
          {marquee && (
            <div
              className="asset-marquee"
              data-testid="asset-marquee"
              aria-hidden="true"
              style={{
                left: Math.min(marquee.startX, marquee.endX),
                top: Math.min(marquee.startY, marquee.endY),
                width: Math.abs(marquee.endX - marquee.startX),
                height: Math.abs(marquee.endY - marquee.startY),
              }}
            />
          )}
        </div>
        {!filtered.length && (nav.id===allFolders || query || statusFilter!=="all" || ![...catalog.values()].some(f=>f.parent===nav.id)) && (
          <div className="library-empty">
            {nav.id!==allFolders&&!query&&!folder&&statusFilter==="all"&&nav.id ? <><p>这个文件夹还是空的</p><span>选择素材后点「归类到文件夹」，或在这里新建子文件夹。</span></> : inPuzzle && (query||folder||statusFilter!=="all") ? <><p>当前筛选无匹配项</p><button className="graph-button" onClick={()=>{setFolder("");setStatusFilter("all");clearQuery()}}>清除筛选</button></>:<>
            <p>
              {libraryAssets.length ? "没有匹配的素材" : "素材会在这里归档"}
            </p>
            <span>
              {libraryAssets.length
                ? "试试清空搜索词或切换筛选条件"
                : "选择文件夹即可批量导入子目录图片"}
            </span></>}
          </div>
        )}
      </div>

      {hover.value &&
        !menu &&
        !preview &&
        !quickImage &&
        !batchMode &&
        !marquee && (
          <GalleryHover
            key={"id" in hover.value.item ? hover.value.item.id : "hover"}
            value={hover.value}
            stop={hover.stop}
            leave={hover.leave}
            close={hover.close}
            expand={() => {
              const item = hover.value?.item;
              hover.close();
              if (item && "id" in item) setPreview(item);
            }}
            select={() => {
              const item = hover.value?.item;
              if (item && "id" in item) {
                setSelected([item.id]);
                anchor.current = item.id;
              }
            }}
          />
        )}

      {menu && menuAsset && (
        <AssetMenu
          asset={menuAsset}
          selectedCount={menuMulti}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onEdit={() => setEditing(menu.id)}
          onAdd={() => addAssets([menuAsset])}
          onAddSelected={() =>
            addAssets(libraryAssets.filter((a) => selectedSet.has(a.id)))
          }
          onQuickPrompt={(replacement) => {
            setQuickImage({
              asset: menuAsset,
              role: replacement ? "replacement" : undefined,
            });
          }}
          onPreview={() => setPreview(menuAsset)}
          onRemove={() =>
            requestRemove(menuMulti > 1 ? selected : [menuAsset.id])
          }
        />
      )}

      {quickImage && (
        <QuickImagePrompt
          request={quickImage}
          onClose={() => setQuickImage(null)}
        />
      )}

      {preview && (
        <ImagePreview
          name={preview.name}
          src={`tkasset://image/${preview.id}?full=1`}
          onClose={() => setPreview(null)}
        />
      )}

      {editing && p.assets.find((a) => a.id === editing) && (
        <AssetEditor
          asset={p.assets.find((a) => a.id === editing)!}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
