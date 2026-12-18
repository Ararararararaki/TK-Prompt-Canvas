import { useEffect, useState, useMemo, useRef } from "react";
import { History, ChevronLeft, ChevronRight, X, Star } from "lucide-react";
import {
  boardKey,
  imageKey,
  coverOf,
  patchHistory,
  deleteHistory,
  useHistory,
  type PromptHistoryRecord as Row,
} from "../core/prompt-history";
import type { PuzzleBoard, PuzzleGroup } from "../core/graph-puzzle";
import { useStore } from "../core/store";
import "./prompt-history.css";

type Tab = "当前主图" | "按主图" | "全部";
export type HistoryView = {
  request?: number;
  tab: Tab;
  onlyGroup?: boolean;
  album?: string;
};
export function openHistory(view: HistoryView = { tab: "全部" }) {
  window.dispatchEvent(new CustomEvent("tk-prompt-history", { detail: view }));
}
const clock = (t: number) => new Date(t).toTimeString().slice(0, 5);
const stamp = (t: number) =>
  new Date(t).toLocaleDateString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
  }) +
  " " +
  clock(t);
const source = {
  generate: "生成",
  regenerate: "重新生成",
  manual: "手动快照",
  swap: "换人生成",
};
export function Stepper({
  rows,
  text,
  fill,
  point,
}: {
  rows: Row[];
  text: string;
  fill: (r: Row) => void;
  point?: string;
}) {
  const versions = [...rows].reverse();
  const exact = versions.findIndex(
    (r) => r.id === point && r.promptText === text,
  );
  const pos =
    exact >= 0
      ? exact
      : rows.some((r) => r.promptText === text)
        ? rows.length - 1 - rows.findIndex((r) => r.promptText === text)
        : -1;
  const total = versions.length;
  return (
    <span className="ph-step">
      {!!total && (
        <span>
          <button
            onMouseDown={(e) => e.preventDefault()}
            aria-label="上一版提示词"
            disabled={pos === 0}
            onClick={() => fill(versions[pos < 0 ? total - 1 : pos - 1])}
          >
            <ChevronLeft size={14} />
          </button>
          {pos < 0 ? "–" : pos + 1}/{total}
          <button
            onMouseDown={(e) => e.preventDefault()}
            aria-label="下一版提示词"
            disabled={pos < 0 || pos === total - 1}
            onClick={() => fill(versions[pos + 1])}
          >
            <ChevronRight size={14} />
          </button>
        </span>
      )}
      <button
        title="提示词历史 · Alt+H"
        onClick={() =>
          openHistory(
            total ? { tab: "当前主图", onlyGroup: true } : { tab: "全部" },
          )
        }
      >
        <History size={13} />
        历史
      </button>
      {exact >= 0 && (
        <small>
          已切至 v{exact + 1} · {clock(versions[exact].createdAt)}
        </small>
      )}
    </span>
  );
}
function Thumb({ r }: { r: Row }) {
  const id = r.mainImageId,
    revision = useHistory((s) => s.revision);
  const [url, set] = useState("");
  useEffect(() => {
    let alive = true,
      link = "";
    set("");
    if (id)
      void coverOf(r.projectId, id)
        .then((blob) => {
          if (alive && blob) set((link = URL.createObjectURL(blob)));
        })
        .catch(() => {});
    return () => {
      alive = false;
      if (link) URL.revokeObjectURL(link);
    };
  }, [r.projectId, id, revision]);
  return url ? (
    <img src={url} alt="" />
  ) : (
    <span className="ph-placeholder">{id ? "封面" : "空白"}</span>
  );
}
function Diff({ a, b }: { a: string; b: string }) {
  const split = (s: string): string[] =>
    s.match(/[\p{Script=Han}]|[\p{Script=Latin}\d_]+|\s+|./gu) ?? [];
  let x = split(a),
    y = split(b);
  if (x.length * y.length > 1200000 || x.length + y.length > 20000) {
    x = a.split(/(?<=[，,。.!?\n])/);
    y = b.split(/(?<=[，,。.!?\n])/);
    if (x.length * y.length > 1200000 || x.length + y.length > 20000) {
      x = [a];
      y = [b];
    }
  }
  const m = y.length + 1,
    d = new Uint32Array((x.length + 1) * m);
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      d[i * m + j] =
        x[i] === y[j]
          ? 1 + d[(i + 1) * m + j + 1]
          : Math.max(d[(i + 1) * m + j], d[i * m + j + 1]);
  const parts: { kind: string; text: string }[] = [];
  function push(kind: string, text: string) {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  }
  let i = 0,
    j = 0;
  while (i < x.length || j < y.length) {
    if (x[i] === y[j]) {
      push("", x[i++]);
      j++;
    } else if (
      j === y.length ||
      (i < x.length && d[(i + 1) * m + j] >= d[i * m + j + 1])
    )
      push("del", x[i++]);
    else push("ins", y[j++]);
  }
  return (
    <div className="ph-text">
      <small>当前 → 历史版本</small>
      <br />
      {parts.map((p, k) =>
        p.kind === "ins" ? (
          <ins key={k}>{p.text}</ins>
        ) : p.kind ? (
          <del key={k}>{p.text}</del>
        ) : (
          p.text
        ),
      )}
    </div>
  );
}
function summary(rows: Row[]) {
  const counts = new Map<string, number>();
  for (const r of rows)
    for (const s of r.slotSummary)
      for (const n of s.slot === "角色" ? s.names : [s.slot])
        counts.set(n, (counts.get(n) ?? 0) + 1);
  return (
    [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name]) => name)
      .join(" · ") || rows[0].groupName
  );
}
type Props = {
  view: HistoryView;
  rows: Row[];
  boards: PuzzleBoard[];
  board?: PuzzleBoard;
  group?: PuzzleGroup;
  close: () => void;
  settings: () => void;
  go: (b: PuzzleBoard, g?: PuzzleGroup, r?: Row) => void;
};
export function HistoryDrawer({
  view,
  rows,
  boards,
  board,
  group,
  close,
  settings,
  go,
}: Props) {
  const ready = useHistory((s) => s.ready);
  const [tab, setTab] = useState(view.tab),
    [album, setAlbum] = useState(view.album),
    [only, setOnly] = useState(!!view.onlyGroup);
  const [q, search] = useState(""),
    [stars, star] = useState(false),
    [expanded, expand] = useState(""),
    [compare, diff] = useState("");
  const [limit, setLimit] = useState(
    () => localStorage.getItem("tk-history-limit") ?? "500",
  );
  const [max, more] = useState(40);
  const scroll = useRef<HTMLDivElement>(null);
  const current = board && boardKey(board);
  const albums = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of rows) {
      const k = imageKey(r);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    }
    return map;
  }, [rows]);
  const matches = useMemo(
    () =>
      new Set(
        rows
          .filter(
            (r) =>
              (!stars || r.starred) &&
              (!q.trim() ||
                [
                  r.promptText,
                  r.requirementText,
                  r.groupName,
                  r.mainImageLabel,
                  r.modelLabel,
                  r.note,
                  ...r.slotSummary.flatMap((s) => [s.slot, ...s.names]),
                ]
                  .join(" ")
                  .toLowerCase()
                  .includes(q.trim().toLowerCase())),
          )
          .map((r) => r.id),
      ),
    [rows, stars, q],
  );
  const local = current ? (albums.get(current) ?? []) : [];
  const list = (
    tab === "全部"
      ? rows
      : tab === "按主图"
        ? (albums.get(album ?? "") ?? [])
        : local.filter((r) => !only || r.groupId === group?.id)
  ).filter((r) => matches.has(r.id));
  const covers = [...albums].filter(([, a]) =>
    a.some((r) => matches.has(r.id)),
  );
  const cover = album && albums.get(album)?.[0];
  const target = (r: Row) => boards.find((b) => boardKey(b) === imageKey(r));
  const text = group?.node.manual ?? group?.text ?? "";
  const albumScroll = useRef(0);
  const open = (id?: string) => {
    if (tab === "按主图" && !album)
      albumScroll.current = scroll.current?.scrollTop ?? 0;
    setAlbum(id);
    setTab("按主图");
  };
  useEffect(() => {
    if (album && !albums.has(album)) setAlbum(undefined);
  }, [album, albums]);
  useEffect(() => {
    scroll.current?.scrollTo(
      0,
      tab === "按主图" && !album ? albumScroll.current : 0,
    );
    if (tab !== "按主图") more(40);
    diff("");
    expand("");
  }, [tab, q, album, only, stars, tab === "当前主图" ? group?.id : null]);
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        e.stopPropagation();
        close();
      }
    }
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [close]);
  function copy(r: Row) {
    window.desktop.copyText(r.promptText).then(
      () => useStore.getState().notify("已复制提示词"),
      () => useStore.getState().notify("复制失败"),
    );
  }
  const wall = tab === "按主图" && !cover;
  return (
    <aside className="ph-panel" aria-label="提示词历史">
      <div className="ph-head">
        <button disabled={!group} onClick={settings}>
          组合设置
        </button>
        <button aria-pressed="true">提示词历史</button>
        <button aria-label="关闭提示词历史" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="ph-line">
        {(["当前主图", "按主图", "全部"] as const).map((t, i) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              albumScroll.current = 0;
              setTab(t);
              setAlbum(undefined);
            }}
          >
            {t} <small>{[local.length, albums.size, rows.length][i]}</small>
          </button>
        ))}
      </div>
      <div className="ph-line">
        <input
          type="search"
          placeholder="搜提示词、要求、角色或备注"
          aria-label="搜索提示词历史"
          value={q}
          onChange={(e) => {
            albumScroll.current = 0;
            search(e.target.value);
          }}
        />
        <button
          aria-label="仅看星标"
          aria-pressed={stars}
          onClick={() => star(!stars)}
        >
          <Star size={15} fill={stars ? "currentColor" : "none"} />
        </button>
      </div>
      {tab === "当前主图" && (
        <div className="ph-line">
          <button aria-pressed={only} onClick={() => setOnly(true)}>
            仅当前组
          </button>
          <button aria-pressed={!only} onClick={() => setOnly(false)}>
            本图全部并行组
          </button>
        </div>
      )}
      {cover && (
        <div className="ph-back">
          <button onClick={() => open()}>← 返回图册</button>
          <Thumb r={cover} />
          <span>
            {cover.mainImageLabel} · {albums.get(imageKey(cover))?.length}{" "}
            条记录
          </span>
          <button
            disabled={!target(cover)}
            title={!target(cover) ? "原主图已删除" : ""}
            onClick={() => go(target(cover)!)}
          >
            切到此主图
          </button>
        </div>
      )}
      <div ref={scroll} className="ph-scroll">
        {wall ? (
          <div className="ph-grid">
            {covers.slice(0, max).map(([id, a]) => (
              <button
                className="ph-album"
                key={id}
                aria-current={id === current}
                onClick={() => open(id)}
              >
                <Thumb r={a[0]} />
                <b data-hit={!!q.trim() || stars}>
                  {a.some((r) => r.starred) ? "★ " : ""}
                  {id === current ? "当前 · " : ""}
                  {q.trim() || stars
                    ? "命中 " + a.filter((r) => matches.has(r.id)).length + "/"
                    : ""}
                  {a.length} 词
                </b>
                <span>
                  <time title={stamp(a[0].createdAt)}>
                    {new Date(a[0].createdAt).toDateString() ===
                    new Date().toDateString()
                      ? clock(a[0].createdAt)
                      : stamp(a[0].createdAt).split(" ")[0]}
                  </time>
                  {a[0].mainImageLabel}
                </span>
                <small>{summary(a)}</small>
              </button>
            ))}
          </div>
        ) : (
          list.slice(0, max).map((r) => {
            const same = current === imageKey(r),
              b = target(r),
              g = same
                ? group
                : (b?.groups.find((g) => g.id === r.groupId) ?? b?.groups[0]);
            return (
              <article key={r.id}>
                <header>
                  {tab === "全部" && (
                    <button
                      className="ph-thumb"
                      aria-label={"查看 " + r.mainImageLabel}
                      onClick={() => open(imageKey(r))}
                    >
                      <Thumb r={r} />
                    </button>
                  )}
                  <div>
                    <button onClick={() => open(imageKey(r))}>
                      {r.mainImageLabel}
                    </button>{" "}
                    · {r.groupName}
                    <br />
                    <small>
                      {stamp(r.createdAt)} · {source[r.source]} · {r.mode}
                    </small>
                  </div>
                  <button
                    aria-label="星标"
                    aria-pressed={r.starred}
                    onClick={() => patchHistory(r, { starred: !r.starred })}
                  >
                    <Star
                      size={15}
                      fill={r.starred ? "currentColor" : "none"}
                    />
                  </button>
                </header>
                <div className="ph-meta">
                  {r.modelLabel} · WD14 {r.wd14Enabled ? "开" : "关"}
                  {r.slotSummary.slice(0, 4).map((s) => (
                    <span key={s.slot}>
                      {s.slot} · {s.names.join("、")}
                    </span>
                  ))}
                </div>
                <button
                  className="ph-text"
                  aria-expanded={expanded === r.id}
                  onClick={() => expand(expanded === r.id ? "" : r.id)}
                >
                  {r.promptText}
                </button>
                {expanded === r.id && r.requirementText && (
                  <p>本次要求 · {r.requirementText}</p>
                )}
                {compare === r.id && <Diff a={text} b={r.promptText} />}
                {expanded === r.id ? (
                  <input
                    placeholder="添加备注"
                    maxLength={100}
                    defaultValue={r.note}
                    onBlur={(e) =>
                      patchHistory(r, { note: e.target.value.trim() })
                    }
                  />
                ) : (
                  r.note && <p>{r.note}</p>
                )}
                <footer>
                  <button
                    disabled={!g || !b}
                    title={!b ? "原主图已删除" : !g ? "没有可回填的方案组" : ""}
                    onClick={() => go(b!, g, r)}
                  >
                    {same ? "回填提示词" : "切图并回填"}
                  </button>
                  {!same && (
                    <button
                      className="ph-borrow"
                      disabled={!group}
                      onClick={() => go(board!, group, r)}
                    >
                      仅借词
                    </button>
                  )}
                  <button onClick={() => diff(compare === r.id ? "" : r.id)}>
                    {compare === r.id ? "收起对比" : "对比当前"}
                  </button>
                  <button onClick={() => copy(r)}>复制</button>
                  <button onClick={() => expand(expanded === r.id ? "" : r.id)}>
                    {expanded === r.id ? "收起" : "展开"}
                  </button>
                  {expanded === r.id && (
                    <button
                      disabled={r.starred}
                      onClick={() => {
                        if (confirm("删除该版本？"))
                          deleteHistory(r.projectId, new Set([r.id]));
                      }}
                    >
                      删除
                    </button>
                  )}
                </footer>
              </article>
            );
          })
        )}
        {!(wall ? covers : list).length && (
          <p>
            {!ready
              ? "正在读取历史…"
              : q || stars
                ? "没有匹配记录"
                : "暂无提示词记录"}
          </p>
        )}
        {(wall ? covers : list).length > max && (
          <button onClick={() => more(max + 40)}>加载更多</button>
        )}
      </div>
      <div
        className="ph-bottom"
        title="本机每个项目分别计算，下次保存新版本时清理超出数量的非星标记录"
      >
        保留
        <select
          aria-label="本机每个项目保留的非星标版本数"
          value={limit}
          onChange={(e) => {
            const n = e.target.value;
            localStorage.setItem("tk-history-limit", n);
            setLimit(n);
          }}
        >
          {[100, 500, 1000, 0].map((n) => (
            <option value={n} key={n}>
              {n ? "最近 " + n + " 条" : "全部"}
            </option>
          ))}
        </select>
        <small>星标永久保留</small>
        {!wall && (
          <button
            disabled={!list.some((r) => !r.starred)}
            onClick={() => {
              if (
                confirm(
                  "清空当前列表中 " +
                    list.filter((r) => !r.starred).length +
                    " 条非星标记录？",
                )
              )
                deleteHistory(
                  list[0].projectId,
                  new Set(list.map((r) => r.id)),
                );
            }}
          >
            清空列表
          </button>
        )}
      </div>
    </aside>
  );
}
