import { StageCardArt, stageCardArt } from "./StageCardArt";
import { FilterMenu, displayName } from "./StudioTools";
import { useState, useEffect, useMemo, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  Replace,
  ImagePlus,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { type Asset } from "../../shared/model";
import {
  type Card,
  type Slot,
  slots,
  slotKeys,
  storeCard,
  newMaterial,
  cardSlot,
} from "../core/stage-materials";
import { useStore } from "../core/store";
import { type ResourcePayload } from "../core/workbench-drop";
import { matchesGraphSearch } from "../../shared/graph-presets";
import { projectPuzzleWorkspace } from "../core/graph-puzzle";

export function payloadFor(card: Card): ResourcePayload {
  if (card.live)
    return {
      kind: "graph-node",
      nodeId: card.id,
      label: card.name,
      category:
        cardSlot(card) === "character"
          ? "character"
          : card.imageInput
            ? "image"
            : card.assetId
              ? "reference"
              : "text",
      assetId: card.assetId,
    };
  return {
    kind: "material",
    id: card.id,
    label: card.name,
    assetId: card.assetId,
  };
}
const report = (e: unknown) =>
  useStore.getState().notify(String(e).slice(-220));
export function MaterialEditor({
  card,
  close,
  reload,
  details,
  canRemove,
  remove,
}: {
  card: Card;
  close: () => void;
  reload: () => void;
  details: (id: string) => void;
  canRemove: (c: Card) => boolean;
  remove: (cards: Card[]) => Promise<string[]>;
}) {
  const [value, set] = useState(card),
    [asset, setAsset] = useState<Asset>(),
    [busy, setBusy] = useState(false),
    [custom, setCustom] = useState(""),
    [sync, setSync] = useState<string[] | null>(null);
  const p = useStore((s) => s.project);
  const isPersonal = !!card.assets;
  const textNode =
    value.live?.kind === "reference" && value.live.source.kind === "text";
  const editable =
    !value.live ||
    textNode ||
    (value.live.kind === "reference" && value.live.source.kind === "image");
  const valid =
    value.name.trim() &&
    (value.recipe ||
      value.assetId ||
      value.text.trim() ||
      (value.live && !textNode));
  const used = useMemo(
    () =>
      projectPuzzleWorkspace(p).boards.flatMap((b) =>
        b.groups
          .filter((g) =>
            [...g.characters, ...g.references].some(
              (r) => r.node.materialId === card.id,
            ),
          )
          .map((g) => ({
            id: g.id,
            label: b.imageNode.label + " / " + g.node.label,
          })),
      ),
    [p, card.id],
  );
  async function perform(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  function picture(a: Asset) {
    setAsset(a);
    set((v) => ({
      ...v,
      assetId: a.id,
      name: v.name || a.name.slice(0, 200),
      imageInput: v.imageInput || (!v.text && !v.live),
    }));
  }
  useEffect(() => {
    function cover(e: Event) {
      picture((e as CustomEvent<Asset>).detail);
    }
    window.addEventListener("stage-cover", cover);
    return () => window.removeEventListener("stage-cover", cover);
  }, []);
  const toggle = (s: string) =>
    set({
      ...value,
      categories: value.categories.includes(s)
        ? value.categories.filter((l) => l !== s)
        : [...value.categories, s],
    });
  async function save(personal = false, copy = false) {
    if (!valid) return;
    if (
      (personal || copy) &&
      !value.recipe &&
      !value.text.trim() &&
      !value.assetId
    )
      throw Error("请先填写内容、添加图片或生成节点结果");
    if (personal) {
      const { live, assets, usage, ...m } = value;
      if (!isPersonal) {
        const added = await window.desktop.importPersonalMaterial(m);
        reload();
        useStore
          .getState()
          .notify(added ? "已存入个人库" : "个人库已有相同卡片");
        close();
        return;
      }
      await window.desktop.savePersonalMaterial({
        ...m,
        updated: Date.now(),
        id: m.id,
      });
      reload();
    } else if (!storeCard(value, asset, copy)) return;
    useStore
      .getState()
      .notify(
        personal ? "已存入个人库" : copy ? "已复制到当前项目" : "已保存卡片",
      );
    close();
  }
  const paste = () =>
    perform(async () => {
      const data = await window.desktop.readClipboard();
      if ("imported" in data && data.imported.assets.length)
        picture(data.imported.assets[0]);
      else throw Error("剪贴板中没有位图");
    });
  return createPortal(
    <aside
      className="material-editor"
      role="dialog"
      aria-label="素材卡设置"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        }
        if (
          e.ctrlKey &&
          e.key.toLowerCase() === "v" &&
          !(e.target as HTMLElement).matches("input,textarea")
        ) {
          e.preventDefault();
          e.stopPropagation();
          void paste();
        }
      }}
    >
      <header>
        <b>
          {isPersonal ? "个人库" : value.live ? "工作流卡片" : "项目素材卡"}
        </b>
        <button aria-label="关闭卡片设置" onClick={close}>
          <X size={17} />
        </button>
      </header>
      <div className="material-editor-content">
        <div
          data-puzzle-drop="cover"
          className="material-cover"
          tabIndex={0}
          title="拖入左侧图片或在这里按 Ctrl+V"
        >
          <StageCardArt assetId={value.assetId} portrait={value.characterThumb}
            alt="卡片封面" fallback={<span>拖入图片</span>} />
          <div>
            <button
              onClick={() =>
                perform(async () => {
                  const r = await window.desktop.importImages();
                  if (r.assets[0]) picture(r.assets[0]);
                  else if (r.errors.length) throw Error(r.errors[0]);
                })
              }
            >
              <ImagePlus size={14} />
              选择图片
            </button>
            <button onClick={paste}>粘贴图片</button>
            {value.assetId && (
              <button
                onClick={() => {
                  setAsset(undefined);
                  set({ ...value, assetId: undefined, imageInput: false });
                }}
              >
                移除封面
              </button>
            )}
          </div>
        </div>
        {(!value.live || textNode) && !value.recipe && (
          <label>
            <input
              type="checkbox"
              disabled={!value.assetId || !value.text.trim()}
              checked={
                !!value.assetId && (value.imageInput || !value.text.trim())
              }
              onChange={(e) => set({ ...value, imageInput: e.target.checked })}
            />
            {!value.text.trim()
              ? "纯图片卡使用原图反推"
              : "图片参与反推（关闭时仅作封面）"}
          </label>
        )}
        {value.live?.kind === "reference" && value.live.source.kind === "character" && (
          <label title="使用人物库头像重新打标，保留选定的标准角色身份。关闭后沿用人物库已有标签。">
            <input
              type="checkbox"
              aria-label="WD14 重新反推"
              checked={value.live.source.usePortraitTags === true}
              disabled={busy || !value.live.source.character.thumb}
              onChange={(e) => {
                const state = useStore.getState();
                const graph = state.project.promptGraph;
                const node = graph.nodes.find(n => n.id === value.live?.id);
                if (node?.kind !== "reference" || node.source.kind !== "character") return;
                const updated = { ...node, source: { ...node.source, usePortraitTags: e.target.checked ? true : undefined } };
                if (state.command({kind: "prompt-graph", graph: {...graph, nodes: graph.nodes.map(n => n.id === updated.id ? updated : n)}}))
                  set(v => ({...v, live: updated}));
              }}
            />
            WD14 重新反推
          </label>
        )}
        {value.live && !textNode && (
          <>
            <small>
              {value.live.kind === "reference" && value.live.source.kind === "character"
                ? "人物库角色优先使用已有标签，缺少特征时可用人物库头像做 WD14 反推。"
                : value.live.kind === "reference" && value.live.source.kind === "image"
                  ? "原图参与反推；另外设置的封面仅用于显示。"
                  : "反推使用已连接的上游图片、标签及文本；单独设置的封面默认不参与。"}
            </small>
            {value.assetId &&
              !(value.live.kind === "reference" && value.live.source.kind === "image" &&
                value.live.source.assetId === value.assetId) && (
                <button
                  type="button"
                  className="graph-button"
                  disabled={busy || !value.name.trim()}
                  title="将当前显示图片另存为独立的图片反推素材，不改动工作流原卡片"
                  onClick={() => perform(async () => {
                    const imageCard: Card = {
                      ...newMaterial(),
                      name: (value.name + " · 图片").slice(0, 200),
                      assetId: value.assetId,
                      imageInput: true,
                      categories: value.categories,
                    };
                    if (!storeCard(imageCard, asset)) return;
                    useStore.getState().notify("已添加图片反推素材；原工作流卡片保持不变");
                    close();
                  })}
                >
                  <ImagePlus size={13} /> 封面另存为反推素材
                </button>
              )}
          </>
        )}
        <input
          aria-label="素材卡名称"
          autoFocus={!card.name}
          maxLength={200}
          placeholder="卡片名称"
          value={value.name}
          onChange={(e) => set({ ...value, name: e.target.value })}
        />
        {!value.recipe && (
          <textarea
            readOnly={!editable}
            aria-label="素材卡正文"
            rows={5}
            maxLength={20000}
            value={value.text}
            placeholder="角色特征、动作、场景或提示词…"
            onChange={(e) =>
              set({
                ...value,
                text: e.target.value,
                imageInput:
                  value.text || (value.live && !textNode)
                    ? value.imageInput
                    : false,
              })
            }
          />
        )}
        <div className="card-tags">
          {[...new Set([...Object.values(slots), ...value.categories])].map(
            (v) => (
              <button
                key={v}
                aria-pressed={value.categories.includes(v)}
                onClick={() => toggle(v)}
              >
                {v}
              </button>
            ),
          )}
        </div>
        <div className="custom-tag">
          <input
            aria-label="新分类"
            placeholder="新分类"
            value={custom}
            maxLength={40}
            onChange={(e) => setCustom(e.target.value)}
          />
          <button
            disabled={!custom.trim()}
            onClick={() => {
              if (!value.categories.includes(custom.trim()))
                toggle(custom.trim());
              setCustom("");
            }}
          >
            添加
          </button>
          <button
            aria-pressed={value.starred}
            onClick={() => set({ ...value, starred: !value.starred })}
          >
            <Star size={13} fill={value.starred ? "currentColor" : "none"} />
            星标
          </button>
        </div>
        {!value.live && (
          <input
            aria-label="素材备注"
            placeholder="备注"
            value={value.note}
            maxLength={2000}
            onChange={(e) => set({ ...value, note: e.target.value })}
          />
        )}
        {value.live && (
          <button
            onClick={() => {
              details(value.live!.id);
              close();
            }}
          >
            打开节点详细参数
          </button>
        )}
        {used.length > 0 && !isPersonal && (
          <>
            <button
              onClick={() => setSync(sync ? null : used.map((g) => g.id))}
            >
              同步到已用方案（{used.length}）
            </button>
            {sync && (
              <>
                {used.map((g) => (
                  <label key={g.id}>
                    <input
                      type="checkbox"
                      checked={sync.includes(g.id)}
                      onChange={() =>
                        setSync(
                          sync.includes(g.id)
                            ? sync.filter((i) => i !== g.id)
                            : sync.concat(g.id),
                        )
                      }
                    />
                    {g.label}
                  </label>
                ))}
                <button
                  disabled={!valid || !sync.length}
                  onClick={() => {
                    if (storeCard(value, asset, false, sync)) {
                      useStore
                        .getState()
                        .notify("已同步 " + sync.length + " 个方案，可撤销");
                      close();
                    }
                  }}
                >
                  保存并更新所选 {sync.length} 组
                </button>
              </>
            )}
          </>
        )}
      </div>
      <footer>
        <button
          className="graph-button graph-primary"
          disabled={busy || !valid}
          onClick={() => perform(() => save(isPersonal))}
        >
          <Check size={13} />
          保存卡片
        </button>
        <button
          disabled={busy || !valid}
          onClick={() => perform(() => save(false, true))}
        >
          <Copy size={13} />
          {isPersonal ? "复制到项目" : "复制"}
        </button>
        {!isPersonal && (
          <button
            disabled={busy || !valid}
            onClick={() => perform(() => save(true))}
          >
            存入个人库
          </button>
        )}
        {canRemove(card) && (
          <button
            disabled={busy}
            aria-label="删除卡片"
            title={value.live ? "删除工作流节点及连线" : "删除素材卡，不删除原始文件"}
            onClick={() => perform(async () => {
              if ((await remove([card])).length) close();
            })}
          >
            <Trash2 size={13} /> 删除
          </button>
        )}
      </footer>
    </aside>,
    document.querySelector(".app") ?? document.body,
  );
}

export function StageLibrary({
  cards,
  edit,
  drag,
  context,
  canRemove,
  remove,
  apply,
  stage,
  replace,
  filter,
  changeFilter,
  slot,
  setSlot,
  whole,
  scope,
  cycle,
  extract,
  setExtract,
  personalView,
  collect,
  favoritePersonal,
}: {
  personalView?: boolean;
  collect?: (cards: Card[]) => Promise<boolean>;
  favoritePersonal: (card: Card) => Promise<void>;
  cards: Card[];
  edit: (c: Card) => void;
  drag: (
    e: PointerEvent<HTMLElement>,
    payload: ResourcePayload,
    label: string,
    sub?: string,
    accent?: string,
    click?: () => void,
    thumb?: string,
  ) => void;
  context: (e: React.MouseEvent, c: Card) => void;
  canRemove: (c: Card) => boolean;
  remove: (cards: Card[]) => Promise<string[]>;
  apply: (c: Card[], whole?: boolean) => void;
  stage: (c: Card) => void;
  replace?: (c: Card) => void;
  filter: string;
  changeFilter: (v: string) => void;
  slot: Slot | "";
  setSlot: (v: Slot | "") => void;
  whole: boolean;
  scope: string;
  cycle: () => void;
  extract: boolean;
  setExtract: (v: boolean) => void;
}) {
  const p = useStore((s) => s.project);
  const prefKey = personalView ? "tk-personal-cards" : "tk-cards:" + p.id;
  const [prev] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(prefKey) || "{}") ?? {};
    } catch {
      return {};
    }
  });
  const [q, setQ] = useState<string>(prev.q ?? ""),
    [size, setSize] = useState<number>(
      prev.size === 96 ? 92 : (prev.size ?? 92),
    ),
    [kind, setKind] = useState<string>(prev.kind ?? "all");
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => {
    if (
      !cards.some((c) => c.categories.includes(filter)) &&
      !Object.values(slots).some((s) => s === filter) &&
      filter !== "全部" &&
      cards.length
    )
      changeFilter("全部");
  }, [cards, filter]);
  useEffect(() => {
    localStorage.setItem(prefKey, JSON.stringify({ q, size, kind }));
  }, [q, size, kind, prefKey]);
  const labels = Array.from(
    new Set([
      "全部",
      ...Object.values(slots),
      ...cards.flatMap((c) => c.categories),
    ]),
  );
  const shown = cards.filter(
    (c) =>
      (filter === "全部" ||
        (c.categories.length ? c.categories : ["其他"]).includes(filter)) &&
      (kind === "all" ||
        (kind === "images" && c.assetId) ||
        (kind === "text" && c.text) ||
        (kind === "graph" && c.live) ||
        (kind === "cards" && !c.live && !c.assets) ||
        (kind === "star" && c.starred)) &&
      matchesGraphSearch(q, [c.name, c.note, c.text, ...c.categories]),
  );
  const picked = shown.filter((c) => selected.includes(c.id));
  const deletable = picked.filter(canRemove);
  const [deleting, setDeleting] = useState(false);
  async function deletePicked(targets: Card[]) {
    if (deleting) return;
    setDeleting(true);
    try {
      const removed = await remove(targets);
      setSelected(current => current.filter(id => !removed.includes(id)));
    } finally {
      setDeleting(false);
    }
  }
  return (
    <div className="stage-library">
      <div className="stage-catalog-controls">
        <label className="puzzle-dock-search">
          <Search size={13} />
          <input
            aria-label="搜索素材卡"
            placeholder="名称、描述、备注"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <FilterMenu
          label="素材库筛选与添加方式"
          count={Number(kind !== "all") + Number(!!slot) + Number(extract)}
        >
          <select
            value={kind}
            aria-label="按来源筛选"
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="all">所有来源</option>
            <option value="images">有图片</option>
            <option value="text">有文字</option>
            <option value="graph">工作流节点</option>
            <option value="cards">独立卡片</option>
            <option value="star">星标</option>
          </select>
          <select
            aria-label="素材卡大小"
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          >
            {[72, 92, 136].map((n, i) => (
              <option key={n} value={n}>
                {["小图", "中图", "大图"][i]}
              </option>
            ))}
          </select>
          <select
            aria-label="添加到栏目"
            value={slot}
            onChange={(e) => setSlot(e.target.value as Slot | "")}
          >
            <option value="">按用途添加</option>
            {slotKeys.map((k) => (
              <option key={k} value={k}>
                加入{slots[k]}
              </option>
            ))}
          </select>
          <button className="puzzle-scope-pill" onClick={cycle}>
            {scope}
          </button>
          <label title="仅影响接下来添加到栏目的图片，已添加的卡片保留原有方式。每张新图会增加一次模型调用，相同提取结果可复用。">
            <input
              type="checkbox"
              checked={extract}
              onChange={(e) => setExtract(e.target.checked)}
            />
            新图单独提取
          </label>
        </FilterMenu>
        {picked.length > 0 && collect && (
          <button
            className="graph-button"
            onClick={async () => {
              if (await collect(picked)) setSelected([]);
            }}
          >
            存入个人库 {picked.length}
          </button>
        )}
        {deletable.length > 0 && (
          <button className="graph-button" disabled={deleting}
            onClick={() => void deletePicked(deletable)}
            aria-label="删除所选素材"
            title="删除所选素材卡，不删除原图">
            <Trash2 size={13} /> 删除所选 {deletable.length}
          </button>
        )}
        {picked.length > 0 && (
          <button
            className="graph-button graph-primary"
            onClick={() => {
              apply(picked);
              setSelected([]);
            }}
          >
            添加所选 {picked.length}
          </button>
        )}
      </div>
      <div className="puzzle-dock-filters">
        {labels.map((label) => (
          <button
            key={label}
            className={filter === label ? "active" : ""}
            aria-pressed={filter === label}
            onClick={() => changeFilter(label)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        className="puzzle-dock-nodes-grid"
        data-testid="puzzle-dock-nodes"
        style={{
          gridAutoRows: Math.round(size * 0.9) + "px",
          gridTemplateColumns: "repeat(auto-fill,minmax(" + size + "px,1fr))",
        }}
      >
        {shown.map((c) => {
          const thumb = stageCardArt(c.assetId, c.characterThumb);
          const toggle = () =>
            setSelected((a) =>
              a.includes(c.id) ? a.filter((i) => i !== c.id) : [...a, c.id],
            );
          return (
            <div
              key={c.id}
              className={
                "puzzle-node-card material-tile" + (thumb ? " illustrated" : "")
              }
              role="button"
              tabIndex={0}
              aria-pressed={selected.includes(c.id)}
              title={
                c.name +
                " · " +
                (c.categories.join(" / ") || "其他") +
                "\n" +
                c.text.slice(0, 160) +
                "\n单击设置，拖入栏目或个人库，Ctrl 多选"
              }
              onPointerDown={(e) =>
                drag(
                  e,
                  payloadFor(c),
                  c.name,
                  c.note,
                  undefined,
                  e.ctrlKey ? toggle : () => edit(c),
                  thumb,
                )
              }
              onContextMenu={(e) => {
                context(e, c);
              }}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && e.key === "Enter") edit(c);
                if (e.target === e.currentTarget && e.key === " ") {
                  e.preventDefault();
                  toggle();
                }
                if (e.target === e.currentTarget && e.key === "Delete" && canRemove(c)) {
                  e.preventDefault();
                  e.stopPropagation();
                  void deletePicked(selected.includes(c.id) ? deletable : [c]);
                }
              }}
            >
              <StageCardArt assetId={c.assetId} portrait={c.characterThumb}
                fallback={<span className="tile-copy">{c.text || c.note || c.categories.join(" ")}</span>} />
              <strong>
                {c.starred ? "★ " : ""}
                {displayName(c.name)}
              </strong>
              <div data-dock-action="1" className="tile-actions">
                {canRemove(c) && (
                  <button
                    title={c.live ? "删除工作流节点及连线" : "删除卡片，不删除原图"}
                    aria-label={"删除 " + c.name}
                    disabled={deleting}
                    onClick={(e) => {
                      e.stopPropagation();
                      void deletePicked([c]);
                    }}
                  ><Trash2 size={13} /></button>
                )}
                <button
                  title={c.starred ? "取消收藏" : "收藏"}
                  aria-label={"收藏 " + c.name}
                  aria-pressed={!!c.starred}
                  onClick={async () => {
                    const state = useStore.getState();
                    if (c.live) {
                      const graph = state.project.promptGraph;
                      state.command({
                        kind: "prompt-graph",
                        graph: {
                          ...graph,
                          nodes: graph.nodes.map((n) =>
                            n.id === c.live?.id
                              ? { ...n, starred: !n.starred }
                              : n,
                          ),
                        },
                      });
                      return;
                    }
                    if (!c.assets) {
                      state.command({
                        kind: "materials",
                        materials: state.project.materials.map((m) =>
                          m.id === c.id ? { ...m, starred: !m.starred } : m,
                        ),
                      });
                      return;
                    }
                    try {
                      await favoritePersonal(c);
                    } catch (error) {
                      useStore.getState().notify(String(error));
                    }
                  }}
                >
                  <Star size={13} fill={c.starred ? "currentColor" : "none"} />
                </button>
                <button
                  aria-label={"选择 " + c.name}
                  aria-pressed={selected.includes(c.id)}
                  onClick={toggle}
                >
                  <Check size={13} />
                </button>
                {c.assetId && (
                  <button
                    title="作为主图"
                    aria-label={"作为主图 " + c.name}
                    onClick={() => stage(c)}
                  >
                    <ImagePlus size={14} />
                  </button>
                )}
                {c.assetId && replace && (
                  <button
                    title="替换当前主图，保留方案并清空本次要求"
                    aria-label={"替换主图 " + c.name}
                    onClick={() => replace(c)}
                  >
                    <Replace size={14} />
                  </button>
                )}
                {whole && !c.recipe && (
                  <button
                    title="接入本图全部方案"
                    className="puzzle-node-mini-btn"
                    onClick={() => apply([c], true)}
                  >
                    全组
                  </button>
                )}
                <button
                  aria-label={"添加 " + c.name}
                  title={
                    c.recipe
                      ? "套用组合"
                      : scope +
                        " · 添加到" +
                        (slot ? slots[slot] : slots[cardSlot(c)])
                  }
                  onClick={() => apply([c])}
                >
                  <Plus size={15} />
                </button>
              </div>
            </div>
          );
        })}
        {!shown.length && (
          <button
            className="empty-add"
            onClick={() => {
              if (cards.length) {
                changeFilter("全部");
                setKind("all");
                setQ("");
              } else edit(newMaterial());
            }}
          >
            {cards.length ? "无匹配，清除筛选" : "＋ 新建第一张素材卡"}
          </button>
        )}
      </div>
    </div>
  );
}
