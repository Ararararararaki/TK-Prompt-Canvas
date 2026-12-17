import { createPortal, flushSync } from "react-dom";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Filter, Ellipsis } from "lucide-react";

export function displayName(name: string, kind = "素材") {
  return name.replace(
    /[a-f0-9]{16,}(?:\.(?:png|webp|jpe?g|gif|avif))?/gi,
    (hash) => kind + " #" + (parseInt(hash.slice(0, 8), 16) % 10000),
  );
}

export function FilterMenu({
  anchor,
  label,
  count,
  children,
  enabled = true,
  actions = false,
}: {
  actions?: boolean;
  anchor?: string;
  label: string;
  count: number;
  children: ReactNode;
  enabled?: boolean;
}) {
  const id = useId();
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (anchor) setHost(document.getElementById(anchor));
  }, [anchor]);
  if (!enabled) return <>{children}</>;
  const menu = (
    <>
      <button
        type="button"
        className={actions ? "studio-more" : "studio-filter"}
        popoverTarget={id}
        title={label}
        aria-label={label}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const panel = document.getElementById(id)!;
          const width = actions ? 180 : 328;
          panel.style.left =
            Math.max(8, Math.min(innerWidth - width - 8, r.right - width)) +
            "px";
          const above = r.top > innerHeight / 2;
          panel.style.top = above ? "auto" : r.bottom + 6 + "px";
          panel.style.bottom = above ? innerHeight - r.top + 6 + "px" : "auto";
          panel.style.maxHeight =
            (above ? r.top : innerHeight - r.bottom) - 16 + "px";
        }}
      >
        {actions ? <Ellipsis size={16} /> : <Filter size={15} />}
        {count > 0 && <b>{count}</b>}
      </button>
      <div
        className={actions ? "studio-menu group-options" : "studio-menu"}
        onClick={(e) => {
          if (actions && (e.target as HTMLElement).closest("button"))
            e.currentTarget.hidePopover();
        }}
        id={id}
        popover="auto"
        aria-label={label}
      >
        {children}
      </div>
    </>
  );
  return host ? createPortal(menu, host) : menu;
}

// Keep virtualized lists in sync with the real drawer rectangle, without
// writing to the project or local storage on every pointer event.
export function DrawerGrip({
  axis,
  size,
  min,
  max,
  reset,
  commit,
}: {
  axis: "x" | "y";
  size: number;
  min: number;
  max: number;
  reset: number;
  commit: (value: number) => void;
}) {
  const left = axis === "x";
  const cancel = useRef<null | (() => void)>(null);
  useLayoutEffect(() => () => cancel.current?.(), []);
  const target = (el: HTMLElement) =>
    (left
      ? el.previousElementSibling
      : el.parentElement?.querySelector(".puzzle-dock-body")) as HTMLElement;
  const measure = (box: HTMLElement) =>
    left ? box.offsetWidth : box.offsetHeight;
  function limit(el: HTMLElement) {
    if (left) {
      const row = el.parentElement!;
      return Math.max(
        min,
        Math.min(
          max,
          row.clientWidth -
            (row.querySelector<HTMLElement>(".inspector-slide")?.offsetWidth ??
              0) -
            466,
        ),
      );
    }
    return Math.max(
      min,
      Math.min(
        max,
        (el.closest(".puzzle-stage")?.clientHeight ?? innerHeight) - 285,
      ),
    );
  }
  return (
    <div
      role="separator"
      className={
        "drawer-grip drawer-" + axis + (left ? "" : " puzzle-dock-resizer")
      }
      aria-label={left ? "调整资源区宽度" : "调整素材库高度"}
      aria-orientation={left ? "vertical" : "horizontal"}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={
        "拖动调整" +
        (left ? "宽度" : "高度") +
        "，小于 " +
        min +
        "px 松手收起 · 双击恢复 " +
        reset +
        "px"
      }
      onDoubleClick={() => commit(reset)}
      onKeyDown={(event) => {
        const delta = left
          ? event.key === "ArrowLeft"
            ? -16
            : event.key === "ArrowRight"
              ? 16
              : 0
          : event.key === "ArrowDown"
            ? -36
            : event.key === "ArrowUp"
              ? 36
              : 0;
        if (!delta && event.key !== "Home") return;
        event.preventDefault();
        event.stopPropagation();
        const next = measure(target(event.currentTarget)) + delta;
        commit(
          event.key === "Home"
            ? reset
            : next < min
              ? 0
              : Math.min(limit(event.currentTarget), next),
        );
      }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0 || cancel.current) return;
        event.preventDefault();
        const el = event.currentTarget,
          box = target(el),
          id = event.pointerId;
        const point = (e: { clientX: number; clientY: number }) =>
          left ? e.clientX : -e.clientY;
        const origin = point(event),
          start = measure(box),
          cap = limit(el);
        const app = el.closest<HTMLElement>(".app")!;
        let frame = 0,
          latest = start;
        const paint = () => {
          frame = 0;
          box.style.setProperty(
            "--drawer-preview",
            Math.max(min, latest) + "px",
          );
          el.toggleAttribute("data-snap", latest < min);
        };
        const move = (e: PointerEvent) => {
          if (e.pointerId !== id) return;
          latest = Math.min(cap, Math.round(start + point(e) - origin));
          if (!frame) frame = requestAnimationFrame(paint);
        };
        const stop = () => {
          cancel.current = null;
          cancelAnimationFrame(frame);
          window.removeEventListener("blur", stop);
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", finish);
          el.removeEventListener("pointercancel", stop);
          el.removeEventListener("lostpointercapture", stop);
          if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
          box.style.removeProperty("--drawer-preview");
          el.removeAttribute("data-snap");
          delete app.dataset.resizing;
        };
        const finish = (e: PointerEvent) => {
          if (e.pointerId !== id) return;
          move(e);
          const moved = Math.abs(point(e) - origin) >= 2;
          stop();
          if (moved) flushSync(() => commit(latest < min ? 0 : latest));
        };
        el.setPointerCapture(id);
        cancel.current = stop;
        app.dataset.resizing = axis;
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", finish);
        el.addEventListener("pointercancel", stop);
        el.addEventListener("lostpointercapture", stop);
        window.addEventListener("blur", stop);
      }}
    >
      <i />
    </div>
  );
}
