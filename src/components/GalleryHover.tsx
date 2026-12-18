import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Asset } from "../../shared/model";
import {GalleryTagChips} from "./GalleryBlocks";
import type { GalleryItem } from "../../shared/gallery";

type Image = Asset | GalleryItem;
type Hover = { item: Image; x: number; y: number; width: number };

export function useGalleryHover() {
  const [value, setValue] = useState<Hover | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const stop = () => window.clearTimeout(timer.current);
  const close = () => {
    stop();
    setValue(null);
  };
  function enter(item: Image, target: HTMLElement) {
    stop();
    if (!("key" in item)) setValue(null);
    timer.current = window.setTimeout(() => {
      if (!target.isConnected || !target.matches(":hover")) return;
      const card = target.getBoundingClientRect();
      const gallery =
        target
          .closest(".toolkit-gallery, .asset-browser")
          ?.getBoundingClientRect() ?? card;
      const right = window.innerWidth - gallery.right - 24;
      const left = gallery.left - 24;
      const width = Math.min(
        470,
        window.innerWidth - 24,
        Math.max(290, left, right),
      );
      const x = Math.max(
        12,
        Math.min(
          window.innerWidth - width - 12,
          right >= left ? gallery.right + 12 : gallery.left - width - 12,
        ),
      );
      const y = Math.max(
        12,
        Math.min(
          card.top,
          window.innerHeight - Math.min(565, window.innerHeight * 0.72) - 12,
        ),
      );
      setValue({ item, x, y, width });
    }, 300);
  }
  function leave() {
    stop();
    timer.current = window.setTimeout(close, 350);
  }
  useEffect(() => {
    const dismiss = () => close();
    window.addEventListener("resize", dismiss);
    window.addEventListener("dragstart", dismiss, true);
    return () => {
      stop();
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("dragstart", dismiss, true);
    };
  }, []);
  useEffect(() => {
    if (!value) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [value]);
  return { value, enter, leave, stop, close };
}

const thumbnailObservers = new WeakMap<Element, IntersectionObserver>();

export function GalleryThumbnail({ src }: { src: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const element = image.current;
    const root = element?.closest(".gallery-results");
    if (!element || !root) return;
    let observer = thumbnailObservers.get(root);
    if (!observer) {
      observer = new IntersectionObserver(
        (entries, observer) => {
          for (const { target, isIntersecting } of entries) {
            if (!isIntersecting) continue;
            const image = target as HTMLImageElement;
            if (image.dataset.thumbnail) image.src = image.dataset.thumbnail;
            observer.unobserve(target);
          }
        },
        { root, rootMargin: "260px 0px" },
      );
      thumbnailObservers.set(root, observer);
    }
    observer.observe(element);
    return () => observer.unobserve(element);
  }, [src]);
  return (
    <img
      ref={image}
      data-thumbnail={src}
      alt=""
      draggable={false}
      decoding="async"
    />
  );
}

export default function GalleryHover({
  value,
  stop,
  leave,
  close,
  select,
  expand,
  search,
}: {
  search?:(tag:string,append:boolean)=>void;
  value: Hover;
  stop: () => void;
  leave: () => void;
  close: () => void;
  select: () => void;
  expand: () => void;
}) {
  const { item, x, y, width } = value;
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const online = "key" in item;
  const thumb = online
    ? `tkasset://gallery/${item.key}`
    : `tkasset://image/${item.id}`;
  return createPortal(
    <aside
      className="gallery-hover"
      aria-label="画廊悬浮预览"
      style={{ left: x, top: y, width }}
      onPointerEnter={stop}
      onPointerLeave={leave}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <header>
        <strong title={item.name}>{item.name}</strong>
        <button type="button" className="graph-button" onClick={expand}>
          放大查看
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="收起悬浮预览"
          onClick={close}
        >
          ×
        </button>
      </header>
      <button
        type="button"
        className="gallery-hover-image"
        aria-label="选择悬浮预览图片"
        onClick={select}
      >
        <img src={thumb} alt={item.name} decoding="async" hidden={loaded} />
        {online && !failed && (
          <img
            src={`${thumb}?size=hover`}
            alt={item.name}
            decoding="async"
            style={loaded ? undefined : { position: "absolute", opacity: 0 }}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        )}
      </button>
      {((item.width > 0 && item.height > 0) ||
        (online && item.tags.length > 0) ||
        failed) && (
        <footer>
          {item.width > 0 && item.height > 0 && (
            <span>
              {item.width} × {item.height}
            </span>
          )}
          {online && item.tags.length > 0 && (
            <GalleryTagChips tags={item.tags} groups={item.tagGroups} search={search}/>
          )}
          {failed && <span role="status">大图暂不可用，当前显示缩略图</span>}
        </footer>
      )}
    </aside>,
    document.querySelector(".app") ?? document.body,
  );
}
