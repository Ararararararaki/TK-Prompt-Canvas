import { create } from "zustand";

export type AssetViewMode = "grid" | "compact" | "list";
export type AssetFitMode = "contain" | "cover";
export type AssetSortBy =
  | "added-asc"
  | "added-desc"
  | "name"
  | "resolution"
  | "used-first"
  | "unused-first";

export type AssetPreferences = {
  viewMode: AssetViewMode;
  fitMode: AssetFitMode;
  sortBy: AssetSortBy;
  hoverPreview: boolean;
  /** When false, images dropped/pasted/added directly to nodes stay node-only until explicitly saved to Assets. */
  autoArchiveNodeImages: boolean;
};

const storageKey = "tk-asset-preferences";
const defaults: AssetPreferences = {
  viewMode: "grid",
  fitMode: "contain",
  sortBy: "added-asc",
  hoverPreview: true,
  autoArchiveNodeImages: true,
};

const validViews = new Set<AssetViewMode>(["grid", "compact", "list"]);
const validFits = new Set<AssetFitMode>(["contain", "cover"]);
const validSorts = new Set<AssetSortBy>([
  "added-asc",
  "added-desc",
  "name",
  "resolution",
  "used-first",
  "unused-first",
]);

export function readAssetPreferences(): AssetPreferences {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (!raw || typeof raw !== "object") return { ...defaults };
    return {
      viewMode: validViews.has(raw.viewMode) ? raw.viewMode : defaults.viewMode,
      fitMode: validFits.has(raw.fitMode) ? raw.fitMode : defaults.fitMode,
      sortBy: validSorts.has(raw.sortBy) ? raw.sortBy : defaults.sortBy,
      hoverPreview:
        typeof raw.hoverPreview === "boolean"
          ? raw.hoverPreview
          : defaults.hoverPreview,
      autoArchiveNodeImages:
        typeof raw.autoArchiveNodeImages === "boolean"
          ? raw.autoArchiveNodeImages
          : defaults.autoArchiveNodeImages,
    };
  } catch {
    return { ...defaults };
  }
}

function writeAssetPreferences(next: AssetPreferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {}
}

type AssetPreferencesStore = AssetPreferences & {
  update: (patch: Partial<AssetPreferences>) => void;
};

export const useAssetPreferences = create<AssetPreferencesStore>(
  (set, get) => ({
    ...readAssetPreferences(),
    update: (patch) => {
      const current = get();
      const next: AssetPreferences = {
        viewMode: patch.viewMode ?? current.viewMode,
        fitMode: patch.fitMode ?? current.fitMode,
        sortBy: patch.sortBy ?? current.sortBy,
        hoverPreview: patch.hoverPreview ?? current.hoverPreview,
        autoArchiveNodeImages:
          patch.autoArchiveNodeImages ?? current.autoArchiveNodeImages,
      };
      writeAssetPreferences(next);
      set(next);
    },
  }),
);
