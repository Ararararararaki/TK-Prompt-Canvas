import { Check, Filter } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import {
  isBooru,
  type GalleryFilters,
  type GalleryRating,
} from "../../shared/gallery";

type Options = readonly (readonly [string, string])[];
const ages = [
  ["1day", "近 24 小时"],
  ["3days", "近 3 天"],
  ["1week", "近一周"],
  ["1month", "近一月"],
  ["1year", "近一年"],
] as const;
const sorts = [
  ["newest", "最新"],
  ["oldest", "最早"],
  ["score", "评分"],
  ["favorites", "收藏"],
  ["rank", "综合"],
  ["comments", "评论"],
] as const;
const fields = {
  age: { label: "时间", options: ages },
  score: {
    label: "最低评分",
    options: [10, 50, 100, 500].map((n) => [String(n), `≥ ${n}`] as const),
    number: true,
  },
  favorites: {
    label: "最低收藏",
    options: [5, 10, 20, 50, 100, 500, 1000].map(
      (n) => [String(n), `≥ ${n}`] as const,
    ),
    number: true,
  },
  megapixels: {
    label: "画质",
    options: [1, 2, 4, 8, 16].map((n) => [String(n), `≥ ${n} MP`] as const),
    number: true,
  },
  shape: {
    label: "方向",
    options: [
      ["landscape", "横图"],
      ["portrait", "竖图"],
      ["square", "近方形"],
      ["wide", "宽幅（≥ 1.5）"],
    ],
  },
  format: {
    label: "文件类型",
    options: [
      ["static", "静态位图"],
      ["gif", "GIF 动图"],
      ["png", "PNG"],
      ["jpg", "JPEG"],
      ["webp", "WebP"],
    ],
  },
  sort: { label: "排序", options: sorts },
  match: {
    label: "关键词匹配",
    options: [
      ["partial_match_for_tags", "部分标签"],
      ["exact_match_for_tags", "精确标签"],
      ["title_and_caption", "标题与说明"],
    ],
  },
} satisfies Record<
  Exclude<keyof GalleryFilters, "ratings">,
  { label: string; options: Options; number?: true }
>;
type FieldName = keyof typeof fields;
const allFields = Object.keys(fields).filter(
  (key) => key !== "match",
) as FieldName[];

function controlsFor(source: string, hasQuery: boolean): FieldName[] {
  if (source === "danbooru") return allFields;
  if (source === "civitai") return ["age", "sort"];
  if (source === "pixiv")
    return hasQuery ? ["match", "favorites", "sort"] : ["age", "favorites"];
  if (isBooru(source)) return ["score", "sort"];
  return [];
}
function optionsFor(source: string, key: FieldName): Options {
  const options = fields[key].options;
  if (key === "age" && source === "pixiv")
    return [
      ["1week", "周榜"],
      ["1month", "月榜"],
    ];
  if (key === "age" && source === "civitai")
    return options.filter(([id]) => id !== "3days");
  if (key === "sort" && source === "pixiv") return options.slice(0, 2);
  if (key === "sort" && source === "civitai")
    return options.filter(([id]) => id !== "rank");
  if (key === "sort" && source !== "danbooru") return options.slice(0, 3);
  return options;
}

const ratings: Record<string, readonly (readonly [GalleryRating, string])[]> = {
  danbooru: [
    ["g", "普通"],
    ["s", "敏感"],
    ["q", "可疑"],
    ["e", "明确"],
  ],
  safebooru: [
    ["g", "普通"],
    ["q", "可疑"],
    ["e", "明确"],
  ],
  yandere: [
    ["g", "普通"],
    ["q", "可疑"],
    ["e", "明确"],
  ],
  konachan: [
    ["g", "普通"],
    ["q", "可疑"],
    ["e", "明确"],
  ],
  pixiv: [
    ["g", "全年龄"],
    ["e", "年龄限制"],
  ],
  civitai: [
    ["g", "None"],
    ["s", "Soft"],
    ["q", "Mature"],
    ["e", "X"],
  ],
};
const presets: readonly [string, GalleryFilters][] = [
  ["本周热门", { age: "1week", score: 100, sort: "score" }],
  ["高清壁纸", { megapixels: 4, shape: "landscape", format: "static" }],
  ["竖图精选", { shape: "portrait" }],
  ["GIF 动图", { format: "gif" }],
];

export default function GalleryFilterControl({
  compact,
  source,
  value,
  hasQuery,
  apply,
}: {
  compact?: boolean;
  source: string;
  value: GalleryFilters;
  hasQuery: boolean;
  apply: (filters: GalleryFilters) => void;
}) {
  const [draft, setDraft] = useState<GalleryFilters | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const displayed = draft ?? value;
  const selected = displayed.ratings ?? ["g"];
  const enabled = controlsFor(source, hasQuery);
  const ratingOptions = ratings[source];
  const multi = source === "danbooru";
  const all = multi || source === "pixiv";
  const open = draft !== null;

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setDraft(null);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  if (!ratingOptions) return null;
  const active = enabled.filter((key) => displayed[key] !== undefined);
  const customRating = selected.length !== 1 || selected[0] !== "g";
  function commit(filters: GalleryFilters) {
    setDraft(null);
    trigger.current?.focus({ preventScroll: true });
    apply(filters);
  }

  function removeFilter(key: keyof GalleryFilters) {
    const next = { ...displayed, [key]: undefined };
    if (draft) setDraft(next);
    else commit(next);
  }

  const chips = (
    <>
      {!customRating ? (
        <small>{ratingOptions[0][1]}</small>
      ) : (
        <button
          className="gallery-filter-chip"
          type="button"
          onClick={() => removeFilter("ratings")}
          title="恢复默认分级"
        >
          {selected.length
            ? ratingOptions
                .filter(([key]) => selected.includes(key))
                .map(([, label]) => label)
                .join("、")
            : "全部分级"}{" "}
          ×
        </button>
      )}
      {!!active.length && (
        <div className="gallery-filter-chips">
          {active.map((key) => (
            <button
              type="button"
              className="gallery-filter-chip"
              key={key}
              title={`移除${fields[key].label}筛选`}
              onClick={() => removeFilter(key)}
            >
              {optionsFor(source, key).find(
                ([id]) => id === String(displayed[key]),
              )?.[1] ?? displayed[key]}{" "}
              ×
            </button>
          ))}
        </div>
      )}
    </>
  );
  return (
    <div
      className="gallery-filter-wrap"
      ref={root}
      data-open={open}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setDraft(null);
          trigger.current?.focus({ preventScroll: true });
        }
      }}
    >
      <div className="gallery-filter-toolbar">
        <button
          type="button"
          ref={trigger}
          className={compact ? "studio-filter" : "graph-button"}
          aria-label="筛选"
          title="筛选图片"
          aria-expanded={open}
          onClick={() => setDraft(open ? null : value)}
        >
          {compact ? (
            <Filter size={15} />
          ) : (
            <>
              <SlidersHorizontal size={13} /> 筛选
            </>
          )}
          {active.length + Number(customRating) > 0 && (
            <span>{active.length + Number(customRating)}</span>
          )}
        </button>
      </div>
      {!compact && chips}
      {draft && (
        <div
          className="gallery-filter-popover"
          role="region"
          aria-label="画廊筛选"
        >
          {compact && chips}
          <fieldset>
            <legend>图片分级</legend>
            <div className="gallery-filter-ratings">
              {all && (
                <button
                  type="button"
                  aria-pressed={!selected.length}
                  className="graph-button"
                  onClick={() => setDraft({ ...draft, ratings: [] })}
                >
                  {!selected.length && <Check size={13} aria-hidden="true" />}
                  全部分级
                </button>
              )}
              {ratingOptions.map(([id, label]) => (
                <button
                  type="button"
                  className="graph-button"
                  key={id}
                  aria-pressed={selected.includes(id)}
                  onClick={() => {
                    const next =
                      !multi || !selected.includes(id)
                        ? multi
                          ? [...selected, id]
                          : [id]
                        : selected.length === 1
                          ? selected
                          : selected.filter((key) => key !== id);
                    setDraft({ ...draft, ratings: next });
                  }}
                >
                  {selected.includes(id) && <Check size={13} aria-hidden="true" />}
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          {!!enabled.length && (
            <div className="gallery-filter-fields">
              {enabled.map((key) => {
                const { label } = fields[key];
                const numeric =
                  key === "score" ||
                  key === "favorites" ||
                  key === "megapixels";
                return (
                  <label key={key}>
                    {label}
                    <select
                      value={draft[key] ?? ""}
                      onChange={(event) => {
                        const raw = event.currentTarget.value;
                        setDraft({
                          ...draft,
                          [key]: raw
                            ? numeric
                              ? Number(raw)
                              : raw
                            : undefined,
                        });
                      }}
                    >
                      <option value="">
                        {key === "age" && source === "pixiv" ? "日榜" : "默认"}
                      </option>
                      {optionsFor(source, key).map(([id, description]) => (
                        <option key={id} value={id}>
                          {description}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          )}
          {source === "danbooru" && (
            <div className="gallery-filter-presets" aria-label="快捷筛选">
              {presets.map(([label, settings]) => (
                <button
                  type="button"
                  key={label}
                  className="graph-button"
                  onClick={() =>
                    commit({ ratings: draft.ratings, ...settings })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="gallery-filter-actions">
            <button
              type="button"
              className="graph-button"
              onClick={() => commit({})}
            >
              重置筛选
            </button>
            <button
              type="button"
              className="graph-button graph-primary"
              onClick={() => commit(draft)}
            >
              应用筛选
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
