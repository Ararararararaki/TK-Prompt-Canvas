import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { popoverPosition } from "../core/popover-position";

/** Portal + viewport coordinates: scrolling/overflowing panels cannot clip it. */
export default function ViewportPopover({
  anchor,
  onClose,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] =
    useState<ReturnType<typeof popoverPosition>>();
  useLayoutEffect(() => {
    const trigger = anchor.current;
    const update = () => {
      if (!trigger || !panel.current) return;
      // The portal is outside .app; carry the active theme's inherited tokens.
      const theme = getComputedStyle(trigger);
      for (let i = 0; i < theme.length; i++) {
        const name = theme.item(i);
        if (name.startsWith("--"))
          panel.current.style.setProperty(name, theme.getPropertyValue(name));
      }
      setPosition(
        popoverPosition(
          trigger.getBoundingClientRect(),
          {
            width: 460,
            height: Math.min(360, panel.current.scrollHeight + 2),
          },
          { width: window.innerWidth, height: window.innerHeight },
        ),
      );
    };
    update();
    panel.current?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    window.addEventListener("keydown", keydown);
    const observer = new ResizeObserver(update);
    if (trigger) observer.observe(trigger);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("keydown", keydown);
      observer.disconnect();
      trigger?.focus({ preventScroll: true });
    };
  }, [anchor, onClose]);
  return createPortal(
    <>
      <button
        className="result-details-dismiss"
        aria-label="关闭结果问题详情"
        onClick={onClose}
      />
      <div
        ref={panel}
        className="result-issues-popover"
        role="dialog"
        aria-label="结果问题详情"
        tabIndex={-1}
        style={{ ...position, visibility: position ? "visible" : "hidden" }}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}
