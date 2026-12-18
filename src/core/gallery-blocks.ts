import { create } from "zustand";
import { useStore } from "./store";

const key = "tk.gallery.blocked.v1";
export const tagKey = (s: string) =>
  s
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/gu, "_")
    .replace(/^[-~]+/, "");
export const splitTags = (s: string) => [
  ...new Set(
    s
      .split(/[,，;；、\r\n]+/u)
      .map(tagKey)
      .filter(Boolean),
  ),
];

type Blocks = { enabled: boolean; tags: string[] };
function read(): Blocks {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (
      Array.isArray(saved?.tags) &&
      saved.tags.every((t: unknown) => typeof t === "string")
    )
      return { enabled: saved.enabled !== false, tags: saved.tags };
  } catch {
    /* New profile or invalid browser data. */
  }
  return { enabled: true, tags: [] };
}

export const useGalleryBlocks = create<Blocks>(() => read());

export function saveBlocks(change: Partial<Blocks>) {
  const next = { ...useGalleryBlocks.getState(), ...change };
  try {
    localStorage.setItem(key, JSON.stringify(next));
    useGalleryBlocks.setState(next);
    return true;
  } catch {
    useStore.getState().notify("屏蔽设置未保存，请检查本地存储空间");
    return false;
  }
}

export function blockTags(input: string) {
  const tags = splitTags(input);
  if (!tags.length) return false;
  const current = useGalleryBlocks.getState();
  const merged = [...new Set([...current.tags, ...tags])];
  if (!saveBlocks({ tags: merged })) return false;
  useStore
    .getState()
    .notify(
      (merged.length === current.tags.length
        ? "已在屏蔽词中"
        : "已添加 " + (merged.length - current.tags.length) + " 个屏蔽词") +
        (current.enabled ? "" : " · 当前暂停屏蔽"),
    );
  return true;
}
