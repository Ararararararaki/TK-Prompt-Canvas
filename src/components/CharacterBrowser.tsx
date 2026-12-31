import { characterLabel, seriesLabel } from "../../shared/character-localization";
import { stageCardArt } from "./StageCardArt";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Grid2X2,
  List,
  Plus,
  RefreshCw,
  Star,
  UserRound,
  Users,
} from "lucide-react";
import {
  characterSourceLabel,
  type CharacterPage,
} from "../../shared/characters";
import { togglePinnedCharacter } from "../../shared/graph-presets";
import type { CharacterReference } from "../../shared/model";
import { placeCharacter } from "../core/actions";
import { useAi } from "../core/ai";
import { useStore } from "../core/store";
import { isWorkflowView } from "../core/workbench-view";
import {
  characterAccent,
  usePuzzleBus,
  useWorkbenchMode,
  type ResourcePayload,
} from "../core/workbench-drop";

type CharacterCardStyle = "compact" | "portrait";
const styleKey = "tk-character-card-style-v1";
function readCardStyle(): CharacterCardStyle {
  try {
    return localStorage.getItem(styleKey) === "portrait"
      ? "portrait"
      : "compact";
  } catch {
    return "compact";
  }
}

function startPuzzleDrag(
  event: ReactPointerEvent<HTMLElement>,
  payload: ResourcePayload,
  label: string,
  sublabel?: string,
  accent?: string,
) {
  if (
    event.button !== 0 ||
    (event.target as HTMLElement).closest("[data-card-action]")
  )
    return;
  const startX = event.clientX;
  const startY = event.clientY;
  const rect = event.currentTarget.getBoundingClientRect();
  let active = false;
  let lastX = startX;
  let tilt = 0;

  const onMove = (ev: PointerEvent) => {
    if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6)
      return;
    active = true;
    const vx = ev.clientX - lastX;
    lastX = ev.clientX;
    tilt += (Math.max(-8, Math.min(8, vx * 0.5)) - tilt) * 0.25;
    usePuzzleBus.getState().setDrag({
      payload,
      label,
      sublabel,
      thumb: payload.kind === "character" ? stageCardArt(undefined, payload.character.thumb) : undefined,
      accent,
      x: ev.clientX,
      y: ev.clientY,
      width: Math.min(200, Math.max(140, rect.width)),
      height: Math.min(68, Math.max(44, rect.height)),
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

function CharacterCardItem({
  item,
  query,
  style,
  inPuzzle,
  starred,
  onToggleStar,
}: {
  item: CharacterPage["items"][number];
  query: string;
  style: CharacterCardStyle;
  inPuzzle: boolean;
  starred: boolean;
  onToggleStar: (character: CharacterReference) => void;
}) {
  const [failed, setFailed] = useState(false);
  const ref = item.character;
  const name = ref.name.trim() || ref.id.replace(/_/g, " ");
  const match = query.trim();
  const alias = /\p{Script=Han}/u.test(match)
    ? ref.aliases?.find((value) => value === match)
    : undefined;
  const displayName = alias || characterLabel(ref) || name;
  const sub =
    displayName !== name
      ? name + (ref.series ? " · " + seriesLabel(ref.series) : "")
      : seriesLabel(ref.series) || characterSourceLabel[ref.source];
  const accent = characterAccent(ref.id);

  function triggerQuickAdd(sourceEl: HTMLElement | null) {
    if (inPuzzle) {
      const rect = sourceEl?.getBoundingClientRect();
      usePuzzleBus.getState().dispatchAction({
        payload: { kind: "character", character: ref, key: item.key },
        intent: "attach",
        sourceRect: rect
          ? {
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
            }
          : undefined,
        label: displayName,
        accent,
      });
    } else {
      void placeCharacter(item.key);
    }
  }

  return (
    <button
      type="button"
      className={
        "character-card" +
        (style === "compact" ? " character-card-compact" : "")
      }
      aria-label={`人物 ${ref.name}`}
      draggable={!inPuzzle}
      title={`${displayName !== name ? displayName + " / " : ""}${name} · ${seriesLabel(ref.series,true)}\n${characterSourceLabel[ref.source]} · ${ref.id}\n${ref.features.slice(0, 12).join(", ")}\n${inPuzzle ? "拖到舞台主图落左/中/右，或点 + 飞入当前组" : "双击或拖入画布"}`}
      onPointerDown={(e) => {
        if (!inPuzzle) return;
        startPuzzleDrag(
          e,
          { kind: "character", character: ref, key: item.key },
          displayName,
          sub,
          accent,
        );
      }}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("application/x-tk-character", item.key);
      }}
      onDoubleClick={(e) => triggerQuickAdd(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          triggerQuickAdd(e.currentTarget);
        }
      }}
    >
      {style === "compact" ? (
        <>
          <span
            className="character-accent-bar"
            style={{ background: accent }}
            aria-hidden="true"
          />
          {!failed && ref.thumb && (
            <img
              className="character-mini-avatar"
              src={`tkasset://character/${item.key}`}
              alt=""
              loading="lazy"
              draggable={false}
              onError={() => setFailed(true)}
            />
          )}
          <span className="character-caption">
            <strong>{displayName}</strong>
            <small>{sub}</small>
          </span>
          <span className="character-quick-actions">
            <span
              role="button"
              tabIndex={-1}
              data-card-action="star"
              className={"character-star-btn" + (starred ? " active" : "")}
              title={starred ? "取消常用星标" : "收藏到常用速抽条"}
              onClick={(e) => {
                e.stopPropagation();
                onToggleStar(ref);
              }}
            >
              <Star size={12} fill={starred ? "currentColor" : "none"} />
            </span>
            <span
              role="button"
              tabIndex={-1}
              data-card-action="add"
              className="character-add-btn"
              title={inPuzzle ? "飞入当前人物组" : "加入画布"}
              onClick={(e) => {
                e.stopPropagation();
                triggerQuickAdd(e.currentTarget.closest(".character-card"));
              }}
            >
              <Plus size={12} />
            </span>
          </span>
        </>
      ) : (
        <>
          <div className="character-portrait">
            {failed || !ref.thumb ? (
              <span className="character-portrait-missing">
                <UserRound size={24} />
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
            <span
              role="button"
              tabIndex={-1}
              data-card-action="star"
              className={
                "character-portrait-star" + (starred ? " active" : "")
              }
              title={starred ? "取消常用星标" : "收藏到常用速抽条"}
              onClick={(e) => {
                e.stopPropagation();
                onToggleStar(ref);
              }}
            >
              <Star size={12} fill={starred ? "currentColor" : "none"} />
            </span>
            <span className="character-place">
              <Plus size={12} />
              {inPuzzle ? "拖上舞台" : "拖入画布"}
            </span>
          </div>
          <span className="character-caption">
            <strong>{displayName}</strong>
            <small>{sub}</small>
          </span>
        </>
      )}
    </button>
  );
}

const EMPTY_PINNED: NonNullable<ReturnType<typeof useAi.getState>["config"]>["pinnedCharacters"] = [];
const EMPTY_GROUPS: NonNullable<ReturnType<typeof useAi.getState>["config"]>["graphCharacterGroups"] = [];

export default function CharacterBrowser({ query }: { query: string }) {
  const project = useStore((s) => s.project);
  const workflowMode = useWorkbenchMode((s) => s.workflowMode);
  const inPuzzle = isWorkflowView(project) && workflowMode === "puzzle";
  const pinnedRaw = useAi((s) => s.config?.pinnedCharacters);
  const groupsRaw = useAi((s) => s.config?.graphCharacterGroups);
  const pinned = pinnedRaw ?? EMPTY_PINNED;
  const groups = groupsRaw ?? EMPTY_GROUPS;
  const [cardStyle, setCardStyle] = useState<CharacterCardStyle>(readCardStyle);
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
    void useAi.getState().loadConfig().catch(() => {});
  }, []);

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

  function switchStyle(next: CharacterCardStyle) {
    setCardStyle(next);
    try {
      localStorage.setItem(styleKey, next);
    } catch {}
  }

  function handleToggleStar(character: CharacterReference) {
    void useAi
      .getState()
      .savePresetConfig("pinnedCharacters", (current) =>
        togglePinnedCharacter(current, character),
      )
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }

  const pinnedIds = new Set(pinned.map((c) => c.id));
  const items = pending ? [] : (page?.items ?? []);
  const compact = cardStyle === "compact";
  const cols = compact ? 1 : 2;
  const row = compact ? 54 : 206;
  const start = Math.max(0, Math.floor(view.top / row) - 1);
  const end = Math.min(
    Math.ceil(items.length / cols),
    Math.ceil((view.top + view.height) / row) + 1,
  );

  return (
    <div
      className="asset-browser character-browser"
      data-testid="character-browser"
    >
      <div className="character-controls-compact">
        <div className="object-library-row">
          <select
            aria-label="人物库来源"
            value={source}
            onChange={(e) => setSource(e.target.value as typeof source)}
          >
            <option value="auto">综合 · D站+本地</option>
            <option value="local">Animadex · 本地</option>
            <option value="online">Animadex · 在线</option>
          </select>
          <button
            type="button"
            className="icon-button"
            aria-label={compact ? "切换为头像卡视图" : "切换为紧凑标签卡视图"}
            title={compact ? "切换为大头像卡" : "切换为高密标签卡"}
            onClick={() => switchStyle(compact ? "portrait" : "compact")}
          >
            {compact ? <Grid2X2 size={13} /> : <List size={13} />}
          </button>
          <button
            type="button"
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
            type="button"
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
                {seriesLabel(s.name,true)} · {s.count}
              </option>
            ))}
          </select>
          <small role="status">
            {pending ? "读取中" : `${page?.total ?? 0} 人`}
          </small>
        </div>
      </div>

      {(groups.length > 0 || pinned.length > 0) && (
        <div className="character-pinned-dock">
          {groups.length > 0 && (
            <div className="character-quick-strip">
              <span className="character-strip-label">
                <Users size={11} /> 组合
              </span>
              {groups.slice(0, 6).map((group) => (
                <button
                  key={group.id}
                  type="button"
                  className="character-pill character-pill-group"
                  title={`拖到主图或人物槽整组嵌入：${group.members.map((m) => m.character.name).join(" + ")}`}
                  onPointerDown={(e) => {
                    if (!inPuzzle) return;
                    startPuzzleDrag(
                      e,
                      { kind: "character-group", group },
                      group.name,
                      `${group.members.length} 人组合`,
                      characterAccent(group.members[0]?.character.id ?? group.id),
                    );
                  }}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    useWorkbenchMode.getState().setWorkflowMode("puzzle");
                    if (!isWorkflowView(useStore.getState().project))
                      useStore.getState().workspace({ editorView: "workflow" });
                    usePuzzleBus.getState().dispatchAction({
                      payload: { kind: "character-group", group },
                      intent: "attach",
                      sourceRect: {
                        left: rect.left,
                        top: rect.top,
                        width: rect.width,
                        height: rect.height,
                      },
                      label: group.name,
                      accent: characterAccent(
                        group.members[0]?.character.id ?? group.id,
                      ),
                    });
                  }}
                >
                  <span className="preset-dot-stack">
                    {group.members.slice(0, 3).map((m) => (
                      <span
                        key={m.character.id}
                        className="preset-color-dot"
                        style={{ background: characterAccent(m.character.id) }}
                      />
                    ))}
                  </span>
                  <span>{group.name}</span>
                </button>
              ))}
            </div>
          )}
          {pinned.length > 0 && (
            <div className="character-quick-strip">
              <span className="character-strip-label">
                <Star size={11} /> 常用
              </span>
              {pinned.slice(0, 12).map((ch) => {
                const accent = characterAccent(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className="character-pill"
                    title={`${ch.name} · ${seriesLabel(ch.series,true) || ch.id}\n拖动落位，单击飞入当前组`}
                    onPointerDown={(e) => {
                      if (!inPuzzle) return;
                      startPuzzleDrag(
                        e,
                        { kind: "character", character: ch },
                        ch.name,
                        seriesLabel(ch.series),
                        accent,
                      );
                    }}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (inPuzzle) {
                        usePuzzleBus.getState().dispatchAction({
                          payload: { kind: "character", character: ch },
                          intent: "attach",
                          sourceRect: {
                            left: rect.left,
                            top: rect.top,
                            width: rect.width,
                            height: rect.height,
                          },
                          label: ch.name,
                          accent,
                        });
                      } else {
                        void placeCharacter(ch.id);
                      }
                    }}
                  >
                    <span
                      className="preset-color-dot"
                      style={{ background: accent }}
                    />
                    <span>{characterLabel(ch)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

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
          style={{ height: Math.ceil(items.length / cols) * row }}
        >
          {items.slice(start * cols, end * cols).map((item, i) => {
            const index = start * cols + i;
            return (
              <div
                className={
                  "character-slot" + (compact ? " character-slot-compact" : "")
                }
                key={item.key}
                style={{
                  top: Math.floor(index / cols) * row,
                  left: compact ? 0 : index % 2 ? "calc(50% + 4px)" : 0,
                  width: compact ? "100%" : "calc(50% - 4px)",
                }}
              >
                <CharacterCardItem
                  item={item}
                  query={query}
                  style={cardStyle}
                  inPuzzle={inPuzzle}
                  starred={pinnedIds.has(item.character.id)}
                  onToggleStar={handleToggleStar}
                />
              </div>
            );
          })}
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
          type="button"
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
          type="button"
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
