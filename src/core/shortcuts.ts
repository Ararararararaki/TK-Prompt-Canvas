import { useStore } from "./store";
import { save, open, copy, paste, importImages, navigate } from "./actions";
import { isWorkflowView } from "./workbench-view";
export type Shortcut = {
  id: string;
  label: string;
  key: string;
  run: () => void;
};
function selected(kind: "delete" | "duplicate" | "group" | "ungroup") {
  const s = useStore.getState();
  if (s.selection.length) s.command({ kind, ids: s.selection } as any);
}
export const shortcuts: Shortcut[] = [
  { id: "save", label: "保存项目", key: "Ctrl+S", run: () => void save() },
  {
    id: "save-as",
    label: "另存为",
    key: "Ctrl+Shift+S",
    run: () => void save(true),
  },
  { id: "open", label: "打开项目", key: "Ctrl+O", run: () => void open() },
  {
    id: "import",
    label: "导入图片",
    key: "Ctrl+I",
    run: () => void importImages(),
  },
  { id: "copy", label: "复制", key: "Ctrl+C", run: () => void copy() },
  { id: "cut", label: "剪切", key: "Ctrl+X", run: () => void copy(true) },
  { id: "paste", label: "粘贴", key: "Ctrl+V", run: () => void paste() },
  {
    id: "paste-in-place",
    label: "原位粘贴",
    key: "Ctrl+Shift+V",
    run: () => void paste(true),
  },
  {
    id: "duplicate",
    label: "重复对象",
    key: "Ctrl+D",
    run: () => selected("duplicate"),
  },
  {
    id: "undo",
    label: "撤销",
    key: "Ctrl+Z",
    run: () => useStore.getState().undo(),
  },
  {
    id: "redo",
    label: "重做",
    key: "Ctrl+Shift+Z",
    run: () => useStore.getState().redo(),
  },
  { id: "group", label: "组合", key: "Ctrl+G", run: () => selected("group") },
  {
    id: "ungroup",
    label: "取消组合",
    key: "Ctrl+Shift+G",
    run: () => selected("ungroup"),
  },
  {
    id: "fit",
    label: "适应输出画布",
    key: "Ctrl+0",
    run: () => navigate("fit"),
  },
  {
    id: "actual",
    label: "100% 缩放",
    key: "Ctrl+1",
    run: () => navigate("actual"),
  },
];
export function keyString(e: KeyboardEvent) {
  return [
    e.ctrlKey || e.metaKey ? "Ctrl" : "",
    e.shiftKey ? "Shift" : "",
    e.altKey ? "Alt" : "",
    e.key.length === 1 ? e.key.toUpperCase() : e.key,
  ]
    .filter(Boolean)
    .join("+");
}
export function shortcutSettings(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem("tk-shortcuts") || "{}");
  } catch {
    return {};
  }
}
export function installShortcuts() {
  const h = (e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      (e.target as HTMLElement).closest(
        "input,textarea,select,[contenteditable]",
      ) ||
      document.querySelector('[role="dialog"]')
    )
      return;
    const s = useStore.getState();
    if (!s.ready || s.busy) return;
    const workflow = isWorkflowView(s.project);
    const key = keyString(e),
      custom = shortcutSettings(),
      shortcut = shortcuts.find(
        (item) => (custom[item.id] || item.key) === key,
      );
    if (shortcut) {
      if (
        workflow &&
        ["copy", "cut", "duplicate", "group", "ungroup"].includes(shortcut.id)
      )
        return;
      e.preventDefault();
      shortcut.run();
      return;
    }
    if (key === "Ctrl+Y") {
      e.preventDefault();
      s.redo();
    }
    if (!workflow && (key === "Delete" || key === "Backspace")) {
      e.preventDefault();
      selected("delete");
    }
    if (!workflow && key === "Ctrl+A") {
      e.preventDefault();
      s.select(
        s.project.nodes
          .filter((n) => n.parentId === s.editing)
          .map((n) => n.id),
      );
    }
    if (key === "Escape") {
      s.select([]);
      s.notify("");
      if (s.editing)
        useStore.setState({
          editing:
            s.project.nodes.find((n) => n.id === s.editing)?.parentId ?? null,
        });
    }
    if (
      !workflow &&
      ["Ctrl+[", "Ctrl+]", "Ctrl+Shift+[", "Ctrl+Shift+]"].includes(key)
    ) {
      e.preventDefault();
      if (s.selection.length)
        s.command({
          kind: "reorder",
          ids: s.selection,
          direction: key.includes("Shift")
            ? key.endsWith("]")
              ? "top"
              : "bottom"
            : key.endsWith("]")
              ? "up"
              : "down",
        });
    }
    if (key === "Ctrl+-") {
      e.preventDefault();
      navigate("out");
    }
    if (key === "Ctrl+=" || key === "Ctrl+Shift++") {
      e.preventDefault();
      navigate("in");
    }
    if (
      !workflow &&
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) &&
      s.selection.length
    ) {
      e.preventDefault();
      const amount = e.shiftKey ? 10 : 1;
      s.command({
        kind: "update",
        updates: s.project.nodes
          .filter((n) => s.selection.includes(n.id))
          .map((n) => ({
            id: n.id,
            patch: {
              x:
                n.x +
                (e.key === "ArrowRight"
                  ? amount
                  : e.key === "ArrowLeft"
                    ? -amount
                    : 0),
              y:
                n.y +
                (e.key === "ArrowDown"
                  ? amount
                  : e.key === "ArrowUp"
                    ? -amount
                    : 0),
            },
          })),
      });
    }
    if (e.key.toLowerCase() === "v" && !e.ctrlKey)
      useStore.setState({ tool: "select" });
    if (e.key.toLowerCase() === "h" && !e.ctrlKey)
      useStore.setState({ tool: "hand" });
  };
  window.addEventListener("keydown", h);
  return () => window.removeEventListener("keydown", h);
}
