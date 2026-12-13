import { useSyncExternalStore } from "react";
import { z } from "zod";
import { galleryFiltersSchema } from "../../shared/gallery";

const sourceId = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const query = z.string().max(250);
const visitSchema = z.object({
  draft: query,
  query,
  resolved: query,
  filters: galleryFiltersSchema,
  pages: z.array(z.string().max(800).nullable()).min(1),
  // Older versions kept only the final page's results. Restore that page first.
  feedStart: z.number().int().nonnegative().optional(),
  loadedPages: z.array(z.number().int().nonnegative()).optional(),
  pageIndex: z.number().int().nonnegative().optional(),
  localPage: z.number().int().nonnegative(),
  scroll: z.number().nonnegative(),
  selected: z.string().max(40),
});
const viewSchema = z.object({
  source: sourceId.or(z.literal("")),
  visits: z.record(sourceId, visitSchema),
  hoverPreview: z.boolean().optional(),
});
export type GalleryVisit = z.infer<typeof visitSchema>;
export type GalleryView = z.infer<typeof viewSchema>;
export const emptyGalleryVisit: GalleryVisit = {
  draft: "",
  query: "",
  resolved: "",
  filters: {},
  pages: [null],
  localPage: 0,
  scroll: 0,
  selected: "",
};

const viewKey = "tk-gallery-view-v1:";
const historyKey = "tk-gallery-search-history-v1";
const historyLimit = 12;
const historyMatch = (text: string) =>
  text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

function read(key: string): Record<string, unknown> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) || "{}");
    return data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function save(key: string, data: object) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // The active session still works if Chromium storage is unavailable.
  }
}

const pendingViews = new Map<
  string,
  { value: GalleryView; timer: ReturnType<typeof setTimeout> }
>();

export function readGalleryView(scope: string): GalleryView {
  const pending = pendingViews.get(scope);
  if (pending) return pending.value;
  const parsed = viewSchema.safeParse(read(viewKey + scope));
  return parsed.success ? parsed.data : { source: "", visits: {} };
}

export function writeGalleryView(
  scope: string,
  value: GalleryView,
  scrollOnly: boolean,
) {
  clearTimeout(pendingViews.get(scope)?.timer);
  if (scrollOnly) {
    const timer = setTimeout(() => writeGalleryView(scope, value, false), 180);
    pendingViews.set(scope, { value, timer });
  } else {
    pendingViews.delete(scope);
    save(viewKey + scope, value);
  }
}
window.addEventListener("pagehide", () => {
  for (const [scope, { value }] of pendingViews)
    writeGalleryView(scope, value, false);
});

const catalog = z
  .array(
    z.object({
      id: sourceId,
      label: z.string().max(200),
      searchable: z.boolean(),numbered:z.boolean().optional(),
    }),
  )
  .max(51);
const catalogKey = "tk-gallery-sources-v1";
export function readGallerySources() {
  const parsed = catalog.safeParse(read(catalogKey).sources);
  return parsed.success ? parsed.data : [];
}
export function rememberGallerySources(sources: z.infer<typeof catalog>) {
  if (sources.length) save(catalogKey, { sources });
}

function readHistory() {
  return Object.fromEntries(
    Object.entries(read(historyKey)).flatMap(([id, rows]) =>
      sourceId.safeParse(id).success && Array.isArray(rows)
        ? [
            [
              id,
              rows
                .filter(
                  (row): row is string =>
                    typeof row === "string" &&
                    row.length <= 250 &&
                    !!row.trim(),
                )
                .slice(0, historyLimit),
            ] as const,
          ]
        : [],
    ),
  );
}
let history = readHistory();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const noHistory: string[] = [];

export function useGalleryHistory(id: string) {
  return useSyncExternalStore(subscribe, () => history[id] ?? noHistory);
}

export function editGalleryHistory(
  id: string,
  action: "add" | "remove" | "clear",
  text = "",
) {
  const existing = history[id] ?? noHistory;
  const remaining = existing.filter(
    (row) => historyMatch(row) !== historyMatch(text),
  );
  const rows =
    action === "clear"
      ? []
      : action === "add"
        ? [text, ...remaining].slice(0, historyLimit)
        : remaining;
  history = { ...history, [id]: rows };
  save(historyKey, history);
  listeners.forEach((notify) => notify());
}
