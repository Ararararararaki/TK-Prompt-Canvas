import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type KeyboardEvent,
} from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Images,
  RefreshCw,
  Search,
} from "lucide-react";
import type { GalleryItem, GallerySource } from "../../shared/gallery";
import { isLibraryAsset, type Asset } from "../../shared/model";
import { galleryMatchKey } from "../../shared/gallery";
import {
  addImported,
  locateAssetInLibrary,
  saveAssetsToLibrary,
} from "../core/actions";
import { useStore } from "../core/store";
import { isWorkflowView } from "../core/workbench-view";
import { usePuzzleBus, useWorkbenchMode } from "../core/workbench-drop";
import ImagePreview from "./ImagePreview";
import {GalleryBlocks,GalleryTagChips} from "./GalleryBlocks";
import {useGalleryBlocks,tagKey} from "../core/gallery-blocks";
import TagSearchInput from "./TagSearchInput";
import GalleryFilterControl from "./GalleryFilters";
import GalleryHistory from "./GalleryHistory";
import GalleryHover, {
  GalleryThumbnail,
  useGalleryHover,
} from "./GalleryHover";
import {
  galleryFeedItems,
  galleryFeedNext,
  galleryFeedIndexes,
  type GalleryChunk,
} from "../core/gallery-feed";
import AssetMenu from "./AssetMenu";
import QuickImagePrompt, { type QuickImageRequest } from "./QuickImagePrompt";
import {
  emptyGalleryVisit,
  readGallerySources,
  readGalleryView,
  rememberGallerySources,
  writeGalleryView,
  editGalleryHistory,
  type GalleryView,
  type GalleryVisit,
} from "../core/gallery-preferences";

const message = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    "",
  );
const localSource = "project";
const localPageSize = 30;

export default function ToolkitGallery({
  binding,
}: {
  binding?: {
    nodeId: string;
    asset?: Asset;
    select: (asset: Asset) => boolean;
  };
} = {}) {
  const project = useStore((s) => s.project);
  const projectId = project.id;
  const assets = project.assets;
  const workflowMode = useWorkbenchMode((s) => s.workflowMode);
  const inPuzzle =
    !binding && isWorkflowView(project) && workflowMode === "puzzle";
  const scope = binding ? `node:${projectId}:${binding.nodeId}` : "sidebar";
  const [view, setView] = useState(() => readGalleryView(scope));
  const remembered = useRef(view);
  const [previewAsset, setPreviewAsset] = useState<Asset | null>(null);
  const [boundKey, setBoundKey] = useState<{
    key: string;
    assetId: string;
  } | null>(null);
  const importTurn = useRef(0);
  const bindingRef = useRef(binding);
  bindingRef.current = binding;
  const [sources, setSources] = useState<GallerySource[]>(readGallerySources);
  const [sourceId, setSourceId] = useState(() =>
    (binding && view.source === localSource) ||
    sources.some((item) => item.id === view.source)
      ? view.source
      : "",
  );
  const activeSource = useRef(sourceId);
  activeSource.current = sourceId;
  const [chunks, setChunks] = useState<GalleryChunk[]>([]);
  const chunksRef = useRef(chunks);
  const feedSignature = useRef("");
  chunksRef.current = chunks;
  const blocks = useGalleryBlocks();
  const blocked = useMemo(()=>new Set(blocks.enabled ? blocks.tags : []),[blocks]);
  const rawFeed = useMemo(() => galleryFeedItems(chunks), [chunks]);
  const feedItems = useMemo(() => blocked.size ? rawFeed.filter(({item})=>!item.tags.some(t=>blocked.has(tagKey(t)))) : rawFeed,[rawFeed,blocked]);
  const hiddenCount = rawFeed.length - feedItems.length;
  const items = useMemo(() => feedItems.map(({ item }) => item), [feedItems]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [cacheWarning, setCacheWarning] = useState("");
  const pendingPage = useRef<number | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const activeRequest = useRef("");
  const [preview, setPreview] = useState<GalleryItem | null>(null);
  const hover = useGalleryHover();
  const hoverEnabled = view.hoverPreview !== false;
  const scrollFrame = useRef(0);
  const [quick, setQuick] = useState<QuickImageRequest | null>(null);
  const [menu, setMenu] = useState<{
    item: GalleryItem | Asset;
    x: number;
    y: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [sourceError, setSourceError] = useState("");
  const [host, setHost] = useState<{ enabled: boolean; running: boolean }>();
  const [changingHost, setChangingHost] = useState(false);
  async function changeHost(enabled?: boolean, restart = false) {
    setChangingHost(true);
    if (enabled !== undefined) setHost({ enabled, running: false });
    try {
      const next = await window.desktop.galleryMode(enabled, restart);
      setHost(next);
      if (enabled !== undefined || restart) await load(true);
    } catch (err) {
      setHost(host);
      setSourceError(message(err));
    } finally {
      setChangingHost(false);
    }
  }
  useEffect(() => {
    void changeHost();
  }, []);
  const [saveError, setSaveError] = useState("");
  const request = useRef(0);
  const results = useRef<HTMLDivElement>(null);
  const restoreScroll = useRef<number | null>(0);
  const restoring = useRef(false);
  const pendingJump = useRef<number | null>(null);
  const source = sources.find((item) => item.id === sourceId);
  const local = !!binding && sourceId === localSource;
  const current = view.visits[sourceId] ?? emptyGalleryVisit;
  const { draft: query, resolved: correction, pages, filters } = current;
  useEffect(() => {
    hover.close();
    return () => cancelAnimationFrame(scrollFrame.current);
  }, [sourceId, current.query, filters]);
  const next = galleryFeedNext(chunks, pages, true);
  const numbered = !!source?.numbered;
  const [jumpText, setJumpText] = useState("");
  const [nextFailed, setNextFailed] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  useEffect(()=>{
    hover.close();
    setMenu(null);
    if(preview?.tags.some(t=>blocked.has(tagKey(t)))) setPreview(null);
  },[blocked]);
  const selected = items.find((item) => item.key === current.selected);
  const localItems = useMemo(() => {
    if (!local) return [];
    const terms = current.query
      .trim()
      .split(/\s+/u)
      .map(galleryMatchKey)
      .filter(Boolean);
    return assets.filter((asset) => {
      if (!isLibraryAsset(asset)) return false;
      const value = galleryMatchKey(
        [
          asset.name,
          asset.metadata?.description,
          ...(asset.metadata?.tags ?? []),
        ].join(" "),
      );
      return terms.every((term) => value.includes(term));
    });
  }, [assets, local, current.query]);
  const localPage = Math.min(
    current.localPage,
    Math.max(0, Math.ceil(localItems.length / localPageSize) - 1),
  );
  const pageIndex = Math.min(
    current.pageIndex ?? pages.length - 1,
    local ? localPage : pages.length - 1,
  );

  function visitFor(id: string) {
    return remembered.current.visits[id] ?? emptyGalleryVisit;
  }

  function captureScroll() {
    const element = results.current;
    const id = activeSource.current;
    if (!element || !id || loading || restoring.current) return;
    patchVisit(id, { scroll: element.scrollTop });
  }

  function remember(value: GalleryView, scrollOnly = false) {
    remembered.current = value;
    if (!scrollOnly) setView(value);
    writeGalleryView(scope, value, scrollOnly);
  }

  function patchVisit(
    id: string,
    patch: Partial<GalleryVisit>,
    scrollOnly = false,
  ) {
    const updated = { ...visitFor(id), ...patch };
    remember(
      {
        ...remembered.current,
        visits: { ...remembered.current.visits, [id]: updated },
      },
      scrollOnly,
    );
    return updated;
  }

  function cancelSearch() {
    if (activeRequest.current)
      void window.desktop.galleryCancel(activeRequest.current).catch(() => {});
    activeRequest.current = "";
    pendingPage.current = null;
  }

  function updateChunks(value: GalleryChunk[]) {
    chunksRef.current = value;
    setChunks(value);
  }

  async function search(id: string, visit: GalleryVisit, refresh = false) {
    const signature = JSON.stringify([id, visit.query, visit.filters]);
    const previous =
      feedSignature.current === signature ? chunksRef.current : [];
    cancelSearch();
    const turn = ++request.current;
    const job = `${requestId.current}:${turn}`;
    activeRequest.current = job;
    setSourceId(id);
    setMenu(null);
    setSaveError("");
    setError("");
    setMoreError("");
    setCacheWarning("");
    setLoadingMore(false);
    setPaused(false);
    setNextFailed(null);
    setJumpText("");
    pendingJump.current = null;
    restoreScroll.current = visit.scroll;
    restoring.current = true;
    if (binding && id === localSource) {
      updateChunks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    updateChunks([]);
    try {
      const term = visit.resolved || visit.query;
      const restored: GalleryChunk[] = [];
      const indices = galleryFeedIndexes(
        visit.pages,
        visit.feedStart,
        visit.loadedPages,
      );
      for (const index of indices) {
        const page = await window.desktop.gallerySearch({
          source: id,
          query: term,
          cursor: visit.pages[index],
          filters: visit.filters,
          preferCache: !(
            refresh && index === (visit.pageIndex ?? visit.pages.length - 1)
          ),
          requestId: job,
        });
        if (request.current !== turn) return;
        const used = page.queryUsed || term;
        const resolved = used !== visit.query && used.length <= 250 ? used : "";
        if (resolved !== visitFor(id).resolved) patchVisit(id, { resolved });
        if (page.warning) setCacheWarning(page.warning);
        restored.push({
          index,
          cursor: visit.pages[index],
          received: page.received,
          total: page.total,
          items: page.items,
          next: page.next,
        });
      }
      updateChunks(restored);
      feedSignature.current = signature;
      patchVisit(id, { feedStart: indices[0], loadedPages: indices });
    } catch (error) {
      if (request.current === turn) {
        if (previous.length) {
          updateChunks(previous);
          setCacheWarning("刷新失败，已保留之前的图片。" + message(error));
        } else setError(message(error));
      }
    } finally {
      if (request.current === turn) setLoading(false);
    }
  }

  async function loadPage(index: number, jump = false, direct = false) {
    const visit = visitFor(sourceId);
    if (index < 0 || index > 99999 || loading) return;
    if (chunksRef.current.some((c) => c.index === index)) {
      if (jump) jumpPage(index);
      return;
    }
    if (pendingPage.current !== null) {
      if (!direct) return;
      cancelSearch();
      ++request.current;
    }
    const turn = request.current,
      id = sourceId;
    const job = requestId.current + ":" + turn;
    activeRequest.current = job;
    const reset =
      numbered &&
      (direct ||
        (index < visit.pages.length && !visit.pages[index] && index > 0) ||
        index < (chunksRef.current[0]?.index ?? 0));
    let cursor = reset
      ? index === 0
        ? null
        : "page:" + (index + 1)
      : index < visit.pages.length
        ? visit.pages[index]
        : galleryFeedNext(chunksRef.current, visit.pages, true);
    if (!cursor && index !== 0) return;
    pendingPage.current = index;
    setLoadingMore(true);
    setMoreError("");
    setPaused(false);
    setNextFailed(null);
    let previous = reset ? [] : chunksRef.current,
      cursors = visit.pages.slice();
    let target = index;
    try {
      for (let attempt = 0; attempt < 3; attempt++, target++) {
        const page = await window.desktop.gallerySearch({
          source: id,
          query: visit.resolved || visit.query,
          cursor,
          filters: visit.filters,
          preferCache: true,
          requestId: job,
        });
        if (request.current !== turn) return;
        const known = new Set(
          previous.flatMap((c) => c.items.map((i) => i.key)),
        );
        const empty = page.items.every((i) => known.has(i.key));
        if (
          reset &&
          !attempt &&
          !page.items.length &&
          !page.next &&
          !page.received
        ) {
          if (page.warning) {
            setCacheWarning(page.warning + " 已保留原页。");
            return;
          }
          setCacheWarning("第 " + (target + 1) + " 页没有结果，已保留当前页。");
          return;
        }
        if (reset && !attempt) {
          cursors = Array(target + 1).fill(null);
          restoreScroll.current = 0;
        }
        cursors[target] = cursor;
        const added: GalleryChunk = {
          index: target,
          cursor,
          items: page.items,
          next: page.next,
          received: page.received,
          total: page.total,
        };
        previous = [...previous, added].sort((a, b) => a.index - b.index);
        const indices = previous.map((c) => c.index);
        patchVisit(id, {
          pages: cursors.slice(),
          feedStart: indices[0],
          loadedPages: indices,
          ...(jump
            ? { pageIndex: target, scroll: reset ? 0 : visit.scroll }
            : {}),
        });
        if (jump) pendingJump.current = target;
        updateChunks(previous);
        setCacheWarning(
          page.warning || (empty ? "本页内容重复或已过滤。" : ""),
        );
        const more = galleryFeedNext(previous, cursors, true);
        if (!empty || !more || target >= 99999) break;
        if (attempt === 2) {
          setPaused(true);
          setCacheWarning("连续三页没有新图片，已暂停。可手动继续。");
          break;
        }
        cursor = more;
      }
    } catch (e) {
      if (request.current === turn) {
        setNextFailed(target);
        setMoreError(message(e));
      }
    } finally {
      if (request.current === turn) {
        pendingPage.current = null;
        setLoadingMore(false);
      }
    }
  }

  function jumpToNumber() {
    const target = Number(jumpText) - 1;
    if (!Number.isInteger(target) || target < 0 || target > 99999) {
      useStore.getState().notify("请输入有效页码");
      return;
    }
    setJumpText("");
    if (local) {
      const n = Math.min(
        target,
        Math.max(0, Math.ceil(localItems.length / localPageSize) - 1),
      );
      if (n <= localPage) jumpPage(n);
      else {
        pendingJump.current = n;
        patchVisit(sourceId, { localPage: n });
      }
    } else void loadPage(target, true, true);
  }
  const pageInput = (
    <div className="gallery-jump">
      <input
        aria-label="输入页码跳转"
        inputMode="numeric"
        maxLength={6}
        title="输入目标页码后按回车"
        value={jumpText}
        placeholder="页码"
        onChange={(e) => setJumpText(e.target.value.replace(/\D/g, ""))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            jumpToNumber();
          }
        }}
      />
      <button type="button" disabled={!jumpText} onClick={jumpToNumber}>
        跳转
      </button>
    </div>
  );
  function jumpPage(index: number) {
    const target = results.current?.querySelector<HTMLElement>(
      `[data-gallery-page="${index}"]`,
    );
    if (target && results.current) {
      results.current.scrollTop +=
        target.getBoundingClientRect().top -
        results.current.getBoundingClientRect().top;
      patchVisit(sourceId, {
        pageIndex: index,
        scroll: results.current.scrollTop,
      });
    } else if (
      !local &&
      !chunksRef.current.some((chunk) => chunk.index === index)
    )
      void loadPage(index, true);
    else patchVisit(sourceId, { pageIndex: index });
  }

  async function load(refresh = false) {
    cancelSearch();
    ++request.current;
    const preferred = remembered.current.source;
    setSourceError("");
    setError("");
    const resume =
      (binding && preferred === localSource) ||
      sources.some((item) => item.id === preferred);
    if (resume) void search(preferred, visitFor(preferred), refresh);
    else setLoading(true);
    const activeTurn = request.current;
    try {
      const available = await window.desktop.gallerySources();
      if (request.current !== activeTurn) return;
      const retained =
        preferred !== localSource &&
        !available.some((item) => item.id === preferred)
          ? [...available, ...sources.filter((item) => item.id === preferred)]
          : available;
      setSources(retained);
      rememberGallerySources(retained);
      if (resume) {
        if (
          preferred !== localSource &&
          !available.some((item) => item.id === preferred)
        )
          setSourceError("上次使用的图源暂不可用，已保留浏览记录。");
        return;
      }
      const initial =
        available.find((item) => item.id === preferred) ??
        available.find((item) => item.id === "safebooru") ??
        available[0];
      if (initial) {
        if (!preferred) remember({ ...remembered.current, source: initial.id });
        if (preferred && preferred !== initial.id)
          setSourceError("上次使用的图源暂不可用，可刷新重试。");
        void search(initial.id, visitFor(initial.id));
      } else {
        setSourceError("当前没有可用的在线图源。");
        if (binding) void search(localSource, visitFor(localSource));
        else setLoading(false);
      }
    } catch (error) {
      if (request.current !== activeTurn) return;
      setSourceError(message(error));
      if (!resume) {
        if (binding && !sourceId)
          void search(localSource, visitFor(localSource));
        else setLoading(false);
      }
    }
  }

  useEffect(() => {
    void load();
    return () => {
      const element = results.current;
      if (element && activeSource.current && !restoring.current)
        patchVisit(activeSource.current, { scroll: element.scrollTop });
      request.current++;
      importTurn.current++;
      cancelSearch();
      writeGalleryView(scope, remembered.current, false);
    };
  }, []);

  useLayoutEffect(() => {
    if (
      !loading &&
      !error &&
      results.current &&
      restoreScroll.current !== null
    ) {
      results.current.scrollTop = restoreScroll.current;
      restoreScroll.current = null;
      restoring.current = false;
    }
    if (!loading && pendingJump.current !== null) {
      const index = pendingJump.current;
      pendingJump.current = null;
      jumpPage(index);
    }
  }, [sourceId, loading, items, localPage, localItems, error]);

  function chooseSource(id: string) {
    captureScroll();
    setSourceError("");
    remember({ ...remembered.current, source: id });
    void search(id, visitFor(id));
  }

  function submit(raw = query, applied = filters) {
    if (!source) return;
    const text = source.searchable ? raw.trim() : "";
    if (text) editGalleryHistory(source.id, "add", text);
    const visit = patchVisit(source.id, {
      draft: source.searchable ? raw : "",
      query: text,
      resolved: "",
      filters: applied,
      pages: [null],
      feedStart: 0,
      loadedPages: [0],
      pageIndex: 0,
      scroll: 0,
      selected: "",
    });
    void search(source.id, visit, true);
  }

  function searchTag(tag:string,append:boolean) {
    const value = append && sourceId !== "pixiv" ? [...new Set([...query.trim().split(/\s+/),tag])].join(" ").trim() : tag;
    if(value.length>250) return useStore.getState().notify("搜索词超过 250 字，请先精简");
    hover.close();
    setPreview(null);
    submit(value);
  }

  function openMenu(item: GalleryItem | Asset) {
    return {
      onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        hover.close();
        setMenu({ item, x: event.clientX, y: event.clientY });
      },
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
        if (
          event.key !== "ContextMenu" &&
          !(event.shiftKey && event.key === "F10")
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        hover.close();
        const rect = event.currentTarget.getBoundingClientRect();
        setMenu({ item, x: rect.left + 12, y: rect.top + 24 });
      },
    };
  }

  async function withOriginal(
    item: GalleryItem,
    action: (asset: Asset) => void,
  ) {
    const turn = ++importTurn.current;
    setSaving(true);
    setSaveError("");
    try {
      const asset = await window.desktop.galleryImport(item.key);
      if (
        importTurn.current === turn &&
        useStore.getState().project.id === projectId
      )
        action(asset);
    } catch (error) {
      if (importTurn.current === turn) setSaveError(message(error));
    } finally {
      if (importTurn.current === turn) setSaving(false);
    }
  }

  function bind(item: GalleryItem) {
    if (
      !binding ||
      (boundKey?.key === item.key && boundKey.assetId === binding.asset?.id)
    )
      return;
    void withOriginal(
      item,
      (asset) => {
        if (bindingRef.current?.select(asset))
          setBoundKey({ key: item.key, assetId: asset.id });
      },
    );
  }

  function save(item: GalleryItem, place: boolean) {
    void withOriginal(item, (asset) => {
      const state = useStore.getState();
      if (place) addImported({ assets: [asset], errors: [] });
      else {
        const existing = state.project.assets.find(
          (entry) => entry.id === asset.id,
        );
        if (existing && isLibraryAsset(existing)) {
          state.notify("已保存在项目素材");
        } else if (
          existing
            ? state.command({
                kind: "asset-library",
                ids: [existing.id],
                inLibrary: true,
              })
            : state.command({ kind: "add", assets: [asset], nodes: [] })
        ) {
          state.notify("已保存在项目素材");
        }
      }
    });
  }

  function openQuick(item: GalleryItem | Asset, replacement: boolean) {
    const role = replacement ? "replacement" : undefined;
    if ("key" in item)
      void withOriginal(item, (asset) =>
        setQuick({ asset, role, fromGallery: true }),
      );
    else setQuick({ asset: item, role });
  }

  const previewToggle = (
          <button
            type="button"
            className={inPuzzle ? "gallery-preview-toggle" : "icon-button"}
            aria-label="悬浮预览"
            title={hoverEnabled ? "已开启，鼠标停在缩略图上即可查看大图，点击关闭" : "点击开启鼠标悬停大图预览"}
            aria-pressed={hoverEnabled}
            onClick={() => {
              hover.close();
              remember({ ...remembered.current, hoverPreview: !hoverEnabled });
            }}
          >
            {inPuzzle ? (hoverEnabled ? "悬浮预览 · 开" : "悬浮预览 · 关") : <Images size={15} />}
          </button>
  );
  const sourceTools=<>
        <div className="gallery-source-row">
          {inPuzzle && <span>图源</span>}
          <select
            aria-label="画廊图源"
            title={`切换画廊图源 · ${source?.label ?? "选择图源"}`}
            value={sourceId}
            disabled={!binding && !sources.length}
            onChange={(event) => chooseSource(event.currentTarget.value)}
          >
            {!sourceId && <option value="">选择图源</option>}
            {binding && <option value={localSource}>项目素材</option>}
            {sources.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          {!local && <GalleryBlocks hidden={hiddenCount}/>}
          {!inPuzzle && previewToggle}
          <button
            type="button"
            className="icon-button"
            aria-label="刷新画廊"
            title="刷新画廊"
            onClick={() => {
              captureScroll();
              void (source && !sourceError
                ? search(sourceId, visitFor(sourceId), true)
                : load(true));
            }}
          >
            <RefreshCw size={15} />
            {inPuzzle && "刷新"}
          </button>
        </div>
        {host && !local && (
          <div className="gallery-service">
            <label title="自动启动本机 Toolkit 画廊，退出后按需恢复。不可用时使用 ComfyUI。">
              <input
                type="checkbox"
                disabled={changingHost}
                checked={host.enabled}
                onChange={(e) => void changeHost(e.target.checked)}
              />
              独立画廊
            </label>
            {host.enabled ? (
              <button
                type="button"
                disabled={changingHost}
                onClick={() => void changeHost(undefined, true)}
              >
                {host.running ? "重启画廊" : "已回退 · 重试"}
              </button>
            ) : (
              <span>随 ComfyUI</span>
            )}
            {inPuzzle && previewToggle}
          </div>
        )}
  </>;
  return (
    <section
      className={binding ? "toolkit-gallery graph-gallery" : "toolkit-gallery"}
      aria-label={binding ? "画廊节点浏览" : "TK 多重画廊"}
    >
      <form
        className="gallery-controls"
        onSubmit={(event) => {
          event.preventDefault();
          if (!local) submit();
        }}
      >
        {sourceTools}
        {source && (
          <GalleryFilterControl compact={inPuzzle}
            key={`filters-${source.id}`}
            source={source.id}
            hasQuery={!!query.trim()}
            value={filters}
            apply={(applied) => submit(query, applied)}
          />
        )}
        {local && (
          <input
            aria-label="搜索项目素材"
            placeholder="搜索名称、标签或提示词"
            maxLength={250}
            value={query}
            onChange={(event) => {
              const text = event.currentTarget.value;
              restoreScroll.current = 0;
              patchVisit(sourceId, {
                draft: text,
                query: text,
                scroll: 0,
                localPage: 0,
                pageIndex: 0,
              });
            }}
          />
        )}
        {source?.searchable && (
          <div className="gallery-query-row" key={source.id}>
            <TagSearchInput
              label="搜索画廊"
              value={query}
              setValue={(draft) => patchVisit(sourceId, { draft })}
              onClear={() => submit("")}
              onChoose={submit}
              source={source.id}
              whole={source.id === "pixiv"}
            >
              <button
                type="submit"
                className="icon-button"
                aria-label="搜索图片"
              >
                <Search size={14} />
              </button>
            </TagSearchInput>
            <GalleryHistory source={source.id} search={submit} />
          </div>
        )}
      </form>
      {!local && hiddenCount>0 && <small className="gallery-correction">已按屏蔽词隐藏 {hiddenCount} 张</small>}
      {sourceError && (
        <p className="hint" role="alert">
          {sourceError}
        </p>
      )}
      {!binding && saving && (
        <p className="hint" role="status">
          正在载入原图…
        </p>
      )}
      {source?.searchable && query.trim() !== current.query && (
        <p className="gallery-correction">按 Enter 搜索新关键词</p>
      )}
      {correction && (
        <p className="gallery-correction" role="status" title={correction}>
          已按「{correction}」匹配
        </p>
      )}
      <div
        className="gallery-results"
        ref={results}
        aria-busy={loading}
        onScroll={(event) => {
          const element = event.currentTarget;
          if (hover.value) hover.close();
          cancelAnimationFrame(scrollFrame.current);
          scrollFrame.current = requestAnimationFrame(() => {
            const scroll = element.scrollTop;
            if (
              !loading &&
              !error &&
              !restoring.current &&
              sourceId &&
              (items.length || localItems.length) &&
              scroll !== visitFor(sourceId).scroll
            ) {
              const top = element.getBoundingClientRect().top;
              const tiles = element.querySelectorAll<HTMLElement>(
                "[data-gallery-page]",
              );
              let low = 0,
                high = tiles.length;
              while (low < high) {
                const middle = (low + high) >>> 1;
                if (tiles[middle].getBoundingClientRect().bottom > top + 4)
                  high = middle;
                else low = middle + 1;
              }
              const visible = tiles[low];
              const index = Number(visible?.dataset.galleryPage ?? pageIndex);
              patchVisit(
                sourceId,
                { scroll, pageIndex: index },
                index === visitFor(sourceId).pageIndex,
              );
              if (
                element.scrollHeight - scroll - element.clientHeight <
                Math.max(140, element.clientHeight / 2)
              ) {
                if (
                  local &&
                  (localPage + 1) * localPageSize < localItems.length
                )
                  patchVisit(sourceId, { localPage: localPage + 1 });
                else if (!local && next && !moreError && !paused)
                  void loadPage(pages.length);
              }
            }
          });
        }}
      >
        {loading ? (
          <p className="hint" role="status">
            正在取图…
          </p>
        ) : local ? (
          localItems.length ? (
            <div className="gallery-grid">
              {localItems
                .slice(0, (localPage + 1) * localPageSize)
                .map((asset, index) => (
                  <button
                    type="button"
                    key={asset.id}
                    data-gallery-page={Math.floor(index / localPageSize)}
                    className="gallery-item"
                    aria-label={asset.name}
                    aria-pressed={binding.asset?.id === asset.id}
                    {...openMenu(asset)}
                    onPointerEnter={(event) => {
                      if (hoverEnabled && event.pointerType === "mouse")
                        hover.enter(asset, event.currentTarget);
                    }}
                    onPointerLeave={hover.leave}
                    onClick={() => {
                      importTurn.current++;
                      setSaving(false);
                      setSaveError("");
                      binding.select(asset);
                    }}
                    onDoubleClick={() => {
                      hover.close();
                      setPreviewAsset(asset);
                    }}
                  >
                    <span className="gallery-picture">
                      <GalleryThumbnail src={"tkasset://image/" + asset.id} />
                    </span>
                    <span>{asset.name}</span>
                  </button>
                ))}
            </div>
          ) : (
            <p className="hint">没有匹配的项目素材。</p>
          )
        ) : error ? (
          <div className="gallery-request-error">
            <p className="hint" role="alert">
              {error}
            </p>
            <button
              type="button"
              className="graph-button"
              onClick={() => void search(sourceId, visitFor(sourceId))}
            >
              重试取图
            </button>
            {pages.length > 1 && (
              <button
                type="button"
                className="graph-button"
                onClick={() =>
                  void search(
                    sourceId,
                    patchVisit(sourceId, {
                      pages: [null],
                      feedStart: 0,
                      loadedPages: [0],
                      pageIndex: 0,
                      scroll: 0,
                    }),
                    true,
                  )
                }
              >
                回到第一页
              </button>
            )}
          </div>
        ) : !items.length ? (
          hiddenCount ? <div className="gallery-empty"><strong>当前结果全部命中屏蔽词</strong><span>可调整屏蔽词或继续翻页</span></div> : !sourceError && (
            inPuzzle ? <div className="gallery-empty"><strong>当前筛选无匹配项</strong><button type="button" className="graph-button" onClick={()=>submit("",{})}>清除筛选</button></div> : <p className="hint">这一页没有图片，可以换关键词或继续翻页。</p>
          )
        ) : (
          <div className="gallery-grid">
            {feedItems.map(({ item, pageIndex: itemPage }) => (
              <button
                key={item.key}
                data-gallery-page={itemPage}
                type="button"
                aria-label={item.name}
                aria-pressed={
                  binding
                    ? (boundKey?.key === item.key &&
                        boundKey.assetId === binding.asset?.id) ||
                      (binding.asset?.metadata?.provenance?.library ===
                        "TK 多重画廊" &&
                        binding.asset.name === item.name)
                    : selected?.key === item.key
                }
                className="gallery-item"
                draggable={!binding && !inPuzzle}
                {...openMenu(item)}
                onPointerDown={(event) => {
                  if (
                    !inPuzzle ||
                    event.button !== 0 ||
                    (event.target as HTMLElement).closest(".asset-puzzle-quick")
                  )
                    return;
                  const startX = event.clientX;
                  const startY = event.clientY;
                  const rect = event.currentTarget.getBoundingClientRect();
                  let active = false;
                  let lastX = startX;
                  let tilt = 0;
                  const onMove = (ev: PointerEvent) => {
                    if (
                      !active &&
                      Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6
                    )
                      return;
                    active = true;
                    hover.close();
                    const vx = ev.clientX - lastX;
                    lastX = ev.clientX;
                    tilt += (Math.max(-8, Math.min(8, vx * 0.5)) - tilt) * 0.25;
                    usePuzzleBus.getState().setDrag({
                      payload: { kind: "gallery", item },
                      label: item.name,
                      sublabel:
                        item.width && item.height
                          ? `${item.width} × ${item.height}`
                          : "画廊图片",
                      thumb: `tkasset://gallery/${item.key}`,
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
                }}
                onPointerEnter={(event) => {
                  if (hoverEnabled && event.pointerType === "mouse")
                    hover.enter(item, event.currentTarget);
                }}
                onPointerLeave={hover.leave}
                onDragStart={(event) => {
                  hover.close();
                  event.dataTransfer.effectAllowed = "copy";
                  event.dataTransfer.setData(
                    "application/x-tk-gallery",
                    item.key,
                  );
                }}
                title={[
                  item.name,
                  item.width && item.height
                    ? `${item.width} × ${item.height}`
                    : "",
                  item.tags.slice(0, 12).join(" · "),
                ]
                  .filter(Boolean)
                  .join("\n")}
                onClick={() => {
                  if (binding) void bind(item);
                  else {
                    patchVisit(sourceId, { selected: item.key });
                    setSaveError("");
                  }
                }}
                onDoubleClick={() => {
                  hover.close();
                  setPreview(item);
                }}
              >
                <span className="gallery-picture">
                  <GalleryThumbnail src={`tkasset://gallery/${item.key}`} />
                  {inPuzzle && (
                    <span
                      className="asset-puzzle-quick"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <span
                        role="button"
                        tabIndex={-1}
                        className="asset-puzzle-pill primary"
                        title="优先载入预览图并送上拼图工作台"
                        onClick={(e) => {
                          e.stopPropagation();
                          hover.close();
                          const rect = e.currentTarget
                            .closest(".gallery-item")
                            ?.getBoundingClientRect();
                          usePuzzleBus.getState().dispatchAction({
                            payload: { kind: "gallery", item },
                            intent: "stage",
                            sourceRect: rect
                              ? {
                                  left: rect.left,
                                  top: rect.top,
                                  width: rect.width,
                                  height: rect.height,
                                }
                              : undefined,
                            label: item.name,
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
                            .closest(".gallery-item")
                            ?.getBoundingClientRect();
                          usePuzzleBus.getState().dispatchAction({
                            payload: { kind: "gallery", item },
                            intent: "reference",
                            sourceRect: rect
                              ? {
                                  left: rect.left,
                                  top: rect.top,
                                  width: rect.width,
                                  height: rect.height,
                                }
                              : undefined,
                            label: item.name,
                          });
                        }}
                      >
                        +参考
                      </span>
                    </span>
                  )}
                </span>
                <span>{item.name}</span>
              </button>
            ))}
          </div>
        )}
        {!loading && !error && !local && (loadingMore || moreError || (next && (!inPuzzle || items.length > 0 || hiddenCount > 0))) && (
          <div className="gallery-load-more" aria-live="polite">
            {moreError && (
              <p className="hint" role="alert">
                {moreError}
              </p>
            )}
            <button
              type="button"
              className="graph-button"
              disabled={loadingMore}
              onClick={() =>
                void loadPage(
                  nextFailed ?? pages.length,
                  nextFailed !== null,
                  nextFailed !== null && nextFailed !== pages.length,
                )
              }
            >
              {loadingMore
                ? "正在加载下一页…"
                : moreError
                  ? "重试加载下一页"
                  : "加载更多"}
            </button>
          </div>
        )}
        {!loading &&
          !error &&
          !local &&
          items.length > 0 &&
          !next &&
          !loadingMore && (
            <p className="gallery-end">
              已显示 {items.length} 张 · 图源未提供下一页
            </p>
          )}
      </div>
      {cacheWarning && (
        <p className="gallery-correction" role="status" title={cacheWarning}>
          {cacheWarning}
        </p>
      )}
      {binding && (
        <div className="gallery-bound-image" aria-live="polite">
          {binding.asset && (
            <button
              type="button"
              title="查看当前输出图"
              aria-label="查看当前输出图"
              onClick={() => setPreviewAsset(binding.asset ?? null)}
            >
              <img src={"tkasset://image/" + binding.asset.id} alt="" />
            </button>
          )}
          <span title={binding.asset?.name}>
            {saving
              ? "正在载入原图…"
              : binding.asset
                ? "当前输出 · " + binding.asset.name
                : "点击缩略图设为输出"}
          </span>
          {binding.asset && !saving && (
            <button
              type="button"
              className="graph-button gallery-bound-archive"
              title={
                isLibraryAsset(binding.asset)
                  ? "已在项目素材 · 点击定位"
                  : "将当前输出图存入项目素材"
              }
              onClick={() => {
                if (!binding.asset) return;
                if (isLibraryAsset(binding.asset))
                  locateAssetInLibrary(binding.asset.id);
                else saveAssetsToLibrary([binding.asset.id]);
              }}
            >
              <Archive size={12} />
              {isLibraryAsset(binding.asset) ? "已存素材" : "存入素材"}
            </button>
          )}
        </div>
      )}
      {!binding && selected && (
        <div className="gallery-actions">
          <button
            type="button"
            className="graph-button"
            onClick={() => setPreview(selected)}
          >
            看大图
          </button>
          <button
            type="button"
            className="graph-button"
            aria-label="保存到项目素材"
            title="保存到项目素材"
            disabled={saving}
            onClick={() => save(selected, false)}
          >
            <Archive size={14} />
          </button>
          <button
            type="button"
            className="graph-button graph-primary"
            disabled={saving}
            onClick={() => save(selected, true)}
          >
            <ImagePlus size={14} /> 加入画布
          </button>
        </div>
      )}
      {saveError && (
        <p className="hint" role="alert">
          {saveError}
        </p>
      )}
      {local && localItems.length > localPageSize && (
        <div className="gallery-pagination">
          <button
            type="button"
            className="icon-button"
            aria-label="项目素材上一页"
            disabled={pageIndex === 0}
            onClick={() => jumpPage(pageIndex - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          {pageInput}
          <select
            aria-label="跳转项目素材已加载页"
            value={pageIndex}
            onChange={(event) => jumpPage(Number(event.currentTarget.value))}
          >
            {Array.from({ length: localPage + 1 }, (_, index) => (
              <option key={index} value={index}>
                第 {index + 1} 页
              </option>
            ))}
          </select>
          <span>
            {Math.min((localPage + 1) * localPageSize, localItems.length)} /{" "}
            {localItems.length} 张
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label="项目素材下一页"
            disabled={
              pageIndex === localPage &&
              (localPage + 1) * localPageSize >= localItems.length
            }
            onClick={() => {
              if (pageIndex < localPage) jumpPage(pageIndex + 1);
              else {
                pendingJump.current = localPage + 1;
                patchVisit(sourceId, { localPage: localPage + 1 });
              }
            }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
      {source &&
        !local &&
        !loading &&
        !error &&
        (numbered || pages.length > 1 || next) && (
          <div className="gallery-pagination">
            {loadingMore && (
              <button
                type="button"
                className="graph-button"
                onClick={() => {
                  cancelSearch();
                  ++request.current;
                  setLoadingMore(false);
                  setPaused(true);
                }}
              >
                停止加载
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label="画廊上一页"
              disabled={loadingMore || pageIndex === 0}
              onClick={() => void loadPage(pageIndex - 1, true)}
            >
              <ChevronLeft size={16} />
            </button>
            {numbered && pageInput}
            <select
              aria-label="跳转画廊已浏览页"
              value={pageIndex}
              disabled={loadingMore}
              onChange={(event) =>
                void loadPage(Number(event.currentTarget.value), true)
              }
            >
              {(current.loadedPages ?? pages.map((_, i) => i)).map((index) => (
                <option key={index} value={index}>
                  第 {index + 1} 页
                </option>
              ))}
            </select>
            <span
              title={
                "本页返回 " +
                (chunks.find((c) => c.index === pageIndex)?.received ??
                  "未知") +
                " 条，已去重并过滤不支持的格式。联想数字为标签统计，当前筛选总数 " +
                (chunks.at(-1)?.total ?? "未知")
              }
            >
              已载 {items.length} 张
              {chunks.at(-1)?.total != null ? " / " + chunks.at(-1)?.total : ""}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="画廊下一页"
              disabled={
                loadingMore || (pageIndex === pages.length - 1 && !next)
              }
              onClick={() => void loadPage(pageIndex + 1, true)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      {hover.value && !menu && !preview && !previewAsset && !quick && (
        <GalleryHover
          key={
            "key" in hover.value.item
              ? hover.value.item.key
              : hover.value.item.id
          }
          search={source?.searchable ? searchTag : undefined}
          value={hover.value}
          stop={hover.stop}
          leave={hover.leave}
          close={hover.close}
          expand={() => {
            const item = hover.value!.item;
            hover.close();
            if ("key" in item) setPreview(item);
            else setPreviewAsset(item);
          }}
          select={() => {
            const item = hover.value!.item;
            if (!("key" in item)) binding?.select(item);
            else if (binding) void bind(item);
            else patchVisit(sourceId, { selected: item.key });
          }}
        />
      )}
      {menu && (
        <AssetMenu
          name={menu.item.name}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onQuickPrompt={(replacement) => openQuick(menu.item, replacement)}
          onPreview={() => {
            if ("key" in menu.item) setPreview(menu.item);
            else setPreviewAsset(menu.item);
          }}
          onArchive={
            "key" in menu.item
              ? () => {
                  if ("key" in menu.item) save(menu.item, false);
                }
              : !isLibraryAsset(menu.item)
                ? () => {
                    if (!("key" in menu.item))
                      saveAssetsToLibrary([menu.item.id]);
                  }
                : undefined
          }
          onAdd={
            !binding
              ? () => {
                  if ("key" in menu.item) save(menu.item, true);
                }
              : undefined
          }
        />
      )}
      {quick && (
        <QuickImagePrompt request={quick} onClose={() => setQuick(null)} />
      )}
      {previewAsset && (
        <ImagePreview
          name={previewAsset.name}
          src={"tkasset://image/" + previewAsset.id + "?full=1"}
          onClose={() => setPreviewAsset(null)}
        />
      )}
      {preview && (
        <ImagePreview
          extra={<GalleryTagChips tags={preview.tags} groups={preview.tagGroups} search={source?.searchable?searchTag:undefined}/>}
          name={preview.name}
          src={`tkasset://gallery/${preview.key}?full=1`}
          onClose={() => setPreview(null)}
        />
      )}
    </section>
  );
}
