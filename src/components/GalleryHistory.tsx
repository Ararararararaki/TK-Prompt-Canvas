import { useEffect, useRef, useState } from "react";
import { History, X } from "lucide-react";
import {
  editGalleryHistory,
  useGalleryHistory,
} from "../core/gallery-preferences";

export default function GalleryHistory({
  source,
  search,
}: {
  source: string;
  search: (text: string) => void;
}) {
  const history = useGalleryHistory(source);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <div
      className="gallery-history"
      ref={root}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="icon-button"
        aria-label="搜索历史"
        title="搜索历史"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <History size={14} />
      </button>
      {open && (
        <div
          className="gallery-history-popup"
          role="region"
          aria-label="当前图源的搜索历史"
        >
          <header>
            <strong>最近搜索</strong>
            {!!history.length && (
              <button
                type="button"
                className="graph-button"
                onClick={() => {
                  editGalleryHistory(source, "clear");
                  trigger.current?.focus();
                }}
              >
                清空此图源历史
              </button>
            )}
          </header>
          {history.length ? (
            <ul className="gallery-history-list">
              {history.map((text) => (
                <li key={text}>
                  <button
                    type="button"
                    title={text}
                    onClick={() => {
                      setOpen(false);
                      trigger.current?.focus();
                      search(text);
                    }}
                  >
                    {text}
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title="删除这条历史"
                    aria-label={"删除历史 " + text}
                    onClick={() => editGalleryHistory(source, "remove", text)}
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">这个图源还没有搜索记录。</p>
          )}
        </div>
      )}
    </div>
  );
}
