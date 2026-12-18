import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Search, X } from "lucide-react";
import {
  displayGalleryTag,
  fillGalleryToken,
  galleryTokenAt,
  type GallerySuggestion,
} from "../../shared/gallery";

const categories: Record<string, string> = {
  general: "通用",
  character: "角色",
  copyright: "作品",
  artist: "画师",
  meta: "标记",
  tag: "标签",
};
const countFormat = new Intl.NumberFormat("zh-CN");

type Props = {
  label: string;
  value: string;
  setValue: (text: string) => void;
  source: string;
  whole?: boolean;
  charactersOnly?: boolean;
  onClear?: () => void;
  children?: ReactNode;
  onChoose?: (query:string)=>void;
  onSubmit?: () => void;
};

export default function TagSearchInput({
  label,
  value,
  setValue,
  source,
  whole = false,
  charactersOnly,
  onClear,
  children,
  onChoose,
  onSubmit,
}: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [caret, setCaret] = useState(value.length);
  const [composing, setComposing] = useState(false);
  const [choice, setChoice] = useState(-1);
  const [reply, setReply] = useState<{
    key: string;
    rows: GallerySuggestion[];
  } | null>(null);
  const token = galleryTokenAt(value, caret, whole);
  const term = token.text.trim();
  const context = JSON.stringify([
    source,
    value,
    token.start,
    token.end,
    charactersOnly,
  ]);
  const rows =
    !open || composing ? [] : reply?.key === context ? reply.rows : [];
  const active = choice >= 0 && choice < rows.length ? choice : -1;

  useEffect(() => {
    if (!open || composing || !term || !source) return;
    let current = true;
    const delay = window.setTimeout(() => {
      void window.desktop
        .gallerySuggest({ source, query: term, charactersOnly })
        .then((items) => {
          if (current) {
            setReply({ key: context, rows: items });
            setChoice(-1);
          }
        })
        .catch(() => {});
    }, 175);
    return () => {
      current = false;
      window.clearTimeout(delay);
    };
  }, [charactersOnly, composing, context, source, term, open]);
  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    input.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [value]);
  useEffect(() => {
    if (active >= 0)
      document
        .getElementById(`${id}-${active}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, id]);

  function choose(row: GallerySuggestion, submit = true) {
    const suggestion = fillGalleryToken(value, token, row.tag, whole);
    if (suggestion.value.length > (charactersOnly ? 160 : 250)) return;
    setOpen(false);
    setChoice(-1);
    setCaret(suggestion.caret);
    if (value === suggestion.value)
      input.current?.setSelectionRange(suggestion.caret, suggestion.caret);
    else {
      nextCaret.current = suggestion.caret;
      if (!submit || !onChoose) setValue(suggestion.value);
    }
    if (submit) onChoose?.(suggestion.value);
  }

  return (
    <div className="gallery-search-area">
      <div className="search gallery-search">
        {!children && <Search size={14} aria-hidden="true" />}
        <input
          ref={input}
          aria-label={label}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={!!rows.length}
          aria-controls={rows.length ? id : undefined}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
          value={value}
          maxLength={charactersOnly ? 160 : 250}
          placeholder={
            charactersOnly ? "中文名、英文名、作品…" : "中文名、英文标签…"
          }
          onFocus={(event) => {
            setCaret(event.currentTarget.selectionStart ?? value.length);
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={(event) => {
            setComposing(false);
            setCaret(event.currentTarget.selectionStart ?? value.length);
            setOpen(true);
          }}
          onChange={(event) => {
            setCaret(
              event.currentTarget.selectionStart ??
                event.currentTarget.value.length,
            );
            setValue(event.currentTarget.value);
            setChoice(-1);
            setOpen(true);
          }}
          onSelect={(event) =>
            setCaret(event.currentTarget.selectionStart ?? value.length)
          }
          onClick={() => setOpen(true)}
          onKeyDown={(event) => {
            if (
              composing ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return;
            if (event.key === "Escape" && open) {
              event.stopPropagation();
              setOpen(false);
            }
            if (["ArrowDown", "ArrowUp"].includes(event.key)) {
              if (!rows.length) {
                setOpen(true);
                return;
              }
              event.preventDefault();
              setChoice(
                event.key === "ArrowDown"
                  ? (active + 1) % rows.length
                  : active < 1
                    ? rows.length - 1
                    : active - 1,
              );
            }
            if (
              rows.length &&
              ((event.key === "Tab" && !event.shiftKey) ||
                (event.key === "Enter" && active >= 0))
            ) {
              event.preventDefault();
              choose(rows[active < 0 ? 0 : active],event.key !== "Tab");
            } else if (event.key === "Enter") {
              setOpen(false);
              if (onSubmit) {
                event.preventDefault();
                onSubmit();
              }
            }
          }}
        />
        {!!value && (
          <button
            type="button"
            className="icon-button"
            aria-label="清空搜索"
            onClick={() => {
              if (onClear) onClear();
              else setValue("");
              setCaret(0);
              setChoice(-1);
              input.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        )}
        {children}
      </div>
      {!!rows.length && (
        <div className="gallery-completion">
          <ul
            className="gallery-suggestions"
            role="listbox"
            aria-label="搜索联想"
            id={id}
          >
            {rows.map((row, index) => (
              <li
                key={row.tag}
                id={`${id}-${index}`}
                role="option"
                aria-selected={active === index}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(row)}
                title={row.tag}
              >
                <span className="gallery-suggestion-main">
                  <strong>{displayGalleryTag(row.tag)}</strong>
                  {row.count !== undefined && (
                    <span
                      className="gallery-tag-count"
                      title={`${row.countSource === "danbooru" ? "D 站" : "当前图源"}${row.snapshot ? "索引快照" : ""}标签总帖数（未套用当前筛选）`}
                    >
                      总 {countFormat.format(row.count)}
                    </span>
                  )}
                </span>
                {(row.translation || row.approximate || row.category) && (
                  <small>
                    {[
                      row.translation,
                      row.approximate
                        ? "近似匹配"
                        : categories[row.category ?? ""],
                      row.countSource === "danbooru" && source !== "danbooru"
                        ? "D 站标签"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
              </li>
            ))}
          </ul>
          <small className="gallery-completion-help">
            ↑↓ 选词 · Tab 补全 · Enter 搜索
          </small>
        </div>
      )}
    </div>
  );
}
