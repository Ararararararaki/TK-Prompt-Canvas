import { create } from "zustand";

/** 舞台/胶片条的界面记忆：新图继承、队列折叠、显示范围、密度。 */
export type PuzzleStagePreferences = {
  /** 新图上台（粘贴/拖入/上台按钮）时继承当前方案的换人物、参考图、额外修改与反推设置。 */
  inheritNewBoard: boolean;
  /** 胶片条是否折叠。 */
  filmstripCollapsed: boolean;
  /** 胶片条显示范围：0 = 全部，其它 = 最近 N 张（当前主图始终可见）。 */
  filmstripRange: number;
  /** 胶片条密度：compact 只显示缩略图，cozy 显示缩略图 + 名称/组数。 */
  filmstripDensity: "compact" | "cozy";
};

const storageKey = "tk-puzzle-stage-prefs-v1";
const defaults: PuzzleStagePreferences = {
  inheritNewBoard: true,
  filmstripCollapsed: false,
  filmstripRange: 0,
  filmstripDensity: "cozy",
};

export const FILMSTRIP_RANGES = [0, 6, 12, 24] as const;

export function readPuzzleStagePreferences(): PuzzleStagePreferences {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (!raw || typeof raw !== "object") return { ...defaults };
    return {
      inheritNewBoard:
        typeof raw.inheritNewBoard === "boolean"
          ? raw.inheritNewBoard
          : defaults.inheritNewBoard,
      filmstripCollapsed:
        typeof raw.filmstripCollapsed === "boolean"
          ? raw.filmstripCollapsed
          : defaults.filmstripCollapsed,
      filmstripRange: (FILMSTRIP_RANGES as readonly number[]).includes(
        raw.filmstripRange,
      )
        ? raw.filmstripRange
        : defaults.filmstripRange,
      filmstripDensity:
        raw.filmstripDensity === "compact" || raw.filmstripDensity === "cozy"
          ? raw.filmstripDensity
          : defaults.filmstripDensity,
    };
  } catch {
    return { ...defaults };
  }
}

export function writePuzzleStagePreferences(prefs: PuzzleStagePreferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(prefs));
  } catch {}
}

export const usePuzzleStagePreferences = create<
  PuzzleStagePreferences & {
    update: (patch: Partial<PuzzleStagePreferences>) => void;
  }
>((set, get) => ({
  ...readPuzzleStagePreferences(),
  update(patch) {
    const next: PuzzleStagePreferences = {
      inheritNewBoard: get().inheritNewBoard,
      filmstripCollapsed: get().filmstripCollapsed,
      filmstripRange: get().filmstripRange,
      filmstripDensity: get().filmstripDensity,
      ...patch,
    };
    writePuzzleStagePreferences(next);
    set(next);
  },
}));

/** 供核心逻辑（非 React）读取当前记忆。 */
export function puzzleStagePreferences(): PuzzleStagePreferences {
  return usePuzzleStagePreferences.getState();
}
