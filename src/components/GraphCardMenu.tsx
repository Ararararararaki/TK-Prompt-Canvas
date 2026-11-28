import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

type MenuAction = {
  label: string;
  keyHint?: string;
  title?: string;
  disabled?: boolean;
  run: () => void;
};

export default function GraphCardMenu({
  title,
  x,
  y,
  actions,
  onClose,
}: {
  title: string;
  x: number;
  y: number;
  actions: MenuAction[];
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onClose);
  dismiss.current = onClose;
  useLayoutEffect(() => {
    const el = menu.current!;
    const previous = document.activeElement as HTMLElement | null;
    const { width, height } = el.getBoundingClientRect();
    el.style.left =
      Math.max(8, Math.min(x, window.innerWidth - width - 8)) + "px";
    el.style.top =
      Math.max(8, Math.min(y, window.innerHeight - height - 8)) + "px";
    el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const outside = (event: PointerEvent) => {
      if (!el.contains(event.target as Node)) dismiss.current();
    };
    const resize = () => dismiss.current();
    window.addEventListener("pointerdown", outside);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", resize);
      if (el.contains(document.activeElement)) previous?.focus();
    };
  }, [x, y]);
  return createPortal(
    <div
      ref={menu}
      className="asset-context-menu graph-context-menu"
      role="menu"
      aria-label={"卡片操作 " + title}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          onClose();
        }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const buttons = [
            ...menu.current!.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ),
          ];
          const index = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? buttons.length - 1
                : (index +
                    (event.key === "ArrowDown" ? 1 : -1) +
                    buttons.length) %
                  buttons.length;
          buttons[next]?.focus();
        }
      }}
    >
      <small>{title}</small>
      {actions.map(({ label, keyHint, title, disabled, run }) => (
        <button
          key={label}
          role="menuitem"
          title={title}
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation();
            onClose();
            run();
          }}
        >
          {label}
          {keyHint && <kbd>{keyHint}</kbd>}
        </button>
      ))}
    </div>,
    document.querySelector(".app") ?? document.body,
  );
}
