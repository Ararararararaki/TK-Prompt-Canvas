import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { ImagePlus, Plus, Search, X } from "lucide-react";
import { type Card } from "../core/stage-materials";
import { useStore } from "../core/store";
import type { StageLibrary } from "./StageLibrary";
import "./illustrations.css";

const groups = ["全部", "表情", "服装", "背景", "动作", "光影", "构图"];
const key = "tk-illustration-filter";
export function IllustrationShelf({
  cards,
  stage,
  swap,
  apply,
  save,
  drag,
}: {
  cards: Card[];
  stage: (card: Card) => void;
  swap?: (card: Card) => void;
  apply: (card: Card) => void;
  save: (card: Card) => Promise<void>;
  drag: ComponentProps<typeof StageLibrary>["drag"];
}) {
  const [filter, setFilter] = useState(() => {
    const last = localStorage.getItem(key);
    return last && groups.includes(last) ? last : "全部";
  });
  const [q, setQ] = useState("");
  const [selected, select] = useState<Card>();
  const [saving, setSaving] = useState(false);
  const [text, setText] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => {
    const words = q
      .trim()
      .toLowerCase()
      .replaceAll("_", " ")
      .split(/[,，\s]+/);
    return cards.filter(
      (c) =>
        (filter === "全部" || c.categories.includes(filter)) &&
        words.every((w) =>
          (c.name + " " + c.text + " " + c.categories[0])
            .toLowerCase()
            .includes(w),
        ),
    );
  }, [cards, q, filter]);
  useEffect(() => {
    grid.current?.scrollTo(0, 0);
    localStorage.setItem(key, filter);
  }, [filter, q]);
  function open(c: Card) {
    select(c);
    setText(c.text);
    dialog.current?.showModal();
  }
  const notify = useStore.getState().notify;
  const cover = (c: Card) => "tkasset://image/" + c.assetId;
  return (
    <div className="stage-library illustration-shelf">
      <div className="stage-catalog-controls">
        <label className="puzzle-dock-search">
          <Search size={13} />
          <input
            type="search"
            aria-label="搜索分类素材"
            placeholder="微笑、和服、forest…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <span title="拖到主图替换，拖到新增主图新建，点加号只加入标签">
          素材 · {shown.length}
        </span>
      </div>
      <div className="puzzle-dock-filters">
        {groups.map((group) => (
          <button
            key={group}
            aria-pressed={filter === group}
            className={filter === group ? "active" : ""}
            onClick={() => setFilter(group)}
          >
            {group}
          </button>
        ))}
      </div>
      <div ref={grid} className="puzzle-dock-nodes-grid">
        {!shown.length && (
          <button
            className="empty-add"
            onClick={() => {
              setFilter("全部");
              setQ("");
            }}
          >
            没有匹配项 · 清除筛选
          </button>
        )}
        {shown.map((c) => (
          <div
            key={c.id}
            className="puzzle-node-card material-tile illustrated"
            tabIndex={0}
            role="button"
            aria-label={c.name}
            title={
              c.name +
              " · " +
              c.categories[0] +
              "\n" +
              c.text +
              "\n点击预览，拖到主图替换，拖到方案按分类加入"
            }
            onPointerDown={(e) =>
              drag(
                e,
                { kind: "material", id: "sample:" + c.id, label: c.name, assetId: c.assetId },
                c.name,
                c.categories[0],
                undefined,
                () => open(c),
                cover(c),
              )
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              open(c);
            }}
            onKeyDown={(e) => {
              if (
                e.target === e.currentTarget &&
                (e.key === "Enter" || e.key === " ")
              ) {
                e.preventDefault();
                open(c);
              }
            }}
          >
            <img
              loading="lazy"
              decoding="async"
              src={cover(c)}
              alt=""
              draggable={false}
            />
            <strong>{c.name}</strong>
            <div data-dock-action="1" className="tile-actions">
              <button
                title="用作主图，保留当前主图历史"
                aria-label={"用作主图 " + c.name}
                onClick={() => stage(c)}
              >
                <ImagePlus size={15} />
              </button>
              <button
                title={"加入当前方案 · " + c.categories[0]}
                aria-label={"添加 " + c.name}
                onClick={() => apply(c)}
              >
                <Plus size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <dialog
        ref={dialog}
        className="illustration-detail"
        aria-label="分类素材预览"
        onKeyDown={(e) => e.stopPropagation()}
        onClose={() => select(undefined)}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        {selected && (
          <section>
            <img src={cover(selected)} alt={selected.name} />
            <div>
              <div className="illustration-title">
                <b>
                  {selected.categories[0]} · {selected.name}
                </b>
                <button
                  aria-label="关闭素材预览"
                  onClick={() => dialog.current?.close()}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="illustration-buttons">
                <button className="graph-button graph-primary" onClick={() => {
                  dialog.current?.close();
                  stage(selected);
                }}>用作主图</button>
                {swap && <button className="graph-button" onClick={() => {
                  dialog.current?.close();
                  swap(selected);
                }}>替换当前主图</button>}
              </div>
              <p>用作主图时使用这张图片。加入栏目时只添加下方标签。</p>
              <div className="illustration-tags">
                {selected.text.split(", ").map((tag) => {
                  const words = text
                    .split(/[,，]/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const active = words.includes(tag);
                  return (
                    <button
                      key={tag}
                      aria-pressed={active}
                      onClick={() =>
                        setText(
                          (active
                            ? words.filter((w) => w !== tag)
                            : [...words, tag]
                          ).join(", "),
                        )
                      }
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
              <div className="illustration-shortcuts">
                <button onClick={() => setText(selected.text.split(", ")[0])}>
                  只留主题词
                </button>
                <button onClick={() => setText(selected.text)}>恢复标签</button>
              </div>
              <textarea
                aria-label="分类提示词"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={2000}
              />
              <div className="illustration-buttons">
                <button
                  className="graph-button graph-primary"
                  disabled={!text.trim()}
                  onClick={() => {
                    apply(
                      text.trim() === selected.text
                        ? selected
                        : {
                            ...selected,
                            id: "variant-" + crypto.randomUUID(),
                            text: text.trim(),
                          },
                    );
                    dialog.current?.close();
                  }}
                >
                  加入{selected.categories[0]}
                </button>
                <button
                  className="graph-button"
                  disabled={!text.trim() || saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await save({ ...selected, text: text.trim() });
                      notify("已存入个人库，可在那里编辑");
                    } catch (e) {
                      notify(String(e));
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  存入个人库
                </button>
                <button
                  className="graph-button"
                  disabled={!text.trim()}
                  onClick={() =>
                    window.desktop
                      .copyText(text.trim())
                      .then(() => notify("已复制标签"))
                      .catch(() => notify("复制失败，请手动复制"))
                  }
                >
                  复制标签
                </button>
              </div>
              <p>Safebooru · 版权归原作者</p>
              <input
                aria-label="原帖地址"
                readOnly
                value={selected.note}
                onFocus={(e) => e.target.select()}
              />
            </div>
          </section>
        )}
      </dialog>
    </div>
  );
}
