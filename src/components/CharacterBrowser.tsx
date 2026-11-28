import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  UserRound,
} from "lucide-react";
import {
  characterSourceLabel,
  type CharacterPage,
} from "../../shared/characters";
import { placeCharacter } from "../core/actions";

function Portrait({
  item,
  query,
}: {
  item: CharacterPage["items"][number];
  query: string;
}) {
  const [failed, setFailed] = useState(false),
    ref = item.character;
  const name = ref.name.trim() || ref.id.replace(/_/g, " ");
  const match = query.trim();
  const alias = /\p{Script=Han}/u.test(match)
    ? ref.aliases?.find((value) => value === match)
    : undefined;
  return (
    <button
      className="character-card"
      aria-label={`人物 ${ref.name}`}
      draggable
      title={`${alias && alias !== name ? alias + " / " : ""}${name} · ${ref.series}\n${characterSourceLabel[ref.source]} · ${ref.id}\n${ref.features.slice(0, 12).join(", ")}\n双击或拖入画布`}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("application/x-tk-character", item.key);
      }}
      onDoubleClick={() => void placeCharacter(item.key)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void placeCharacter(item.key);
        }
      }}
    >
      <div className="character-portrait">
        {failed || !ref.thumb ? (
          <span className="character-portrait-missing">
            <UserRound size={28} />
            <small>{ref.thumb ? "预览未缓存" : "身份资料"}</small>
          </span>
        ) : (
          <img
            src={`tkasset://character/${item.key}`}
            alt={ref.name}
            loading="lazy"
            draggable={false}
            onError={() => setFailed(true)}
          />
        )}
        <span className="character-place">
          <Plus size={12} />
          拖入画布
        </span>
      </div>
      <span className="character-caption">
        <strong>{alias || name}</strong>
        <small>
          {alias && alias !== name
            ? name + (ref.series ? " · " + ref.series : "")
            : ref.series || characterSourceLabel[ref.source]}
        </small>
      </span>
    </button>
  );
}
export default function CharacterBrowser({ query }: { query: string }) {
  const [page, setPage] = useState<CharacterPage | null>(null),
    [series, setSeries] = useState(""),
    [source, setSource] = useState<"auto" | "local" | "online">("auto"),
    [offset, setOffset] = useState(0),
    [pending, setPending] = useState(true),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  const scroll = useRef<HTMLDivElement>(null),
    request = useRef(0),
    [view, setView] = useState({ top: 0, height: 500 });
  useEffect(() => {
    setOffset(0);
    setSeries("");
  }, [query, source]);
  useEffect(() => {
    const id = ++request.current;
    setPending(true);
    const timer = setTimeout(
      () =>
        void window.desktop
          .characterBrowse({
            query,
            series,
            offset,
            limit: 40,
            online: source === "online",
            auto: source === "auto",
          })
          .then((result) => {
            if (id !== request.current) return;
            setPage(result);
            setError("");
            setPending(false);
            if (scroll.current) scroll.current.scrollTop = 0;
            setView((v) => ({ ...v, top: 0 }));
          })
          .catch((e) => {
            if (id === request.current) {
              setError(String(e));
              setPending(false);
            }
          }),
      200,
    );
    return () => {
      clearTimeout(timer);
      request.current++;
    };
  }, [query, series, offset, source, revision]);
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setView((v) => ({ ...v, height: el.clientHeight })),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const items = pending ? [] : (page?.items ?? []),
    row = 218,
    start = Math.max(0, Math.floor(view.top / row) - 1),
    end = Math.min(
      Math.ceil(items.length / 2),
      Math.ceil((view.top + view.height) / row) + 1,
    );
  return (
    <div
      className="asset-browser character-browser"
      data-testid="character-browser"
    >
      <div className="object-library-row">
        <select
          aria-label="人物库来源"
          value={source}
          onChange={(e) => setSource(e.target.value as typeof source)}
        >
          <option value="auto">综合查询 · Danbooru 和本地</option>
          <option value="local">Animadex · 本地索引</option>
          <option value="online">Animadex · 在线</option>
        </select>
        <button
          className="icon-button"
          aria-label="连接人物离线索引"
          title="连接 Anima / Animadex JSON 索引"
          onClick={() =>
            void window.desktop
              .characterChooseLibrary()
              .then((file) => {
                if (file) {
                  setSource("local");
                  setRevision((n) => n + 1);
                }
              })
              .catch((e) => setError(String(e)))
          }
        >
          <Plus size={13} />
        </button>
        <button
          className="icon-button"
          aria-label="刷新人物库"
          disabled={pending}
          onClick={() => setRevision((n) => n + 1)}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="character-filter-row">
        <select
          aria-label="人物作品分类"
          value={series}
          disabled={!page?.series.length}
          onChange={(e) => {
            setSeries(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">所有作品</option>
          {page?.series.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name} · {s.count}
            </option>
          ))}
        </select>
        <small role="status">
          {pending ? "读取中" : `${page?.total ?? 0} 人物`}
        </small>
      </div>
      <div
        className="asset-scroll character-scroll"
        ref={scroll}
        onScroll={(e) => {
          // 必须在事件里先取值：setView 的 updater 由 React 在下次渲染时才执行，
          // 那时 e.currentTarget 已被置空，读 .scrollTop 会抛错并让整棵 React 树卸载（整窗黑屏）。
          const top = e.currentTarget.scrollTop;
          setView((v) => ({ ...v, top }));
        }}
      >
        <div
          className="asset-virtual"
          style={{ height: Math.ceil(items.length / 2) * row }}
        >
          {items.slice(start * 2, end * 2).map((item, i) => (
            <div
              className="character-slot"
              key={item.key}
              style={{
                top: Math.floor((start * 2 + i) / 2) * row,
                left: (start * 2 + i) % 2 ? "calc(50% + 4px)" : 0,
                width: "calc(50% - 4px)",
              }}
            >
              <Portrait item={item} query={query} />
            </div>
          ))}
        </div>
        {!pending && !items.length && (
          <div className="library-empty">
            <UserRound size={24} />
            <p>
              {page?.status === "offline"
                ? "连接离线索引，或切换在线人物库"
                : "未找到人物，试试姓名、作品或特征"}
            </p>
          </div>
        )}
      </div>
      <div className="character-pagination">
        <button
          aria-label="人物上一页"
          disabled={pending || !offset}
          onClick={() => setOffset(Math.max(0, offset - 40))}
        >
          <ChevronLeft size={14} />
        </button>
        <small>
          {page?.total
            ? `${offset + 1}–${Math.min(offset + 40, page.total)} / ${page.total}`
            : "0"}
        </small>
        <button
          aria-label="人物下一页"
          disabled={pending || offset + 40 >= (page?.total ?? 0)}
          onClick={() => setOffset(offset + 40)}
        >
          <ChevronRight size={14} />
        </button>
      </div>
      {error || page?.messages.length ? (
        <details className="object-errors">
          <summary>
            {page?.status === "error" ? "联网查询失败" : "人物库连接信息"}
          </summary>
          <pre>
            {[error, ...(page?.messages ?? [])].filter(Boolean).join("\n")}
          </pre>
        </details>
      ) : null}
    </div>
  );
}
