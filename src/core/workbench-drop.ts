import { create } from "zustand";
import type { Transition } from "motion/react";
import type { Asset, CharacterReference } from "../../shared/model";
import type { GalleryItem } from "../../shared/gallery";
import type {
  GraphCharacterGroup,
  GraphInstructionPreset,
  GraphNodePreset,
} from "../../shared/graph-presets";

export type WorkflowMode = "nodes" | "puzzle";

const workflowModeKey = "tk-workflow-mode-v1";
function readWorkflowMode(): WorkflowMode {
  try {
    return localStorage.getItem(workflowModeKey)==="nodes"?"nodes":"puzzle";
  } catch {return "puzzle";
  }
}

export const useWorkbenchMode = create<{
  workflowMode: WorkflowMode;
  setWorkflowMode: (mode: WorkflowMode) => void;
}>((set) => ({
  workflowMode: readWorkflowMode(),
  setWorkflowMode(workflowMode) {
    try {
      localStorage.setItem(workflowModeKey, workflowMode);
    } catch {}
    set({ workflowMode });
  },
}));

/** Shared spring curves for consistent, tactile puzzle motion across Library and Stage. */
export const PUZZLE_SPRING: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 30,
  mass: 0.75,
};

export const SNAP_SPRING: Transition = {
  type: "spring",
  stiffness: 500,
  damping: 26,
  mass: 0.65,
};

export const ACCORDION_SPRING: Transition = {
  type: "spring",
  stiffness: 360,
  damping: 32,
  mass: 0.85,
};

export type ResourcePayload =
  | {kind:"material";id:string;assetId?:string;label:string}
  | { kind: "asset"; asset: Asset; fromHero?: boolean }
  | { kind: "gallery"; item: GalleryItem }
  | { kind: "character"; character: CharacterReference; key?: string }
  | { kind: "character-group"; group: GraphCharacterGroup }
  | { kind: "instruction-preset"; preset: GraphInstructionPreset }
  | { kind: "node-preset"; preset: GraphNodePreset }
  | { kind: "prompt-template"; name: string }
  | { kind: "group-clone"; groupId: string; title: string }
  | {
      kind: "graph-node";
      nodeId: string;
      lane?: string;
      category: "character" | "reference" | "text" | "image";
      label: string;
      assetId?: string;
    }
  | {
      kind: "slot-char";
      groupId: string;
      nodeId: string;
      label: string;
      replaceTarget?: string;
    };

export type PuzzleQuickAction = {
  payload: ResourcePayload;
  intent: "stage" | "reference" | "attach" | "apply";
  sourceRect?: { left: number; top: number; width: number; height: number };
  label?: string;
  accent?: string;
};

export type ActivePuzzleDrag = {
  payload: ResourcePayload;
  label: string;
  sublabel?: string;
  thumb?: string;
  accent?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tilt: number;
  altKey: boolean;
};

type PuzzleBusState = {
  drag: ActivePuzzleDrag | null;
  pendingAction: PuzzleQuickAction | null;
  /** 舞台当前聚焦的主图 / 方案组，供粘贴、上台等外部入口继承「正在用的方案」。 */
  activeBoardId: string | null;
  activeGroupId: string | null;
  setDrag: (drag: ActivePuzzleDrag | null) => void;
  dispatchAction: (action: PuzzleQuickAction) => void;
  consumeAction: () => PuzzleQuickAction | null;
  setActive: (boardId: string | null, groupId: string | null) => void;
};

export const usePuzzleBus = create<PuzzleBusState>((set, get) => ({
  drag: null,
  pendingAction: null,
  activeBoardId: null,
  activeGroupId: null,
  setDrag: (drag) => set({ drag }),
  dispatchAction: (pendingAction) => set({ pendingAction }),
  consumeAction() {
    const current = get().pendingAction;
    if (current) set({ pendingAction: null });
    return current;
  },
  setActive(activeBoardId, activeGroupId) {
    const state = get();
    if (
      state.activeBoardId === activeBoardId &&
      state.activeGroupId === activeGroupId
    )
      return;
    set({ activeBoardId, activeGroupId });
  },
}));

export type PuzzleHistoryEntry = {
  id: string;
  label: string;
  sublabel?: string;
  accent?: string;
  thumb?: string;
  timestamp: number;
  payload: ResourcePayload;
};

const PUZZLE_HISTORY_KEY = "tk-puzzle-history-v1";
const MAX_PUZZLE_HISTORY = 28;

function readPuzzleHistory(key:string): PuzzleHistoryEntry[] {
  try {
    const raw = localStorage.getItem(key)??localStorage.getItem(PUZZLE_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_PUZZLE_HISTORY) : [];
  } catch {
    return [];
  }
}

function writePuzzleHistory(key:string,items: PuzzleHistoryEntry[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {}
}

export const usePuzzleHistory = create<{
  items: PuzzleHistoryEntry[];forget:(id:string)=>void;key:string;open:(id:string)=>void;
  record: (entry: Omit<PuzzleHistoryEntry, "timestamp">) => void;
  clear: () => void;
}>((set,get) => ({
  items: [],key:PUZZLE_HISTORY_KEY,
 forget(id){const items=get().items.filter(e=>{const d=e.payload;return !(d.kind==="material"&&d.id===id||d.kind==="graph-node"&&d.nodeId===id)});writePuzzleHistory(get().key,items);set({items})},
  open(id){const key=PUZZLE_HISTORY_KEY+":"+id;if(get().key!==key)set({key,items:readPuzzleHistory(key)})},
  record(entry) {
    set((state) => {
      const next: PuzzleHistoryEntry[] = [
        { ...entry, timestamp: Date.now() },
        ...state.items.filter((item) => item.id !== entry.id),
      ].slice(0, MAX_PUZZLE_HISTORY);
      writePuzzleHistory(state.key,next);
      return { items: next };
    });
  },
  clear() {
    writePuzzleHistory(get().key,[]);
    set({ items: [] });
  },
}));

/** Stable color accent per character ID for visual puzzle badges. */
const CHAR_PALETTE = [
  "#68b5a0",
  "#7ca8e8",
  "#d99b66",
  "#c982c9",
  "#e07b8b",
  "#84c47d",
  "#6bb8d9",
  "#d6b963",
];

export function characterAccent(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++)
    hash = (Math.imul(hash, 31) + id.charCodeAt(i)) | 0;
  return CHAR_PALETTE[Math.abs(hash) % CHAR_PALETTE.length];
}

/** Lightweight ballistic arc flight visual when clicking a card to fly into a puzzle slot. */
export function flyCardToSelector(
  sourceRect: { left: number; top: number; width: number; height: number } | undefined,
  targetSelector: string,
  label: string,
  accent?: string,
) {
  if (!sourceRect || typeof document === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const target = document.querySelector(targetSelector);
  if (!target) return;
  const t = target.getBoundingClientRect();
  const el = document.createElement("div");
  el.className = "puzzle-fly-chip";
  el.textContent = label.slice(0, 24);
  if (accent) el.style.setProperty("--fly-accent", accent);
  document.body.appendChild(el);

  const sx = sourceRect.left + Math.min(sourceRect.width * 0.25, 40);
  const sy = sourceRect.top + Math.min(sourceRect.height * 0.3, 18);
  const ex = t.left + Math.min(t.width * 0.35, 110);
  const ey = t.top + Math.min(t.height * 0.5, 40);
  const cx = (sx + ex) * 0.5;
  const cy = Math.min(sy, ey) - 72;
  const start = performance.now();
  const duration = 290;

  const step = (now: number) => {
    const p = Math.min(1, (now - start) / duration);
    const u = 1 - Math.pow(1 - p, 3);
    const inv = 1 - u;
    const x = inv * inv * sx + 2 * inv * u * cx + u * u * ex;
    const y = inv * inv * sy + 2 * inv * u * cy + u * u * ey;
    const scale = 1 - u * 0.12 + Math.sin(u * Math.PI) * 0.1;
    const rot = (ex >= sx ? 1 : -1) * Math.sin(u * Math.PI) * 7;
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
    el.style.opacity = p > 0.82 ? String(Math.max(0, 1 - (p - 0.82) * 5.5)) : "1";
    if (p < 1) requestAnimationFrame(step);
    else el.remove();
  };
  requestAnimationFrame(step);
}

// Keep UI focus with the existing undo snapshots without retaining a second graph.
export const stageFocusHistory = new WeakMap<import("../../shared/model").Project["promptGraph"],import("../../shared/agent/stage").Focus>()
